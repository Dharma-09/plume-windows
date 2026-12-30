// Plain rules that answer the common questions about your days, offline (Brain.answerByRules in Ask.swift), and the free
// time finder (Store.freeSlots). Pure: the calendar comes in through `RulesCalendar`, so tests use a fake.

import {
  addDays, dayTitle, firstWeekday, formatTime, formatWeekdayMonthDay, isWeekend, minutesText, parseQuickAdd, setTime, soon, startOfDay,
  whenText, type CalEvent, type Draft,
} from "@/core";

/** One answer from Ask Plume: words, and maybe events to look at, free time to book, or something to add. */
export interface Answer {
  text: string;
  items: CalEvent[];
  slots: [Date, Date][];
  draft?: Draft;
  added?: boolean;
  byModel?: boolean;
}

export const answer = (text: string, more: Partial<Answer> = {}): Answer => ({ text, items: [], slots: [], ...more });

/** What the rules need from the calendar. */
export interface RulesCalendar {
  /** Events overlapping [from, to), sorted by start. */
  items(from: Date, to: Date): CalEvent[];
  freeSlots(day: Date, minutes: number): [Date, Date][];
  search(term: string): CalEvent[];
  conflicts(start: Date, end: Date): CalEvent[];
}

export interface RulesOptions { now?: Date; defaultMinutes?: number }

const start = (e: CalEvent) => new Date(e.start);
const end = (e: CalEvent) => new Date(e.end);
const hours = (h: number) => (Math.round(h * 10) / 10).toFixed(1);

export function answerByRules(raw: string, cal: RulesCalendar, o: RulesOptions = {}): Answer {
  const now = o.now ?? new Date();
  const defaultMinutes = o.defaultMinutes ?? 60;
  const q = raw.toLowerCase().replace(/^[\s?]+|[\s?]+$/g, "");

  // "add …", "schedule …", "book …": read it as a new event
  for (const verb of ["add ", "schedule ", "book ", "create ", "new event ", "remind me "]) {
    if (!q.startsWith(verb)) continue;
    const rest = verb === "remind me " ? raw : raw.trim().slice(verb.length);
    const draft = parseQuickAdd(rest, now, defaultMinutes);
    let text = `Add “${draft.title}” ${whenText(draft, now).toLowerCase()}?`;
    if (draft.start && draft.end && !draft.allDay && !draft.isReminder) {
      const clash = cal.conflicts(draft.start, draft.end);
      if (clash.length > 0) text += ` It overlaps ${clash.slice(0, 2).map((e) => e.title).join(" and ")}.`;
    }
    return answer(text, { draft });
  }

  const named = dayIn(q, now);
  const day = named ?? startOfDay(now);
  const dayName = dayTitle(day, now).toLowerCase();

  // free time
  if (["free", "available", "open slot", "gap", "find time"].some((w) => q.includes(w))) {
    const minutes = minutesIn(q) ?? 30;
    let slots = cal.freeSlots(day, minutes);
    let on = day;
    if (slots.length === 0 && named === null) {
      // look ahead for the next day with room
      for (let n = 1; n <= 7; n++) {
        const next = addDays(day, n);
        if (isWeekend(next)) continue;
        slots = cal.freeSlots(next, minutes);
        if (slots.length > 0) { on = next; break; }
      }
    }
    if (slots.length === 0) return answer(`No free ${minutesText(minutes)} in working hours ${dayName}.`);
    const total = slots.reduce((a, [s, e]) => a + (e.getTime() - s.getTime()), 0) / 3_600_000;
    return answer(`${dayTitle(on, now)} you have ${slots.length} free ${slots.length === 1 ? "stretch" : "stretches"}, ${hours(total)} h in all. Click one to book it.`, { slots });
  }

  // next meeting / call
  if (q.includes("next") || q.includes("join") || q.includes("call")) {
    const upcoming = cal.items(now, addDays(now, 7)).filter((e) => !e.allDay && end(e) > now);
    const wantsCall = q.includes("call") || q.includes("join") || q.includes("meeting");
    const next = (wantsCall ? upcoming.find((e) => !!e.callLink) : undefined) ?? upcoming[0];
    if (next) {
      const when = soon(start(next), now) ?? `${dayTitle(startOfDay(start(next)), now)} at ${formatTime(start(next))}`;
      return answer(`Next: ${next.title}, ${when}${next.callLink ? ". It has a call link." : "."}`, { items: [next] });
    }
    return answer("Nothing coming up this week.");
  }

  // how busy
  if (q.includes("busy") || q.includes("how many") || q.includes("week")) {
    const week = q.includes("week");
    const from = week ? weekStart(day) : day;
    const items = cal.items(from, addDays(from, week ? 7 : 1)).filter((e) => !e.allDay);
    const total = items.reduce((a, e) => a + (end(e).getTime() - start(e).getTime()), 0) / 3_600_000;
    const calls = items.filter((e) => !!e.callLink).length;
    const span = week ? "That week" : dayTitle(day, now);
    return answer(`${span} has ${items.length} events, ${hours(total)} h in all, ${calls} with a call link.`, { items: items.slice(0, 8) });
  }

  // events with a word in them: "when is dentist", "find lunch with sam"
  for (const lead of ["when is ", "when's ", "find ", "search ", "where is "]) {
    if (!q.startsWith(lead)) continue;
    const term = q.slice(lead.length).split("my ").join("");
    const found = cal.search(term);
    const first = found[0];
    if (first) {
      return answer(`${first.title}: ${formatWeekdayMonthDay(start(first))} at ${first.allDay ? "all day" : formatTime(start(first))}.`, { items: found.slice(0, 6) });
    }
    return answer(`No event matches “${term}”.`);
  }

  // what's on a day
  const items = cal.items(day, addDays(day, 1));
  if (items.length === 0) return answer(`Nothing on ${dayName}. Enjoy it.`);
  const first = items.find((e) => !e.allDay);
  let text = `${dayTitle(day, now)}: ${items.length} ${items.length === 1 ? "event" : "events"}.`;
  if (first) text += ` First is ${first.title} at ${formatTime(start(first))}.`;
  return answer(text, { items });
}

