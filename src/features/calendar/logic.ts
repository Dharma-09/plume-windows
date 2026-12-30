// Pure calendar helpers (no React, no Tauri): the arithmetic of Store.swift, CalendarGrid.swift, CalendarSidebar.swift,
// Extras.swift and Holidays.swift. Tested in logic.test.ts.
import type { CalEvent, CalSource } from "@/core/types";
import { addDays, addMonths, addYears, firstWeekday, isWeekend, startOfDay, startOfWeek, weekOfYear } from "@/core/dates";
import { formatTime } from "@/core/format";

export type RepeatRule = "daily" | "weekdays" | "weekly" | "monthly" | "yearly";
export const REPEAT_RULES: RepeatRule[] = ["daily", "weekdays", "weekly", "monthly", "yearly"];

/** An event of the local Plume calendar as kept in events.json: a CalEvent plus how its repeats end and which were removed. */
export interface LocalEvent extends CalEvent {
  /** The last day a repeat may start on (ISO; inclusive through the end of that day). */
  until?: string | null;
  /** Starts (ISO) of single occurrences removed from a repeating event. */
  exdates?: string[];
}

const MIN = 60_000;

// ---------------------------------------------------------------- repeats

/** The n-th start of a repeating event, counted from its first; weekdays skip Saturday and Sunday. */
function nthStart(start: Date, rule: RepeatRule, n: number): Date {
  switch (rule) {
    case "daily": return addDays(start, n);
    case "weekly": return addDays(start, 7 * n);
    case "monthly": return addMonths(start, n);
    case "yearly": return addYears(start, n);
    case "weekdays": return addDays(start, n); // filtered by the caller
  }
}

/** An occurrence id: the event's id and the start in seconds (as the Mac's Item ids are). */
export const occurrenceId = (id: string, start: Date) => `${id}@${Math.floor(start.getTime() / 1000)}`;
/** The stored event's id from an occurrence id. */
export const baseId = (id: string) => { const at = id.lastIndexOf("@"); return at > 0 ? id.slice(0, at) : id; };

export const isRepeating = (e: { repeat?: string | null }) => !!e.repeat && (REPEAT_RULES as string[]).includes(e.repeat);

/**
 * The occurrences of a local event that overlap [from, to). A plain event gives itself (when it overlaps);
 * a repeating one gives each occurrence with its own id (`id@seconds`), skipping `exdates` and anything after `until`.
 */
export function expandRepeats(e: LocalEvent, from: Date, to: Date, limit = 3000): CalEvent[] {
  const start = new Date(e.start), end = new Date(e.end);
  const length = end.getTime() - start.getTime();
  const strip = (x: LocalEvent): CalEvent => { const { until: _u, exdates: _x, ...rest } = x; return rest; };
  if (!isRepeating(e)) return start < to && end > from ? [strip(e)] : [];
  const rule = e.repeat as RepeatRule;
  const until = e.until ? addDays(startOfDay(new Date(e.until)), 1) : null;
  const skip = new Set((e.exdates ?? []).map((s) => new Date(s).getTime()));
  const out: CalEvent[] = [];
  // jump close to `from` for the day-based rules, so an old daily event doesn't walk years
  let n = 0;
  if (rule === "daily" || rule === "weekly" || rule === "weekdays") {
    const step = rule === "weekly" ? 7 : 1;
    const days = Math.floor((from.getTime() - length - start.getTime()) / 86_400_000) - 2;
    if (days > 0) n = Math.floor(days / step);
  }
  for (let guard = 0; guard < limit; guard++, n++) {
    const s = nthStart(start, rule, n);
    if (s >= to) break;
    if (until && s >= until) break;
    if (rule === "weekdays" && isWeekend(s)) continue;
    if (skip.has(s.getTime())) continue;
    const en = new Date(s.getTime() + length);
    if (en <= from) continue;
    out.push({ ...strip(e), id: occurrenceId(e.id, s), start: s.toISOString(), end: en.toISOString() });
  }
  return out;
}

// ---------------------------------------------------------------- layout of a day column

