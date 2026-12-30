// Quick Add: reads a line such as "Lunch with Sam at Noma Fri 1pm for 90 min /work every week" into a Draft
// (Sources/PlumeCore/QuickAdd.swift). Pure rules, no network, no model.

import {
  addDays, addMonths, addYears, isMonthFirstLocale, isSameDay, makeDate, nextWeekday, setTime, startOfDay, addSeconds,
} from "./dates";
import {
  capitalizeFirst, firstMatch, matchRange, nsReplace, trimAll, trimChars, trimSpaces, type Match, type NSRange,
} from "./text";

/** How an event repeats. */
export type Repeat = "daily" | "weekdays" | "weekly" | "monthly" | "yearly";

/** What a line of typing means: an event or a reminder, with its time, place and calendar. */
export interface Draft {
  title: string;
  /** Whether the text said when (a day or a time). Without one, `start` is only a guess: the next whole hour. */
  whenSaid: boolean;
  start?: Date;
  end?: Date;
  allDay: boolean;
  location?: string;
  /** The start of a calendar or list name, from "/work". */
  calendarHint?: string;
  isReminder: boolean;
  repeats?: Repeat;
  /** Minutes before the start to alert, from "alert 10m" or "remind 1h before". */
  alertMinutes?: number;
  /** A web address found in the text (http or https). */
  url?: string;
  /** The event's notes (agenda, call link); not parsed from typed text. */
  notes?: string;
  /** 1 high, 5 medium, 9 low (EventKit's scale), from trailing "!!!", "!!" or "!". */
  priority?: number;
  /** The last day a repeat runs, from "until 2/5". */
  repeatsUntil?: Date;
}

/** A Draft with the Swift initializer's defaults. */
export function makeDraft(title: string, init: Partial<Draft> = {}): Draft {
  return { title, whenSaid: false, allDay: false, isReminder: false, ...init };
}

