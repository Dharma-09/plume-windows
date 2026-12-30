import { beforeEach, describe, expect, it } from "vitest";
import { makeBlock, makeNote, makeTask, makeWorkspace, toISO, makeDate, pageReminderUrl } from "@/core";
import { setCoreLocale } from "@/core/dates";
import {
  addTaskFromText, dateInputValue, dateTimeInputValue, freeSlotsIn, fromInputValue, homeHello, monthGrid, moveTaskToDay, plural, roundUpQuarter,
  setTaskDay, setTaskStatus, tagIdNamed, taskLate, tasksToPlan, todayHello, todoGroups, untilText, upcomingRings,
} from "./model";

const at = (d: number, h = 0, m = 0) => makeDate(2026, 12, d, h, m); // December 2026; the 23rd is a Wednesday
const now = at(23, 10, 7);

beforeEach(() => setCoreLocale("en-US"));

describe("addTaskFromText", () => {
  it("reads bangs, tags and a date", () => {
    const ws = makeWorkspace();
    const t = addTaskFromText(ws, "Call mom tomorrow 6pm #Health !!", {}, now)!;
    expect(t.title).toBe("Call mom");
    expect(t.priority).toBe(3);
    expect(ws.tags.map((x) => x.name)).toEqual(["Health"]);
    expect(t.tags).toEqual([ws.tags[0].id]);
    expect(new Date(t.due!).getTime()).toBe(at(24, 18).getTime());
    expect(t.hasTime).toBe(true);
    expect(t.remind).toBe(t.due);
    expect(ws.tasks).toHaveLength(1);
  });
  it("one bang is medium, three urgent; no date leaves it undated", () => {
    const ws = makeWorkspace();
    expect(addTaskFromText(ws, "Buy milk!", {}, now)!.priority).toBe(2);
    const u = addTaskFromText(ws, "Fix the leak !!!", {}, now)!;
    expect(u.priority).toBe(4);
    expect(u.due).toBeUndefined();
    expect(u.title).toBe("Fix the leak");
  });
  it("a standalone !! before a #tag counts as the priority", () => {
    const ws = makeWorkspace();
    const t = addTaskFromText(ws, "buy milk tomorrow 6pm !! #errands", {}, now)!;
    expect(t.priority).toBe(3);
    expect(t.title).toBe("Buy milk");
    expect(t.tags).toHaveLength(1);
  });
  it("a given day wins over the text, and folder/tag/status apply; order increases", () => {
    const ws = makeWorkspace();
    const a = addTaskFromText(ws, "Report friday", { due: at(30), folder: "F", tag: "T", status: "doing" }, now)!;
    expect(a.title).toBe("Report friday");
    expect(new Date(a.due!).getTime()).toBe(at(30).getTime());
    expect(a.folder).toBe("F");
    expect(a.tags).toEqual(["T"]);
    expect(a.status).toBe("doing");
    const b = addTaskFromText(ws, "Next", {}, now)!;
    expect(b.order).toBe(a.order + 1);
  });
  it("ignores empty lines and reuses tags by name in any case", () => {
    const ws = makeWorkspace();
    expect(addTaskFromText(ws, "   ")).toBeNull();
    const id = tagIdNamed(ws, "Work");
    expect(tagIdNamed(ws, "work")).toBe(id);
    expect(ws.tags).toHaveLength(1);
  });
});

describe("status and days", () => {
  it("done ticks off (repeats roll on); leaving done clears completion", () => {
    const ws = makeWorkspace();
    const t = makeTask("Walk", at(23)); t.repeats = "daily"; ws.tasks.push(t);
    setTaskStatus(ws, t.id, "done", now);
    expect(ws.tasks[0].status).toBe("todo");
    expect(new Date(ws.tasks[0].due!).getTime()).toBe(at(24).getTime());
    const u = makeTask("Once"); ws.tasks.push(u);
    setTaskStatus(ws, u.id, "done", now);
    expect(ws.tasks[1].status).toBe("done");
    setTaskStatus(ws, u.id, "doing", now);
    expect(ws.tasks[1].status).toBe("doing");
    expect(ws.tasks[1].completed).toBeUndefined();
  });
  it("moving keeps the time of day only in the month view", () => {
    const t = makeTask("x", at(23, 14, 30)); t.hasTime = true;
    moveTaskToDay(t, at(28));
    expect(new Date(t.due!).getTime()).toBe(at(28, 14, 30).getTime());
    setTaskDay(t, at(29, 13));
    expect(new Date(t.due!).getTime()).toBe(at(29).getTime());
    expect(t.hasTime).toBe(false);
    setTaskDay(t, null);
    expect(t.due).toBeUndefined();
  });
  it("late: timed by the clock, all-day by the day", () => {
    const a = makeTask("a", at(23, 9)); a.hasTime = true;
    const b = makeTask("b", at(23));
    const c = makeTask("c", at(22));
    expect(taskLate(a, now)).toBe(true);
    expect(taskLate(b, now)).toBe(false);
    expect(taskLate(c, now)).toBe(true);
  });
});