export interface Placed<T> { item: T; column: number; columns: number }

/** Side by side where events overlap (DayColumn.layout): clusters of overlapping events share the width. */
export function layoutDay<T extends { start: string | Date; end: string | Date }>(items: T[]): Placed<T>[] {
  const t = (d: string | Date) => (d instanceof Date ? d.getTime() : new Date(d).getTime());
  const sorted = [...items].sort((a, b) => t(a.start) - t(b.start) || t(b.end) - t(a.end));
  const result: Placed<T>[] = [];
  let cluster: [T, number][] = [];
  let clusterEnd = -Infinity;
  let columnEnds: number[] = [];
  const flush = () => {
    const count = cluster.reduce((m, c) => Math.max(m, c[1]), 0) + 1;
    for (const [item, column] of cluster) result.push({ item, column, columns: count });
    cluster = [];
  };
  for (const item of sorted) {
    const s = t(item.start), e = t(item.end);
    if (s >= clusterEnd) { flush(); columnEnds = []; }
    let column = columnEnds.findIndex((x) => x <= s);
    if (column < 0) { column = columnEnds.length; columnEnds.push(e); } else columnEnds[column] = e;
    cluster.push([item, column]);
    clusterEnd = Math.max(clusterEnd, e);
  }
  flush();
  return result;
}

// ---------------------------------------------------------------- dragging

/** A vertical drag in pixels to whole quarter hours (an hour is `hourPx` tall). */
export const snapMinutes = (dy: number, hourPx: number) => Math.round(dy / (hourPx / 4)) * 15 || 0;
/** A sideways drag in pixels to whole days. */
export const snapDays = (dx: number, dayWidth: number) => (dayWidth > 0 ? Math.round(dx / dayWidth) || 0 : 0);
/** The pixel offset a snapped drag shows. */
export const snapPx = (d: number, unit: number) => (unit > 0 ? Math.round(d / unit) * unit : 0);

/** Where a moved event lands: shifted by whole days (keeping the wall-clock time) and by minutes. */
export function moved(start: Date, end: Date, days: number, minutes: number): [Date, Date] {
  return [new Date(addDays(start, days).getTime() + minutes * MIN), new Date(addDays(end, days).getTime() + minutes * MIN)];
}
/** A stretched event's end: at least 15 minutes after its start. */
export const stretched = (start: Date, end: Date, minutes: number) => new Date(Math.max(end.getTime() + minutes * MIN, start.getTime() + 15 * MIN));

/** Minutes after midnight for a y offset in a day column, rounded down to `step` minutes. */
export const minutesAt = (y: number, hourPx: number, step = 30) => Math.max(0, Math.min(24 * 60 - step, Math.floor((y / hourPx) * 60 / step) * step));

// ---------------------------------------------------------------- free time

/** Up to the next quarter hour, seconds dropped. */
export function roundUp(d: Date): Date {
  const r = new Date(d); r.setSeconds(0, 0);
  const add = (15 - (r.getMinutes() % 15)) % 15;
  return new Date(r.getTime() + add * MIN);
}

/** Free stretches of at least `minutes` on a day, within working hours, not before now; events marked free don't block (Store.freeSlots). */
export function freeSlots(events: { start: string; end: string; allDay: boolean; free?: boolean }[], day: Date, minutes = 30, startHour = 9, endHour = 18, now: Date = new Date()): [Date, Date][] {
  const open = new Date(startOfDay(day)); open.setHours(startHour, 0, 0, 0);
  const close = new Date(startOfDay(day)); close.setHours(endHour, 0, 0, 0);
  let cursor = new Date(Math.max(open.getTime(), roundUp(now).getTime()));
  const a = startOfDay(day), b = addDays(a, 1);
  const busy = events.filter((e) => !e.allDay && !e.free && new Date(e.start) < b && new Date(e.end) > a)
    .map((e) => ({ s: new Date(e.start), e: new Date(e.end) })).sort((x, y) => x.s.getTime() - y.s.getTime());
  const slots: [Date, Date][] = [];
  const need = minutes * MIN;
  for (const ev of busy) {
    if (ev.s > cursor && ev.s.getTime() - cursor.getTime() >= need) slots.push([cursor, new Date(Math.min(ev.s.getTime(), close.getTime()))]);
    if (ev.e > cursor) cursor = ev.e;
    if (cursor >= close) break;
  }
  if (close.getTime() - cursor.getTime() >= need) slots.push([cursor, close]);
  return slots.filter(([s, e]) => e.getTime() - s.getTime() >= need);
}

