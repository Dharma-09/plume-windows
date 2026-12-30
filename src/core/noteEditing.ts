// Editing a page's blocks: move, split, paste markdown, images, and the changes to several blocks at once
// (Sources/PlumeCore/NoteEditing.swift). All of these change the note in place.

import { isUUID, newId } from "./ids";
import { blockShortcut, makeBlock } from "./workspace";
import { escapeRegExp, type NSRange } from "./text";
import type { Block, BlockKind, Note, UUID, Workspace } from "./types";

/** Whether blocks of this kind hold text you write (not dividers, images, links to other things, tables or bookmarks). */
export function isWriting(kind: BlockKind): boolean {
  switch (kind) {
    case "divider": case "image": case "task": case "event": case "note": case "database": case "page": case "toc": case "table": case "bookmark": return false;
    default: return true;
  }
}

const idSet = (ids: Iterable<UUID>): Set<UUID> => (ids instanceof Set ? ids : new Set(ids));

/** Moves one block just before `target` (to the end for null). False when either id is unknown or they are the same. */
export function moveBlock(note: Note, id: UUID, target: UUID | null): boolean {
  const source = note.blocks.findIndex((b) => b.id === id);
  if (id === target || source < 0 || (target !== null && !note.blocks.some((b) => b.id === target))) return false;
  const [block] = note.blocks.splice(source, 1);
  const at = target === null ? -1 : note.blocks.findIndex((b) => b.id === target);
  note.blocks.splice(at < 0 ? note.blocks.length : at, 0, block);
  return true;
}

/** Moves several blocks, kept in page order, so they land together just before `target` (at the end for null). */
export function moveBlocks(note: Note, ids: Iterable<UUID>, target: UUID | null): boolean {
  const set = idSet(ids);
  if (set.size === 0 || (target !== null && set.has(target))) return false;
  const moving = note.blocks.filter((b) => set.has(b.id));
  if (moving.length === 0) return false;
  note.blocks = note.blocks.filter((b) => !set.has(b.id));
  const at = target === null ? -1 : note.blocks.findIndex((b) => b.id === target);
  note.blocks.splice(at < 0 ? note.blocks.length : at, 0, ...moving);
  return true;
}

/** The selection as offsets into the text, or null when it is not inside it (or splits a surrogate pair). */
function validRange(text: string, sel: NSRange): { lo: number; hi: number } | null {
  const lo = sel.location, hi = sel.location + sel.length;
  if (lo < 0 || sel.length < 0 || hi > text.length) return null;
  const splits = (i: number): boolean => i > 0 && i < text.length && (text.charCodeAt(i) & 0xfc00) === 0xdc00 && (text.charCodeAt(i - 1) & 0xfc00) === 0xd800;
  return splits(lo) || splits(hi) ? null : { lo, hi };
}

/**
 * Splits a block at a selection (UTF-16 offsets), replacing the selected text by `inserting` (lines: the first ends the
 * block, the last starts the tail, any between become blocks of their own). Keeps the original block's identity and
 * metadata. Pasted markdown lines ("- item", "# Title", "- [x] done") become the matching blocks.
 * Return on an empty list item steps out: first a level to the left, then out of the list.
 * Returns the id of the block to put the caret in, or null when nothing could be split.
 */
export function splitBlock(note: Note, id: UUID, selection: NSRange, inserting: string[] = ["", ""]): UUID | null {
  const i = note.blocks.findIndex((b) => b.id === id);
  if (inserting.length <= 1 || i < 0 || !isWriting(note.blocks[i].kind)) return null;
  const range = validRange(note.blocks[i].text, selection);
  if (!range) return null;
  const old = { ...note.blocks[i] };
  const list = ["todo", "bullet", "numbered", "toggle"].includes(old.kind);
  if (list && old.text === "" && inserting.length === 2 && inserting[0] === "" && inserting[1] === "") {
    // Return on an empty list item steps out: first a level to the left, then out of the list
    if (old.indent > 0) note.blocks[i].indent -= 1; else { note.blocks[i].kind = "text"; note.blocks[i].checked = false; }
    return id;
  }
  note.blocks[i].text = old.text.slice(0, range.lo) + inserting[0];
  // Return at the end of an open toggle starts a line inside it, as Notion does
  const intoToggle = old.kind === "toggle" && !old.checked && range.hi === old.text.length;
  const inserted = inserting.slice(1).map((line) => {
    // pasted markdown ("- item", "# Title", "- [x] done") becomes the matching block
    const block = line === "" ? makeBlock(intoToggle ? "text" : list ? old.kind : "text") : parseBlock(line);
    if (line !== "" && block.kind === "text" && list && !intoToggle) block.kind = old.kind;
    block.indent += old.indent + (intoToggle ? 1 : 0);
    return block;
  });
  inserted[inserted.length - 1].text += old.text.slice(range.hi);
  note.blocks.splice(i + 1, 0, ...inserted);
  return inserted[inserted.length - 1].id;
}

