// Calendar events as Plume shows them. On the Mac they come from EventKit; here from four places, merged:
//   1. the local Plume calendar ("On this PC": events made in Plume, kept in events.json beside workspace.json)
//   2. the Windows calendar app (Outlook, Google, iCloud... accounts added to Windows) via the Rust side
//   3. ICS feeds (private Google / Outlook addresses, subscribed calendars) via the Rust side, listed in calendars.json
//   4. public holidays for the person's country (Nager.Date)
// OWNER: the calendar agent (features/calendar). This is the contract other areas code against; keep the signatures.
// Port of Sources/Plume/Store.swift's event logic. Only local calendars can be written to; the others are read-only.
import { useEffect, useMemo } from "react";
import { create } from "zustand";
import type { CalEvent, CalSource, TaskItem, TaskRepeat, Priority } from "@/core/types";
import type { Draft } from "@/core/quickAdd";
import { addDays, startOfDay, addMonths } from "@/core/dates";
import { formatTime, dayTitle, minutesText } from "@/core/format";
import { makeTask } from "@/core/workspace";
import { newId } from "@/core/ids";
import { appData, calendars as native, http, shell } from "@/platform";
import { usePrefs, extra } from "./prefs";
import { useWorkspace } from "./workspace";
import {
  type LocalEvent, baseId, expandRepeats, isRepeating, meetingLink, overlapping, freeSlots as freeSlotsIn,
  holidayShows, holidayEvents, regionName, type NagerHoliday, HOLIDAY_ALL, HOLIDAY_HERE,
} from "@/features/calendar/logic";

export type { LocalEvent } from "@/features/calendar/logic";
export const LOCAL_SOURCE: CalSource = { id: "local", name: "Plume", color: "#007aff", kind: "local" };
export const HOLIDAY_SOURCE_ID = "holidays";
const HOLIDAY_COLOR = "#34c759";

export interface EventDraft { title: string; start: Date; end: Date; allDay: boolean; location?: string; notes?: string; url?: string; calendarId?: string; repeat?: string; alerts?: number[]; /** last day a repeat runs (inclusive) */ repeatUntil?: Date | null }

/** An ICS subscription or an extra local calendar, as kept in calendars.json. */
export interface SavedCalendar { id: string; name: string; color: string; url?: string }
export interface CalendarsFile { ics: SavedCalendar[]; local: SavedCalendar[] }

export type AddResult = { ok: true; id: string; note: string } | { ok: false; error: string };

