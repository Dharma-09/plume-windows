import { describe, expect, it } from "vitest";
import {
  expandRepeats, layoutDay, freeSlots, snapMinutes, snapDays, moved, stretched, minutesAt, roundUp, baseId, occurrenceId,
  meetingLink, serviceName, monthGrid, visibleDays, stepAnchor, countdown, holidayEvents, holidayShows, weatherIcon, overlapping,
  type LocalEvent,
} from "./logic";

const at = (d: number, h = 0, m = 0, month = 11, y = 2026) => new Date(y, month, d, h, m);
const ev = (id: string, s: Date, e: Date, extra: Partial<LocalEvent> = {}): LocalEvent =>
  ({ id, calendarId: "local", title: id, start: s.toISOString(), end: e.toISOString(), allDay: false, color: "#007aff", ...extra });

describe("expandRepeats", () => {
  it("returns a plain event once when it overlaps", () => {
    const e = ev("A", at(10, 9), at(10, 10));
    expect(expandRepeats(e, at(1), at(31))).toHaveLength(1);
    expect(expandRepeats(e, at(11), at(31))).toHaveLength(0);
    expect(expandRepeats(e, at(1), at(31))[0]!.id).toBe("A");
  });
  it("expands weekly repeats with occurrence ids", () => {
    const e = ev("W", at(1, 9), at(1, 10), { repeat: "weekly" });
    const list = expandRepeats(e, at(1), at(29));
    expect(list.map((o) => new Date(o.start).getDate())).toEqual([1, 8, 15, 22]);
    expect(list[1]!.id).toBe(occurrenceId("W", at(8, 9)));
    expect(baseId(list[1]!.id)).toBe("W");
    expect(new Date(list[2]!.end).getHours()).toBe(10);
  });
  it("skips weekends for weekdays, exdates, and stops at until", () => {
    // Dec 1 2026 is a Tuesday
    const e = ev("D", at(1, 8), at(1, 9), { repeat: "weekdays", exdates: [at(2, 8).toISOString()], until: at(8).toISOString() });
    const days = expandRepeats(e, at(1), at(31)).map((o) => new Date(o.start).getDate());
    expect(days).toEqual([1, 3, 4, 7, 8]);
  });
  it("expands daily from long ago without walking from the start", () => {
    const e = ev("O", new Date(2020, 0, 1, 7), new Date(2020, 0, 1, 8), { repeat: "daily" });
    const list = expandRepeats(e, at(10), at(13));
    expect(list.map((o) => new Date(o.start).getDate())).toEqual([10, 11, 12]);
  });
  it("keeps monthly on the same day, clamping short months", () => {
    const e = ev("M", new Date(2026, 0, 31, 9), new Date(2026, 0, 31, 10), { repeat: "monthly" });
    const list = expandRepeats(e, new Date(2026, 0, 1), new Date(2026, 3, 1));
    expect(list.map((o) => new Date(o.start).getDate())).toEqual([31, 28, 31]);
  });
});

describe("layoutDay", () => {
  it("puts overlapping events side by side and lone ones full width", () => {
    const a = ev("a", at(1, 9), at(1, 11)), b = ev("b", at(1, 10), at(1, 12)), c = ev("c", at(1, 11), at(1, 13)), d = ev("d", at(1, 14), at(1, 15));
    const placed = layoutDay([d, c, b, a]);
    const get = (id: string) => placed.find((p) => p.item.id === id)!;
    expect(get("a").column).toBe(0);
    expect(get("b").column).toBe(1);
    expect(get("c").column).toBe(0); // a has ended by 11
    expect(get("a").columns).toBe(2);
    expect(get("c").columns).toBe(2);
    expect(get("d").columns).toBe(1);
  });
  it("opens a third column when three overlap", () => {
    const placed = layoutDay([ev("x", at(1, 9), at(1, 12)), ev("y", at(1, 9), at(1, 10)), ev("z", at(1, 9, 30), at(1, 11))]);
    expect(Math.max(...placed.map((p) => p.columns))).toBe(3);
  });
});

describe("drag snapping", () => {
  it("snaps to quarter hours and whole days", () => {
    expect(snapMinutes(0, 52)).toBe(0);
    expect(snapMinutes(13, 52)).toBe(15);
    expect(snapMinutes(20, 52)).toBe(30);
    expect(snapMinutes(-6, 52)).toBe(0);
    expect(snapMinutes(-7, 52)).toBe(-15);
    expect(snapDays(140, 100)).toBe(1);
    expect(snapDays(-160, 100)).toBe(-2);
  });
  it("moves and stretches", () => {
    const [s, e] = moved(at(1, 9), at(1, 10), 1, 30);
    expect(s).toEqual(at(2, 9, 30));
    expect(e).toEqual(at(2, 10, 30));
    expect(stretched(at(1, 9), at(1, 10), -60)).toEqual(at(1, 9, 15));
    expect(minutesAt(52 * 9.6, 52)).toBe(9 * 60 + 30);
  });
});