/**
 * Puts an image block (`reference` is an attachment id, a data URL or a path) at the caret, splitting the paragraph.
 * Always leaves a place to continue typing; returns that block's id. Passing the note's own id as `id` puts the image first.
 */
export function insertImage(note: Note, reference: string, id: UUID | null | undefined, selection?: NSRange | null): UUID {
  const image = makeBlock("image", "", reference);
  const tail = makeBlock();
  if (id === note.id) {
    note.blocks.unshift(image);
    if (note.blocks.length > 1 && isWriting(note.blocks[1].kind)) return note.blocks[1].id;
    note.blocks.splice(1, 0, tail);
    return tail.id;
  }
  const i = id ? note.blocks.findIndex((b) => b.id === id) : -1;
  if (i < 0) {
    note.blocks.push(image, tail);
    return tail.id;
  }
  const old = note.blocks[i];
  const range = selection && isWriting(old.kind) ? validRange(old.text, selection) : null;
  if (range) {
    const prefix = old.text.slice(0, range.lo);
    tail.text = old.text.slice(range.hi);
    if (prefix === "") {
      if (tail.text !== "") { tail.kind = old.kind; tail.checked = old.checked; }
      note.blocks.splice(i, 1, image, tail);
      return tail.id;
    }
    old.text = prefix;
  } else if (old.kind === "text" && old.text === "") {
    note.blocks.splice(i, 0, image);
    return old.id;
  }
  note.blocks.splice(i + 1, 0, image, tail);
  return tail.id;
}

/** A line of markdown as a block: its kind from the marker, its depth from leading spaces (two to a level, a tab is two). */
export function parseBlock(line: string): Block {
  let n = 0, depth = 0;
  while (n < line.length && (line[n] === " " || line[n] === "\t")) { depth += line[n] === "\t" ? 2 : 1; n++; }
  depth = Math.trunc(depth / 2);
  const body = line.slice(n);
  const block = makeBlock("text", body);
  const todo = checkedTodo(body);
  const shortcut = blockShortcut(body);
  const dot = body.indexOf(".");
  if (todo) { block.kind = "todo"; block.checked = todo[0]; block.text = todo[1]; }
  else if (shortcut) { block.kind = shortcut[0]; block.text = shortcut[1]; }
  else if (dot > 0 && /^\p{N}+$/u.test(body.slice(0, dot)) && body.slice(dot).startsWith(". ")) {
    block.kind = "numbered";
    block.text = body.slice(dot + 2);
  }
  block.indent = Math.min(depth, 8);
  return block;
}

/** "- [x] done" and "- [ ] open", as markdown writes to-dos: [checked, text], or null. */
export function checkedTodo(line: string): [boolean, string] | null {
  const markers: [string, boolean][] = [["- [x] ", true], ["- [X] ", true], ["- [ ] ", false], ["* [x] ", true], ["* [ ] ", false]];
  for (const [marker, done] of markers) if (line.startsWith(marker)) return [done, line.slice(marker.length)];
  return null;
}

// ---- changes to several blocks at once

/** The chosen ids in page order. */
export function orderedIds(note: Note, ids: Iterable<UUID>): UUID[] {
  const set = idSet(ids);
  return note.blocks.map((b) => b.id).filter((id) => set.has(id));
}

/** Removes the blocks and returns the block to land on afterwards. A page always keeps one block. */
export function removeBlocks(note: Note, ids: Iterable<UUID>): UUID {
  const set = idSet(ids);
  const idx = note.blocks.findIndex((b) => set.has(b.id));
  const first = idx < 0 ? 0 : idx;
  note.blocks = note.blocks.filter((b) => !set.has(b.id));
  if (note.blocks.length === 0) note.blocks = [makeBlock()];
  return note.blocks[Math.max(0, Math.min(first, note.blocks.length) - 1)].id;
}

/** Copies each block just after the last of them; returns the copies' ids. */
export function duplicateBlocks(note: Note, ids: Iterable<UUID>): UUID[] {
  const set = idSet(ids);
  let last = -1;
  note.blocks.forEach((b, i) => { if (set.has(b.id)) last = i; });
  if (last < 0) return [];
  const copies = note.blocks.filter((b) => set.has(b.id)).map((b) => ({ ...b, id: newId() }));
  note.blocks.splice(last + 1, 0, ...copies);
  return copies.map((b) => b.id);
}

