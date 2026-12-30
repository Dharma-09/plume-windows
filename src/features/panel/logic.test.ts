import { describe, expect, it } from "vitest";
import type { CalEvent } from "@/core/types";
import { setCoreLocale } from "@/core/dates";
import { makeTask } from "@/core/workspace";
import { agendaDays, briefingDue, briefingText, dayKey, monthDays, monthDots, panelTasks, parseDeepLink, taskOverdue, trayState } from "./logic";

setCoreLocale("en-US");
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).toISOString();
const ev = (id: string, start: string, end: string, o: Partial<CalEvent> = {}): CalEvent => ({ id, calendarId: "local", title: id, start, end, allDay: false, color: "#007aff", ...o });

describe("days ahead", () => {
  it("keeps the picked day and days with something, all-day first", () => {
    const events = [ev("B", at(23, 10), at(23, 11)), ev("A", at(23, 0), at(24, 0), { allDay: true }), ev("C", at(26, 9), at(26, 10))];
    const days = agendaDays(events, new Date(2026, 11, 23), 14);
    expect(days.map((d) => d.day.getDate())).toEqual([23, 26]);
    expect(days[0].items.map((e) => e.id)).toEqual(["A", "B"]);
    expect(agendaDays([], new Date(2026, 11, 23), 14)).toHaveLength(1);
  });
});

describe("month", () => {
  it("lays out 42 days from the week start", () => {
    const days = monthDays(new Date(2026, 11, 1), 1); // Dec 1 2026 is a Tuesday
    expect(days).toHaveLength(42);
    expect(days[0].getDate()).toBe(29);
    expect(monthDays(new Date(2026, 11, 1), 2)[0].getDate()).toBe(30);
  });
  it("puts up to three colours on each day an event covers", () => {
    const dots = monthDots([
      ev("A", at(23, 9), at(24, 10), { color: "red" }), ev("B", at(23, 9), at(23, 10), { color: "red" }),
      ev("C", at(23, 9), at(23, 10), { color: "blue" }), ev("D", at(23, 9), at(23, 10), { color: "green" }), ev("E", at(23, 9), at(23, 10), { color: "pink" }),
    ]);
    expect(dots.get(dayKey(new Date(2026, 11, 23)))).toEqual(["red", "blue", "green"]);
    expect(dots.get(dayKey(new Date(2026, 11, 24)))).toEqual(["red"]);
  });
});

describe("tasks", () => {
  it("lists open tasks due by the day's end or undated", () => {
    const a = makeTask("due", new Date(2026, 11, 23, 9)); const b = makeTask("later", new Date(2026, 11, 30)); const c = makeTask("undated");
    const d = makeTask("done", new Date(2026, 11, 22)); d.status = "done";
    expect(panelTasks([b, c, a, d], new Date(2026, 11, 23), (t) => t.status !== "done").map((t) => t.title)).toEqual(["due", "undated"]);
    a.hasTime = true;
    expect(taskOverdue(a, new Date(2026, 11, 23, 10))).toBe(true);
    expect(taskOverdue(b, new Date(2026, 11, 23, 10))).toBe(false);
  });
});

describe("tray", () => {
  const now = new Date(2026, 11, 23, 9, 0);
  it("shows the date page, the plume, the date or the next event", () => {
    expect(trayState("dateIcon", now, null)).toEqual({ tooltip: "Plume", day: 23, title: null });
    expect(trayState("icon", now, null).day).toBeNull();
    expect(trayState("date", now, null).title).toBe("Wed, Dec 23");
    expect(trayState("nextEvent", now, ev("Standup", at(23, 9, 20), at(23, 9, 30))).title).toBe("Standup · in 20m");
    expect(trayState("nextEvent", now, ev("Late", at(23, 23), at(23, 23, 30))).title).toBe(null);
  });
});

describe("briefing", () => {
  it("says what the day holds", () => {
    const now = new Date(2026, 11, 23, 8, 0);
    const t = makeTask("Pay rent", new Date(2026, 11, 23));
    const [title, body] = briefingText([ev("Standup", at(23, 9), at(23, 9, 15)), ev("Holiday", at(23, 0), at(24, 0), { allDay: true })], [t], now);
    expect(title).toBe("Good morning. 1 event today.");
    expect(body).toBe("First: Standup at 9:00 AM\nAll day: Holiday\n1 task due: Pay rent");
    expect(briefingText([], [], now)).toEqual(["Good morning. No meetings today.", "A clear day."]);
  });
  it("is due once a day within the hour after its time", () => {
    expect(briefingDue(new Date(2026, 11, 23, 8, 30), 480, null)).toBe(true);
    expect(briefingDue(new Date(2026, 11, 23, 8, 30), 480, "2026-12-23")).toBe(false);
    expect(briefingDue(new Date(2026, 11, 23, 9, 30), 480, null)).toBe(false);
  });
});

describe("deep links", () => {
  it("reads plume links", () => {
    expect(parseDeepLink("plume://add?text=Lunch%20Fri%201pm")).toEqual({ host: "add", path: "", query: { text: "Lunch Fri 1pm" } });
    expect(parseDeepLink("plume://join/ABCD-1234")?.path).toBe("/ABCD-1234");
    expect(parseDeepLink("https://x.y")).toBeNull();
  });
});