/** "I'm free (EST):\nMonday, 21 Dec: 9:00 AM–12:00 PM, ..." for the next working days (Availability.text). */
export function availabilityText(slotsOn: (day: Date) => [Date, Date][], now: Date = new Date(), days = 5, zone = shortZone()): string {
  const lines: string[] = [];
  let day = startOfDay(now);
  const stop = addDays(now, 21);
  while (lines.length < days) {
    if (!isWeekend(day)) {
      const slots = slotsOn(day);
      if (slots.length) {
        const name = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "short" }).format(day);
        lines.push(`${name}: ` + slots.map(([a, b]) => `${formatTime(a)}–${formatTime(b)}`).join(", "));
      }
    }
    day = addDays(day, 1);
    if (day > stop) break;
  }
  return lines.length ? `I'm free (${zone}):\n` + lines.join("\n") : "No free time in the next few weeks.";
}
function shortZone(): string {
  try { return new Intl.DateTimeFormat(undefined, { timeZoneName: "short" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value ?? Intl.DateTimeFormat().resolvedOptions().timeZone; }
  catch { return "local time"; }
}

// ---------------------------------------------------------------- calls

const CALL = /https?:\/\/[^\s<>"]*(?:zoom\.us\/(?:j|my|w)\/|meet\.google\.com\/|teams\.microsoft\.com\/l\/meetup-join|teams\.live\.com\/meet|webex\.com\/|facetime\.apple\.com\/join|whereby\.com\/|meet\.jit\.si\/|around\.co\/)[^\s<>"]*/i;
/** A video call link in the event's url, place or notes: Zoom, Meet, Teams, Webex, FaceTime and the like. */
export function meetingLink(e: { url?: string | null; location?: string | null; notes?: string | null }): string | undefined {
  for (const text of [e.url, e.location, e.notes]) {
    if (!text) continue;
    const m = text.match(CALL);
    if (m) return m[0].replace(/[.,);]+$/, "");
  }
  return undefined;
}
/** The service a call link belongs to, for the Join button. */
export function serviceName(url: string): string {
  let host = "";
  try { host = new URL(url).host.toLowerCase(); } catch { host = url.toLowerCase(); }
  if (host.includes("zoom")) return "Zoom";
  if (host.includes("meet.google")) return "Google Meet";
  if (host.includes("teams")) return "Teams";
  if (host.includes("webex")) return "Webex";
  if (host.includes("facetime")) return "FaceTime";
  if (host.includes("whereby")) return "Whereby";
  if (host.includes("jit.si")) return "Jitsi";
  if (host.includes("around")) return "Around";
  return "Call";
}

// ---------------------------------------------------------------- the window's days

export type Mode = "day" | "week" | "month" | "year" | "tasks" | "agenda";

/** 42 days from the start of the week holding the first of the month (MiniMonth.grid). */
export function monthGrid(month: Date, first: number = firstWeekday()): Date[] {
  const m = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = startOfWeek(m, first);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

/** The days a day or week view shows (WindowModel.days). */
export function visibleDays(anchor: Date, mode: Mode, hideWeekends: boolean, first: number = firstWeekday()): Date[] {
  if (mode === "day") return [startOfDay(anchor)];
  const start = startOfWeek(anchor, first);
  const week = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return hideWeekends && mode === "week" ? week.filter((d) => !isWeekend(d)) : week;
}

/** Moves the anchor a day, week, month or year (WindowModel.step). */
export function stepAnchor(anchor: Date, mode: Mode, by: number): Date {
  switch (mode) {
    case "day": return addDays(anchor, by);
    case "week": case "tasks": case "agenda": return addDays(anchor, 7 * by);
    case "month": return addMonths(anchor, by);
    case "year": return addYears(anchor, by);
  }
}

/** The big title and the lighter part beside it (WindowModel.title). */
export function windowTitle(anchor: Date, mode: Mode, weekNumbers: boolean): [string, string] {
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, o).format(anchor);
  switch (mode) {
    case "year": return [f({ year: "numeric" }), ""];
    case "tasks": return ["Tasks", ""];
    case "agenda": return ["Agenda", "Next 30 days"];
    case "day": return [f({ day: "numeric", month: "long" }), f({ year: "numeric" })];
    case "week": if (weekNumbers) return [f({ month: "long" }), `${f({ year: "numeric" })} · Week ${weekOfYear(anchor)}`]; break;
  }
  return [f({ month: "long" }), f({ year: "numeric" })];
}

/** The [from, to) a mode shows, for loading events. */
export function visibleRange(anchor: Date, mode: Mode, hideWeekends: boolean): [Date, Date] {
  switch (mode) {
    case "day": case "week": { const d = visibleDays(anchor, mode, hideWeekends); return [d[0]!, addDays(d[d.length - 1]!, 1)]; }
    case "month": { const g = monthGrid(anchor); return [g[0]!, addDays(g[41]!, 1)]; }
    case "year": return [new Date(anchor.getFullYear(), 0, 1), new Date(anchor.getFullYear() + 1, 0, 1)];
    case "agenda": case "tasks": { const s = startOfDay(new Date(Math.max(anchor.getTime(), startOfDay(new Date()).getTime()))); return [s, addDays(s, 30)]; }
  }
}

/** "in 12 min", "in 2 h 5 min", "ends in 20 min" (UpNext.countdown). */
export function countdown(item: { start: string; end: string }, now: Date = new Date()): string {
  const span = (ms: number) => { const m = Math.max(1, Math.ceil(ms / MIN)); return m < 60 ? `${m} min` : m % 60 === 0 ? `${m / 60} h` : `${Math.floor(m / 60)} h ${m % 60} min`; };
  const s = new Date(item.start), e = new Date(item.end);
  return s > now ? `in ${span(s.getTime() - now.getTime())}` : `ends in ${span(e.getTime() - now.getTime())}`;
}

/** Overlaps of [start, end) with timed events (Store.conflicts). */
export function overlapping<T extends { start: string; end: string; allDay: boolean; id: string }>(events: T[], start: Date, end: Date, ignoreId?: string): T[] {
  return events.filter((e) => !e.allDay && new Date(e.start) < end && new Date(e.end) > start && e.id !== ignoreId);
}

/** Sorts all-day first, then by start (Store.items order). */
export const byAllDayThenStart = (a: CalEvent, b: CalEvent) => (a.allDay === b.allDay ? a.start.localeCompare(b.start) : a.allDay ? -1 : 1);

/** Up to three colours a day, for the mini month dots (MiniMonth.busy). Keys are day starts in ms. */
export function dayColors(events: CalEvent[]): Map<number, string[]> {
  const map = new Map<number, string[]>();
  for (const e of events) {
    const k = startOfDay(new Date(e.start)).getTime();
    const list = map.get(k) ?? [];
    if (list.length < 3 && !list.includes(e.color)) list.push(e.color);
    map.set(k, list);
  }
  return map;
}
/** Events a day starts, for the year view's shading (YearView.counts). */
export function dayCounts(events: CalEvent[]): Map<number, number> {
  const map = new Map<number, number>();
  for (const e of events) { const k = startOfDay(new Date(e.start)).getTime(); map.set(k, (map.get(k) ?? 0) + 1); }
  return map;
}

// ---------------------------------------------------------------- holidays (Holidays.swift)

export const HOLIDAY_ALL = "*";
export const HOLIDAY_HERE = "here";

const DEMONYMS: Record<string, string[]> = {
  CA: ["canadian"], IN: ["indian"], US: ["us ", "u.s.", "american", "united states"], GB: ["uk ", "british", "united kingdom"],
  AU: ["australian"], NZ: ["new zealand"], DE: ["german"], FR: ["french"], ES: ["spanish"], IT: ["italian"],
  NL: ["dutch"], IE: ["irish"], JP: ["japanese"], CN: ["chinese"], BR: ["brazilian"], MX: ["mexican"],
  PK: ["pakistani"], BD: ["bangladeshi"], LK: ["sri lankan"], NP: ["nepali"], AE: ["uae", "emirati"],
  SG: ["singapore"], PH: ["philippine", "filipino"], ZA: ["south african"], SE: ["swedish"], CH: ["swiss"],
};
export function regionName(code: string, locale = "en"): string | undefined {
  try { const n = new Intl.DisplayNames([locale], { type: "region" }).of(code); return n && n !== code ? n : undefined; } catch { return undefined; }
}
/** "canada", "canadian" for CA. */
export function holidayNames(code: string): string[] {
  const names = [(regionName(code, "en") ?? code).toLowerCase()];
  const local = regionName(code, typeof navigator !== "undefined" ? navigator.language : "en");
  if (local) names.push(local.toLowerCase());
  return [...names, ...(DEMONYMS[code] ?? [])];
}
/** A holiday calendar, by its name or a Google holiday id. */
export const isHolidayCalendar = (s: { id: string; name: string; kind?: string }) =>
  s.kind === "holidays" || s.name.toLowerCase().includes("holiday") || s.id.includes("#holiday@group.v.calendar.google.com");
/** Shown: not a holiday calendar, or one for the chosen country (HolidayFilter.shows). Plume's own holidays always show. */
export function holidayShows(s: CalSource, country: string): boolean {
  if (s.kind === "holidays" || !isHolidayCalendar(s) || country === HOLIDAY_ALL) return true;
  const title = s.name.toLowerCase();
  return holidayNames(country).some((n) => title.includes(n));
}
/** Countries for the picker, by name. */
export function regions(): { code: string; name: string }[] {
  const out: { code: string; name: string }[] = [];
  const A = 65;
  for (let i = 0; i < 26; i++) for (let j = 0; j < 26; j++) {
    const code = String.fromCharCode(A + i, A + j);
    const name = regionName(code, typeof navigator !== "undefined" ? navigator.language : "en");
    if (name && !/^[A-Z]{2}$/.test(name) && !["EU", "EZ", "UN", "XA", "XB", "QO", "ZZ", "AC", "CP", "DG", "EA", "IC", "TA"].includes(code)) out.push({ code, name });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export interface NagerHoliday { date: string; localName: string; name: string; countryCode: string; global?: boolean; counties?: string[] | null; types?: string[] }
/** Nager.Date public holidays as all-day events of the holidays calendar. */
export function holidayEvents(list: NagerHoliday[], source: { id: string; color: string }): CalEvent[] {
  const seen = new Set<string>();
  const out: CalEvent[] = [];
  for (const h of list) {
    const key = h.date + "|" + h.name;
    if (seen.has(key)) continue;
    seen.add(key);
    const [y, m, d] = h.date.split("-").map(Number);
    if (!y || !m || !d) continue;
    const start = new Date(y, m - 1, d);
    const title = h.localName && h.localName !== h.name ? `${h.name} (${h.localName})` : h.name;
    const regional = h.global === false && h.counties?.length ? `Observed in ${h.counties.map((c) => c.split("-").pop()).join(", ")}` : undefined;
    out.push({ id: `holiday:${h.countryCode}:${h.date}:${h.name}`, calendarId: source.id, title, start: start.toISOString(), end: addDays(start, 1).toISOString(), allDay: true, color: source.color, notes: regional });
  }
  return out;
}

// ---------------------------------------------------------------- weather (Extras.swift)

export type WeatherIcon = "sun" | "cloudSun" | "cloud" | "fog" | "drizzle" | "rain" | "snow" | "storm";
/** An icon for a WMO weather code (Weather.symbol). */
export function weatherIcon(code: number): WeatherIcon {
  if (code === 0) return "sun";
  if (code === 1 || code === 2) return "cloudSun";
  if (code === 3) return "cloud";
  if (code === 45 || code === 48) return "fog";
  if (code >= 51 && code <= 57) return "drizzle";
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95 && code <= 99) return "storm";
  return "cloud";
}

/** "London 8:00 PM", in another zone (Zones.time). */
export function zoneTime(date: Date, zone: string): string {
  try {
    const t = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone: zone }).format(date);
    const day = new Intl.DateTimeFormat("en-US", { day: "numeric", timeZone: zone }).format(date);
    const city = (zone.split("/").pop() ?? zone).replace(/_/g, " ");
    return `${city} ${t}${Number(day) !== date.getDate() ? " (other day)" : ""}`;
  } catch { return zone; }
}
export const COMMON_ZONES = ["America/Los_Angeles", "America/Denver", "America/Chicago", "America/New_York", "America/Toronto", "America/Sao_Paulo",
  "Europe/London", "Europe/Paris", "Europe/Berlin", "Africa/Lagos", "Asia/Dubai", "Asia/Kolkata", "Asia/Singapore",
  "Asia/Shanghai", "Asia/Tokyo", "Australia/Sydney", "Pacific/Auckland", "UTC"];

