import { describe, expect, it } from "vitest";
import type { CalEvent } from "@/core/types";
import { setCoreLocale } from "@/core/dates";
import {
  addressFor, allMeetingNotes, calendarFile, callKey, callLink, callsFrom, countdown, emailIn, freeSlotsIn, icsDate, joinWindow, mailtoLink,
  meetingKey, meetingLinkOf, meetingNoteBlocks, meetingStart, nextWake, resolveAttendees, serviceName, upcomingCall, linkKindFrom,
} from "./logic";
import { makeNote } from "@/core/workspace";

setCoreLocale("en-US");
const ev = (o: Partial<CalEvent> & { start: string; end: string }): CalEvent => ({ id: "E1", calendarId: "local", title: "Sync", allDay: false, color: "#007aff", ...o });

describe("call links", () => {
  it("makes a Jitsi room per meeting from the title", () => {
    expect(callLink("jitsi", "Launch review!", "", "ABCDEF12-3456-7890-ABCD-EF1234567890")).toBe("https://meet.jit.si/plume-launchreview-abcdef1234");
    expect(callLink("jitsi", "", "", "ABCDEF12-3456")).toBe("https://meet.jit.si/plume-meeting-abcdef1234");
  });
  it("uses the personal room for Meet, Teams, Zoom; nothing without an https room", () => {
    expect(callLink("zoom", "x", " https://zoom.us/my/sam ")).toBe("https://zoom.us/my/sam");
    expect(callLink("meet", "x", "")).toBeNull();
    expect(callLink("teams", "x", "http://teams.microsoft.com/x")).toBeNull();
    expect(callLink("none", "x", "https://a.b")).toBeNull();
  });
  it("finds call links in events and names the service", () => {
    expect(meetingLinkOf({ notes: "Join here: https://us02web.zoom.us/j/123?pwd=abc." })).toBe("https://us02web.zoom.us/j/123?pwd=abc");
    expect(meetingLinkOf({ location: "Room 4" })).toBeNull();
    expect(meetingLinkOf({ callLink: "https://x.y/z" })).toBe("https://x.y/z");
    expect(serviceName("https://meet.google.com/abc-defg-hij")).toBe("Google Meet");
    expect(serviceName("https://teams.microsoft.com/l/meetup-join/1")).toBe("Teams");
    expect(serviceName("https://example.com")).toBe("Call");
    expect(linkKindFrom("teams")).toBe("teams");
    expect(linkKindFrom("skype")).toBeNull();
  });
});

describe("attendees", () => {
  it("reads addresses and learns names", () => {
    expect(emailIn("Jems <Jems@Example.com>")).toBe("jems@example.com");
    const r = resolveAttendees(["Jems <jems@example.com>", "sam", "Priya Rao", "lee@x.io", "jems@example.com"], { "sam": "sam@y.com", "priya": "p@y.com" });
    expect(r.emails).toEqual(["jems@example.com", "sam@y.com", "p@y.com", "lee@x.io"]);
    expect(r.missing).toEqual([]);
    expect(r.learned).toEqual({ jems: "jems@example.com" });
    expect(resolveAttendees(["Nobody"], {}).missing).toEqual(["Nobody"]);
    expect(addressFor("Sam Lee", { sam: "s@x.com" })).toBe("s@x.com");
  });
});

