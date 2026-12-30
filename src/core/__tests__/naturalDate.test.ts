import { beforeAll, describe, expect, it } from "vitest";
import { parseNaturalDate, setCoreLocale } from "../index";
import { parts } from "./helpers";

/** Wednesday 16 December 2026, 10:20. */
const now = new Date(2026, 11, 16, 10, 20);
const read = (s: string, opts = {}) => { const r = parseNaturalDate(s, now, opts); return r ? parts(r.date) + (r.hasTime ? "" : " (day)") : null; };

describe("parseNaturalDate", () => {
  beforeAll(() => setCoreLocale("en-US"));

  it("days", () => {
    expect(read("today")).toBe("12-16 00:00 (day)");
    expect(read("tomorrow")).toBe("12-17 00:00 (day)");
    expect(read("yesterday")).toBe("12-15 00:00 (day)");
    expect(read("day after tomorrow")).toBe("12-18 00:00 (day)");
    expect(read("friday")).toBe("12-18 00:00 (day)");
    expect(read("next friday")).toBe("12-18 00:00 (day)");
    expect(read("wednesday")).toBe("12-16 00:00 (day)");
    expect(read("next wednesday")).toBe("12-23 00:00 (day)");
    expect(read("next week")).toBe("12-21 00:00 (day)");
    expect(read("next month")).toBe("01-01 00:00 (day)");
    expect(read("in 3 days")).toBe("12-19 00:00 (day)");
    expect(read("in 2 weeks")).toBe("12-30 00:00 (day)");
    expect(read("Dec 16")).toBe("12-16 00:00 (day)");
    expect(read("Dec 15")).toBe("12-15 00:00 (day)"); // passed this year: next year
    expect(parseNaturalDate("Dec 15", now)?.date.getFullYear()).toBe(2027);
    expect(read("16th of January")).toBe("01-16 00:00 (day)");
    expect(read("2026-12-25")).toBe("12-25 00:00 (day)");
  });

  it("slash dates follow the locale", () => {
    expect(read("12/24")).toBe("12-24 00:00 (day)"); // US: month first
    setCoreLocale("en-GB");
    expect(read("24/12")).toBe("12-24 00:00 (day)");
    expect(read("16/12")).toBe("12-16 00:00 (day)");
    setCoreLocale("en-US");
  });

  it("times", () => {
    expect(read("3pm")).toBe("12-16 15:00");
    expect(read("at 3pm")).toBe("12-16 15:00");
    expect(read("3:30 pm")).toBe("12-16 15:30");
    expect(read("at 3")).toBe("12-16 15:00");
    expect(read("at 7")).toBe("12-16 07:00");
    expect(read("15:30")).toBe("12-16 15:30");
    expect(read("noon")).toBe("12-16 12:00");
    expect(read("midnight")).toBe("12-16 00:00");
    expect(read("tomorrow morning")).toBe("12-17 09:00");
    expect(read("friday afternoon")).toBe("12-18 14:00");
    expect(read("tonight")).toBe("12-16 20:00");
    expect(read("tomorrow at 3pm")).toBe("12-17 15:00");
    expect(read("friday 9:30am")).toBe("12-18 09:30");
    expect(read("dec 20 10:30")).toBe("12-20 10:30");
    expect(read("in 2 hours")).toBe("12-16 12:20");
    expect(read("in 20 min")).toBe("12-16 10:40");
    expect(read("in half an hour")).toBe("12-16 10:50");
  });

  it("options and ranges", () => {
    expect(read("tomorrow", { dayOnlyHour: 9 })).toBe("12-17 09:00 (day)");
    expect(read("8am")).toBe("12-16 08:00");
    expect(read("8am", { rollForward: true })).toBe("12-17 08:00");
    const r = parseNaturalDate("call mom tomorrow at 3pm please", now)!;
    expect("call mom tomorrow at 3pm please".slice(r.start, r.end)).toBe("tomorrow at 3pm");
    expect(r.hasDay && r.hasTime).toBe(true);
  });

  it("nothing to read", () => {
    expect(parseNaturalDate("", now)).toBeNull();
    expect(parseNaturalDate("banana split", now)).toBeNull();
    expect(parseNaturalDate("remind me later", now)).toBeNull();
  });
});
