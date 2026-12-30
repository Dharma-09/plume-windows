import { describe, expect, it } from "vitest";
import { makeBlock } from "@/core/workspace";
import {
  caretPoint, Dice, foxing, geometry, goalProgress, indexAtPoint, layoutText, lineBounds, lineOf, nextFace, nextGoal, paragraphAt, PREF_DEFAULTS,
  readPrefs, sheetFull, sheetPrefix, shortcutFor, shouldRing, sprintLabel, strikeVariance, tornEdge, verticalMove, type TypewriterStyle,
} from "./logic";

const mono = () => 10; // every letter 10 px wide
const style = (o: Partial<TypewriterStyle> = {}): TypewriterStyle => ({ night: false, face: "courier", size: 19, focus: false, machine: true, look: "slim", sheet: "aged", ...o });

describe("prefs", () => {
  it("falls back to the Mac's defaults", () => {
    expect(readPrefs({})).toEqual(PREF_DEFAULTS);
    expect(readPrefs({ "typewriter.size": "big", "typewriter.look": "fancy", "typewriter.face": "mono", "typewriter.sound": false })).toMatchObject({ size: 19, look: "slim", face: "mono", sound: false });
  });
  it("cycles typefaces and goals", () => {
    expect(nextFace("courier")).toBe("typewriter");
    expect(nextFace("mono")).toBe("courier");
    expect(nextGoal(0)).toBe(250);
    expect(nextGoal(1000)).toBe(0);
    expect(nextGoal(333)).toBe(250);
  });
});

describe("dice", () => {
  it("is the Mac's 64-bit LCG, the same every time", () => {
    const a = new Dice(1931), b = new Dice(1931);
    const xs = Array.from({ length: 5 }, () => a.next());
    expect(xs).toEqual(Array.from({ length: 5 }, () => b.next()));
    for (const x of xs) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(1); }
    // first step from 0 is the increment: 1442695040888963407 >> 40
    expect(new Dice(0).next()).toBeCloseTo(Number(1442695040888963407n >> 40n) / 2 ** 24, 12);
  });
  it("strikes each letter the same way by its place", () => {
    expect(strikeVariance(12, 65)).toEqual(strikeVariance(12, 65));
    expect(strikeVariance(12, 65)).not.toEqual(strikeVariance(13, 65));
    for (const v of strikeVariance(99, 0x61)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
  });
});

describe("layout", () => {
  it("wraps at the last space and lets spaces hang", () => {
    const L = layoutText("aaa bbb ccc", 55, mono, 30);
    expect(L.lines.map((l) => [l.start, l.end])).toEqual([[0, 4], [4, 8], [8, 11]]);
    expect(L.lines.map((l) => l.last)).toEqual([false, false, true]);
    // a run of spaces never breaks the line
    expect(layoutText("aaaaaaa      ", 75, mono, 30).lines).toHaveLength(1);
  });
  it("breaks a word longer than the line", () => {
    const L = layoutText("abcdefghij", 45, mono, 30);
    expect(L.lines.map((l) => [l.start, l.end])).toEqual([[0, 4], [4, 8], [8, 10]]);
  });
  it("starts each paragraph on its own line, with an empty one after a final break", () => {
    const L = layoutText("ab\n\ncd\n", 200, mono, 30);
    expect(L.lines.map((l) => [l.start, l.end])).toEqual([[0, 2], [3, 3], [4, 6], [7, 7]]);
  });
  it("puts the caret at a soft wrap on the next line", () => {
    const L = layoutText("aaa bbb", 55, mono, 30);
    expect(lineOf(L, 4)).toBe(1);
    expect(caretPoint(L, 4)).toEqual({ x: 0, y: 45, line: 1 });
    expect(caretPoint(L, 3)).toEqual({ x: 30, y: 15, line: 0 });
    expect(caretPoint(L, 7)).toEqual({ x: 30, y: 45, line: 1 });
  });
  it("finds the letter under a point and moves up and down", () => {
    const L = layoutText("hello\nworld wide", 200, mono, 30);
    expect(indexAtPoint(L, 22, 10)).toBe(2);
    expect(indexAtPoint(L, 500, 40)).toBe(16);
    expect(indexAtPoint(L, -5, 500)).toBe(6);
    expect(verticalMove(L, 2, 1)).toBe(8);
    expect(verticalMove(L, 14, -1)).toBe(5);
    expect(verticalMove(L, 2, -1)).toBe(0);
    expect(verticalMove(L, 8, 1)).toBe(16);
  });
  it("gives the visual line's ends for Home and End", () => {
    const L = layoutText("aaa bbb", 55, mono, 30);
    expect(lineBounds(L, 1)).toEqual({ start: 0, end: 3 });
    expect(lineBounds(L, 5)).toEqual({ start: 4, end: 7 });
  });
  it("knows the paragraph around the caret", () => {
    expect(paragraphAt("one\ntwo\nthree", 5)).toEqual({ start: 4, end: 8 });
    expect(paragraphAt("one\ntwo", 0)).toEqual({ start: 0, end: 4 });
    expect(paragraphAt("one\n", 4)).toEqual({ start: 4, end: 4 });
  });
  it("calls a sheet full at 25 lines", () => {
    const text = Array.from({ length: 25 }, () => "x").join("\n");
    expect(sheetFull(layoutText(text, 200, mono, 30), text)).toBe(true);
    const short = Array.from({ length: 24 }, () => "x").join("\n") + "\n";
    expect(sheetFull(layoutText(short, 200, mono, 30), short)).toBe(false);
  });
  it("rings near the right margin once a line", () => {
    expect(shouldRing(590, 660, 45, -1)).toBe(true);
    expect(shouldRing(590, 660, 45, 45)).toBe(false);
    expect(shouldRing(500, 660, 45, -1)).toBe(false);
  });
});