describe("todoGroups", () => {
  it("groups open tasks by when they are due", () => {
    const mk = (title: string, due?: Date, hasTime = false) => { const t = makeTask(title, due ?? null); t.hasTime = hasTime; return t; };
    const done = mk("done", at(23)); done.status = "done";
    const groups = todoGroups([mk("someday"), mk("late", at(20)), mk("timed past", at(23, 9), true), mk("today", at(23)), mk("timed later", at(23, 15), true),
      mk("fri", at(25)), mk("later", at(31)), done], now);
    expect(groups.map(([n, l]) => [n, l.map((t) => t.title)])).toEqual([
      ["Overdue", ["late", "timed past"]],
      ["Today", ["today", "timed later"]],
      ["Next 7 days", ["fri"]],
      ["Later", ["later"]],
      ["Someday", ["someday"]],
    ]);
  });
});

describe("free time", () => {
  it("rounds up to the quarter hour", () => {
    expect(roundUpQuarter(at(23, 10, 7)).getTime()).toBe(at(23, 10, 15).getTime());
    expect(roundUpQuarter(at(23, 10, 15)).getTime()).toBe(at(23, 10, 15).getTime());
  });
  it("finds gaps within working hours, after now", () => {
    const ev = (s: Date, e: Date, allDay = false) => ({ start: toISO(s), end: toISO(e), allDay });
    const slots = freeSlotsIn([ev(at(23, 11), at(23, 12)), ev(at(23, 12, 15), at(23, 13)), ev(at(23), at(24), true)], at(23), 30, 9, 18, now);
    expect(slots.map(([a, b]) => [a.getHours() * 60 + a.getMinutes(), b.getHours() * 60 + b.getMinutes()])).toEqual([[615, 660], [780, 1080]]);
  });
  it("a full day has no room", () => {
    expect(freeSlotsIn([{ start: toISO(at(24, 8)), end: toISO(at(24, 19)), allDay: false }], at(24), 30, 9, 18, now)).toEqual([]);
  });
  it("plans what is due today or before and not timed later", () => {
    const a = makeTask("late", at(20)), b = makeTask("undated"), c = makeTask("later today", at(23, 16)); c.hasTime = true;
    const d = makeTask("tomorrow", at(24));
    expect(tasksToPlan([a, b, c, d], now).map((t) => t.title)).toEqual(["late", "undated"]);
  });
});

describe("reminders", () => {
  it("lists task reminders and page mentions ahead, soonest first", () => {
    const ws = makeWorkspace();
    const t = makeTask("Pay rent", at(24)); t.remind = toISO(at(24, 9)); ws.tasks.push(t);
    const past = makeTask("Old"); past.remind = toISO(at(22, 9)); ws.tasks.push(past);
    const done = makeTask("Done"); done.remind = toISO(at(24, 9)); done.status = "done"; ws.tasks.push(done);
    const note = makeNote("Trip");
    note.blocks = [makeBlock("text", "Book hotel [@Today 3:00 PM](" + pageReminderUrl(at(23, 15)) + ")")];
    ws.notes.push(note);
    const rings = upcomingRings(ws, now);
    expect(rings.map((r) => r.title)).toContain("Pay rent");
    expect(rings.find((r) => r.task)?.body).toBe("Due Today"); // worded when it rings
    const page = rings.find((r) => r.note)!;
    expect(page.title).toBe("Book hotel");
    expect(page.body).toBe("In Trip");
    expect(rings[0]).toBe(page);
    expect(rings.some((r) => r.title === "Old" || r.title === "Done")).toBe(false);
    for (let i = 1; i < rings.length; i++) expect(rings[i].at.getTime()).toBeGreaterThanOrEqual(rings[i - 1].at.getTime());
  });
});

describe("words and inputs", () => {
  it("greets by the hour", () => {
    expect(todayHello(9)).toBe("Good morning");
    expect(todayHello(13)).toBe("Good afternoon");
    expect(todayHello(19)).toBe("Good evening");
    expect(homeHello(3)).toBe("Good evening");
    expect(homeHello(16, "Sam")).toBe("Good afternoon, Sam");
    expect(homeHello(17)).toBe("Good evening");
  });
  it("counts and waits", () => {
    expect(plural(1, "event")).toBe("1 event");
    expect(plural(0, "daily habit")).toBe("0 daily habits");
    expect(untilText(at(23, 10, 40), now)).toBe("33 min");
    expect(untilText(at(23, 12, 0), now)).toBe("1 h 53 min");
    expect(untilText(at(23, 10, 7, ), now)).toBe("1 min");
  });
  it("round-trips input values", () => {
    expect(dateInputValue(at(5))).toBe("2026-12-05");
    expect(dateTimeInputValue(at(5, 9, 3))).toBe("2026-12-05T09:03");
    expect(fromInputValue("2026-12-05T09:03")!.getTime()).toBe(at(5, 9, 3).getTime());
    expect(fromInputValue("2026-12-05")!.getTime()).toBe(at(5).getTime());
    expect(fromInputValue("")).toBeNull();
  });
  it("a month grid starts on the first weekday", () => {
    const days = monthGrid(at(1), 1); // Sunday first; Dec 1 2026 is a Tuesday
    expect(days).toHaveLength(42);
    expect(days[0].getDate()).toBe(29);
    expect(days[2].getDate()).toBe(1);
    expect(monthGrid(at(1), 2)[1].getDate()).toBe(1); // Monday first
  });
});
