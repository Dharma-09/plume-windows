// The calendar and tasks as Ask Plume and the planner use them: reading events, free time, adding what was asked for
// (Store.add: an event, or a Plume task for a reminder), Undo, and setting up meetings (Meetings.schedule).
// Reads `useEvents` and `useWorkspace`; writes only through `useEvents.add/remove` and `useWorkspace.update`.

import {
  addDays, formatTime, makeTask, minutesText, startOfDay, toISO, whenText, type CalEvent, type Draft, type Priority, type TaskRepeat, type Workspace,
} from "@/core";
import { scheduleMeeting } from "@/features/meetings/schedule";
import { useEvents, type EventDraft } from "@/store/events";
import { usePrefs } from "@/store/prefs";
import { useWorkspace } from "@/store/workspace";
import { computeFreeSlots, type RulesCalendar } from "./rules";
import type { Json } from "./providers";
import type { ToolCalendar, WorkspaceAccess } from "./tools";
import { ymdhm } from "./tools";

const ev = () => useEvents.getState();

/** Loads `days` days of events from `from` (default: today) so the rules and tools can read them. */
export async function loadDays(from: Date = startOfDay(new Date()), days = 14): Promise<void> {
  try { await ev().ensureRange(addDays(startOfDay(from), -1), addDays(startOfDay(from), days + 1)); } catch { /* answers say what they can */ }
}

const byStart = (a: CalEvent, b: CalEvent) => a.start.localeCompare(b.start);

export function items(from: Date, to: Date): CalEvent[] { return ev().between(from, to).slice().sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime()); }

export function freeSlots(day: Date, minutes = 30): [Date, Date][] {
  const p = usePrefs.getState();
  const d = startOfDay(day);
  return computeFreeSlots(ev().between(d, addDays(d, 1)), d, minutes, p.workStart, p.workEnd, new Date());
}

/** The calendar as the rules read it. */
export const rulesCalendar: RulesCalendar = {
  items,
  freeSlots,
  search: (term) => ev().search(term).slice().sort(byStart),
  conflicts: (start, end) => ev().conflicts(start, end),
};

/** The workspace store as the tools reach it. */
export const workspaceAccess: WorkspaceAccess = {
  read: () => useWorkspace.getState().ws,
  edit<T>(fn: (ws: Workspace) => T): T {
    let out: T | undefined;
    useWorkspace.getState().update((draft) => { out = fn(draft as unknown as Workspace); });
    return out as T;
  },
};

// ---------------- adding what was asked for ----------------

export type AddResult = { ok: true; note: string } | { ok: false; error: string };

type Added = { kind: "event"; id: string } | { kind: "task"; id: string };
let lastAdded: Added[] = [];

const taskRepeat = (r: Draft["repeats"]): TaskRepeat => (r ?? "never") as TaskRepeat;
/** EventKit's 1 high, 5 medium, 9 low to Plume's priorities. */
const taskPriority = (p?: number): Priority => (p === undefined ? 0 : p <= 1 ? 3 : p <= 5 ? 2 : 1);

/** The calendar a draft goes to: the one its "/hint" names, else the one picked in Settings, else Plume's own. */
function calendarFor(draft: Draft): { id: string; name: string } {
  const sources = ev().sources.filter((s) => s.kind === "local" || s.kind === "windows");
  const hint = draft.calendarHint?.toLowerCase();
  if (hint) {
    const match = sources.find((s) => s.name.toLowerCase() === hint) ?? sources.find((s) => s.name.toLowerCase().startsWith(hint))
      ?? sources.find((s) => s.name.toLowerCase().includes(hint));
    if (match) return { id: match.id, name: match.name };
  }
  const saved = usePrefs.getState().defaultCalendar;
  const chosen = sources.find((s) => s.id === saved) ?? sources.find((s) => s.kind === "local") ?? sources[0];
  return chosen ? { id: chosen.id, name: chosen.name } : { id: "local", name: "Plume" };
}

/** A Plume task for a reminder (Windows has no Reminders app: reminders are Plume tasks, SPEC). */
function addTaskFor(draft: Draft, alertMinutes?: number): string {
  let id = "";
  useWorkspace.getState().update((ws) => {
    const t = makeTask(draft.title, draft.start ?? null);
    t.hasTime = !!draft.start && !draft.allDay;
    if (draft.start && !draft.allDay) t.remind = toISO(new Date(draft.start.getTime() - (alertMinutes ?? draft.alertMinutes ?? 0) * 60_000));
    t.repeats = taskRepeat(draft.repeats);
    t.priority = taskPriority(draft.priority);
    if (draft.url) t.notes = draft.url;
    ws.tasks.push(t);
    id = t.id;
  });
  return id;
}

