import { describe, expect, it } from "vitest";
import {
  addDays, addMonths, addYears, dayDiff, daysInMonth, endOfMonth, isSameDay, isWeekend, makeDate, newId, normalizeId, nowISO, parseDate, setTime, startOfDay,
  startOfMonth, startOfWeek, toISO, tryParseDate, weekOfYear, weekday, wholeDaysBetween, nextWeekday, firstWeekday, isUUID,
} from "../index";
import { parts } from "./helpers";

describe("ids", () => {
  it("newId is an UPPERCASE uuid", () => {
    const id = newId();
    expect(id).toMatch(/^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/);
    expect(newId()).not.toBe(id);
    expect(normalizeId("6f9619ff-8b86-d011-b42d-00c04fc964ff")).toBe("6F9619FF-8B86-D011-B42D-00C04FC964FF");
    expect(normalizeId("not-a-uuid")).toBe("not-a-uuid");
    expect(isUUID("x")).toBe(false);
  });
});

describe("dates", () => {
  it("ISO strings, with and without fractions", () => {
    expect(toISO(new Date(Date.UTC(2026, 11, 16, 14, 30)))).toBe("2026-12-16T14:30:00.000Z");
    expect(parseDate("2026-12-16T14:30:00Z").getTime()).toBe(Date.UTC(2026, 11, 16, 14, 30));
    expect(parseDate("2026-12-16T14:30:00.250Z").getTime()).toBe(Date.UTC(2026, 11, 16, 14, 30, 0, 250));
    expect(parseDate("2026-12-16T20:00:00+05:30").getTime()).toBe(Date.UTC(2026, 11, 16, 14, 30));
    expect(tryParseDate("banana")).toBeNull();
    expect(tryParseDate("2026-12-16")).toBeNull();
    expect(() => parseDate("nope")).toThrow();
    expect(tryParseDate(nowISO())).not.toBeNull();
  });

  it("days are local calendar days, months clamp", () => {
    const d = new Date(2026, 0, 31, 13, 15);
    expect(parts(addMonths(d, 1))).toBe("02-28 13:15");
    expect(parts(addMonths(d, 13))).toBe("02-28 13:15");
    expect(parts(addMonths(d, -2))).toBe("11-30 13:15");
    expect(parts(addYears(new Date(2028, 1, 29), 1))).toBe("02-28 00:00");
    expect(parts(addDays(d, 1))).toBe("02-01 13:15");
    expect(parts(addDays(d, -31))).toBe("12-31 13:15");
    expect(parts(startOfDay(d))).toBe("01-31 00:00");
    expect(parts(setTime(d, 9, 5))).toBe("01-31 09:05");
    expect(isSameDay(new Date(2026, 0, 31, 0, 0), new Date(2026, 0, 31, 23, 59))).toBe(true);
    expect(isSameDay(new Date(2026, 0, 31, 23, 59), new Date(2026, 1, 1, 0, 0))).toBe(false);
  });

  it("weekdays, weeks and months", () => {
    const wed = new Date(2026, 11, 16);
    expect(weekday(wed)).toBe(4);
    expect(isWeekend(new Date(2026, 11, 19))).toBe(true);
    expect(isWeekend(wed)).toBe(false);
    expect(parts(startOfWeek(wed, 1))).toBe("12-13 00:00"); // Sunday first
    expect(parts(startOfWeek(wed, 2))).toBe("12-14 00:00"); // Monday first
    expect(parts(startOfWeek(new Date(2026, 11, 14), 2))).toBe("12-14 00:00");
    expect(firstWeekday("en-US")).toBe(1);
    expect(firstWeekday("de-DE")).toBe(2);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(new Date(2026, 1, 10))).toBe(28);
    expect(parts(startOfMonth(wed))).toBe("12-01 00:00");
    expect(parts(endOfMonth(wed))).toBe("12-31 23:59");
    // ISO weeks (Monday first, 4 minimal days): 2026-01-01 is a Thursday in week 1; 2026-12-31 is in week 53
    expect(weekOfYear(new Date(2026, 0, 1), 2, 4)).toBe(1);
    expect(weekOfYear(new Date(2026, 11, 31), 2, 4)).toBe(53);
    expect(weekOfYear(new Date(2027, 0, 3), 2, 4)).toBe(53);
    expect(weekOfYear(new Date(2027, 0, 4), 2, 4)).toBe(1);
    // US weeks (Sunday first, week 1 holds Jan 1)
    expect(weekOfYear(new Date(2026, 0, 1), 1, 1)).toBe(1);
    expect(weekOfYear(new Date(2026, 0, 4), 1, 1)).toBe(2);
    expect(parts(nextWeekday(2, wed))).toBe("12-21 00:00");
    expect(parts(nextWeekday(4, wed))).toBe("12-16 00:00");
    expect(parts(nextWeekday(4, wed, true))).toBe("12-23 00:00");
  });

  it("day differences ignore DST", () => {
    expect(dayDiff(new Date(2026, 2, 7, 23), new Date(2026, 2, 10, 1))).toBe(3);
    expect(wholeDaysBetween(startOfDay(new Date(2026, 11, 16, 10)), new Date(2026, 11, 17, 15))).toBe(1);
    expect(wholeDaysBetween(startOfDay(new Date(2026, 11, 16, 10)), new Date(2026, 11, 15, 15))).toBe(0);
    expect(parts(makeDate(2026, 14, 35))).toBe("03-07 00:00"); // rolls over, like Calendar.date(from:)
  });
});
