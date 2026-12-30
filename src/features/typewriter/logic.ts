// Pure helpers for typewriter mode (no React, no DOM): the look, the page's layout on the paper, the machine's
// geometry and the little numbers the page shows. Port of the logic in Sources/Plume/TypewriterMode.swift.
import type { Note } from "@/core/types";
import { typewriterSheet } from "@/core/typewriter";
import { noteWordCount } from "@/core/pages";

// ---------- settings ----------

/** The settings typewriter mode reads, kept in prefs `extra` under "typewriter.*" (the Mac's UserDefaults keys). */
export interface TypewriterPrefs {
  theme: "auto" | "day" | "night";
  face: string;
  sound: boolean;
  size: number;
  focus: boolean;
  machine: boolean;
  look: "slim" | "classic";
  paper: string;
  goal: number;
  pages: boolean;
}

export const PREF_DEFAULTS: TypewriterPrefs = {
  theme: "auto", face: "courier", sound: true, size: 19, focus: false, machine: true, look: "slim", paper: "aged", goal: 0, pages: true,
};

/** Reads the "typewriter.*" keys out of prefs `extra`, falling back to the Mac's defaults for anything missing or malformed. */
export function readPrefs(extra: Record<string, unknown>): TypewriterPrefs {
  const pick = <K extends keyof TypewriterPrefs>(key: K, ok: (v: unknown) => boolean): TypewriterPrefs[K] => {
    const v = extra["typewriter." + key];
    return (ok(v) ? v : PREF_DEFAULTS[key]) as TypewriterPrefs[K];
  };
  const str = (v: unknown) => typeof v === "string";
  const bool = (v: unknown) => typeof v === "boolean";
  const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  return {
    theme: pick("theme", (v) => v === "auto" || v === "day" || v === "night"),
    face: pick("face", (v) => str(v) && FACES.some(([k]) => k === v)),
    sound: pick("sound", bool),
    size: pick("size", num),
    focus: pick("focus", bool),
    machine: pick("machine", bool),
    look: pick("look", (v) => v === "slim" || v === "classic"),
    paper: pick("paper", (v) => str(v) && SHEETS.some(([k]) => k === v)),
    goal: pick("goal", num),
    pages: pick("pages", bool),
  };
}

export const SHEETS: [string, string][] = [["aged", "Aged parchment"], ["flowers", "Aged with dried flowers"], ["cream", "Cream"], ["white", "White bond"], ["kraft", "Kraft"]];
export const FACES: [string, string][] = [["courier", "Courier"], ["typewriter", "American Typewriter"], ["mono", "Monospaced"]];
export const GOALS = [0, 250, 500, 750, 1000];
export const SIZE_MIN = 13, SIZE_MAX = 30, SIZE_NORMAL = 19;

export const nextFace = (face: string) => FACES[(Math.max(0, FACES.findIndex(([k]) => k === face)) + 1) % FACES.length][0];
export const nextGoal = (goal: number) => GOALS[(Math.max(0, GOALS.indexOf(goal)) + 1) % GOALS.length];

// ---------- the look ----------

/** Day is grey-white paper in daylight; night is dark paper under a warm lamp. */
export interface TypewriterStyle {
  night: boolean; face: string; size: number; focus: boolean; machine: boolean; look: string; sheet: string;
}
export const isSlim = (s: TypewriterStyle) => s.machine && s.look === "slim";

