// A small deterministic natural-language date reader. It stands in for Foundation's NSDataDetector (which the Mac
// used for page reminders) and is built on the same `DateReader` Quick Add uses, so both read dates the same way.
//
// Understands (case-insensitive, anywhere in the text):
//   days:  today, tonight, tomorrow ("tmrw", "tom"), yesterday, day after tomorrow, weekday names ("friday", "next friday",
//          "this fri"), "next week" (the Monday), "next month" (the 1st), "in 3 days / 2 weeks / a month", "Dec 16",
//          "December 16th 2027", "16 Dec", "16th of December", "12/16" or "16/12" (month first only in US locales),
//          "2026-12-16", with or without "on"/"by"/"due".
//   times: "3pm", "3:30 pm", "at 3", "at 7" (1-6 means the afternoon), "15:30", "noon", "midnight", "morning" (9:00),
//          "afternoon" (14:00), "evening" (18:00), "tonight" (20:00), "in 2 hours", "in 20 min", "in half an hour".
// Limits: English only; no ranges ("3-5pm"), no "this weekend", "end of month", "last friday", "the 3rd" alone, or holiday
// names; a month name needs a day number after (or before) it; "mon"/"sat"/"sun"/"tom" inside ordinary words are read as
// days when they stand alone. A weekday that is today means today. A date with no year is the next one that has not passed.

import { addDays, addSeconds, setTime, startOfDay } from "./dates";
import { DateReader } from "./quickAdd";
import { firstMatch } from "./text";

export interface NaturalDate {
  /** The date; at midnight (or `dayOnlyHour`) when only a day was said. */
  date: Date;
  hasDay: boolean;
  hasTime: boolean;
  /** Where the date words sit in the text (UTF-16 offsets): [start, end). */
  start: number;
  end: number;
}

export interface NaturalDateOptions {
  /** The hour to use when only a day was said (default: midnight, `hasTime` stays false). */
  dayOnlyHour?: number;
  /** When only a time was said and it has passed today, take tomorrow's. */
  rollForward?: boolean;
}

/** Reads the first date and/or time in `text`, relative to `now`; null when it holds neither. */
export function parseNaturalDate(text: string, now: Date = new Date(), options: NaturalDateOptions = {}): NaturalDate | null {
  const reader = new DateReader(now);
  const blank = (s: string, from: number, to: number): string => s.slice(0, from) + " ".repeat(to - from) + s.slice(to);

  let day = reader.day(text);
  let dayText = day ? text.slice(day.range.location, day.range.location + day.range.length) : "";
  if (!day) {
    const y = firstMatch(String.raw`(?:\b(?:on|due|by)\s+)?\byesterday\b`, text);
    if (y) { day = { date: addDays(startOfDay(now), -1), range: { location: y.index, length: y.length } }; dayText = "yesterday"; }
  }
  const rest = day ? blank(text, day.range.location, day.range.location + day.range.length) : text;
  const time = reader.time(rest);
  // "tonight" is a day (today) that the day reader takes whole; it also means 8 in the evening
  let tonight: { hour: number } | null = null;
  if (!time && /\btonight\b/i.test(dayText)) tonight = { hour: 20 };
  if (!day && !time) return null;

  const spans: [number, number][] = [];
  if (day) spans.push([day.range.location, day.range.location + day.range.length]);
  if (time) spans.push([time.range.location, time.range.location + time.range.length]);
  const start = Math.min(...spans.map((s) => s[0]));
  const end = Math.max(...spans.map((s) => s[1]));

  let date: Date;
  let hasTime = false;
  if (time && time.after !== undefined) {
    date = addSeconds(now, time.after);
    hasTime = true;
  } else {
    const base = day?.date ?? startOfDay(now);
    if (time) {
      date = setTime(base, time.hour, time.minute, 0);
      hasTime = true;
      if (!day && options.rollForward && date.getTime() < now.getTime()) date = addDays(date, 1);
    } else if (tonight) {
      date = setTime(base, tonight.hour, 0, 0);
      hasTime = true;
    } else if (options.dayOnlyHour !== undefined) {
      date = setTime(base, options.dayOnlyHour, 0, 0);
    } else {
      date = base;
    }
  }
  return { date, hasDay: day !== null, hasTime, start, end };
}