/** Moves the blocks one place up (-1) or down (1) as a group, past the neighbour outside it. False when they cannot move. */
export function shiftBlocks(note: Note, ids: Iterable<UUID>, step: number): boolean {
  const set = idSet(ids);
  const picked = note.blocks.map((b, i) => (set.has(b.id) ? i : -1)).filter((i) => i >= 0);
  if (picked.length === 0) return false;
  const lo = picked[0], hi = picked[picked.length - 1];
  if (step < 0) {
    if (lo <= 0) return false;
    const [neighbour] = note.blocks.splice(lo - 1, 1);
    note.blocks.splice(hi, 0, neighbour);
  } else {
    if (hi >= note.blocks.length - 1) return false;
    const [neighbour] = note.blocks.splice(hi + 1, 1);
    note.blocks.splice(lo, 0, neighbour);
  }
  return true;
}

/** Nests blocks one level in or out. A block can sit at most one level deeper than the one above it. */
export function indentBlocks(note: Note, ids: Iterable<UUID>, step: number): void {
  const set = idSet(ids);
  note.blocks.forEach((b, i) => {
    if (!set.has(b.id)) return;
    const ceiling = i === 0 ? 0 : note.blocks[i - 1].indent + 1;
    b.indent = Math.max(0, Math.min(b.indent + step, ceiling, 8));
  });
}

/** Turns blocks into another kind, keeping their words. A heading's fold never becomes a to-do's tick. */
export function turnBlocks(note: Note, ids: Iterable<UUID>, kind: BlockKind): void {
  const set = idSet(ids);
  const level = (k: BlockKind): boolean => k === "heading1" || k === "heading2" || k === "heading3";
  for (const b of note.blocks) {
    if (!set.has(b.id) || !isWriting(b.kind)) continue;
    if (b.kind !== kind && (b.kind === "todo" || kind === "todo")) b.checked = false;
    if (level(b.kind) || level(kind) || kind === "toggle") b.checked = false;
    b.kind = kind;
  }
}

/** Where a numbered item counts from: its run of numbered siblings at the same depth (0 for a block that is not numbered). */
export function numberAt(note: Note, i: number): number {
  const blocks = note.blocks;
  if (i < 0 || i >= blocks.length || blocks[i].kind !== "numbered") return 0;
  const depth = blocks[i].indent;
  let n = 1, j = i - 1;
  while (j >= 0) {
    if (blocks[j].indent > depth) { j--; continue; }
    if (blocks[j].indent !== depth || blocks[j].kind !== "numbered") break;
    n++; j--;
  }
  return n;
}

// ---- links between pages

/** Keeps the words of "[Title](plume://note/id)" links in step with the page's title. Returns how many blocks changed. */
export function relabelLinks(ws: Workspace, id: UUID, title: string): number {
  const address = `plume://note/${id}`;
  const label = (title === "" ? "Untitled" : title).replace(/\[/g, "(").replace(/\]/g, ")");
  const pattern = new RegExp(String.raw`\[[^\]\n]*\]\(` + escapeRegExp(address) + String.raw`\)`, "g");
  const link = `[${label}](${address})`;
  let changed = 0;
  for (const n of ws.notes) {
    for (const b of n.blocks) {
      if (!b.text.includes(address)) continue;
      const next = b.text.replace(pattern, () => link);
      if (next !== b.text) { b.text = next; changed++; }
    }
  }
  return changed;
}

/** Pages that link to `id`: by a link block or an inline "plume://note/…" link. */
export function backlinks(ws: Workspace, id: UUID): Note[] {
  return ws.notes.filter((note) => note.id !== id && note.blocks.some((b) =>
    ((b.kind === "note" || b.kind === "page") && b.ref === id) || b.text.includes(`plume://note/${id}`)));
}

// ---- image attachments (the files themselves are the platform layer's business)

/** The file name an image attachment is stored under ("<UUID>.png" next to the workspace), or null if `ref` is not an attachment id (so "../x" never escapes). */
export function attachmentFileName(ref: string | null | undefined): string | null {
  return isUUID(ref) ? `${ref.toUpperCase()}.png` : null;
}

/** The attachment ids image blocks of the workspace point to. */
export function attachmentRefs(ws: Workspace): string[] {
  const refs = new Set<string>();
  for (const n of ws.notes) for (const b of n.blocks) if (b.kind === "image" && b.ref) refs.add(b.ref);
  return [...refs];
}