interface EventsStore {
  sources: CalSource[];
  /** every event loaded so far (for the ranges asked for with ensureRange), deduplicated, sorted by start */
  events: CalEvent[];
  loading: boolean;
  /** Bumps whenever events or sources change (handy for memo keys). */
  version: number;
  /** ICS subscriptions and extra local calendars (calendars.json). */
  saved: CalendarsFile;
  /** The country whose holiday calendars show ("CA"), or "*" for every country. */
  country: string;
  /** The name of the newest change Ctrl+Z would undo. */
  undoName: string | null;
  /** Why Windows would not share its calendars (access turned off), or null (Integrations.swift "Calendar access"). */
  windowsError: string | null;
  /** Loads [from, to] from every source into `events` (cached; call whenever the visible range changes). */
  ensureRange: (from: Date, to: Date, force?: boolean) => Promise<void>;
  /** Reloads every loaded range from every source (periodic refresh, focus, settings changes). */
  refresh: () => Promise<void>;
  /** Events overlapping [from, to) from the cache, hidden calendars and declined events filtered per Settings. */
  between: (from: Date, to: Date) => CalEvent[];
  on: (day: Date) => CalEvent[];
  /** The next event that has not ended, within `hours`. */
  next: (now?: Date, hours?: number) => CalEvent | null;
  search: (text: string) => CalEvent[];
  conflicts: (start: Date, end: Date, ignoreId?: string) => CalEvent[];
  freeSlots: (day: Date, minutes?: number) => [Date, Date][];
  add: (draft: EventDraft) => Promise<{ ok: true; id: string } | { ok: false; error: string }>;
  /** Adds what a Quick Add line means (an event, or a task for "remind me to"), as the Mac's Store.add(Draft). */
  addDraft: (draft: Draft) => Promise<AddResult>;
  /** Removes what the last add made (the event and its matching task). */
  undoLastAdd: () => Promise<void>;
  update: (id: string, patch: Partial<EventDraft>) => Promise<void>;
  remove: (id: string) => Promise<void>;
  reschedule: (id: string, start: Date, end: Date) => Promise<void>;
  duplicate: (id: string) => Promise<void>;
  undo: () => Promise<string | null>;
  refreshSources: () => Promise<void>;
  setShown: (calendarId: string, shown: boolean) => void;
  /** Whether events can be added to / changed in this calendar (the local ones). */
  writable: (calendarId: string) => boolean;
  /** The calendar a new event goes to: a "/hint" match, else the default in Settings, else Plume. */
  calendarFor: (hint?: string | null) => CalSource;
  source: (calendarId: string) => CalSource | undefined;
  /** The stored local event behind an occurrence (with its repeat rule), if it is local. */
  localEvent: (id: string) => LocalEvent | undefined;
  // calendars.json
  subscribe: (url: string, name?: string, color?: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  addLocalCalendar: (name: string, color: string) => Promise<string>;
  editCalendar: (id: string, patch: { name?: string; color?: string }) => Promise<void>;
  removeCalendar: (id: string) => Promise<void>;
  /** Re-reads events.json and calendars.json (another window changed them). */
  reloadFiles: () => Promise<void>;
}

// ---------------------------------------------------------------- module state
let local: LocalEvent[] = [];
let localLoaded = false;
let saved: CalendarsFile = { ics: [], local: [] };
/** remote (Windows, ICS, holidays) events by calendar|id|start */
const remote = new Map<string, CalEvent>();
const loadedMonths = new Set<number>(); // month starts in ms
const holidayYears = new Map<string, CalEvent[]>(); // "CA:2026" -> events
let detectedRegion: string | null = null;
type UndoEntry = { name: string; run: () => Promise<void> };
const undoStack: UndoEntry[] = [];
let lastAdded: { events: string[]; tasks: string[] } = { events: [], tasks: [] };

const monthStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
const key = (e: CalEvent) => `${e.calendarId}|${e.id}|${e.start}`;
const sortEvents = (a: CalEvent, b: CalEvent) => a.start.localeCompare(b.start) || (a.allDay === b.allDay ? a.title.localeCompare(b.title) : a.allDay ? -1 : 1);
/** What Settings › Calendars › Holidays shows as chosen: "here", "*" or a region code. */
export const holidayChoice = () => extra<string>("calendar.holidayCountry", HOLIDAY_HERE);
/** The region Windows says the PC is in ("CA"), once known. */
export const detectedCountry = () => detectedRegion;

function resolveCountry(): string {
  const choice = holidayChoice();
  if (choice !== HOLIDAY_HERE) return choice;
  return detectedRegion ?? (typeof navigator !== "undefined" ? navigator.language.split("-")[1]?.toUpperCase() : undefined) ?? HOLIDAY_ALL;
}
/** The country Nager.Date is asked about: the chosen one, or where the PC is when "every country" is chosen. */
function holidayCountryCode(country: string): string | null {
  if (country !== HOLIDAY_ALL && /^[A-Z]{2}$/.test(country)) return country;
  return detectedRegion && /^[A-Z]{2}$/.test(detectedRegion) ? detectedRegion : null;
}

async function readJSON<T>(name: string, fallback: T): Promise<T> {
  try { const t = await appData.read(name); return t ? (JSON.parse(t) as T) : fallback; } catch { return fallback; }
}
async function loadLocal(force = false) {
  if (localLoaded && !force) return;
  const list = await readJSON<LocalEvent[]>("events.json", []);
  local = Array.isArray(list) ? list.filter((e) => e && typeof e.id === "string" && e.start && e.end) : [];
  localLoaded = true;
}
async function loadSaved() {
  const f = await readJSON<Partial<CalendarsFile>>("calendars.json", {});
  saved = { ics: Array.isArray(f.ics) ? f.ics : [], local: Array.isArray(f.local) ? f.local : [] };
}
let lastWrite = 0;
async function writeLocal() { lastWrite = Date.now(); await appData.write("events.json", JSON.stringify(local, null, 1)); lastWrite = Date.now(); }
async function writeSaved() { lastWrite = Date.now(); await appData.write("calendars.json", JSON.stringify(saved, null, 1)); lastWrite = Date.now(); }

function localSources(): CalSource[] {
  return [LOCAL_SOURCE, ...saved.local.map((c) => ({ id: c.id, name: c.name, color: c.color, kind: "local" as const }))];
}
function icsSources(): CalSource[] {
  return saved.ics.map((c) => ({ id: c.id, name: c.name, color: c.color, kind: "ics" as const, url: c.url }));
}
function holidaySource(country: string): CalSource {
  const code = holidayCountryCode(country);
  return { id: HOLIDAY_SOURCE_ID, name: code ? `Holidays in ${regionName(code) ?? code}` : "Holidays", color: HOLIDAY_COLOR, kind: "holidays" };
}

/** The [from, to) span the loaded months cover. */
function loadedSpan(): [Date, Date] | null {
  if (!loadedMonths.size) return null;
  const ms = [...loadedMonths].sort((a, b) => a - b);
  return [new Date(ms[0]!), addMonths(new Date(ms[ms.length - 1]!), 1)];
}

/** Every event to show: remote ones in loaded months plus local ones expanded over the loaded span. */
function compose(sources: CalSource[]): CalEvent[] {
  const span = loadedSpan();
  if (!span) return [];
  const colors = new Map(sources.map((s) => [s.id, s.color]));
  const out: CalEvent[] = [];
  for (const e of local) {
    for (const o of expandRepeats(e, span[0], span[1])) {
      out.push({ ...o, color: colors.get(o.calendarId) ?? o.color ?? LOCAL_SOURCE.color, callLink: o.callLink ?? meetingLink(o) });
    }
  }
  for (const e of remote.values()) {
    if (new Date(e.start) < span[1] && new Date(e.end) > span[0]) out.push(e.callLink ? e : { ...e, callLink: meetingLink(e) });
  }
  return out.sort(sortEvents);
}

async function fetchHolidays(code: string, year: number): Promise<CalEvent[]> {
  const k = `${code}:${year}`;
  const cached = holidayYears.get(k);
  if (cached) return cached;
  const disk = await readJSON<Record<string, NagerHoliday[]>>("holidays.json", {});
  let list = disk[k];
  if (!list) {
    try {
      const r = await http.fetch({ url: `https://date.nager.at/api/v3/PublicHolidays/${year}/${code}`, timeoutMs: 15000 });
      list = r.status === 200 && r.body ? (JSON.parse(r.body) as NagerHoliday[]) : [];
      if (r.status === 200) { disk[k] = list; await appData.write("holidays.json", JSON.stringify(disk)).catch(() => {}); }
    } catch { list = []; }
  }
  const events = holidayEvents(list ?? [], { id: HOLIDAY_SOURCE_ID, color: HOLIDAY_COLOR });
  if (list?.length) holidayYears.set(k, events);
  return events;
}

/** Fetches [from, to) from Windows, every ICS feed and the holidays. */
async function fetchRemote(from: Date, to: Date, country: string): Promise<CalEvent[]> {
  const [f, t] = [from.toISOString(), to.toISOString()];
  const jobs: Promise<CalEvent[]>[] = [native.windowsEvents(f, t).catch(() => [])];
  for (const c of saved.ics) {
    if (!c.url) continue;
    jobs.push(native.icsEvents({ id: c.id, url: c.url, color: c.color }, f, t)
      .then((list) => list.map((e) => ({ ...e, calendarId: c.id, color: c.color })))
      .catch(() => []));
  }
  const code = holidayCountryCode(country);
  if (code) for (let y = from.getFullYear(); y <= new Date(to.getTime() - 1).getFullYear(); y++) jobs.push(fetchHolidays(code, y));
  const all = (await Promise.all(jobs)).flat();
  return all.filter((e) => new Date(e.start) < to && new Date(e.end) > from);
}

/** Saves what `ids` hold now, and returns a function that puts exactly that back (undo of a local change). */
function snapshot(ids: string[]): () => Promise<void> {
  const before = new Map(ids.map((id) => [id, structuredClone(local.find((e) => e.id === id))]));
  return async () => {
    for (const [id, was] of before) {
      const i = local.findIndex((e) => e.id === id);
      if (was && i >= 0) local[i] = structuredClone(was);
      else if (was) local.push(structuredClone(was));
      else if (i >= 0) local.splice(i, 1);
    }
    await writeLocal();
  };
}
function remember(name: string, run: () => Promise<void>) {
  undoStack.push({ name, run });
  if (undoStack.length > 30) undoStack.shift();
  useEvents.setState({ undoName: name });
}

const REPEAT_TO_TASK: Record<string, TaskRepeat> = { daily: "daily", weekdays: "weekdays", weekly: "weekly", monthly: "monthly", yearly: "yearly" };

export const useEvents = create<EventsStore>((set, get) => {
  const recompute = () => set((s) => ({ events: compose(s.sources), version: s.version + 1 }));
  /** A shown event (occurrence) by id. */
  const find = (id: string) => get().events.find((e) => e.id === id);
  const localOf = (id: string) => local.find((e) => e.id === id) ?? local.find((e) => e.id === baseId(id));
  const readOnly = () => { void import("@/ui").then(({ toast }) => toast("This calendar is read-only.")); };
  const inflight = new Map<string, Promise<void>>();

  return {
    sources: [LOCAL_SOURCE], events: [], loading: false, version: 0, saved, country: HOLIDAY_ALL, undoName: null, windowsError: null,

    ensureRange: async (from, to, force = false) => {
      await loadLocal();
      const months: number[] = [];
      for (let m = monthStart(from); m < to; m = addMonths(m, 1)) months.push(m.getTime());
      const missing = force ? months : months.filter((m) => !loadedMonths.has(m));
      if (!missing.length) return;
      const a = new Date(missing[0]!), b = addMonths(new Date(missing[missing.length - 1]!), 1);
      const k = `${a.getTime()}-${b.getTime()}-${force}`;
      const running = inflight.get(k);
      if (running) return running;
      const job = (async () => {
        set({ loading: true });
        try {
          const code0 = holidayCountryCode(get().country);
          let found = await fetchRemote(a, b, get().country);
          // the holidays' country can change while this runs (the PC's region arrives late): keep what is current
          const code1 = holidayCountryCode(get().country);
          if (code1 !== code0) {
            found = found.filter((e) => e.calendarId !== HOLIDAY_SOURCE_ID);
            if (code1) for (let y = a.getFullYear(); y <= new Date(b.getTime() - 1).getFullYear(); y++) found.push(...(await fetchHolidays(code1, y)).filter((e) => new Date(e.start) < b && new Date(e.end) > a));
          }
          const haveHolidays = !!holidayCountryCode(get().country);
          // replace what the span held (so deleted events disappear), but never wipe holidays another job added when this one fetched none
          for (const [rk, e] of remote) if (new Date(e.start) >= a && new Date(e.start) < b && (e.calendarId !== HOLIDAY_SOURCE_ID || haveHolidays)) remote.delete(rk);
          for (const e of found) remote.set(key(e), e);
          for (const m of missing) loadedMonths.add(m);
          recompute();
        } finally { inflight.delete(k); set({ loading: inflight.size > 0 }); }
      })();
      inflight.set(k, job);
      return job;
    },

    refresh: async () => {
      await get().refreshSources();
      const span = loadedSpan();
      if (span) await get().ensureRange(span[0], new Date(span[1].getTime() - 1), true); else recompute();
    },

    between: (from, to) => {
      const p = usePrefs.getState();
      const hidden = new Set(p.hiddenCalendars);
      const byId = new Map(get().sources.map((s) => [s.id, s]));
      const country = get().country;
      return get().events.filter((e) => {
        if (!(new Date(e.start) < to && new Date(e.end) > from)) return false;
        if (hidden.has(e.calendarId)) return false;
        if (!p.showDeclined && e.declined) return false;
        const s = byId.get(e.calendarId);
        return !s || holidayShows(s, country);
      });
    },
    on: (day) => { const a = startOfDay(day); return get().between(a, addDays(a, 1)); },
    next: (now = new Date(), hours = 24) =>
      get().between(new Date(now.getTime() - 6 * 3600_000), new Date(now.getTime() + hours * 3600_000))
        .filter((e) => !e.allDay && new Date(e.end) > now).sort((a, b) => a.start.localeCompare(b.start))[0] ?? null,
    search: (text) => {
      const q = text.trim().toLowerCase();
      if (!q) return [];
      const now = Date.now();
      const names = new Map(get().sources.map((s) => [s.id, s.name.toLowerCase()]));
      const seen = new Set<string>();
      return get().between(new Date(now - 365 * 86400_000), new Date(now + 365 * 86400_000))
        .filter((e) => [e.title, e.location, e.notes, names.get(e.calendarId)].some((s) => s?.toLowerCase().includes(q)))
        .filter((e) => { const k = e.id + e.start; if (seen.has(k)) return false; seen.add(k); return true; })
        .sort((a, b) => Math.abs(new Date(a.start).getTime() - now) - Math.abs(new Date(b.start).getTime() - now))
        .slice(0, 80);
    },
    conflicts: (start, end, ignoreId) => overlapping(get().between(new Date(start.getTime() - 86400_000), new Date(end.getTime() + 86400_000)), start, end, ignoreId),
    freeSlots: (day, minutes = 30) => {
      const p = usePrefs.getState();
      const a = startOfDay(day);
      return freeSlotsIn(get().between(a, addDays(a, 1)), day, minutes, p.workStart, p.workEnd, new Date());
    },

    writable: (id) => localSources().some((s) => s.id === id),
    source: (id) => get().sources.find((s) => s.id === id),
    calendarFor: (hint) => {
      const pool = localSources();
      const h = hint?.trim().toLowerCase();
      if (h) {
        const m = pool.find((c) => c.name.toLowerCase() === h) ?? pool.find((c) => c.name.toLowerCase().startsWith(h)) ?? pool.find((c) => c.name.toLowerCase().includes(h));
        if (m) return m;
      }
      const def = usePrefs.getState().defaultCalendar;
      return pool.find((c) => c.id === def) ?? LOCAL_SOURCE;
    },
    localEvent: (id) => localOf(id),

    add: async (d) => {
      if (!d.title.trim()) return { ok: false, error: "Type what it is first." };
      await loadLocal();
      const p = usePrefs.getState();
      const calendarId = d.calendarId && get().writable(d.calendarId) ? d.calendarId : get().calendarFor(null).id;
      const alerts = d.alerts ?? (d.allDay ? [] : p.defaultAlert >= 0 ? [p.defaultAlert] : []);
      const id = newId();
      const start = d.allDay ? startOfDay(d.start) : d.start;
      const end = d.allDay ? new Date(Math.max(startOfDay(d.end).getTime(), addDays(start, 1).getTime())) : new Date(Math.max(d.end.getTime(), d.start.getTime() + 5 * 60_000));
      const e: LocalEvent = {
        id, calendarId, title: d.title.trim(), start: start.toISOString(), end: end.toISOString(), allDay: d.allDay,
        color: get().source(calendarId)?.color ?? LOCAL_SOURCE.color, alerts,
      };
      if (d.location) e.location = d.location;
      if (d.notes) e.notes = d.notes;
      if (d.url) e.url = d.url;
      if (d.repeat && isRepeating({ repeat: d.repeat })) { e.repeat = d.repeat; if (d.repeatUntil) e.until = d.repeatUntil.toISOString(); }
      const cl = meetingLink(e); if (cl) e.callLink = cl;
      local.push(e);
      await writeLocal();
      lastAdded = { events: [id], tasks: [] };
      await get().ensureRange(addDays(d.start, -31), addDays(d.end, 62));
      recompute();
      return { ok: true, id };
    },

    addDraft: async (draft) => {
      if (!draft.title.trim()) return { ok: false, error: "Type what it is first." };
      const p = usePrefs.getState();
      if (draft.isReminder) {
        const t = taskFrom(draft, draft.alertMinutes ?? 0);
        useWorkspace.getState().update((w) => { w.tasks.push(t); });
        lastAdded = { events: [], tasks: [t.id] };
        return { ok: true, id: t.id, note: "Reminder added to Tasks" };
      }
      const target = get().calendarFor(draft.calendarHint);
      const start = draft.start ?? new Date();
      const alert = draft.alertMinutes ?? (draft.allDay ? undefined : p.defaultAlert >= 0 ? p.defaultAlert : undefined);
      const r = await get().add({
        title: draft.title, start, end: draft.end ?? new Date(start.getTime() + 3600_000), allDay: draft.allDay, location: draft.location,
        url: draft.url, notes: draft.notes, calendarId: target.id, repeat: draft.repeats, repeatUntil: draft.repeatsUntil ?? null,
        alerts: alert !== undefined && alert >= 0 ? [alert] : [],
      });
      if (!r.ok) return r;
      let note = `Added to ${target.name}`;
      if (alert !== undefined && alert > 0) note += `, alert ${minutesText(alert)} before`;
      // a matching to-do, so the meeting also shows in the task list (on Windows, reminders are Plume tasks)
      if (p.alsoReminder && !draft.allDay) {
        const t = taskFrom({ ...draft, start }, alert ?? 0);
        t.events = [r.id];
        useWorkspace.getState().update((w) => { w.tasks.push(t); });
        lastAdded = { events: [r.id], tasks: [t.id] };
        note += " and a reminder";
      }
      return { ok: true, id: r.id, note };
    },

    undoLastAdd: async () => {
      const { events, tasks } = lastAdded;
      lastAdded = { events: [], tasks: [] };
      if (events.length) { local = local.filter((e) => !events.includes(e.id)); await writeLocal(); }
      if (tasks.length) useWorkspace.getState().update((w) => { w.tasks = w.tasks.filter((t) => !tasks.includes(t.id)); });
      recompute();
    },

    update: async (id, patch) => {
      await loadLocal();
      const base = localOf(id);
      if (!base) { readOnly(); return; }
      const occ = find(id) ?? base;
      const restore = snapshot([base.id]);
      const created: string[] = [];
      const apply = (e: LocalEvent, start: Date, end: Date) => {
        if (patch.title !== undefined) e.title = patch.title.trim() || e.title;
        if (patch.location !== undefined) { if (patch.location) e.location = patch.location; else delete e.location; }
        if (patch.notes !== undefined) { if (patch.notes) e.notes = patch.notes; else delete e.notes; }
        if (patch.url !== undefined) { if (patch.url) e.url = patch.url; else delete e.url; }
        if (patch.alerts !== undefined) e.alerts = patch.alerts;
        if (patch.calendarId !== undefined && get().writable(patch.calendarId)) { e.calendarId = patch.calendarId; e.color = get().source(patch.calendarId)?.color ?? e.color; }
        if (patch.allDay !== undefined) e.allDay = patch.allDay;
        if (patch.repeat !== undefined) { if (patch.repeat && isRepeating({ repeat: patch.repeat })) e.repeat = patch.repeat; else { delete e.repeat; delete e.until; delete e.exdates; } }
        if (patch.repeatUntil !== undefined) { if (patch.repeatUntil) e.until = patch.repeatUntil.toISOString(); else delete e.until; }
        let s = start, en = end;
        if (e.allDay) { s = startOfDay(s); const endDay = en.getHours() || en.getMinutes() ? addDays(startOfDay(en), 1) : startOfDay(en); en = new Date(Math.max(endDay.getTime(), addDays(s, 1).getTime())); }
        else en = new Date(Math.max(en.getTime(), s.getTime() + 5 * 60_000));
        e.start = s.toISOString(); e.end = en.toISOString();
        const cl = meetingLink(e); if (cl) e.callLink = cl; else delete e.callLink;
      };
      const occStart = new Date(occ.start), occEnd = new Date(occ.end);
      const newStart = patch.start ?? occStart, newEnd = patch.end ?? occEnd;
      if (isRepeating(base) && occ.start !== base.start) {
        // this and future events (the Mac saves repeating events with .futureEvents): the series ends before this one,
        // and a new series starts here with the changes
        const next: LocalEvent = { ...structuredClone(base), id: newId(), exdates: (base.exdates ?? []).filter((x) => new Date(x) > occStart) };
        base.until = addDays(startOfDay(occStart), -1).toISOString(); // `until` is the last day shown, inclusive
        apply(next, newStart, newEnd);
        local.push(next);
        created.push(next.id);
      } else {
        // the first (or only) occurrence: the whole event moves by the change
        const ds = newStart.getTime() - occStart.getTime(), de = newEnd.getTime() - occEnd.getTime();
        apply(base, new Date(new Date(base.start).getTime() + ds), new Date(new Date(base.end).getTime() + de));
      }
      await writeLocal();
      remember(`Edit “${occ.title}”`, async () => { local = local.filter((e) => !created.includes(e.id)); await restore(); });
      recompute();
    },

    remove: async (id) => {
      await loadLocal();
      const base = localOf(id);
      if (!base) { readOnly(); return; }
      const occ = find(id) ?? base;
      const restore = snapshot([base.id]);
      if (isRepeating(base) && occ.id !== base.id) base.exdates = [...(base.exdates ?? []), new Date(occ.start).toISOString()]; // only this one
      else local = local.filter((e) => e.id !== base.id);
      await writeLocal();
      remember(`Delete “${occ.title}”`, restore);
      recompute();
    },

    reschedule: async (id, start, end) => {
      await loadLocal();
      const base = localOf(id);
      if (!base) { readOnly(); return; }
      const occ = find(id) ?? base;
      const fixedEnd = new Date(Math.max(end.getTime(), start.getTime() + 15 * 60_000));
      const restore = snapshot([base.id]);
      let made: string | null = null;
      if (isRepeating(base) && occ.id !== base.id) {
        // only this occurrence: it leaves the series as an event of its own
        base.exdates = [...(base.exdates ?? []), new Date(occ.start).toISOString()];
        const { until: _u, exdates: _x, repeat: _r, ...rest } = structuredClone(base);
        const single: LocalEvent = { ...rest, id: newId(), start: start.toISOString(), end: fixedEnd.toISOString() };
        local.push(single);
        made = single.id;
      } else {
        base.start = start.toISOString();
        base.end = fixedEnd.toISOString();
      }
      await writeLocal();
      remember(`Move “${occ.title}”`, async () => { if (made) local = local.filter((e) => e.id !== made); await restore(); });
      recompute();
    },

    duplicate: async (id) => {
      await loadLocal();
      const occ = find(id);
      const base = localOf(id);
      const from = occ ?? base;
      if (!from) return;
      const calendarId = get().writable(from.calendarId) ? from.calendarId : get().calendarFor(null).id;
      const copy: LocalEvent = {
        id: newId(), calendarId, title: from.title, start: from.start, end: from.end, allDay: from.allDay,
        color: get().source(calendarId)?.color ?? LOCAL_SOURCE.color, alerts: base?.alerts ?? from.alerts ?? [],
      };
      if (from.location) copy.location = from.location;
      if (from.notes) copy.notes = from.notes;
      if (from.url) copy.url = from.url;
      if (from.callLink) copy.callLink = from.callLink;
      local.push(copy);
      await writeLocal();
      remember(`Duplicate “${from.title}”`, async () => { local = local.filter((e) => e.id !== copy.id); await writeLocal(); });
      recompute();
    },

    undo: async () => {
      const last = undoStack.pop();
      set({ undoName: undoStack[undoStack.length - 1]?.name ?? null });
      if (!last) return null;
      await last.run();
      recompute();
      return last.name;
    },

    refreshSources: async () => {
      await loadSaved();
      if (!detectedRegion) { try { detectedRegion = (await shell.locale()).region?.toUpperCase() || null; } catch { /* navigator's stands in */ } }
      const country = resolveCountry();
      let windowsError: string | null = null;
      const win = await native.windowsCalendars().catch((e) => { windowsError = String((e as Error)?.message ?? e); return [] as CalSource[]; });
      const sources = [...localSources(), ...win, ...icsSources(), holidaySource(country)];
      const before = holidayCountryCode(get().country);
      set({ sources, saved: structuredClone(saved), country, windowsError });
      const code = holidayCountryCode(country);
      if (code !== before) {
        // another country's holidays: drop the old ones and fetch again
        for (const [k, e] of remote) if (e.calendarId === HOLIDAY_SOURCE_ID) remote.delete(k);
        const span = loadedSpan();
        if (span && code) for (let y = span[0].getFullYear(); y <= new Date(span[1].getTime() - 1).getFullYear(); y++) for (const e of await fetchHolidays(code, y)) remote.set(key(e), e);
      }
      recompute();
    },

    setShown: (id, shown) => {
      const p = usePrefs.getState();
      const hidden = new Set(p.hiddenCalendars);
      if (shown) hidden.delete(id); else hidden.add(id);
      p.set({ hiddenCalendars: [...hidden].sort() });
    },

    subscribe: async (url, name, color = "#ff9500") => {
      let link = url.trim();
      if (!link) return { ok: false, error: "Paste the calendar's link first." };
      if (/^webcals?:\/\//i.test(link)) link = "https://" + link.replace(/^webcals?:\/\//i, "");
      if (!/^https?:\/\//i.test(link)) return { ok: false, error: "That isn't a calendar link. It starts with https:// or webcal://." };
      await loadSaved();
      if (saved.ics.some((c) => c.url === link)) return { ok: false, error: "You already subscribe to that calendar." };
      const id = "ics:" + newId();
      const now = new Date();
      try { await native.icsEvents({ id, url: link, color }, addDays(now, -1).toISOString(), addDays(now, 1).toISOString()); }
      catch (e) { return { ok: false, error: `Couldn't read that calendar: ${String((e as Error)?.message ?? e)}` }; }
      let title = name?.trim();
      if (!title) {
        try { const h = new URL(link).host; title = h.includes("google") ? "Google Calendar" : h.includes("outlook") || h.includes("office") || h.includes("live") ? "Outlook Calendar" : h.replace(/^www\./, ""); }
        catch { title = "Subscribed"; }
      }
      saved.ics.push({ id, name: title, color, url: link });
      await writeSaved();
      await get().refresh();
      return { ok: true };
    },
    addLocalCalendar: async (name, color) => {
      await loadSaved();
      const id = "local:" + newId();
      saved.local.push({ id, name: name.trim() || "Calendar", color });
      await writeSaved();
      await get().refreshSources();
      return id;
    },
    editCalendar: async (id, patch) => {
      await loadSaved();
      for (const c of [...saved.ics, ...saved.local]) if (c.id === id) { if (patch.name?.trim()) c.name = patch.name.trim(); if (patch.color) c.color = patch.color; }
      if (patch.color) for (const [k, e] of remote) if (e.calendarId === id) remote.set(k, { ...e, color: patch.color });
      await writeSaved();
      await get().refreshSources();
    },
    removeCalendar: async (id) => {
      await loadSaved();
      const wasLocal = saved.local.some((c) => c.id === id);
      saved.ics = saved.ics.filter((c) => c.id !== id);
      saved.local = saved.local.filter((c) => c.id !== id);
      if (wasLocal) { local = local.filter((e) => e.calendarId !== id); await writeLocal(); }
      for (const [k, e] of remote) if (e.calendarId === id) remote.delete(k);
      if (usePrefs.getState().defaultCalendar === id) usePrefs.getState().set({ defaultCalendar: null });
      await writeSaved();
      await get().refreshSources();
    },
    reloadFiles: async () => {
      await loadLocal(true);
      await get().refreshSources();
    },
  };
});

// Every window (main, tray panel, join bar) has its own store: when another one writes events.json or calendars.json,
// read them again. Our own writes are skipped for a moment so a save doesn't reload what was just written.
if (typeof window !== "undefined") {
  let timer: ReturnType<typeof setTimeout> | undefined;
  void appData.onChanged((name) => {
    if (name !== "events.json" && name !== "calendars.json") return;
    if (Date.now() - lastWrite < 1500) return;
    clearTimeout(timer);
    timer = setTimeout(() => { void useEvents.getState().reloadFiles(); }, 150);
  });
}

function taskFrom(draft: Draft, alertMinutes: number): TaskItem {
  const t = makeTask(draft.title, draft.start ?? null);
  if (draft.start) {
    t.hasTime = !draft.allDay;
    if (!draft.allDay) t.remind = new Date(draft.start.getTime() - alertMinutes * 60_000).toISOString();
  }
  if (draft.repeats) t.repeats = REPEAT_TO_TASK[draft.repeats] ?? "never";
  if (draft.priority) t.priority = (draft.priority <= 4 ? 3 : draft.priority === 5 ? 2 : 1) as Priority;
  if (draft.url) t.notes = draft.url;
  return t;
}

// ---------------------------------------------------------------- hooks for views

/**
 * Events overlapping [from, to), loaded on demand and filtered like `between`. Re-renders when events, sources or the
 * relevant settings change. Prefer this over calling `between` inside a selector (which returns a new array each time).
 */
export function useEventsBetween(from: Date, to: Date): CalEvent[] {
  const events = useEvents((s) => s.events);
  const sources = useEvents((s) => s.sources);
  const country = useEvents((s) => s.country);
  const hidden = usePrefs((s) => s.hiddenCalendars);
  const declined = usePrefs((s) => s.showDeclined);
  const a = from.getTime(), b = to.getTime();
  useEffect(() => { void useEvents.getState().ensureRange(new Date(a), new Date(b)); }, [a, b]);
  return useMemo(() => useEvents.getState().between(new Date(a), new Date(b)), [events, sources, country, hidden, declined, a, b]);
}

/** The next timed event that has not ended, within `hours` (Up Next, the tray, the Join bar). */
export function useNextEvent(now: Date, hours = 36): CalEvent | null {
  const day = startOfDay(now).getTime();
  const list = useEventsBetween(addDays(new Date(day), -1), addDays(new Date(day), 3));
  const t = now.getTime();
  return useMemo(() => list.filter((e) => !e.allDay && new Date(e.end).getTime() > t && new Date(e.start).getTime() < t + hours * 3600_000)
    .sort((a, b) => a.start.localeCompare(b.start))[0] ?? null, [list, t, hours]);
}

/** "Today, 3:00 PM – 4:00 PM" for an event. */
export function eventWhen(e: CalEvent): string {
  const s = new Date(e.start);
  return e.allDay ? `${dayTitle(startOfDay(s))}, all day` : `${dayTitle(startOfDay(s))}, ${formatTime(s)} – ${formatTime(new Date(e.end))}`;
}