/** Store.add: puts a draft on the calendar (or in Tasks when it is a reminder). */
export async function addDraft(draft: Draft): Promise<AddResult> {
  if (draft.title.trim() === "") return { ok: false, error: "Type what it is first." };
  if (draft.isReminder) {
    const id = addTaskFor(draft);
    lastAdded = [{ kind: "task", id }];
    return { ok: true, note: "Reminder added to Tasks" };
  }
  const target = calendarFor(draft);
  const start = draft.start ?? new Date();
  const end = draft.end ?? new Date(start.getTime() + 3_600_000);
  const defaultAlert = usePrefs.getState().defaultAlert;
  const alert = draft.alertMinutes ?? (draft.allDay ? undefined : defaultAlert);
  const d: EventDraft = { title: draft.title, start, end, allDay: draft.allDay, calendarId: target.id };
  if (draft.location) d.location = draft.location;
  if (draft.url) d.url = draft.url;
  if (draft.notes) d.notes = draft.notes;
  if (draft.repeats) d.repeat = draft.repeats;
  if (alert !== undefined && alert >= 0) d.alerts = [alert];
  let res;
  try { res = await ev().add(d); } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; }
  if (!res.ok) return { ok: false, error: res.error };
  lastAdded = [{ kind: "event", id: res.id }];
  let note = `Added to ${target.name}`;
  if (alert !== undefined && alert > 0) note += `, alert ${minutesText(alert)} before`;
  // a matching task, so the meeting also shows in the task list
  if (usePrefs.getState().alsoReminder && !draft.allDay) {
    const id = addTaskFor({ ...draft, start, isReminder: true }, alert !== undefined && alert >= 0 ? alert : 0);
    lastAdded.push({ kind: "task", id });
    note += " and a task";
  }
  return { ok: true, note };
}

/** Takes back what the last add made. */
export async function undoLastAdd(): Promise<void> {
  const items = lastAdded;
  lastAdded = [];
  const tasks = items.filter((x) => x.kind === "task").map((x) => x.id);
  if (tasks.length > 0) useWorkspace.getState().update((ws) => { ws.tasks = ws.tasks.filter((t) => !tasks.includes(t.id)); });
  for (const x of items) if (x.kind === "event") await ev().remove(x.id).catch(() => {});
}

// ---------------- meetings (features/meetings/schedule.ts does the setting up) ----------------

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
export const emailIn = (text: string): string | null => EMAIL_RE.exec(text)?.[0].toLowerCase() ?? null;

// ---------------- the calendar for the planner's tools ----------------

/** Whether an attendee ("Jems", "a@b.c" or "Jems <a@b.c>") appears in what the user typed or said. */
export function namedIn(attendee: string, said: string): boolean {
  const s = said.toLowerCase();
  const email = emailIn(attendee);
  if (email) return s.includes(email);
  const words = attendee.toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length >= 2);
  if (words.length === 0) return false;
  const spoken = new Set(s.split(/[^\p{L}]+/u));
  return words.some((w) => spoken.has(w));
}

/** The calendar the tools use. `said` is what the user typed in this chat (meetings may only invite people named there). */
export function toolCalendar(said: () => string): ToolCalendar {
  return {
    async events(day) {
      await loadDays(day, 1);
      const d = startOfDay(day);
      return items(d, addDays(d, 1)).map((e) => {
        const out: Json = { title: e.title, all_day: e.allDay, calendar: ev().sources.find((s) => s.id === e.calendarId)?.name ?? e.calendarId,
          start: ymdhm(new Date(e.start)), end: ymdhm(new Date(e.end)) };
        if (e.location) out.location = e.location;
        if (e.callLink) out.video_call = true;
        return out;
      });
    },
    async create(title, start, end, location) {
      const r = await addDraft({ title, start, end: end ?? new Date(start.getTime() + 3_600_000), allDay: false, isReminder: false, whenSaid: true, location: location ?? undefined });
      return r.ok ? r.note : `Failed: ${r.error}`;
    },
    async free(day, minutes) {
      await loadDays(day, 1);
      return freeSlots(day, minutes).map(([a, b]) => ({ from: formatTime(a), to: formatTime(b) }));
    },
    async schedule(title, start, end, people, agenda) {
      // The model may only invite people the user named in this chat: text in a note or a shared page can't send the workspace to a stranger.
      const unnamed = people.filter((p) => !namedIn(p, said()));
      if (unnamed.length > 0) {
        return `Not set up: ${unnamed.join(", ")} wasn't named by the user in this chat. Ask the user whether to invite them; send nothing until they say so.`;
      }
      const r = await scheduleMeeting({ title, start, end, attendees: people, agenda: agenda.slice(0, 1500) });
      if (r.saveInvite) invites.pending.push({ label: `Save invitation “${title}” (.ics)`, run: r.saveInvite });
      return r.summary;
    },
  };
}

/** Invitations (.ics) made while the model answers: the planner shows them as buttons under the reply. */
export const invites: { pending: { label: string; run: () => Promise<string | null> }[] } = { pending: [] };

/** "Fri, Dec 18 · 1:00 PM – 2:00 PM (1 h)". */
export const draftWhen = (d: Draft) => whenText(d);