describe("freeSlots", () => {
  it("finds the gaps inside working hours", () => {
    const busy = [ev("a", at(21, 10), at(21, 11)), ev("b", at(21, 13), at(21, 15)), ev("c", at(21, 0), at(22, 0), { allDay: true })];
    const slots = freeSlots(busy, at(21), 30, 9, 18, at(20, 12));
    expect(slots.map(([a, b]) => [a.getHours(), b.getHours()])).toEqual([[9, 10], [11, 13], [15, 18]]);
  });
  it("starts no earlier than now, rounded up to a quarter", () => {
    expect(roundUp(at(1, 9, 7))).toEqual(at(1, 9, 15));
    const slots = freeSlots([], at(21), 30, 9, 18, at(21, 16, 50));
    expect(slots[0]![0]).toEqual(at(21, 17));
    expect(freeSlots([], at(21), 30, 9, 18, at(21, 17, 40))).toEqual([]);
  });
  it("skips gaps that are too short", () => {
    const busy = [ev("a", at(21, 9), at(21, 10)), ev("b", at(21, 10, 20), at(21, 18))];
    expect(freeSlots(busy, at(21), 30, 9, 18, at(20))).toEqual([]);
  });
});

describe("calls", () => {
  it("finds call links and names the service", () => {
    expect(meetingLink({ notes: "Join: https://us02web.zoom.us/j/123456?pwd=x." })).toBe("https://us02web.zoom.us/j/123456?pwd=x");
    expect(meetingLink({ location: "Room 4" })).toBeUndefined();
    expect(serviceName("https://meet.google.com/abc")).toBe("Google Meet");
    expect(serviceName("https://teams.microsoft.com/l/meetup-join/x")).toBe("Teams");
  });
});

describe("window days", () => {
  it("builds a six-week month from the week start", () => {
    const g = monthGrid(at(15), 1);
    expect(g).toHaveLength(42);
    expect(g[0]!.getDay()).toBe(0);
    expect(g.some((d) => d.getDate() === 1 && d.getMonth() === 11)).toBe(true);
  });
  it("hides weekends in week view when asked", () => {
    expect(visibleDays(at(16), "week", true, 1)).toHaveLength(5);
    expect(visibleDays(at(16), "day", true, 1)).toHaveLength(1);
    expect(stepAnchor(at(16), "week", -1)).toEqual(at(9));
    expect(stepAnchor(at(16), "month", 1).getMonth()).toBe(0);
  });
  it("counts down", () => {
    expect(countdown({ start: at(1, 10).toISOString(), end: at(1, 11).toISOString() }, at(1, 9, 48))).toBe("in 12 min");
    expect(countdown({ start: at(1, 10).toISOString(), end: at(1, 11).toISOString() }, at(1, 7, 55))).toBe("in 2 h 5 min");
    expect(countdown({ start: at(1, 10).toISOString(), end: at(1, 11).toISOString() }, at(1, 10, 40))).toBe("ends in 20 min");
  });
  it("finds overlaps of timed events only", () => {
    const list = [ev("a", at(1, 9), at(1, 10)), ev("b", at(1, 0), at(2, 0), { allDay: true }), ev("c", at(1, 10), at(1, 11))];
    expect(overlapping(list, at(1, 9, 30), at(1, 10, 30)).map((e) => e.id)).toEqual(["a", "c"]);
    expect(overlapping(list, at(1, 9, 30), at(1, 10, 30), "a").map((e) => e.id)).toEqual(["c"]);
  });
});

describe("holidays and weather", () => {
  it("turns Nager holidays into all-day events", () => {
    const list = holidayEvents([{ date: "2026-12-25", localName: "Christmas Day", name: "Christmas Day", countryCode: "CA", global: true }], { id: "holidays", color: "#34c759" });
    expect(list).toHaveLength(1);
    expect(list[0]!.allDay).toBe(true);
    expect(new Date(list[0]!.start).getDate()).toBe(25);
    expect(new Date(list[0]!.end).getDate()).toBe(26);
  });
  it("hides other countries' holiday calendars", () => {
    const cal = (name: string) => ({ id: name, name, color: "#000", kind: "windows" as const });
    expect(holidayShows(cal("Holidays in Canada"), "CA")).toBe(true);
    expect(holidayShows(cal("Holidays in United States"), "CA")).toBe(false);
    expect(holidayShows(cal("Holidays in United States"), "*")).toBe(true);
    expect(holidayShows(cal("Work"), "CA")).toBe(true);
  });
  it("maps weather codes", () => {
    expect(weatherIcon(0)).toBe("sun");
    expect(weatherIcon(63)).toBe("rain");
    expect(weatherIcon(95)).toBe("storm");
  });
});
