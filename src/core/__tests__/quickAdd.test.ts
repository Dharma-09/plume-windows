import { beforeAll, describe, expect, it } from "vitest";
import { parseQuickAdd, type Draft } from "../quickAdd";
import {
  blockShortcut, decodeWorkspace, encodeWorkspace, getNote, inbox, makeNote, makeTask, makeWorkspace, overdue, repeatNext, starterWorkspace,
  summaryCounts, tasksOn, toggleTask, addDays, weekday, isSameDay, parseDate, newId,
} from "../index";
import { parts, pinLocale } from "./helpers";

beforeAll(pinLocale);

/** Wednesday 16 December 2026, 10:20 (local time). */
const now = new Date(2026, 11, 16, 10, 20);
const parse = (text: string): Draft => parseQuickAdd(text, now);

describe("quick add", () => {
  it("lunchWithTimeAndDay", () => {
    const d = parse("Lunch with Sam Fri 1pm");
    expect(d.title).toBe("Lunch with Sam");
    expect(parts(d.start)).toBe("12-18 13:00");
    expect(parts(d.end)).toBe("12-18 14:00");
    expect(d.allDay).toBe(false);
  });
  it("placeCalendarAndDuration", () => {
    const d = parse("Dinner at Noma tomorrow at 7pm for 2 hours /home");
    expect(d.title).toBe("Dinner");
    expect(d.location).toBe("Noma");
    expect(d.calendarHint).toBe("home");
    expect(parts(d.start)).toBe("12-17 19:00");
    expect(parts(d.end)).toBe("12-17 21:00");
  });
  it("timeRange", () => {
    const d = parse("Design review 1-3pm tomorrow");
    expect(d.title).toBe("Design review");
    expect(parts(d.start)).toBe("12-17 13:00");
    expect(parts(d.end)).toBe("12-17 15:00");
  });
  it("allDay", () => {
    const d = parse("Mum's birthday on Dec 24");
    expect(d.title).toBe("Mum's birthday");
    expect(d.allDay).toBe(true);
    expect(parts(d.start)).toBe("12-24 00:00");
  });
  it("pastTimeMeansTomorrow", () => {
    const d = parse("Call bank at 9am");
    expect(d.title).toBe("Call bank");
    expect(parts(d.start)).toBe("12-17 09:00");
  });
  it("noTimeIsNextHour", () => {
    const d = parse("Focus time");
    expect(d.title).toBe("Focus time");
    expect(parts(d.start)).toBe("12-16 11:00");
    expect(d.whenSaid).toBe(false);
  });
  it("reminder", () => {
    const d = parse("remind me to buy milk tomorrow 6pm");
    expect(d.isReminder).toBe(true);
    expect(d.title).toBe("Buy milk");
    expect(parts(d.start)).toBe("12-17 18:00");
  });
  it("reminderWithoutDate", () => {
    const d = parse("todo renew passport");
    expect(d.isReminder).toBe(true);
    expect(d.title).toBe("Renew passport");
    expect(d.start).toBeUndefined();
  });
  it("repeatsAndAlert", () => {
    const d = parse("Standup every weekday 9:30am alert 5m");
    expect(d.title).toBe("Standup");
    expect(d.repeats).toBe("weekdays");
    expect(d.alertMinutes).toBe(5);
    expect(parts(d.start).endsWith("09:30")).toBe(true);
  });
  it("lowercaseAtIsNotAPlace", () => {
    const d = parse("Look at the report Monday 2pm");
    expect(d.title).toBe("Look at the report");
    expect(d.location).toBeUndefined();
    expect(parts(d.start)).toBe("12-21 14:00");
  });
  it("link", () => {
    const d = parse("Sync https://meet.google.com/abc-defg-hij Thu 4pm");
    expect(new URL(d.url as string).host).toBe("meet.google.com");
    expect(d.title).toBe("Sync");
  });
  it("spokenSentence", () => {
    const d = parse("I have meeting tomorrow with jam at 3");
    expect(d.title).toBe("Meeting with Jam");
    expect(parts(d.start)).toBe("12-17 15:00");
    expect(d.isReminder).toBe(false);
  });
  it("spokenSentenceWithO_clock", () => {
    const d = parse("I've got a call with Priya on Friday at 10 o'clock");
    expect(d.title).toBe("Call with Priya");
    expect(parts(d.start)).toBe("12-18 10:00");
  });
  it("quotedTitleStaysLiteral", () => {
    const d = parse('"Prepare for Wacky Wednesday" tomorrow at 9pm');
    expect(d.title).toBe("Prepare for Wacky Wednesday");
    expect(parts(d.start)).toBe("12-17 21:00");
  });
  it("priorityMarks", () => {
    const d = parse("todo pay rent friday !!!");
    expect(d.isReminder).toBe(true);
    expect(d.title).toBe("Pay rent");
    expect(d.priority).toBe(1);
  });
  it("repeatsUntil", () => {
    const d = parse("Standup every weekday at 9:30 until Dec 31");
    expect(d.repeats).toBe("weekdays");
    expect(d.title).toBe("Standup");
    expect(parts(d.repeatsUntil)).toBe("12-31 00:00");
  });
  it("durations, in-relative times and next week", () => {
    const a = parse("Gym in 45 min");
    expect(a.title).toBe("Gym");
    expect(a.start?.getTime()).toBe(now.getTime() + 45 * 60_000);
    expect(parts(parse("Review next week").start)).toBe("12-21 00:00");
    expect(parts(parse("Trip in 3 days").start)).toBe("12-19 00:00");
    expect(parse("Plan for 90 min tomorrow 2pm").end?.getTime()).toBe(new Date(2026, 11, 17, 15, 30).getTime());
  });
});

