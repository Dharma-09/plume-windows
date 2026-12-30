// Typewriter mode writes into the note's own blocks, so the normal editor shows the same page.
//
// What typewriter mode can change is the run of plain text paragraphs at the end of the page:
// text blocks with no indent, no colour and no line breaks inside. Everything before that run
// (headings, lists, images, tables…) is shown above the paper as already typed and is left alone.
// (Sources/PlumeCore/Typewriter.swift)

import { withoutColor } from "./inline";
import { makeBlock } from "./workspace";
import type { Block } from "./types";
import { trimSpaces } from "./text";

/** Whether typewriter mode can edit this block: a plain paragraph. */
export function isPlainBlock(block: Block): boolean {
  return block.kind === "text" && block.indent === 0 && block.color === "" && !block.text.includes("\n");
}

/** Where the part typewriter mode can edit begins. */
export function typewriterEditableStart(blocks: Block[]): number {
  let start = blocks.length;
  while (start > 0 && isPlainBlock(blocks[start - 1])) start--;
  return start;
}

/** The editable part as one string, a paragraph per line. */
export function typewriterText(blocks: Block[]): string {
  return blocks.slice(typewriterEditableStart(blocks)).map((b) => b.text).join("\n");
}

/** The part above the paper, as plain lines: it is shown but not edited. */
export function typewriterEarlier(blocks: Block[]): string {
  return lines(blocks.slice(0, typewriterEditableStart(blocks))).join("\n");
}

/**
 * Which sheet of paper is in the machine, and what of it was typed before the editable part.
 * Each torn-off sheet ends with a divider, so the sheet in the machine starts after the last one.
 */
export function typewriterSheet(blocks: Block[]): { number: number; earlier: string } {
  const start = typewriterEditableStart(blocks);
  const before = blocks.slice(0, start);
  const breaks = before.filter((b) => b.kind === "divider").length;
  let last = -1;
  for (let i = before.length - 1; i >= 0; i--) if (before[i].kind === "divider") { last = i; break; }
  if (last < 0) return { number: 1, earlier: typewriterEarlier(blocks) };
  return { number: breaks + 1, earlier: lines(blocks.slice(last + 1, start)).join("\n") };
}

/**
 * The page after the sheet in the machine is torn off: a divider ends it, and an empty
 * paragraph starts the next. Empty paragraphs left at the end of the sheet are dropped.
 */
export function typewriterTear(blocks: Block[]): Block[] {
  const result = blocks.slice();
  while (result.length > 0) {
    const last = result[result.length - 1];
    if (isPlainBlock(last) && trimSpaces(last.text) === "") result.pop(); else break;
  }
  if (result.length === 0 || result[result.length - 1].kind === "divider") return [...result, makeBlock("text", "")];
  return [...result, makeBlock("divider", ""), makeBlock("text", "")];
}

/** A sheet already torn off: the blocks between two page breaks. */
export interface TypewriterSheet {
  number: number;
  /** The sheet's blocks as a half-open range of indexes, without the divider that ends it. */
  range: { start: number; end: number };
  /** The sheet as typed lines. */
  text: string;
  /** Only sheets of plain paragraphs can be edited as text; others hold lists, headings and so on. */
  editable: boolean;
  /** Word count of the sheet. */
  words: number;
}

/** The sheets torn off so far, in order. The sheet still in the machine is not one of them. */
export function typewriterSheets(blocks: Block[]): TypewriterSheet[] {
  const end = typewriterEditableStart(blocks);
  const result: TypewriterSheet[] = [];
  let start = 0;
  for (let i = 0; i < end; i++) {
    if (blocks[i].kind !== "divider") continue;
    const part = blocks.slice(start, i);
    const text = lines(part).join("\n");
    result.push({
      number: result.length + 1, range: { start, end: i }, text, editable: part.every(isPlainBlock),
      words: text.split(/\s+/).filter(Boolean).length,
    });
    start = i + 1;
  }
  return result;
}

/** The page with one torn-off sheet's text replaced. Paragraphs keep their blocks (and ids) where they can. */
export function typewriterReplace(sheet: TypewriterSheet, text: string, blocks: Block[]): Block[] {
  if (!sheet.editable || sheet.range.end > blocks.length) return blocks;
  const old = blocks.slice(sheet.range.start, sheet.range.end);
  const fresh = text.split("\n").map((line, i) => ({ ...(i < old.length ? old[i] : makeBlock("text", "")), text: line }));
  const result = blocks.slice();
  result.splice(sheet.range.start, sheet.range.end - sheet.range.start, ...fresh);
  return result;
}

/**
 * The page with its editable part replaced by `text`. Paragraphs keep their block (and its id)
 * where one is there already, so page history and links stay steady while you type.
 */
export function typewriterApply(text: string, blocks: Block[]): Block[] {
  const start = typewriterEditableStart(blocks);
  const old = blocks.slice(start);
  const result = blocks.slice(0, start);
  text.split("\n").forEach((line, i) => {
    result.push({ ...(i < old.length ? old[i] : makeBlock("text", "")), text: line });
  });
  return result;
}

function lines(blocks: Block[]): string[] {
  const out: string[] = [];
  for (const b of blocks) { const l = typewriterLine(b); if (l !== null) out.push(l); }
  return out;
}

/** How an earlier block reads on the paper; null for blocks that do not show (databases, tables of contents). */
export function typewriterLine(block: Block): string | null {
  const text = withoutColor(block.text);
  const pad = "    ".repeat(block.indent);
  switch (block.kind) {
    case "divider": return pad + "* * *";
    case "heading1": case "heading2": case "heading3": return pad + text.toUpperCase();
    case "bullet": case "toggle": return pad + "- " + text;
    case "numbered": return pad + "# " + text;
    case "todo": return pad + (block.checked ? "[x] " : "[ ] ") + text;
    case "quote": case "callout": return pad + "“" + text + "”";
    case "image": return pad + "[picture]";
    case "table": return pad + text.replace(/\t/g, "  |  ");
    case "database": case "toc": return null;
    default: return text === "" ? pad : pad + text;
  }
}