const hex = (n: number) => "#" + n.toString(16).padStart(6, "0");
export function rgba(hexColor: string, alpha: number): string {
  const n = parseInt(hexColor.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${+alpha.toFixed(4)})`;
}

/** Old typewriter stock: cream wood-pulp paper by day; the same sheet in lamplight at night. */
export function paperColor(s: TypewriterStyle): string {
  switch (s.sheet === "flowers" ? "aged" : s.sheet) {
    case "aged": return hex(s.night ? 0x2f271c : 0xe8d6b4);
    case "white": return hex(s.night ? 0x27272a : 0xf6f4ee);
    case "kraft": return hex(s.night ? 0x30251a : 0xc9aa80);
    default: return hex(s.night ? 0x2b2620 : 0xeee5cf);
  }
}
/** How far the age goes: stains in the sheet and darkened edges. Aged paper most, white bond least. */
export function paperAge(sheet: string): number {
  switch (sheet) { case "aged": case "flowers": return 2.4; case "white": return 0.35; case "kraft": return 1.3; default: return 1; }
}
export const inkColor = (s: TypewriterStyle) => hex(s.night ? 0xede2cc : 0x1f1a16);
/** What shows around the sheet: the room behind the machine. */
export const backdropColor = (s: TypewriterStyle) => hex(s.night ? 0x161513 : 0xa59f94);
/** The machine's enamel: seafoam by day, black gloss by night. */
export const enamelColor = (s: TypewriterStyle) => hex(s.night ? 0x1e1e20 : 0x6f9b8d);
export const caretColor = (s: TypewriterStyle) => hex(s.night ? 0xff8f5a : 0xb23a2e);
/** What's around the machine when the window is wider than a note. */
export const deskColor = (night: boolean) => (night ? "rgb(18, 17, 15)" : "rgb(209, 204, 194)");

/** The CSS font for a face. The Mac's Courier is set a point larger, its monospaced system font two smaller. */
export function fontFor(face: string, size: number): { family: string; px: number } {
  switch (face) {
    case "courier": return { family: `"Courier New", Courier, "Nimbus Mono PS", monospace`, px: size + 1 };
    case "mono": return { family: `"Cascadia Mono", Consolas, "SF Mono", monospace`, px: size - 2 };
    default: return { family: `"American Typewriter", "Courier Prime", "Courier New", Courier, monospace`, px: size };
  }
}
export const fontCss = (face: string, size: number) => { const f = fontFor(face, size); return `${f.px}px ${f.family}`; };
/** Double-spaced, as typed on a machine (the Mac's lineHeightMultiple 1.75 over the font's own line height). */
export const lineHeightFor = (px: number) => Math.round(glyphHeightFor(px) * 1.75);
/** The font's own line height. AppKit puts a multiple's extra space above the letters, so they sit at the bottom of
 *  each double-spaced line, this tall. */
export const glyphHeightFor = (px: number) => Math.round(px * 1.15);

// ---------- the seeded dice the Mac draws with ----------

const MASK = (1n << 64n) - 1n;
const MUL = 6364136223846793005n, ADD = 1442695040888963407n;

/** The Mac's 64-bit LCG, returning 0..<1 from the top 24 bits (`Dice` / `roll()` in TypewriterMode.swift). */
export class Dice {
  private seed: bigint;
  constructor(seed: number | bigint) { this.seed = BigInt(seed) & MASK; }
  next(): number { this.seed = (this.seed * MUL + ADD) & MASK; return Number(this.seed >> 40n) / 16777216; }
  /** The raw 64-bit state after one step (the torn edge reads bits straight off it). */
  step(): bigint { this.seed = (this.seed * MUL + ADD) & MASK; return this.seed; }
}

/** Each letter is struck a little differently: lighter or heavier ink, a hair higher or lower. It depends on the
 *  letter's place, so the page looks the same each time it opens. Returns a, b, c in 0...1. */
export function strikeVariance(index: number, code: number): [number, number, number] {
  let h = ((BigInt(index) * 2654435761n) & MASK) ^ ((BigInt(code) * 40503n) & MASK);
  h ^= h >> 13n; h = (h * 0x5bd1e995n) & MASK; h ^= h >> 15n;
  return [Number(h & 0xffn) / 255, Number((h >> 8n) & 0xffn) / 255, Number((h >> 16n) & 0xffn) / 255];
}

// ---------- the page's text on the paper ----------

/** What's already on the sheet in the machine: on the first sheet the title and anything typewriter mode can't edit;
 *  on later sheets the page number, typed at the top as on a manuscript. */
export function sheetPrefix(note: Pick<Note, "title" | "blocks">): string {
  const sheet = typewriterSheet(note.blocks);
  const head = sheet.number === 1 ? note.title.toUpperCase() : `- ${sheet.number} -`;
  const parts = [head, sheet.earlier].filter((p) => p !== "");
  return parts.length === 0 ? "" : parts.join("\n\n") + "\n\n";
}

export interface Line {
  /** Index of the first character in the whole string (prefix + text). */
  start: number;
  /** One past the last character on the line (a line break is never part of a line). */
  end: number;
  /** Left edge of each character and of the end, from the line's start: `xs.length === end - start + 1`. */
  xs: number[];
  /** True when the line ends a paragraph; false when the paragraph runs on (a soft wrap). */
  last: boolean;
}

export interface Layout { lines: Line[]; lineHeight: number; length: number }

/** Lays the text out in a column `width` wide, word-wrapped as AppKit does: a line breaks after a run of spaces,
 *  spaces hang past the margin, and a word longer than the line is broken where it runs out. */
export function layoutText(text: string, width: number, measure: (ch: string) => number, lineHeight: number): Layout {
  const lines: Line[] = [];
  let index = 0;
  for (const para of text.split("\n")) {
    let start = index, x = 0, xs: number[] = [0], breakAt = -1;
    for (let i = 0; i < para.length; i++) {
      const ch = para[i], w = measure(ch), at = index + i;
      if (ch !== " " && ch !== "\t" && x + w > width && at > start) {
        if (breakAt > start) {
          // carry the word after the last space onto the next line
          const keep = breakAt - start;
          lines.push({ start, end: breakAt, xs: xs.slice(0, keep + 1), last: false });
          const shift = xs[keep];
          xs = xs.slice(keep).map((v) => v - shift);
          start = breakAt; x = xs[xs.length - 1];
        } else {
          lines.push({ start, end: at, xs, last: false });
          start = at; x = 0; xs = [0];
        }
        breakAt = -1;
      }
      x += w; xs.push(x);
      if (ch === " " || ch === "\t") breakAt = at + 1;
    }
    lines.push({ start, end: index + para.length, xs, last: true });
    index += para.length + 1;
  }
  return { lines, lineHeight, length: text.length };
}

/** Which line the caret at `index` is on: at a soft wrap, the start of the next line. */
export function lineOf(layout: Layout, index: number): number {
  let lo = 0, hi = layout.lines.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (layout.lines[mid].start <= index) lo = mid; else hi = mid - 1; }
  return lo;
}

/** The caret's left edge and its line's middle, from the column's top left (padding not included). */
export function caretPoint(layout: Layout, index: number): { x: number; y: number; line: number } {
  const line = lineOf(layout, index), l = layout.lines[line];
  const k = Math.max(0, Math.min(l.xs.length - 1, index - l.start));
  return { x: l.xs[k], y: line * layout.lineHeight + layout.lineHeight / 2, line };
}

/** The index nearest to `x` on line `line`. On a soft-wrapped line the caret stays before the wrap. */
export function indexAtX(layout: Layout, line: number, x: number): number {
  const l = layout.lines[Math.max(0, Math.min(layout.lines.length - 1, line))];
  let best = 0, dist = Infinity;
  for (let k = 0; k < l.xs.length; k++) { const d = Math.abs(l.xs[k] - x); if (d < dist) { dist = d; best = k; } }
  if (!l.last && best === l.xs.length - 1 && best > 0) best -= 1;
  return l.start + best;
}

/** The index under a point in the column (x from the column's left, y from its top). */
export function indexAtPoint(layout: Layout, x: number, y: number): number {
  return indexAtX(layout, Math.floor(y / layout.lineHeight), x);
}

/** The caret one line up (-1) or down (+1), keeping its place across the line. */
export function verticalMove(layout: Layout, index: number, dir: -1 | 1, goalX?: number): number {
  const { x, line } = caretPoint(layout, index);
  const to = line + dir;
  if (to < 0) return 0;
  if (to >= layout.lines.length) return layout.length;
  return indexAtX(layout, to, goalX ?? x);
}

/** Where the caret's visual line starts and ends (Home and End). */
export function lineBounds(layout: Layout, index: number): { start: number; end: number } {
  const l = layout.lines[lineOf(layout, index)];
  return { start: l.start, end: l.last || l.end === l.start ? l.end : Math.max(l.start, l.end - 1) };
}

/** The paragraph around `index` as a half-open range (focus fades every paragraph but this one). */
export function paragraphAt(text: string, index: number): { start: number; end: number } {
  const start = text.lastIndexOf("\n", index - 1) + 1;
  const nl = text.indexOf("\n", index);
  return { start, end: nl < 0 ? text.length : nl + 1 };
}

/** Whether the sheet in the machine is full: about 25 double-spaced lines, as on a real page. The empty line
 *  after a final line break (AppKit's extra line fragment) doesn't count. */
export function sheetFull(layout: Layout, text: string): boolean {
  const extra = text === "" || text.endsWith("\n") ? 1 : 0;
  return layout.lines.length - extra >= 25;
}

/** Rings once per line when the caret gets near the right margin, like a real machine. */
export function shouldRing(caretX: number, column: number, caretY: number, bellLine: number): boolean {
  return caretX > column * 0.88 && caretY !== bellLine;
}

// ---------- the machine's geometry ----------

/** The photographed machine: how far down the photo its carriage's top is, the gap from the typed line down to it,
 *  how much of the photo shows, and its height over its width. */
export const PHOTO = { carriageTop: 0.105, gap: 56, shown: 0.5, aspect: 1878 / 2800 };
/** The slim carriage: from the middle of the typed line down to the top of the rail. */
export const SLIM_BELOW = 38;
/** The type guide's width. */
export const GUIDE_WIDTH = 90;

export interface Geometry {
  /** Where the middle of the line being typed sits, from the top. */
  strikeY: number;
  /** The text column's width and its left edge. */
  column: number; left: number;
  /** Where the paper ends, from the top (it disappears into the machine). */
  paperEnd: number;
  /** The photo's frame when the photographed machine shows. */
  photo: { x: number; y: number; width: number; height: number } | null;
}

export function geometry(width: number, height: number, style: TypewriterStyle, photoAvailable: boolean): Geometry {
  const slim = isSlim(style);
  const usesPhoto = style.machine && !slim && photoAvailable;
  // the photographed machine's height: big, as if you sat at it, with only its top half in the window
  const photoHeight = Math.min(Math.min(width, 1100) * PHOTO.aspect, height * 0.44 / PHOTO.shown);
  let strikeY: number;
  if (slim) strikeY = Math.max(150, Math.round(height * 0.6));
  else if (usesPhoto) strikeY = Math.round(height - photoHeight * (PHOTO.shown - PHOTO.carriageTop) - PHOTO.gap);
  else strikeY = height < 520 ? Math.round(height * 0.5) : height - Math.min(262, Math.round(height * 0.36));
  const column = usesPhoto ? Math.round(Math.min(660, Math.max(280, photoHeight / PHOTO.aspect * 0.62))) : Math.min(660, Math.max(280, width - 140));
  const left = Math.max(24, Math.round((width - column) / 2));
  const paperEnd = Math.min(height, usesPhoto ? strikeY + 70 : slim ? strikeY + SLIM_BELOW : height);
  let photo: Geometry["photo"] = null;
  if (usesPhoto) {
    const pw = photoHeight / PHOTO.aspect;
    photo = { x: Math.round((width - pw) / 2), y: strikeY + PHOTO.gap - photoHeight * PHOTO.carriageTop, width: pw, height: photoHeight };
  }
  return { strikeY, column, left, paperEnd, photo };
}

// ---------- the counts in the corner ----------

export const wordCount = (note: Pick<Note, "blocks">) => noteWordCount(note as Note);

/** Words written since the goal was set, and how it reads. */
export function goalProgress(words: number, startWords: number, goal: number): { done: number; fraction: number; met: boolean; label: string } {
  const done = Math.max(0, words - Math.max(0, startWords));
  const met = done >= goal;
  return { done, fraction: goal > 0 ? Math.min(1, done / goal) : 0, met, label: met ? "goal met" : `${done}/${goal}` };
}

/** "12:05 left", or "sprint done" when the time is up. */
export function sprintLabel(end: number, now: number): string {
  const left = Math.max(0, Math.floor((end - now) / 1000));
  return left === 0 ? "sprint done" : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} left`;
}

