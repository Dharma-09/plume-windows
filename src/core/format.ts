// How Plume words dates and times: short, the way people say them (Sources/Plume/Format.swift, plus the date wording
// that Foundation's `formatted(...)` gave the Mac). Uses the core locale (dates.ts `setCoreLocale`).

import { getCoreLocale, isSameDay, isToday, isTomorrow, isYesterday, startOfDay, wholeDaysBetween, addSeconds } from "./dates";
import type { Draft, Repeat } from "./quickAdd";

const fmt = (opts: Intl.DateTimeFormatOptions, d: Date): string => new Intl.DateTimeFormat(getCoreLocale(), opts).format(d);

/** "3:30 PM" (locale: "15:30"). Swift `formatted(date: .omitted, time: .shortened)`. */
export const formatTime = (d: Date): string => fmt({ hour: "numeric", minute: "2-digit" }, d);
/** "Wednesday, December 16". Swift `.dateTime.weekday(.wide).month(.wide).day()`. */
export const formatWeekdayMonthDay = (d: Date): string => fmt({ weekday: "long", month: "long", day: "numeric" }, d);
/** "Fri, Dec 18". Swift `.dateTime.weekday(.abbreviated).day().month(.abbreviated)`. */
export const formatWeekdayDayMonthShort = (d: Date): string => fmt({ weekday: "short", day: "numeric", month: "short" }, d);
/** "Friday". */
export const formatWeekdayWide = (d: Date): string => fmt({ weekday: "long" }, d);
/** "December 18". Swift `.dateTime.day().month(.wide)`. */
export const formatDayMonthWide = (d: Date): string => fmt({ day: "numeric", month: "long" }, d);

/** "Today", "Tomorrow", "Yesterday", "Friday" (within the week), or "Mon, Jan 4". */
export function dayTitle(day: Date, now: Date = new Date()): string {
  if (isToday(day, now)) return "Today";
  if (isTomorrow(day, now)) return "Tomorrow";
  if (isYesterday(day, now)) return "Yesterday";
  const days = wholeDaysBetween(startOfDay(now), day);
  if (days > 0 && days < 7) return formatWeekdayWide(day);
  return formatWeekdayDayMonthShort(day);
}

/** The longer date under a day title ("Wednesday, December 16"), or "" for days far away. */
export function dayDetail(day: Date, now: Date = new Date()): string {
  const days = wholeDaysBetween(startOfDay(now), day);
  if ((days > 0 && days < 7) || isToday(day, now) || isTomorrow(day, now) || isYesterday(day, now)) {
    return days > 1 && days < 7 ? formatDayMonthWide(day) : formatWeekdayMonthDay(day);
  }
  return "";
}

/** "All day", "9:30 AM – 10:00 AM", "From 9:30 AM", "Until 11:00 AM". */
export function spanText(item: { allDay: boolean; start: Date; end: Date }, day: Date): string {
  if (item.allDay) return "All day";
  const startsToday = isSameDay(item.start, day);
  const endsToday = isSameDay(addSeconds(item.end, -1), day);
  if (startsToday && endsToday) return `${formatTime(item.start)} – ${formatTime(item.end)}`;
  if (startsToday) return `From ${formatTime(item.start)}`;
  if (endsToday) return `Until ${formatTime(item.end)}`;
  return "All day";
}

/** "in 12 min" for what starts within the hour, "now" in its first minute; null otherwise. */
export function soon(start: Date, now: Date = new Date()): string | null {
  const minutes = Math.trunc((start.getTime() - now.getTime()) / 1000 / 60);
  if (minutes < 0 || minutes >= 60) return null;
  return minutes === 0 ? "now" : `in ${minutes} min`;
}

function relativeDay(date: Date, now: Date): string {
  if (isToday(date, now)) return "Today";
  if (isTomorrow(date, now)) return "Tomorrow";
  return formatWeekdayDayMonthShort(date);
}

/** "Fri, Dec 18 · 1:00 PM – 2:00 PM (1 h)", for the Quick Add preview. */
export function whenText(draft: Pick<Draft, "start" | "end" | "allDay" | "isReminder">, now: Date = new Date()): string {
  if (!draft.start) return draft.isReminder ? "No due date" : "Now";
  const day = relativeDay(draft.start, now);
  if (draft.allDay) return `${day} · all day`;
  if (draft.isReminder || !draft.end) return `${day} · ${formatTime(draft.start)}`;
  const minutes = Math.trunc((draft.end.getTime() - draft.start.getTime()) / 1000 / 60);
  const length = minutes < 60 ? `${minutes} min` : minutes % 60 === 0 ? `${minutes / 60} h` : `${Math.trunc(minutes / 60)} h ${minutes % 60} min`;
  return `${day} · ${formatTime(draft.start)} – ${formatTime(draft.end)} (${length})`;
}

/** "Today", "Fri, Dec 18, 3:00 PM": a task's due date. */
export function dueText(date: Date, hasTime: boolean, now: Date = new Date()): string {
  return hasTime ? `${relativeDay(date, now)}, ${formatTime(date)}` : relativeDay(date, now);
}

/** "Every day", "Every weekday", "Every week", ... */
export function repeatText(repeats: Repeat): string {
  switch (repeats) {
    case "daily": return "Every day";
    case "weekdays": return "Every weekday";
    case "weekly": return "Every week";
    case "monthly": return "Every month";
    case "yearly": return "Every year";
  }
}

/** 90 -> "90 min", 120 -> "2 h", 2880 -> "2 d". */
export function minutesText(minutes: number): string {
  if (minutes % 1440 === 0) return `${minutes / 1440} d`;
  if (minutes % 60 === 0) return `${minutes / 60} h`;
  return `${minutes} min`;
}
