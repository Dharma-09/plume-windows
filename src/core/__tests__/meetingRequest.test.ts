import { beforeAll, describe, expect, it } from "vitest";
import { emailsIn, missingAddresses, parseMeetingRequest, personLabel } from "../meetingRequest";
import { pinLocale } from "./helpers";

beforeAll(pinLocale);

/** Sunday 20 December 2026, 11:00. */
const now = new Date(2026, 11, 20, 11);
const p = (d: Date) => [d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()];

describe("MeetingRequest", () => {
  it("the usual request", () => {
    const m = parseMeetingRequest("set up meeting tomorrow at 3 with jems for 30 min briefing about next launch", now)!;
    expect(m.title).toBe("Next launch briefing");
    expect(m.topic).toBe("next launch");
    expect(p(m.start)).toEqual([12, 21, 15, 0]);
    expect(p(m.end)).toEqual([12, 21, 15, 30]);
    expect(m.hasTime).toBe(true);
    expect(m.people).toEqual([{ name: "Jems" }]);
    expect(missingAddresses(m)).toEqual(["Jems"]);
  });

  it("spoken with an address", () => {
    const m = parseMeetingRequest("Schedule a call with Jems jems@example.com tomorrow at 3 PM about the launch plan", now)!;
    expect(m.people).toEqual([{ name: "Jems", email: "jems@example.com" }]);
    expect(m.title).toBe("Launch plan call");
    expect(p(m.start)).toEqual([12, 21, 15, 0]);
    expect(p(m.end)).toEqual([12, 21, 15, 30]);
    expect(missingAddresses(m)).toEqual([]);
  });

  it("several people and an hour", () => {
    const m = parseMeetingRequest("book a sync with Sam and Priya Shah friday 10am for 1 hour", now)!;
    expect(m.people.map((x) => x.name)).toEqual(["Sam", "Priya Shah"]);
    expect(m.title).toBe("Sync with Sam, Priya Shah");
    expect(p(m.start)).toEqual([12, 25, 10, 0]);
    expect(p(m.end)).toEqual([12, 25, 11, 0]);
  });

  it("angle brackets", () => {
    const m = parseMeetingRequest("set up a meeting with Lee <lee@example.com> today at 4pm", now)!;
    expect(m.people).toEqual([{ name: "Lee", email: "lee@example.com" }]);
    expect(m.title).toBe("Meeting with Lee");
    expect(personLabel(m.people[0])).toBe("Lee <lee@example.com>");
  });

  it("no time leaves the day", () => {
    const m = parseMeetingRequest("set up a meeting with Jems tomorrow", now)!;
    expect(m.hasTime).toBe(false);
    expect(p(m.start)).toEqual([12, 21, 0, 0]);
    expect(p(m.end)).toEqual([12, 21, 0, 30]);
  });

  it("not a meeting", () => {
    expect(parseMeetingRequest("When am I free tomorrow for an hour?", now)).toBeNull();
    expect(parseMeetingRequest("What’s overdue?", now)).toBeNull();
    expect(parseMeetingRequest("Summarize my day", now)).toBeNull();
  });

  it("call platform", () => {
    const m = parseMeetingRequest("Set up a meeting tomorrow at 3 with Jems about the next launch on Teams", now)!;
    expect(m.title).toBe("Next launch meeting");
    expect(m.platform).toBe("teams");
    expect(parseMeetingRequest("call with Sam over Google Meet tomorrow 2pm", now)?.platform).toBe("meet");
  });

  it("follow-up address", () => {
    expect(emailsIn("jems is jems@example.com")).toEqual(["jems@example.com"]);
  });
});