export const SPRINT_MS = 15 * 60 * 1000;

/** The torn bottom edge of a sheet pulled out, as a CSS clip-path polygon over a box `width` × `height`. */
export function tornEdge(width: number, height: number, seed: number): string {
  const d = new Dice(seed);
  const pts: string[] = ["0px 0px", `${width}px 0px`];
  let x = width;
  while (x > 0) {
    const s = d.step();
    const jag = Number(s >> 59n);
    pts.push(`${x.toFixed(1)}px ${(height - 2 - jag).toFixed(1)}px`);
    x -= 5 + Number((s >> 40n) & 7n);
  }
  pts.push(`0px ${height - 4}px`);
  return `polygon(${pts.join(", ")})`;
}

/** The foxing spots that age brings up near a sheet's edges: the same fourteen every time. */
export function foxing(sheetWidth: number, sheetHeight: number): { x: number; y: number; r: number }[] {
  const d = new Dice(4711);
  const spots: { x: number; y: number; r: number }[] = [];
  for (let i = 0; i < 14; i++) {
    const side = d.next() > 0.5, along = d.next(), r = 1.5 + d.next() * 4;
    const x = side ? 6 + d.next() * 40 : sheetWidth - 6 - d.next() * 40;
    const y = 20 + along * Math.min(sheetHeight - 40, 1400);
    spots.push({ x, y, r });
  }
  return spots;
}