/** Reads a line into a Draft. `now` is "now"; meetings and events default to `defaultMinutes` long. */
export function parseQuickAdd(input: string, now: Date = new Date(), defaultMinutes = 60): Draft {
  let text = " " + trimAll(input) + " ";
  const draft = makeDraft("");

  // "quoted words" are the title, word for word, and are not read for dates or places
  let literal: string | undefined;
  const quoted = first(`["“]([^"”]+)["”]`, text);
  if (quoted) {
    literal = quoted.groups[1];
    text = replaceRange(quoted, text, " ");
  }

  // trailing "!", "!!", "!!!": priority (low, medium, high)
  const bang = first(String.raw`\s(!{1,3})\s*$`, text);
  if (bang) {
    const marks = bang.groups[1]?.length ?? 1;
    draft.priority = marks >= 3 ? 1 : marks === 2 ? 5 : 9;
    text = replaceRange(bang, text, " ");
  }

  // a reminder, not an event
  const lead = first(String.raw`^\s*(?:remind me to|remind me|reminder:?|todo:?|to-do:?|task:?|\[ ?\])\s+`, text);
  if (lead) {
    draft.isReminder = true;
    text = replaceRange(lead, text, " ");
  }

  // "/work": the calendar or list
  const hint = first(String.raw`(?<=\s)/([^\s/]+)(?=\s)`, text);
  if (hint) {
    draft.calendarHint = hint.groups[1];
    text = replaceRange(hint, text, " ");
  }

  // a link
  const link = findLink(text);
  if (link) {
    draft.url = link.url;
    text = replaceRange(link.match, text, " ");
  }

  const reader = new DateReader(now);

  // "until 2/5", "until March 3": when a repeat stops
  const until = first(String.raw`\buntil\s+([a-z0-9/ ]+?)(?=\s+(?:at|from|for|/)\b|\s*$)`, text);
  if (until) {
    const found = reader.day(" " + (until.groups[1] ?? "") + " ");
    if (found) {
      draft.repeatsUntil = found.date;
      text = replaceRange(until, text, " ");
    }
  }

  // how it repeats
  const repeats: [string, Repeat][] = [
    [String.raw`\b(?:every ?day|daily)\b`, "daily"], [String.raw`\bevery weekday\b|\bweekdays\b`, "weekdays"],
    [String.raw`\b(?:every ?week|weekly)\b`, "weekly"], [String.raw`\b(?:every ?month|monthly)\b`, "monthly"],
    [String.raw`\b(?:every ?year|yearly|annually)\b`, "yearly"],
  ];
  for (const [pattern, kind] of repeats) {
    const m = first(pattern, text);
    if (m) {
      draft.repeats = kind;
      text = replaceRange(m, text, " ");
      break;
    }
  }
  // "every monday": weekly, from that day
  if (!draft.repeats) {
    const m = first(String.raw`\bevery (?=(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\b)`, text);
    if (m) {
      draft.repeats = "weekly";
      text = replaceRange(m, text, " ");
    }
  }

  // an alert: "alert 10m", "remind me 1h before", "with a 15 minute alert"
  const alert = first(String.raw`\b(?:alert|remind(?: me)?)\s+(\d+)\s*(m|min|mins|minutes?|h|hr|hrs|hours?|d|days?)\b(?:\s+before)?`, text);
  if (alert) {
    const m = minutes(alert.groups[1], alert.groups[2]);
    if (m !== null) draft.alertMinutes = m;
    text = replaceRange(alert, text, " ");
  }

  // "for 90 min", "for 2 hours", "for 1.5h"
  let duration: number | undefined; // seconds
  const length = first(String.raw`\bfor\s+(\d+(?:\.\d+)?)\s*(m|min|mins|minutes?|h|hr|hrs|hours?)\b`, text);
  if (length) {
    duration = (minutes(length.groups[1], length.groups[2]) ?? 0) * 60;
    text = replaceRange(length, text, " ");
  }

  // a time range: "1-3pm", "10:30 to 11:15am", "from 9 to 5"
  let rangeEnd: { hour: number; minute: number } | undefined;
  const range = first(
    String.raw`\b(?:from\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|to|until|till)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b`, text);
  if (range && (range.groups[3] !== undefined || range.groups[6] !== undefined
      || first(String.raw`\bfrom\b`, text.slice(range.index, range.end)) !== null)) {
    const endMeridiem = range.groups[6];
    const startMeridiem = range.groups[3] ?? endMeridiem;
    let startHour = hour24(Number(range.groups[1]), startMeridiem);
    let endHour = hour24(Number(range.groups[4]), endMeridiem);
    const startMinute = Number(range.groups[2] ?? "0") || 0;
    const endMinute = Number(range.groups[5] ?? "0") || 0;
    // "11-1pm": the start is the morning before
    if (startMeridiem === endMeridiem && startHour > endHour && startMeridiem !== undefined) startHour -= 12;
    if (startMeridiem === undefined && endMeridiem === undefined && endHour < startHour) endHour += 12;
    const startText = ` ${startHour}:${String(startMinute).padStart(2, "0")} `;
    rangeEnd = { hour: endHour, minute: endMinute };
    text = replaceRange(range, text, startText);
  }

  // the date and time
  let start: Date | undefined;
  let hasTime = false;
  const day = reader.day(text);
  if (day) text = nsReplace(text, day.range, " ");
  const time = reader.time(text);
  if (time) text = nsReplace(text, time.range, " ");
  if (time) {
    hasTime = true;
    const base = day?.date ?? startOfDay(now);
    if (time.after !== undefined) {
      start = addSeconds(now, time.after);
    } else {
      start = setTime(base, time.hour, time.minute, 0);
      // a time on its own that has passed today means the next one
      if (!day && start.getTime() < now.getTime()) start = addDays(start, 1);
    }
  } else if (day) {
    start = day.date;
  }

  // the place: "at Noma", "@ Blue Bottle"
  const place = first(String.raw`\s(?:@\s*|at\s+(?=[A-Z0-9"']))(.+?)\s*$`, text, "");
  if (place) {
    draft.location = trimChars(place.groups[1] ?? "", ` ,"'`);
    text = replaceRange(place, text, " ");
  }

  draft.title = literal ?? tidy(text);
  draft.whenSaid = start !== undefined;

  if (draft.isReminder) {
    if (start) draft.start = start;
    draft.allDay = start !== undefined && !hasTime;
    return draft;
  }
  if (start) {
    if (hasTime) {
      let end: Date | undefined;
      if (rangeEnd) {
        end = setTime(start, rangeEnd.hour % 24, rangeEnd.minute, 0);
        draft.end = end.getTime() > start.getTime() ? end : addDays(end, 1);
      } else {
        draft.end = addSeconds(start, duration ?? defaultMinutes * 60);
      }
    } else {
      start = startOfDay(start);
      draft.allDay = true;
      draft.end = addDays(start, 1);
    }
    draft.start = start;
  } else {
    // no time said: the next whole hour today
    const hour = setTime(now, now.getHours(), 0, 0);
    const next = addSeconds(hour, 3600);
    draft.start = next;
    draft.end = addSeconds(next, duration ?? defaultMinutes * 60);
  }
  return draft;
}