describe("workspace basics (from QuickAddTests.swift)", () => {
  it("workspaceRoundTripsAndReadsOldSaves", () => {
    const w = starterWorkspace(now);
    const once = encodeWorkspace(w);
    const back = decodeWorkspace(once);
    expect(encodeWorkspace(back)).toBe(once);
    expect(back.tasks.map((t) => t.title)).toEqual(w.tasks.map((t) => t.title));
    expect(back.notes[0].blocks.length).toBe(w.notes[0].blocks.length);
    const old = decodeWorkspace(`{"tasks":[{"id":"6F9619FF-8B86-D011-B42D-00C04FC964FF","title":"x"}],"notes":[],"folders":[],"tags":[],"recent":[],"version":1}`);
    expect(old.tasks[0].status).toBe("todo");
    expect(old.tasks[0].subtasks).toEqual([]);
  });

  it("repeatingTasksMoveOnAndHabitsCountStreaks", () => {
    const mon = new Date(2026, 11, 14);
    const w = makeWorkspace();
    const t = makeTask("Walk", mon);
    t.repeats = "daily"; t.habit = true;
    w.tasks = [t];
    toggleTask(w, t.id, new Date(mon.getTime() + 3600_000));
    expect(w.tasks[0].streak).toBe(1);
    expect(w.tasks[0].status).not.toBe("done");
    expect(isSameDay(parseDate(w.tasks[0].due as string), addDays(mon, 1))).toBe(true);
    toggleTask(w, t.id, new Date(mon.getTime() + 86400_000 + 3600_000));
    expect(w.tasks[0].streak).toBe(2);
    toggleTask(w, t.id, addDays(mon, 4));
    expect(w.tasks[0].streak).toBe(1);
    const fri = new Date(2026, 11, 18);
    expect(weekday(repeatNext("weekdays", fri) as Date)).toBe(2);
  });

  it("todayInboxOverdueAndCounts", () => {
    const n = new Date();
    const w = makeWorkspace();
    const late = makeTask("Late", addDays(n, -2));
    late.priority = 3;
    const today = makeTask("Today", n);
    today.priority = 4;
    const loose = makeTask("Loose");
    const filed = makeTask("Filed");
    filed.folder = newId();
    w.tasks = [late, today, loose, filed];
    expect(overdue(w, n).map((t) => t.title)).toEqual(["Late"]);
    expect(tasksOn(w, n).map((t) => t.title)).toEqual(["Today"]);
    expect(inbox(w).map((t) => t.title)).toEqual(["Loose"]);
    const c = summaryCounts(w, 2, n);
    expect(c.events).toBe(2); expect(c.important).toBe(2); expect(c.habits).toBe(0);
    toggleTask(w, today.id, n);
    expect(tasksOn(w, n)[0].status).toBe("done");
  });

  it("blockShortcuts", () => {
    expect(blockShortcut("# Title")).toEqual(["heading1", "Title"]);
    expect(blockShortcut("[] buy milk")).toEqual(["todo", "buy milk"]);
    expect(blockShortcut("---")).toEqual(["divider", ""]);
    expect(blockShortcut("plain")).toBeNull();
  });

  it("a repeating task stays open and steps its reminder along", () => {
    const w = makeWorkspace();
    const t = makeTask("Pay rent", new Date(2026, 0, 31));
    t.repeats = "monthly";
    t.remind = new Date(2026, 0, 30, 9).toISOString();
    t.subtasks = [{ id: newId(), title: "a", done: true }];
    w.tasks = [t];
    const got = toggleTask(w, t.id, new Date(2026, 0, 31, 8))!;
    expect(parts(parseDate(got.due as string))).toBe("02-28 00:00"); // clamped to the end of February
    expect(parts(parseDate(got.remind as string))).toBe("02-28 09:00");
    expect(got.subtasks[0].done).toBe(false);
    expect(got.status).toBe("todo");
    expect(getNote(w, "nope")).toBeUndefined();
    expect(makeNote("x").blocks).toHaveLength(1);
  });
});
