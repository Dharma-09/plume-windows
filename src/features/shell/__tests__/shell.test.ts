import { describe, expect, it } from "vitest";
import { fuzzyScore, fuzzySnippet, rankPalette, type Rankable } from "../fuzzy";
import { parseDeepLink, parseRoute } from "../routes";
import { addTaskTo, tagIdNamed } from "../ops";
import { makeWorkspace } from "@/core";

describe("fuzzyScore", () => {
  it("ranks whole, start, word start, inside, then letters in order", () => {
    const whole = fuzzyScore("Notes", "notes")!;
    const start = fuzzyScore("Notebook", "note")!;
    const word = fuzzyScore("My notes", "note")!;
    const inside = fuzzyScore("Keynotes", "note")!;
    const letters = fuzzyScore("New open task", "nopt")!;
    expect(whole).toBe(1000);
    expect(start).toBe(800 - 8);
    expect(word).toBe(600 - 3);
    expect(inside).toBe(400 - 3);
    expect(letters).toBeGreaterThan(0);
    expect(whole > start && start > word && word > inside && inside > letters).toBe(true);
  });
  it("returns null without a match and 0 for an empty query", () => {
    expect(fuzzyScore("Calendar", "xyz")).toBeNull();
    expect(fuzzyScore("Calendar", "")).toBe(0);
  });
  it("rewards letters next to each other", () => {
    expect(fuzzyScore("a-b-c-d", "abcd")!).toBeLessThan(fuzzyScore("xabcyd", "abcd")!);
  });
  it("ignores spaces in the query when matching letters", () => {
    expect(fuzzyScore("weekly review", "wk rv")).not.toBeNull();
  });
});

describe("fuzzySnippet", () => {
  it("shows words around the match with ellipses", () => {
    const text = "x".repeat(60) + " the quick brown fox " + "y".repeat(80);
    const s = fuzzySnippet(text, "QUICK")!;
    expect(s.startsWith("…")).toBe(true);
    expect(s.endsWith("…")).toBe(true);
    expect(s).toContain("quick");
    expect(fuzzySnippet("short\ntext", "text")).toBe("short text");
    expect(fuzzySnippet("abc", "z")).toBeNull();
  });
});

describe("rankPalette", () => {
  const it_ = (id: string, group: string, title: string, score = 0): Rankable => ({ id, group, title, score });
  const items = [
    it_("p1", "Pages", "Plan", 800), it_("p2", "Pages", "Planner notes", 500), it_("t1", "Tasks", "Plan trip", 790),
    it_("g1", "Go to", "Plume AI"), it_("g2", "Go to", "Calendar"), it_("f1", "Folders", "Plans"), it_("a1", "Actions", "Settings"),
    it_("c1", "Create", "New page “pl”", 0),
  ];
  it("hides folders and tags when nothing is typed", () => {
    expect(rankPalette(items, "").map((i) => i.id)).toEqual(["p1", "p2", "t1", "g1", "g2", "a1", "c1"]);
  });
  it("keeps matching places, puts pages then tasks first, create last", () => {
    const ids = rankPalette(items, "pl").map((i) => i.id);
    expect(ids).toEqual(["p1", "p2", "t1", "g1", "f1", "c1"]);
  });
  it("keeps only the best 40 matches", () => {
    const many = Array.from({ length: 60 }, (_, i) => it_(`p${i}`, "Pages", `Page ${i}`, i));
    const out = rankPalette(many, "page");
    expect(out).toHaveLength(40);
    expect(out[0]!.id).toBe("p59");
  });
});

describe("routes", () => {
  it("parses route strings", () => {
    expect(parseRoute("today")).toEqual({ kind: "section", section: "today" });
    expect(parseRoute("calendar")).toEqual({ kind: "calendar", mode: undefined, day: undefined });
    const c = parseRoute("calendar:week:2026-12-16");
    expect(c && c.kind === "calendar" && c.mode).toBe("week");
    expect(c && c.kind === "calendar" && c.day!.getDate()).toBe(16);
    expect(parseRoute("notes:ABC")).toEqual({ kind: "note", id: "ABC" });
    expect(parseRoute("notes")).toEqual({ kind: "section", section: "notes" });
    expect(parseRoute("settings:license")).toEqual({ kind: "settings", pane: "license" });
    expect(parseRoute("settings")).toEqual({ kind: "settings", pane: undefined });
    expect(parseRoute("ask")).toEqual({ kind: "ask" });
    expect(parseRoute("bogus")).toBeNull();
    expect(parseRoute("event:abc:123")).toEqual({ kind: "event", id: "abc:123" });
    expect(parseRoute("library:meetings")).toEqual({ kind: "library", meetings: true });
    expect(parseRoute("library")).toEqual({ kind: "library", meetings: false });
  });
  it("parses deep links", () => {
    expect(parseDeepLink("plume://add?text=Lunch%20fri%201pm")).toEqual({ kind: "add", text: "Lunch fri 1pm" });
    expect(parseDeepLink("plume://join/AB12CD")).toEqual({ kind: "join", code: "AB12CD", url: "plume://join/AB12CD" });
    expect(parseDeepLink("plume://note/1234#5678")).toEqual({ kind: "note", id: "1234" });
    const w = parseDeepLink("plume://window?mode=month&date=2026-12-01");
    expect(w && w.kind === "calendar" && w.mode).toBe("month");
    expect(parseDeepLink("plume://open")).toEqual({ kind: "open" });
    expect(parseDeepLink("https://example.com")).toBeNull();
  });
});

describe("addTaskTo", () => {
  it("reads priority bangs and #tags", () => {
    const w = makeWorkspace();
    const t = addTaskTo(w, "Call mom #Health !!")!;
    expect(t.title).toBe("Call mom");
    expect(t.priority).toBe(3);
    expect(w.tags.map((x) => x.name)).toEqual(["Health"]);
    expect(t.tags).toEqual([w.tags[0]!.id]);
    expect(tagIdNamed(w, "health")).toBe(w.tags[0]!.id);
    expect(addTaskTo(w, "   ")).toBeNull();
  });
  it("reads a date in the words", () => {
    const w = makeWorkspace();
    const t = addTaskTo(w, "Dentist tomorrow 3pm", new Date(2026, 11, 16, 9))!;
    expect(t.due).toBeTruthy();
    expect(t.hasTime).toBe(true);
    expect(new Date(t.due!).getDate()).toBe(17);
  });
});

import { firstNameOf, pickName } from "../userName";
describe("first name for greetings", () => {
  it("takes the first word and tidies lower-case account names", () => {
    expect(firstNameOf("Sam Patel")).toBe("Sam");
    expect(firstNameOf("sam")).toBe("Sam");
    expect(firstNameOf("john.smith")).toBe("John");
    expect(firstNameOf("  ")).toBe("");
    expect(firstNameOf(undefined)).toBe("");
  });
  it("prefers the Plume profile over the Windows account", () => {
    expect(pickName("Ava Lee", "sam")).toBe("Ava");
    expect(pickName("", "sam")).toBe("Sam");
    expect(pickName(undefined, undefined)).toBe("");
  });
});