// ---------- shortcuts ----------

export const SHORTCUTS: [string, string][] = [
  ["Esc", "Back to the editor"], ["Ctrl+Shift+L", "Day or night"], ["Ctrl+Shift+S", "Key sounds on or off"],
  ["Ctrl+Shift+F", "Next typeface"], ["Ctrl++  Ctrl+−  Ctrl+0", "Larger, smaller, normal type"],
  ["Ctrl+Enter", "Tear off the page; a full one comes out by itself"], ["Ctrl+Shift+D", "Focus: fade all but this line"], ["Ctrl+Shift+M", "Show or hide the machine"],
  ["Ctrl+Shift+G", "Word goal: 250, 500, 750, 1000, off"], ["Ctrl+Shift+R", "Start or stop a 15 minute sprint"],
  ["Ctrl+Shift+E", "Show or hide the finished pages"], ["Ctrl+/", "Show these shortcuts"],
];

export type ShortcutAction = "night" | "sound" | "face" | "larger" | "smaller" | "normal" | "focus" | "machine" | "goal" | "sprint" | "keys" | "pages" | "tear";

/** Which typewriter shortcut a key press is, if any. */
export function shortcutFor(e: { key: string; code?: string; ctrlKey: boolean; metaKey?: boolean; shiftKey: boolean; altKey: boolean }): ShortcutAction | null {
  const ctrl = e.ctrlKey || !!e.metaKey;
  if (!ctrl || e.altKey) return null;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (key === "Enter") return "tear";
  if (e.shiftKey) {
    switch (e.code ?? "") {
      case "KeyL": return "night"; case "KeyS": return "sound"; case "KeyF": return "face"; case "KeyD": return "focus";
      case "KeyM": return "machine"; case "KeyG": return "goal"; case "KeyR": return "sprint"; case "KeyE": return "pages";
    }
    switch (key) {
      case "l": return "night"; case "s": return "sound"; case "f": return "face"; case "d": return "focus";
      case "m": return "machine"; case "g": return "goal"; case "r": return "sprint"; case "e": return "pages";
      case "+": return "larger";
    }
    return null;
  }
  switch (key) {
    case "=": case "+": return "larger";
    case "-": return "smaller";
    case "0": return "normal";
    case "/": return "keys";
  }
  return null;
}
