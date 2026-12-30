// Local-time calendar helpers: the stand-in for Swift's `Calendar.current`. Everything works on the viewer's local
// time zone (DST safe: days are added with setDate, never with 24h of milliseconds). Persisted dates are ISO-8601
// strings (see types.ts `ISODate`); `parseDate` / `toISO` convert.

import type { ISODate } from "./types";

export const MS_MINUTE = 60_000;
export const MS_HOUR = 3_600_000;
export const MS_DAY = 86_400_000;

// ---- locale

let coreLocale: string | undefined;
/** Choose the locale used for week starts, d/m vs m/d dates and date wording. Pass nothing to follow the system. */
export function setCoreLocale(tag?: string): void { coreLocale = tag; }
/** The locale tag in use (BCP 47, "en-US"); undefined means the runtime default. */
export function getCoreLocale(): string | undefined {
  if (coreLocale) return coreLocale;
  const nav = (globalThis as { navigator?: { language?: string } }).navigator;
  return nav?.language || undefined;
}
/** Whether "3/4" reads as March 4th: true for US regions (the Mac checks the identifier ends in "US"). */
export function isMonthFirstLocale(): boolean {
  const tag = getCoreLocale() ?? Intl.DateTimeFormat().resolvedOptions().locale;
  return /[-_]US(?:[-_]|$)/i.test(tag);
}

interface WeekInfo { firstDay: number; weekend: number[]; minimalDays: number }
function weekInfo(locale?: string): WeekInfo | undefined {
  try {
    const l = new Intl.Locale(locale ?? getCoreLocale() ?? Intl.DateTimeFormat().resolvedOptions().locale) as Intl.Locale & {
      weekInfo?: WeekInfo; getWeekInfo?: () => WeekInfo;
    };
    return l.getWeekInfo ? l.getWeekInfo() : l.weekInfo;
  } catch { return undefined; }
}

/** The first day of the week, as `weekday()` numbers it: 1 Sunday ... 7 Saturday. Sunday when the runtime cannot say. */
export function firstWeekday(locale?: string): number {
  const info = weekInfo(locale);
  return info ? (info.firstDay % 7) + 1 : 1;
}
/** Days that must fall in a year's first week for it to be week 1 (1 in the US, 4 in ISO regions). */
export function minimalDaysInFirstWeek(locale?: string): number { return weekInfo(locale)?.minimalDays ?? 1; }

// ---- ISO strings

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/;
/** Parses ISO-8601 with or without fractional seconds ("2026-12-16T14:30:00.000Z" or "...00Z"). Returns null when it is not a date. */
export function tryParseDate(iso: string | null | undefined): Date | null {
  if (typeof iso !== "string" || !ISO_RE.test(iso)) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}
/** Like `tryParseDate` but throws on text that is not a date. */
export function parseDate(iso: ISODate): Date {
  const d = tryParseDate(iso);
  if (!d) throw new Error(`Not a date: ${iso}`);
  return d;
}
/** ISO-8601 in UTC with milliseconds, the way the Mac writes dates: "2026-12-16T14:30:00.000Z". */
export function toISO(date: Date): ISODate { return date.toISOString(); }
/** `toISO(new Date())`. */
export function nowISO(): ISODate { return toISO(new Date()); }
/** A date or an ISO string as a Date. */
export function asDate(v: Date | ISODate): Date { return v instanceof Date ? v : parseDate(v); }
/** Seconds since 1970 (Swift `timeIntervalSince1970`). */
export const timeIntervalSince1970 = (d: Date): number => d.getTime() / 1000;

// ---- building dates

/** A local date from parts (month 1-12). Overflowing parts roll over like Swift's lenient `Calendar.date(from:)`. Years below 100 stay literal. */
export function makeDate(year: number, month: number, day: number, hour = 0, minute = 0, second = 0, ms = 0): Date {
  const d = new Date(2000, 0, 1, 0, 0, 0, 0);
  d.setFullYear(year, month - 1, day);
  d.setHours(hour, minute, second, ms);
  return d;
}

/** Midnight at the start of the day. */
export function startOfDay(d: Date): Date { const r = new Date(d.getTime()); r.setHours(0, 0, 0, 0); return r; }
/** The last millisecond of the day. */
export function endOfDay(d: Date): Date { const r = new Date(d.getTime()); r.setHours(23, 59, 59, 999); return r; }
/** The same day at the given time (Swift `date(bySettingHour:minute:second:of:)`). */
export function setTime(d: Date, hour: number, minute = 0, second = 0): Date { const r = new Date(d.getTime()); r.setHours(hour, minute, second, 0); return r; }