/** "Noon", "9 AM" for an hour line (TimeGrid.hourName). */
export function hourName(h: number): string {
  if (h === 12) return "Noon";
  const d = new Date(2000, 0, 1, h);
  return new Intl.DateTimeFormat(undefined, { hour: "numeric" }).format(d);
}

/** yyyy-mm-dd of a local day. */
export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// ---------------------------------------------------------------- travel time (Extras.swift Travel)

/** Whether a place is an address worth looking up: not empty, not a call link. */
export const travelWorthy = (home: string, place: string) => !!home.trim() && !!place.trim() && !/^https?:/i.test(place.trim());

/** "25 min drive · leave by 2:35 PM": the drive, and when to set off to arrive on time with five minutes to spare (Travel.estimate). */
export function travelText(seconds: number, arriving: Date): string {
  const minutes = Math.max(1, Math.floor(seconds / 60));
  const mins = minutes % 1440 === 0 ? `${minutes / 1440} d` : minutes % 60 === 0 ? `${minutes / 60} h` : `${minutes} min`;
  return `${mins} drive · leave by ${formatTime(new Date(arriving.getTime() - seconds * 1000 - 5 * MIN))}`;
}

// ---------------------------------------------------------------- accounts (Integrations.kind)

export type AccountIcon = "google" | "outlook" | "icloud" | "yahoo" | "exchange" | "other";
/** What kind of account a calendar's account is, in words, from the name Windows gives it (Integrations.kind). */
export function accountKind(title: string): { name: string; icon: AccountIcon } {
  const t = title.toLowerCase();
  if (t.includes("gmail") || t.includes("google")) return { name: "Google", icon: "google" };
  if (t.includes("outlook") || t.includes("hotmail") || t.includes("office") || t.includes("microsoft") || t.includes("live.com")) return { name: "Outlook", icon: "outlook" };
  if (t.includes("icloud")) return { name: "iCloud", icon: "icloud" };
  if (t.includes("yahoo")) return { name: "Yahoo", icon: "yahoo" };
  if (t.includes("exchange")) return { name: "Exchange", icon: "exchange" };
  return { name: "Account", icon: "other" };
}

const GROUP_NAMES: Record<CalSource["kind"], string> = { local: "On this PC", windows: "Windows", google: "Google", outlook: "Outlook", ics: "Subscribed", holidays: "Holidays" };
/** The heading a calendar sits under in the sidebar: its account (Windows calendars), else its kind. */
export const sourceGroup = (s: CalSource): string => (s.kind === "windows" && s.account?.trim() ? s.account.trim() : GROUP_NAMES[s.kind] ?? "Other");
/** Sidebar order: this PC, the Windows accounts, subscriptions, holidays. */
export const GROUP_RANK: Record<CalSource["kind"], number> = { local: 0, windows: 1, google: 1, outlook: 1, ics: 2, holidays: 3 };