// ---- helpers

function hour24(hour: number, meridiem: string | undefined): number {
  switch (meridiem?.toLowerCase()) {
    case "pm": return (hour % 12) + 12;
    case "am": return hour % 12;
    default: return hour;
  }
}

function minutes(number: string | undefined, unit: string | undefined): number | null {
  if (number === undefined) return null;
  const value = Number(number);
  if (!Number.isFinite(value)) return null;
  switch (unit?.toLowerCase()[0]) {
    case "h": return Math.trunc(value * 60);
    case "d": return Math.trunc(value * 1440);
    default: return Math.trunc(value);
  }
}

function tidy(input: string): string {
  let out = trimSpaces(input.replace(/\s+/g, " "));
  // connector words left at either end: "Lunch with Sam on", "- Standup"
  const edges = /^(?:on|at|by|from|due|-|–|,)\s+|\s+(?:on|at|by|from|due|with|-|–|,)$|[,\-–]$/i;
  for (let m = edges.exec(out); m; m = edges.exec(out)) {
    out = trimSpaces(out.slice(0, m.index) + out.slice(m.index + m[0].length));
  }
  // spoken lead-ins: "I have a meeting…", "I've got a call…", "there's a…", "we have…"
  const leadIn = /^(?:(?:i|we)\s+(?:have|have got|'ve got|ve got|got|need to attend|am having|are having)|i've got|we've got|i've|there(?:'s| is)|got)\s+(?:(?:a|an|the|my|our)\s+)?/i;
  const m = leadIn.exec(out);
  if (m) out = out.slice(0, m.index) + out.slice(m.index + m[0].length);
  out = trimSpaces(out.replace(/\s+o'?\s?clock\b/i, ""));
  if (!out) return out;
  // "meeting with jam" -> "Meeting with Jam": the first word and the name after with/and capitalised
  const words = out.split(" ");
  words[0] = capitalizeFirst(words[0]);
  for (let i = 0; i < words.length - 1; i++) {
    if (["with", "and", "&"].includes(words[i].toLowerCase())) {
      const name = words[i + 1];
      if (/^\p{Ll}/u.test(name) && !["the", "a", "an", "my", "our", "team"].includes(name)) words[i + 1] = capitalizeFirst(name);
    }
  }
  return words.join(" ");
}

function first(pattern: string, text: string, flags = "i"): Match | null { return firstMatch(pattern, text, flags); }
function replaceRange(m: Match, text: string, rep: string): string { return nsReplace(text, matchRange(m), rep); }

/** The first http(s) address (or "www." one) in the text; stands in for NSDataDetector's link finder. */
export function findLink(text: string): { url: string; match: Match } | null {
  const m = firstMatch(String.raw`\b(?:https?://|www\.)[^\s<>"'\x60]+`, text);
  if (!m) return null;
  let raw = m.groups[0] as string;
  const trimmed = raw.replace(/[.,;:!?)\]}]+$/, "");
  raw = trimmed;
  const match: Match = { ...m, length: raw.length, end: m.index + raw.length, groups: [raw] };
  return { url: /^www\./i.test(raw) ? "http://" + raw : raw, match };
}

// ---- reading days and times

export interface DayHit { date: Date; range: NSRange }
export interface TimeHit {
  hour: number; minute: number;
  /** For "in 20 min": seconds from now instead of a clock time. */
  after?: number;
  range: NSRange;
}

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAY_PATTERN = String.raw`(sun|mon|tue|tues|wed|weds|thu|thur|thurs|fri|sat)(?:day|nesday|sday|urday|rsday)?`;
const MONTH_PATTERN = String.raw`(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?`;

function numberWord(word: string): number {
  switch (word.toLowerCase()) {
    case "a": case "an": case "one": return 1;
    case "two": return 2;
    case "three": return 3;
    default: { const n = Number(word); return Number.isInteger(n) ? n : 1; }
  }
}
const monthNumber = (name: string): number => Math.max(0, MONTHS.indexOf(name.toLowerCase().slice(0, 3))) + 1;

/**
 * Finds days ("tomorrow", "Fri", "next week", "Dec 24", "24/12", "in 3 days") and times ("1pm", "13:30", "noon",
 * "in 20 min") in text, relative to `now`. Ranges are UTF-16 offsets into the text given.
 */
export class DateReader {
  constructor(readonly now: Date) {}

  private get today(): Date { return startOfDay(this.now); }

  day(text: string): DayHit | null {
    const today = this.today;
    const lead = String.raw`(?:\b(?:on|due|by)\s+)?`;
    const g = (m: Match, i: number) => m.groups[i];
    const checks: [string, (m: Match) => Date | null][] = [
      [lead + String.raw`\b(today|tonight|tod)\b`, () => today],
      // (the Mac checks "tomorrow" first, so "day after tomorrow" read as tomorrow; here the longer phrase goes first)
      [lead + String.raw`\bday after tomorrow\b`, () => addDays(today, 2)],
      [lead + String.raw`\b(tomorrow|tmrw|tmr|tom)\b`, () => addDays(today, 1)],
      [String.raw`\bin\s+(\d+|a|an|one|two|three)\s+(day|days|week|weeks|month|months)\b`, (m) => {
        const n = numberWord(g(m, 1) ?? "1");
        const unit = (g(m, 2) as string).toLowerCase();
        return unit.startsWith("day") ? addDays(today, n) : unit.startsWith("week") ? addDays(today, 7 * n) : addMonths(today, n);
      }],
      [String.raw`\bnext\s+week\b`, () => nextWeekday(2, addDays(today, 1), false)],
      [String.raw`\bnext\s+month\b`, () => addMonths(makeDate(today.getFullYear(), today.getMonth() + 1, 1), 1)],
      [String.raw`\b(\d{4})-(\d{1,2})-(\d{1,2})\b`, (m) => makeDate(Number(g(m, 1)), Number(g(m, 2)), Number(g(m, 3)))],
      [lead + String.raw`\b` + MONTH_PATTERN + String.raw`\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b`, (m) =>
        this.monthDay(monthNumber(g(m, 1) as string), Number(g(m, 2)), g(m, 3) ? Number(g(m, 3)) : undefined)],
      [lead + String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?` + MONTH_PATTERN + String.raw`(?:,?\s+(\d{4}))?\b`, (m) =>
        this.monthDay(monthNumber(g(m, 2) as string), Number(g(m, 1)), g(m, 3) ? Number(g(m, 3)) : undefined)],
      [lead + String.raw`\b(\d{1,2})/(\d{1,2})(?:/(\d{2,4}))?\b`, (m) => {
        // month first where the region says so, else day first
        const a = Number(g(m, 1)), b = Number(g(m, 2));
        const monthFirst = isMonthFirstLocale();
        let year = g(m, 3) ? Number(g(m, 3)) : undefined;
        if (year !== undefined && year < 100) year = 2000 + year;
        return this.monthDay(monthFirst ? a : b, monthFirst ? b : a, year);
      }],
      [lead + String.raw`\b(next|this)?\s*` + WEEKDAY_PATTERN + String.raw`\b`, (m) => {
        const which = g(m, 1)?.toLowerCase();
        const index = WEEKDAYS.indexOf((g(m, 2) as string).toLowerCase().slice(0, 3)) + 1;
        const next = nextWeekday(index, today, false);
        // "next Friday" on a Tuesday is this Friday, as most people mean it; said on Friday, a week on
        if (which === "next" && isSameDay(next, today)) return addDays(next, 7);
        return next;
      }],
    ];
    for (const [pattern, make] of checks) {
      const m = firstMatch(pattern, text);
      if (m) {
        const date = make(m);
        if (date) return { date, range: matchRange(m) };
      }
    }
    return null;
  }

  time(text: string): TimeHit | null {
    const lead = String.raw`(?:\b(?:at|@)\s+)?`;
    let m = firstMatch(String.raw`\bin\s+(\d+|a|an|one|two|half an?)\s*(m|min|mins|minutes?|h|hr|hrs|hours?)\b`, text);
    if (m) {
      const raw = (m.groups[1] as string).toLowerCase();
      const unit = (m.groups[2] as string).toLowerCase();
      const value = raw.startsWith("half") ? 0.5 : numberWord(raw);
      return { hour: 0, minute: 0, after: unit.startsWith("h") ? value * 3600 : value * 60, range: matchRange(m) };
    }
    m = firstMatch(lead + String.raw`\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)\b`, text);
    if (m) {
      let hour = Number(m.groups[1]) % 12;
      if ((m.groups[3] as string).toLowerCase().startsWith("p")) hour += 12;
      return { hour, minute: Number(m.groups[2] ?? "0") || 0, range: matchRange(m) };
    }
    m = firstMatch(lead + String.raw`\b([01]?\d|2[0-3]):([0-5]\d)\b`, text);
    if (m) return { hour: Number(m.groups[1]), minute: Number(m.groups[2]), range: matchRange(m) };
    const named: [string, number][] = [["noon|midday", 12], ["midnight", 0], ["morning", 9], ["afternoon", 14], ["evening", 18], ["tonight", 20]];
    for (const [words, hour] of named) {
      const n = firstMatch(String.raw`(?:\b(?:at|in the|this)\s+)?\b(?:` + words + String.raw`)\b`, text);
      if (n) return { hour, minute: 0, range: matchRange(n) };
    }
    // "at 7": 1 to 6 is afternoon
    m = firstMatch(String.raw`\b(?:at|@)\s+(\d{1,2})\b(?!\s*(?:/|-|st|nd|rd|th|%))`, text);
    if (m) {
      let hour = Number(m.groups[1]);
      if (hour >= 1 && hour <= 6) hour += 12;
      if (hour >= 24) return null;
      return { hour, minute: 0, range: matchRange(m) };
    }
    return null;
  }

  /** A month and day, this year or, once it has passed, next year. */
  private monthDay(month: number, day: number, year?: number): Date | null {
    if (!(month >= 1 && month <= 12) || !(day >= 1 && day <= 31)) return null;
    const today = this.today;
    let date = makeDate(year ?? today.getFullYear(), month, day);
    if (year === undefined && date.getTime() < today.getTime()) date = addYears(date, 1);
    return date;
  }
}