describe("the sheet in the machine", () => {
  it("heads the first sheet with the title and later ones with their number", () => {
    const blocks = [makeBlock("heading1", "Intro"), makeBlock("text", "typed")];
    expect(sheetPrefix({ title: "My story", blocks })).toBe("MY STORY\n\nINTRO\n\n");
    expect(sheetPrefix({ title: "", blocks: [makeBlock("text", "x")] })).toBe("");
    const later = [makeBlock("text", "page one"), makeBlock("divider", ""), makeBlock("text", "")];
    expect(sheetPrefix({ title: "T", blocks: later })).toBe("- 2 -\n\n");
  });
});

describe("geometry", () => {
  it("puts the slim carriage's line a little below the middle", () => {
    const g = geometry(1000, 800, style(), true);
    expect(g.strikeY).toBe(480);
    expect(g.column).toBe(660);
    expect(g.left).toBe(170);
    expect(g.paperEnd).toBe(518);
    expect(g.photo).toBeNull();
  });
  it("sits the photographed machine low, with the line just above its carriage", () => {
    const g = geometry(1000, 800, style({ look: "classic" }), true);
    expect(g.photo).not.toBeNull();
    expect(g.paperEnd).toBe(g.strikeY + 70);
    expect(g.photo!.y).toBeCloseTo(g.strikeY + 56 - g.photo!.height * 0.105, 6);
  });
  it("lays out the drawn machine and the bare paper", () => {
    expect(geometry(1000, 800, style({ look: "classic" }), false).strikeY).toBe(800 - 262);
    expect(geometry(600, 400, style({ machine: false }), true).strikeY).toBe(200);
    expect(geometry(300, 400, style({ machine: false }), true).column).toBe(280);
  });
});

describe("counts and edges", () => {
  it("counts towards the word goal", () => {
    expect(goalProgress(120, 100, 250)).toMatchObject({ done: 20, met: false, label: "20/250" });
    expect(goalProgress(400, 100, 250)).toMatchObject({ fraction: 1, met: true, label: "goal met" });
    expect(goalProgress(10, -1, 250).done).toBe(10);
  });
  it("shows the sprint's time left", () => {
    expect(sprintLabel(65_000, 0)).toBe("1:05 left");
    expect(sprintLabel(1000, 5000)).toBe("sprint done");
  });
  it("tears a ragged bottom edge, and ages the same fourteen spots", () => {
    const edge = tornEdge(300, 200, 42);
    expect(edge.startsWith("polygon(0px 0px, 300px 0px")).toBe(true);
    expect(edge).toBe(tornEdge(300, 200, 42));
    expect(foxing(500, 900)).toHaveLength(14);
    expect(foxing(500, 900)).toEqual(foxing(500, 900));
  });
});

describe("shortcuts", () => {
  const k = (key: string, o: { shift?: boolean; code?: string } = {}) => ({ key, code: o.code, ctrlKey: true, shiftKey: !!o.shift, altKey: false });
  it("maps the Mac's ⇧⌘ keys to Ctrl+Shift", () => {
    expect(shortcutFor(k("L", { shift: true, code: "KeyL" }))).toBe("night");
    expect(shortcutFor(k("S", { shift: true, code: "KeyS" }))).toBe("sound");
    expect(shortcutFor(k("E", { shift: true }))).toBe("pages");
    expect(shortcutFor(k("="))).toBe("larger");
    expect(shortcutFor(k("+", { shift: true }))).toBe("larger");
    expect(shortcutFor(k("-"))).toBe("smaller");
    expect(shortcutFor(k("0"))).toBe("normal");
    expect(shortcutFor(k("/"))).toBe("keys");
    expect(shortcutFor(k("Enter"))).toBe("tear");
    expect(shortcutFor({ key: "l", ctrlKey: false, shiftKey: true, altKey: false })).toBeNull();
    expect(shortcutFor(k("b"))).toBeNull();
  });
});