/** A day the question names, through Plume's own date reading; null when it names none. */
export function dayIn(q: string, now: Date = new Date()): Date | null {
  if (q.includes("today") || q.includes("tonight")) return startOfDay(now);
  const draft = parseQuickAdd("x " + q, now, 60);
  if (!draft.start) return null;
  // Quick Add gives "now, next hour" when no day was named
  const words = ["tomorrow", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "mon", "tue", "wed", "thu", "fri", "sat", "sun",
    "next", "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec", "/", "in "];
  if (!words.some((w) => q.includes(w))) return null;
  return startOfDay(draft.start);
}

/** "for an hour", "30 min", "2h" → minutes. */
export function minutesIn(q: string): number | null {
  let m = /(\d+)\s*(h|hour|hours|hr)\b/.exec(q);
  if (m) return Number(m[1]) * 60;
  m = /(\d+)\s*(m|min|mins|minutes)\b/.exec(q);
  if (m) return Number(m[1]);
  if (q.includes("an hour") || q.includes("1 hour")) return 60;
  return null;
}

export function weekStart(day: Date): Date {
  const first = firstWeekday();
  const weekday = day.getDay() + 1;
  return addDays(day, -((weekday - first + 7) % 7));
}

/** The next quarter hour (seconds dropped). */
export function roundUp(date: Date): Date {
  const r = new Date(date.getTime());
  r.setSeconds(0, 0);
  const add = (15 - (r.getMinutes() % 15)) % 15;
  r.setMinutes(r.getMinutes() + add);
  return r;
}

/** Free stretches of at least `minutes` on `day` between the working hours, never before now (Store.freeSlots). */
export function computeFreeSlots(events: CalEvent[], day: Date, minutes = 30, startHour = 9, endHour = 17, now: Date = new Date()): [Date, Date][] {
  let cursor = setTime(day, startHour, 0, 0);
  const close = setTime(day, endHour, 0, 0);
  const r = roundUp(now);
  if (r > cursor) cursor = r;
  const dayStart = startOfDay(day), dayEnd = addDays(dayStart, 1);
  const busy = events
    .filter((e) => !e.allDay && !e.declined && start(e) < dayEnd && end(e) > dayStart)
    .sort((a, b) => start(a).getTime() - start(b).getTime());
  const need = minutes * 60_000;
  const slots: [Date, Date][] = [];
  for (const e of busy) {
    if (start(e) > cursor && start(e).getTime() - cursor.getTime() >= need) {
      slots.push([cursor, start(e) < close ? start(e) : close]);
    }
    if (end(e) > cursor) cursor = end(e);
    if (cursor >= close) break;
  }
  if (close.getTime() - cursor.getTime() >= need) slots.push([cursor, close]);
  return slots;
}