describe("invitation", () => {
  const start = new Date(Date.UTC(2026, 11, 24, 15, 0, 0)), end = new Date(Date.UTC(2026, 11, 24, 15, 30, 0));
  it("writes an .ics with attendees, link and alarm", () => {
    const ics = calendarFile({ title: "Launch, review", start, end, emails: ["a@b.co"], agenda: "• One", link: "https://meet.jit.si/x", lead: 30 }, "UID1", start);
    expect(icsDate(start)).toBe("20261224T150000Z");
    expect(ics).toContain("SUMMARY:Launch\\, review\r\n");
    expect(ics).toContain("DESCRIPTION:Join: https://meet.jit.si/x\\n\\n• One\r\n");
    expect(ics).toContain("ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:a@b.co");
    expect(ics).toContain("TRIGGER:-PT30M");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
  it("builds a mailto link", () => {
    expect(mailtoLink(["a@b.co", "c@d.co"], "Hi there", "x&y")).toBe("mailto:a%40b.co,c%40d.co?subject=Hi%20there&body=x%26y");
  });
});

describe("free time", () => {
  it("finds gaps in working hours", () => {
    const day = new Date(2026, 11, 24);
    const busy = [{ start: new Date(2026, 11, 24, 9, 0).toISOString(), end: new Date(2026, 11, 24, 10, 0).toISOString(), allDay: false }];
    const slots = freeSlotsIn(busy, day, 30, 9, 12, new Date(2026, 11, 23));
    expect(slots.map(([a, b]) => [a.getHours(), b.getHours()])).toEqual([[10, 12]]);
  });
});

describe("join bar timing", () => {
  const now = new Date(2026, 11, 24, 14, 50).getTime();
  const call = ev({ start: new Date(2026, 11, 24, 15, 0).toISOString(), end: new Date(2026, 11, 24, 16, 0).toISOString(), notes: "https://zoom.us/j/1" });
  const plain = ev({ id: "E2", start: new Date(2026, 11, 24, 14, 55).toISOString(), end: new Date(2026, 11, 24, 15, 30).toISOString() });
  it("shows a call from lead minutes before until 10 minutes in", () => {
    const [from, to] = joinWindow(call, 30);
    expect(new Date(from).getHours() * 60 + new Date(from).getMinutes()).toBe(14 * 60 + 30);
    expect(new Date(to).getMinutes()).toBe(10);
    expect(callsFrom([call, plain], false)).toEqual([call]);
    expect(upcomingCall(callsFrom([call, plain], true), now, 30, new Set())?.id).toBe("E2");
    expect(upcomingCall([call], now, 5, new Set())).toBeNull();
    expect(upcomingCall([call], now, 30, new Set([callKey(call)]))).toBeNull();
  });
  it("wakes at the next window, every 10 s while showing", () => {
    expect(nextWake([call], now, 5, false)).toBe(5 * 60_000 + 500);
    expect(nextWake([call], now, 30, true)).toBe(10_000);
    expect(countdown(0)).toBe("now");
    expect(countdown(30)).toBe("<1m");
    expect(countdown(61)).toBe("2m");
  });
});

describe("meeting notes", () => {
  it("makes the page's blocks from the event", () => {
    const e = ev({ start: new Date(2026, 11, 24, 15, 0).toISOString(), end: new Date(2026, 11, 24, 15, 30).toISOString(), notes: "- Budget\nhttps://zoom.us/j/9\n\n• Hiring", attendees: [{ name: "Sam", email: "sam@x.com" }, { name: "", email: "lee@x.com" }] });
    const b = meetingNoteBlocks(e);
    expect(b[0]).toMatchObject({ kind: "event", text: "Sync", ref: "E1" });
    expect(b[1].kind).toBe("callout");
    expect(b[1].color).toBe("blue_bg");
    expect(b[1].text).toContain("Zoom: https://zoom.us/j/9");
    expect(b.filter((x) => x.kind === "bullet").map((x) => x.text).slice(0, 4)).toEqual(["Sam <sam@x.com>", "lee@x.com", "Budget", "Hiring"]);
    expect(b.map((x) => x.kind).slice(-6)).toEqual(["heading2", "bullet", "heading2", "bullet", "heading2", "todo"]);
  });
  it("keys a page per occurrence and sorts newest meeting first", () => {
    const e = ev({ start: "2026-12-24T15:00:00.000Z", end: "2026-12-24T15:30:00.000Z" });
    expect(meetingKey(e)).toBe("meeting:E1@1798124400");
    const a = makeNote("A"); a.events = [meetingKey(e)];
    const b = makeNote("B"); b.events = ["meeting:E9@1798210800"];
    const c = makeNote("C");
    expect(allMeetingNotes({ notes: [a, b, c] }).map((n) => n.title)).toEqual(["B", "A"]);
    expect(meetingStart(a).toISOString()).toBe("2026-12-24T15:00:00.000Z");
  });
  it("lists who Plume invited from the With line of the notes, not as agenda", () => {
    const b = meetingNoteBlocks(ev({ start: "2026-12-24T15:00:00.000Z", end: "2026-12-24T15:30:00.000Z", notes: "Join: https://meet.jit.si/x\n\n\u2022 Launch page\n\nWith: sam@example.com, jems@example.com" }));
    const texts = b.map((x) => x.text);
    expect(texts).toContain("sam@example.com");
    expect(texts).toContain("jems@example.com");
    expect(texts).toContain("Launch page");
    expect(texts.some((t) => t.startsWith("With:"))).toBe(false);
  });
});