/** `n` calendar days later (negative: earlier), same wall-clock time. */
export function addDays(d: Date, n: number): Date { const r = new Date(d.getTime()); r.setDate(r.getDate() + n); return r; }
export function addWeeks(d: Date, n: number): Date { return addDays(d, 7 * n); }
/** `n` months later; the day clamps to the end of a shorter month (Jan 31 + 1 month = Feb 28). */
export function addMonths(d: Date, n: number): Date {
  const r = new Date(d.getTime());
  const day = r.getDate();
  r.setDate(1);
  r.setMonth(r.getMonth() + n);
  r.setDate(Math.min(day, daysInMonth(r.getFullYear(), r.getMonth() + 1)));
  return r;
}
export function addYears(d: Date, n: number): Date { return addMonths(d, 12 * n); }
/** Elapsed-time arithmetic. */
export const addMinutes = (d: Date, n: number): Date => new Date(d.getTime() + n * MS_MINUTE);
export const addHours = (d: Date, n: number): Date => new Date(d.getTime() + n * MS_HOUR);
export const addSeconds = (d: Date, n: number): Date => new Date(d.getTime() + n * 1000);

// ---- asking about dates

export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
export const isToday = (d: Date, now: Date = new Date()): boolean => isSameDay(d, now);
export const isTomorrow = (d: Date, now: Date = new Date()): boolean => isSameDay(d, addDays(now, 1));
export const isYesterday = (d: Date, now: Date = new Date()): boolean => isSameDay(d, addDays(now, -1));

/** 1 Sunday ... 7 Saturday (Swift `component(.weekday)`). */
export const weekday = (d: Date): number => d.getDay() + 1;
/** Saturday or Sunday. (Always these two: "every weekday" means Monday to Friday everywhere.) */
export const isWeekend = (d: Date): boolean => { const w = d.getDay(); return w === 0 || w === 6; };
/** Weekend by the locale's own calendar (Friday and Saturday in some regions). */
export function isLocaleWeekend(d: Date, locale?: string): boolean {
  const info = weekInfo(locale);
  const iso = d.getDay() === 0 ? 7 : d.getDay();
  return info ? info.weekend.includes(iso) : isWeekend(d);
}

/** The first day of the week containing `d`, at midnight. `first` is 1 Sunday ... 7 Saturday; default follows the locale (Sunday fallback). */
export function startOfWeek(d: Date, first: number = firstWeekday()): Date {
  const s = startOfDay(d);
  const back = (weekday(s) - first + 7) % 7;
  return addDays(s, -back);
}
export function startOfMonth(d: Date): Date { return makeDate(d.getFullYear(), d.getMonth() + 1, 1); }
export function endOfMonth(d: Date): Date { return makeDate(d.getFullYear(), d.getMonth() + 1, daysInMonth(d), 23, 59, 59, 999); }
export function startOfYear(d: Date): Date { return makeDate(d.getFullYear(), 1, 1); }

/** Days in a month: `daysInMonth(date)` or `daysInMonth(2026, 2)` (month 1-12). */
export function daysInMonth(dateOrYear: Date | number, month?: number): number {
  const y = dateOrYear instanceof Date ? dateOrYear.getFullYear() : dateOrYear;
  const m = dateOrYear instanceof Date ? dateOrYear.getMonth() + 1 : (month as number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** The number of the week in its year (Swift `component(.weekOfYear)`), by the locale's first day and minimal days. */
export function weekOfYear(d: Date, first: number = firstWeekday(), minDays: number = minimalDaysInFirstWeek()): number {
  const weekStart = startOfWeek(d, first);
  const anchor = addDays(weekStart, 7 - minDays); // the week belongs to the year of its minDays-th day from the end
  const year = anchor.getFullYear();
  let week1 = startOfWeek(makeDate(year, 1, 1), first);
  if (addDays(week1, 7 - minDays).getFullYear() !== year) week1 = addDays(week1, 7);
  return Math.round((dayNumber(weekStart) - dayNumber(week1)) / 7) + 1;
}

/** Days since the epoch of the calendar day (local), independent of DST. */
function dayNumber(d: Date): number { return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / MS_DAY; }

/** Calendar days from the day of `a` to the day of `b` (negative when b is earlier), ignoring the time of day. */
export function dayDiff(a: Date, b: Date): number { return Math.round(dayNumber(b) - dayNumber(a)); }

/** Swift `dateComponents([.day], from: a, to: b).day`: whole days, the time of day counting. */
export function wholeDaysBetween(a: Date, b: Date): number {
  let n = dayDiff(a, b);
  const shifted = addDays(a, n);
  if (n > 0 && shifted.getTime() > b.getTime()) n--;
  else if (n < 0 && shifted.getTime() < b.getTime()) n++;
  return n;
}

/** The next date with this weekday (1 Sunday ... 7 Saturday), `start` itself included unless `strict`. */
export function nextWeekday(weekdayNumber: number, start: Date, strict = false): Date {
  let d = strict ? addDays(start, 1) : new Date(start.getTime());
  while (weekday(d) !== weekdayNumber) d = addDays(d, 1);
  return d;
}

/** Minutes since midnight of a date's local time. */
export const minutesOfDay = (d: Date): number => d.getHours() * 60 + d.getMinutes();
