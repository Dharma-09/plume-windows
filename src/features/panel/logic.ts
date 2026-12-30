// Pure helpers of the tray quick panel and the app services: the days ahead, the month's dots, the tray icon,
// the morning briefing, deep links. (Panel.swift, Store.swift agenda/dots, main.swift updateIcon, Extras.swift Briefing.)
import type { CalEvent, TaskItem } from "@/core/types";
import { addDays, isSameDay, startOfDay, tryParseDate } from "@/core/dates";
import { formatTime, formatWeekdayDayMonthShort } from "@/core/format";
import type { MenuBarStyle } from "@/store/prefs";

const t = (iso: string) => new Date(iso).getTime();
/** All-day first, then by start (Store.items order). */
export const byAllDayThenStart = (a: CalEvent, b: CalEvent) => (a.allDay === b.allDay ? t(a.start) - t(b.start) : a.allDay ? -1 : 1);

/** The picked day and the days after it that have something; the picked day is always there. */
export function agendaDays(events: CalEvent[], from: Date, daysAhead: number): { day: Date; items: CalEvent[] }[] {
  const out: { day: Date; items: CalEvent[] }[] = [];
  const first = startOfDay(from);
  const sorted = [...events].sort(byAllDayThenStart);
  for (let i = 0; i < Math.max(1, daysAhead); i++) {
    const day = addDays(first, i), next = addDays(first, i + 1);
    const items = sorted.filter((e) => (t(e.start) < next.getTime() && t(e.end) > day.getTime()) || (e.allDay && isSameDay(new Date(e.start), day)));
    if (items.length || i === 0) out.push({ day, items });
  }
  return out;
}

/** The 42 days of a month grid starting on `firstWeekday` (1 Sunday ... 7 Saturday). */
export function monthDays(month: Date, firstWeekday: number): Date[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const lead = (first.getDay() + 1 - firstWeekday + 7) % 7;
  const start = addDays(first, -lead);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

export const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/** Up to three colours a day for the month grid. */
export function monthDots(events: CalEvent[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const e of events) {
    let day = startOfDay(new Date(e.start));
    const last = startOfDay(new Date(t(e.end) - 1));
    let guard = 0;
    do {
      const k = dayKey(day), list = map.get(k) ?? [];
      if (list.length < 3 && !list.includes(e.color)) { list.push(e.color); map.set(k, list); }
      day = addDays(day, 1);
    } while (day <= last && ++guard < 60);
  }
  return map;
}

/** Open tasks due by the end of `day` or with no date, soonest first, twelve at most (the panel's "Reminders"). */
export function panelTasks(tasks: TaskItem[], day: Date, showing: (t: TaskItem) => boolean): TaskItem[] {
  const end = addDays(startOfDay(day), 1).getTime();
  const due = (x: TaskItem) => tryParseDate(x.due)?.getTime() ?? Infinity;
  return tasks.filter((x) => showing(x) && (due(x) < end || !x.due))
    .sort((a, b) => due(a) - due(b) || a.order - b.order).slice(0, 12);
}

/** Whether a task is late: past its time, or due before today. */
export function taskOverdue(task: TaskItem, now: Date = new Date()): boolean {
  const due = tryParseDate(task.due);
  if (!due) return false;
  return task.hasTime ? due < now : due < startOfDay(now);
}

/** The tray icon for a menu bar style (main.swift updateIcon): the date page, the plume, or text in the tooltip. */
export function trayState(style: MenuBarStyle, now: Date, next: CalEvent | null): { tooltip: string; day: number | null; title: string | null } {
  const day = now.getDate();
  switch (style) {
    case "dateIcon": return { tooltip: "Plume", day, title: null };
    case "icon": return { tooltip: "Plume", day: null, title: null };
    case "date": return { tooltip: "Plume", day: null, title: formatWeekdayDayMonthShort(now) };
    case "nextEvent": {
      if (next && t(next.start) - now.getTime() < 12 * 3_600_000) {
        const minutes = Math.trunc((t(next.start) - now.getTime()) / 60_000);
        const when = t(next.start) <= now.getTime() ? "now" : minutes < 60 ? `in ${Math.max(minutes, 1)}m` : formatTime(new Date(next.start));
        return { tooltip: "Plume", day, title: `${[...next.title].slice(0, 22).join("")} · ${when}` };
      }
      return { tooltip: "Plume", day, title: null };
    }
  }
}

/** The morning briefing: today's events, the first one, all-day ones, and the tasks due (Briefing.text). */
export function briefingText(todayEvents: CalEvent[], tasks: TaskItem[], now: Date = new Date()): [string, string] {
  const timed = todayEvents.filter((e) => !e.allDay && t(e.end) > now.getTime()).sort((a, b) => t(a.start) - t(b.start));
  const endOfToday = addDays(startOfDay(now), 1).getTime();
  const due = tasks.filter((x) => x.status !== "done" && (tryParseDate(x.due)?.getTime() ?? Infinity) < endOfToday);
  const lines: string[] = [];
  if (timed[0]) lines.push(`First: ${timed[0].title} at ${formatTime(new Date(timed[0].start))}`);
  const allDay = todayEvents.filter((e) => e.allDay).map((e) => e.title);
  if (allDay.length) lines.push(`All day: ${allDay.join(", ")}`);
  if (due.length) lines.push(`${due.length} task${due.length === 1 ? "" : "s"} due: ${due.slice(0, 3).map((x) => x.title).join(", ")}`);
  const title = timed.length === 0 ? "Good morning. No meetings today." : `Good morning. ${timed.length} event${timed.length === 1 ? "" : "s"} today.`;
  return [title, lines.length ? lines.join("\n") : "A clear day."];
}

/** Whether the briefing is due: within the hour after the set time (a PC asleep at 8:00 still gets it on waking), once a day. */
export function briefingDue(now: Date, briefingTime: number, sentOn: string | null): boolean {
  const minutes = now.getHours() * 60 + now.getMinutes();
  return minutes >= briefingTime && minutes < briefingTime + 60 && sentOn !== localDate(now);
}
/** "2026-12-23" in local time. */
export const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** plume://host/path?query → its parts. Null when it is not a plume link. */
export function parseDeepLink(link: string): { host: string; path: string; query: Record<string, string> } | null {
  let url: URL;
  try { url = new URL(link.trim()); } catch { return null; }
  if (url.protocol !== "plume:") return null;
  // plume://add?text=… parses with host "add" in browsers that know the scheme as special; otherwise pathname is "//add"
  let host = url.hostname, path = url.pathname;
  if (!host) { const m = /^\/\/([^/?#]*)(.*)$/.exec(url.pathname); if (m) { host = m[1]; path = m[2]; } }
  const query: Record<string, string> = {};
  url.searchParams.forEach((v, k) => { query[k] = v; });
  return { host: host.toLowerCase(), path, query };
}
