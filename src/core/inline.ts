// Inline styles written as markdown inside a block's text: **bold**, *italic*, `code`, ~~strike~~, [links](https://…)
// and bare https:// addresses. The text keeps its markers, so it stays plain, portable markdown.
// Ranges are NSRange-style UTF-16 offsets. (Sources/PlumeCore/Inline.swift)

import { nsIntersection, nsLocationIn, nsMax, nsReplace, nsSubstring, WORD_CLASS, type NSRange } from "./text";

export type InlineStyle =
  | { kind: "bold" } | { kind: "italic" } | { kind: "code" } | { kind: "strike" }
  | { kind: "link"; url: string }
  /** {red:words} colours the words; {red_bg:words} puts a colour behind them. */
  | { kind: "color"; name: string };

export interface InlineSpan {
  style: InlineStyle;
  /** The styled words, without markers. */
  content: NSRange;
  /** The markers around them, drawn faintly. */
  markers: NSRange[];
}

/** Whether two styles are the same (links by address, colours by name). */
export function sameStyle(a: InlineStyle, b: InlineStyle): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "link" && b.kind === "link") return a.url === b.url;
  if (a.kind === "color" && b.kind === "color") return a.name === b.name;
  return true;
}

const CODE = /`([^`\n]+)`/gu;
const BOLD = /\*\*(?=\S)(.+?)(?<=\S)\*\*/gu;
const ITALIC = new RegExp(String.raw`(?<![\*${WORD_CLASS}])\*(?=[^\s\*])(.+?)(?<=[^\s\*])\*(?![\*${WORD_CLASS}])`, "gu");
const STRIKE = /~~(?=\S)(.+?)(?<=\S)~~/gu;
const LINK = /\[([^\]\n]+)\]\(([^)\s]+)\)/gu;
const BARE = new RegExp(String.raw`(?<![\(\[${WORD_CLASS}])https?://[^\s<>()\[\]]+[^\s<>()\[\].,;:!?'"]`, "gu");

/** The colour names a span can use (add "_bg" for a background). */
export const INLINE_COLORS = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];
const COLOR = /\{((?:gray|brown|orange|yellow|green|blue|purple|pink|red)(?:_bg)?):([^{}\n]+)\}/gu;

function all(re: RegExp, text: string): RegExpMatchArray[] { return Array.from(text.matchAll(re)); }
const rangeOf = (m: RegExpMatchArray): NSRange => ({ location: m.index as number, length: m[0].length });
/** The colour spans alone, outermost markers included, for setting and clearing colour. */
export function colorSpans(text: string): { whole: NSRange; name: string; content: NSRange }[] {
  if (!text.includes("{")) return [];
  return all(COLOR, text).map((m) => {
    const whole = rangeOf(m);
    const name = m[1];
    // the words start after "{name:" and end before "}"
    const content = { location: whole.location + name.length + 2, length: m[2].length };
    return { whole, name, content };
  });
}

/** The text with its colour markers taken out, for markdown other apps read. */
export function withoutColor(text: string): string {
  let out = text;
  for (const span of colorSpans(text).reverse()) out = nsReplace(out, span.whole, nsSubstring(out, span.content));
  return out;
}

/**
 * Colours `range` of `text` (or clears it, with null), first unwrapping any colour it touches.
 * Returns the new text and where the coloured words now are.
 */
export function setColor(name: string | null, text: string, range: NSRange): { text: string; range: NSRange } {
  let out = text;
  let start = range.location, end = nsMax(range);
  // unwrap from the back, so earlier ranges stay put
  for (const span of colorSpans(text).reverse()) {
    const touches = nsIntersection(span.whole, range).length > 0 || (range.length === 0 && nsLocationIn(range.location, span.whole));
    if (!touches) continue;
    const open = span.content.location - span.whole.location;
    out = nsReplace(out, { location: nsMax(span.content), length: 1 }, "");
    out = nsReplace(out, { location: span.whole.location, length: open }, "");
    const shift = (i: number): number => {
      if (i >= nsMax(span.whole)) return i - open - 1;
      if (i > span.whole.location) return Math.max(span.whole.location, Math.min(i - open, nsMax(span.content) - open));
      return i;
    };
    start = shift(start);
    end = shift(end);
  }
  const words = { location: start, length: Math.max(0, end - start) };
  if (name === null || words.length === 0) return { text: out, range: words };
  const opening = `{${name}:`;
  const wrapped = opening + nsSubstring(out, words) + "}";
  return { text: nsReplace(out, words, wrapped), range: { location: start + opening.length, length: words.length } };
}

/** The styled spans of a line. Code first (nothing inside it is styled), then links, colour, bold, strike and italic. */
export function inlineSpans(text: string): InlineSpan[] {
  if (!Array.from(text).some((c) => "*`~[:{".includes(c))) return [];
  const spans: InlineSpan[] = [];
  const taken: NSRange[] = [];
  const free = (r: NSRange): boolean => !taken.some((t) => nsIntersection(t, r).length > 0);

  for (const m of all(CODE, text)) {
    const whole = rangeOf(m), inner = { location: whole.location + 1, length: m[1].length };
    spans.push({ style: { kind: "code" }, content: inner, markers: [{ location: whole.location, length: 1 }, { location: nsMax(whole) - 1, length: 1 }] });
    taken.push(whole);
  }
  for (const m of all(LINK, text)) {
    const whole = rangeOf(m);
    if (!free(whole)) continue;
    const words = { location: whole.location + 1, length: m[1].length };
    spans.push({
      style: { kind: "link", url: m[2] }, content: words,
      markers: [{ location: whole.location, length: 1 }, { location: nsMax(words), length: nsMax(whole) - nsMax(words) }],
    });
    taken.push(whole);
  }
  for (const m of all(BARE, text)) {
    const r = rangeOf(m);
    if (!free(r)) continue;
    spans.push({ style: { kind: "link", url: m[0] }, content: r, markers: [] });
    taken.push(r);
  }
  // colour wraps other styles, so it is not taken: bold inside colour still shows
  for (const m of all(COLOR, text)) {
    const whole = rangeOf(m);
    if (!free(whole)) continue;
    const inner = { location: whole.location + m[1].length + 2, length: m[2].length };
    spans.push({
      style: { kind: "color", name: m[1] }, content: inner,
      markers: [{ location: whole.location, length: inner.location - whole.location }, { location: nsMax(inner), length: 1 }],
    });
  }
  const styles: [RegExp, InlineStyle, number][] = [[BOLD, { kind: "bold" }, 2], [STRIKE, { kind: "strike" }, 2], [ITALIC, { kind: "italic" }, 1]];
  for (const [pattern, style, width] of styles) {
    for (const m of all(pattern, text)) {
      const whole = rangeOf(m);
      if (!free(whole)) continue;
      spans.push({
        style, content: { location: whole.location + width, length: whole.length - 2 * width },
        markers: [{ location: whole.location, length: width }, { location: nsMax(whole) - width, length: width }],
      });
    }
  }
  return spans;
}
