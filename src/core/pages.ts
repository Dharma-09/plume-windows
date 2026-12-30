// Pages inside pages, folding headings, templates, trash, tables, bookmarks and page history: what makes a note work
// like a small wiki (Sources/PlumeCore/Pages.swift).

import { nowISO, toISO, tryParseDate } from "./dates";
import { formatWeekdayMonthDay } from "./format";
import { newId } from "./ids";
import { deepClone, escapeRegExp, trimAll } from "./text";
import type { Block, BlockKind, Note, NoteVersion, TrashedNote, UUID, Workspace } from "./types";
import { getNote, makeBlock } from "./workspace";
import { isWriting } from "./noteEditing";

/** 1, 2 or 3 for headings; null for everything else. */
export function headingLevel(kind: BlockKind): 1 | 2 | 3 | null {
  switch (kind) { case "heading1": return 1; case "heading2": return 2; case "heading3": return 3; default: return null; }
}

/**
 * Blocks hidden under a folded heading: everything after it up to the next heading of the same level or higher.
 * Folded toggles hide the more-indented blocks right under them. Returns the ids of the hidden blocks.
 */
export function hiddenBlocks(note: Note): Set<UUID> {
  const hidden = new Set<UUID>();
  let foldedAt: number | null = null;
  let toggleAt: number | null = null;
  for (const block of note.blocks) {
    if (toggleAt !== null) {
      if (block.indent > toggleAt) { hidden.add(block.id); continue; }
      toggleAt = null;
    }
    const level = headingLevel(block.kind);
    if (level !== null) {
      if (foldedAt !== null && level > foldedAt) { hidden.add(block.id); continue; }
      foldedAt = block.checked ? level : null;
    } else if (foldedAt !== null) {
      hidden.add(block.id);
      continue;
    }
    if (block.kind === "toggle" && block.checked) toggleAt = block.indent;
  }
  return hidden;
}

/** The headings, in order, for a table of contents (empty headings left out). */
export function noteHeadings(note: Note): Block[] {
  return note.blocks.filter((b) => headingLevel(b.kind) !== null && b.text !== "");
}

/** Words in the page's writing blocks. */
export function noteWordCount(note: Note): number {
  return note.blocks.filter((b) => isWriting(b.kind)).reduce((total, b) => total + b.text.split(/\s+/).filter(Boolean).length, 0);
}

// ---- the page tree

/** Pages directly inside `id`, or the top-level pages when `id` is null. A page whose parent was lost counts as top-level. */
export function childrenOf(ws: Workspace, id: UUID | null | undefined): Note[] {
  if (id) return ws.notes.filter((n) => n.parent === id);
  return ws.notes.filter((n) => (n.parent ? getNote(ws, n.parent) === undefined : true));
}

/** The pages above `id`, outermost first. Stops at a loop rather than spinning. */
export function ancestorsOf(ws: Workspace, id: UUID): Note[] {
  const chain: Note[] = [];
  const seen = new Set<UUID>([id]);
  let next = getNote(ws, id)?.parent;
  while (next && !seen.has(next)) {
    const page = getNote(ws, next);
    if (!page) break;
    chain.unshift(page);
    seen.add(next);
    next = page.parent;
  }
  return chain;
}

/** Whether `id` is `ancestor` or sits somewhere inside it. */
export function isInside(ws: Workspace, id: UUID, ancestor: UUID): boolean {
  return id === ancestor || ancestorsOf(ws, id).some((n) => n.id === ancestor);
}

/** Removes a page. Its sub-pages move up to its parent instead of disappearing with it. */
export function removeNote(ws: Workspace, id: UUID): void {
  const parent = getNote(ws, id)?.parent;
  for (const n of ws.notes) {
    if (n.parent === id) { if (parent) n.parent = parent; else delete n.parent; }
  }
  ws.notes = ws.notes.filter((n) => n.id !== id);
  ws.recent = ws.recent.filter((x) => x !== id);
}

/** A copy of a page beside the original (inserted just before it), with fresh block ids. Returns the copy. */
export function duplicateNote(ws: Workspace, id: UUID): Note | undefined {
  const i = ws.notes.findIndex((n) => n.id === id);
  if (i < 0) return undefined;
  const copy = deepClone(ws.notes[i]);
  copy.id = newId();
  copy.title = copy.title === "" ? "" : copy.title + " (copy)";
  copy.blocks = copy.blocks.map((b) => ({ ...b, id: newId() }));
  copy.favorite = false;
  copy.created = nowISO();
  copy.updated = nowISO();
  ws.notes.splice(i, 0, copy);
  return copy;
}

// ---- built-in page templates

/** Ready-made pages to start from. */
export type NoteTemplate = "meeting" | "journal" | "project" | "weekly" | "reading" | "todo";
export const NOTE_TEMPLATES: NoteTemplate[] = ["meeting", "journal", "project", "weekly", "reading", "todo"];

export function noteTemplateTitle(t: NoteTemplate): string {
  switch (t) {
    case "meeting": return "Meeting notes"; case "journal": return "Daily journal"; case "project": return "Project brief";
    case "weekly": return "Weekly review"; case "reading": return "Reading notes"; case "todo": return "To-do list";
  }
}
export function noteTemplateIcon(t: NoteTemplate): string {
  switch (t) {
    case "meeting": return "🗣️"; case "journal": return "📔"; case "project": return "🎯"; case "weekly": return "🗓️"; case "reading": return "📚"; case "todo": return "✅";
  }
}

/** The blocks a built-in template starts a page with (`day` is today as words, for the journal and meeting date). */
export function noteTemplateBlocks(t: NoteTemplate, day: string): Block[] {
  const b = makeBlock;
  switch (t) {
    case "meeting":
      return [b("callout", day), b("heading2", "Attendees"), b("bullet"), b("heading2", "Agenda"), b("numbered"), b("heading2", "Notes"),
        b("text"), b("heading2", "Action items"), b("todo")];
    case "journal":
      return [b("heading3", "Grateful for"), b("bullet"), b("heading3", "Today's focus"), b("todo"), b("heading3", "Reflection"), b("text")];
    case "project":
      return [b("callout", "One sentence: what this project changes, and for whom."), b("toc"), b("heading2", "Goals"), b("bullet"),
        b("heading2", "Non-goals"), b("bullet"), b("heading2", "Milestones"), b("todo"), b("heading2", "Open questions"), b("bullet")];
    case "weekly":
      return [b("heading2", "Wins"), b("bullet"), b("heading2", "What slipped"), b("bullet"), b("heading2", "Next week"), b("todo"),
        b("divider"), b("quote", "One thing I learned")];
    case "reading":
      return [b("callout", "Author · Year"), b("heading2", "Key ideas"), b("bullet"), b("heading2", "Quotes"), b("quote"), b("heading2", "My take"), b("text")];
    case "todo":
      return [b("todo"), b("todo"), b("todo")];
  }
}

/** Fills an empty page from a built-in template, in place. Keeps the title the person already typed. */
export function applyNoteTemplate(template: NoteTemplate, note: Note, today: Date = new Date()): void {
  const day = formatWeekdayMonthDay(today);
  if (note.title === "") note.title = template === "journal" ? day : noteTemplateTitle(template);
  note.icon = noteTemplateIcon(template);
  note.blocks = noteTemplateBlocks(template, day);
}

// ---- saved templates

/** A copy of this page to save as a template: no place in the tree, no favourite. */
export function noteAsTemplate(note: Note): Note {
  const copy = deepClone(note);
  copy.id = newId();
  delete copy.parent;
  delete copy.folder;
  copy.favorite = false;
  copy.locked = false;
  copy.blocks = copy.blocks.map((b) => ({ ...b, id: newId() }));
  return copy;
}

/**
 * `page` filled from `template`: its blocks (with fresh ids), icon, cover and style; the page keeps its own
 * identity, place and any title already typed. Returns a new page.
 */
export function applyTemplateNote(template: Note, page: Note): Note {
  const out = deepClone(page);
  if (out.title === "") out.title = template.title;
  out.icon = template.icon;
  out.cover = template.cover;
  out.font = template.font;
  out.smallText = template.smallText;
  out.fullWidth = template.fullWidth;
  out.blocks = template.blocks.map((b) => ({ ...deepClone(b), id: newId() }));
  return out;
}

// ---- trash

/** How long a page stays in the trash. */
export const TRASH_DAYS = 30;

/** Moves a page and everything inside it to the trash. */
export function trashNote(ws: Workspace, id: UUID, now: Date = new Date()): void {
  if (!getNote(ws, id)) return;
  const ids: UUID[] = [id];
  for (let i = 0; i < ids.length; i++) {
    for (const n of ws.notes) if (n.parent === ids[i] && !ids.includes(n.id)) ids.push(n.id);
  }
  const deleted = toISO(now);
  ids.map((x) => getNote(ws, x)).filter((n): n is Note => n !== undefined).forEach((page, n) => {
    const item: TrashedNote = { note: page, deleted };
    if (n !== 0) item.with = id;
    ws.trash.unshift(item);
  });
  const gone = new Set(ids);
  ws.notes = ws.notes.filter((n) => !gone.has(n.id));
  ws.recent = ws.recent.filter((x) => !gone.has(x));
  purgeTrash(ws, now);
}

/** Puts a page back, with the pages that were deleted along with it. A page whose parent is gone goes to the top level. */
export function restoreNote(ws: Workspace, id: UUID, now: Date = new Date()): void {
  const back = ws.trash.filter((t) => t.note.id === id || t.with === id);
  ws.trash = ws.trash.filter((t) => !(t.note.id === id || t.with === id));
  for (const item of back.slice().reverse()) {
    const parent = item.note.parent;
    if (parent && !getNote(ws, parent) && !back.some((t) => t.note.id === parent)) delete item.note.parent;
    item.note.updated = toISO(now);
    ws.notes.unshift(item.note);
  }
}

/** Deletes a trashed page for good, with what was deleted along with it. */
export function deleteNoteForever(ws: Workspace, id: UUID): void {
  ws.trash = ws.trash.filter((t) => !(t.note.id === id || t.with === id));
}

/** Forgets pages in the trash longer than `TRASH_DAYS`. */
export function purgeTrash(ws: Workspace, now: Date = new Date()): void {
  const cutoff = now.getTime() - TRASH_DAYS * 86_400_000;
  ws.trash = ws.trash.filter((t) => (tryParseDate(t.deleted)?.getTime() ?? Infinity) >= cutoff);
}

// ---- tables

/** A table block's cells. Kept as tab-separated lines in the block's text, so it stays plain and copyable. */
export class TableGrid {
  rows: string[][];

  constructor(rows: string[][]) { this.rows = rows; }

  /** A fresh 3 × 3 table. */
  static blank(): TableGrid { return new TableGrid(Array.from({ length: 3 }, () => ["", "", ""])); }

  /** Reads a block's text: lines of tab-separated cells, padded to equal width; empty text is a blank 3 × 3. */
  static fromText(text: string): TableGrid {
    const lines = text === "" ? [] : text.split("\n").map((l) => l.split("\t"));
    const width = Math.max(1, ...lines.map((l) => l.length));
    return new TableGrid(lines.length === 0 ? TableGrid.blank().rows : lines.map((l) => [...l, ...Array(width - l.length).fill("")]));
  }

  /** The block text: cells joined by tabs, rows by newlines. */
  get text(): string { return this.rows.map((r) => r.join("\t")).join("\n"); }
  get width(): number { return this.rows[0]?.length ?? 0; }

  /** A cell can't hold the characters that separate cells and rows. */
  set(row: number, column: number, value: string): void {
    if (row < 0 || row >= this.rows.length || column < 0 || column >= this.rows[row].length) return;
    this.rows[row][column] = value.replace(/\t/g, " ").replace(/\n/g, " ");
  }
  addRow(at?: number): void { this.rows.splice(Math.min(at ?? this.rows.length, this.rows.length), 0, Array(this.width).fill("")); }
  addColumn(at?: number): void {
    const w = this.width;
    for (const r of this.rows) r.splice(Math.min(at ?? w, r.length), 0, "");
  }
  removeRow(i: number): void { if (this.rows.length > 1 && i >= 0 && i < this.rows.length) this.rows.splice(i, 1); }
  removeColumn(i: number): void {
    if (this.width > 1) for (const r of this.rows) if (i >= 0 && i < r.length) r.splice(i, 1);
  }

  /** As a markdown table, the first row as its header. */
  get markdown(): string {
    const head = this.rows[0];
    if (!head) return "";
    const line = (cells: string[]): string => "| " + cells.join(" | ") + " |";
    return [line(head), line(head.map(() => "---")), ...this.rows.slice(1).map(line)].join("\n");
  }

  equals(other: TableGrid): boolean { return JSON.stringify(this.rows) === JSON.stringify(other.rows); }
}

// ---- bookmarks

/** What a web page says about itself, read from its HTML: title, description and preview image. */
export interface LinkPreview { title: string; summary: string; image: string }

/** Reads a bookmark block's text: title, description and image address, a line each. */
export function linkPreviewFromText(text: string): LinkPreview {
  const lines = text.split("\n");
  return { title: lines[0] ?? "", summary: lines.length > 1 ? lines[1] : "", image: lines.length > 2 ? lines[2] : "" };
}
/** The bookmark block text for a preview. */
export function linkPreviewText(p: LinkPreview): string {
  return [p.title, p.summary, p.image].map((s) => s.replace(/\n/g, " ")).join("\n");
}

function decodeEntities(s: string): string {
  return s.split("&amp;").join("&").split("&quot;").join('"').split("&#39;").join("'").split("&#x27;").join("'")
    .split("&lt;").join("<").split("&gt;").join(">");
}

/** Reads og: and twitter: tags, falling back to <title> and the description meta tag. `base` resolves relative image addresses. */
export function parseLinkPreview(html: string, base: string | URL): LinkPreview {
  const baseUrl = new URL(base.toString());
  const meta = (names: string[]): string | null => {
    for (const name of names) {
      const n = escapeRegExp(name);
      const re = new RegExp(String.raw`<meta[^>]+(?:property|name)\s*=\s*["']${n}["'][^>]*content\s*=\s*["']([^"']*)["']|<meta[^>]+content\s*=\s*["']([^"']*)["'][^>]*(?:property|name)\s*=\s*["']${n}["']`, "i");
      const m = re.exec(html);
      if (!m) continue;
      for (const g of [m[1], m[2]]) if (g !== undefined && g !== "") return decodeEntities(g);
    }
    return null;
  };
  let title = meta(["og:title", "twitter:title"]) ?? "";
  if (title === "") {
    const m = /<title[^>]*>([^<]*)<\/title>/i.exec(html);
    if (m) title = decodeEntities(trimAll(m[1]));
  }
  const summary = meta(["og:description", "twitter:description", "description"]) ?? "";
  const rawImage = meta(["og:image", "twitter:image"]);
  let image = "";
  if (rawImage !== null) { try { image = new URL(rawImage, baseUrl).href; } catch { image = ""; } }
  return { title: title === "" ? (baseUrl.host || baseUrl.href) : title, summary, image };
}

// ---- page history

/** Saved versions, newest first. */
export function sortedVersions(list: NoteVersion[]): NoteVersion[] {
  return list.slice().sort((a, b) => (tryParseDate(b.saved)?.getTime() ?? 0) - (tryParseDate(a.saved)?.getTime() ?? 0));
}

/**
 * The version list after keeping `note` as it is at `date`: unchanged (same title and blocks as the newest)
 * returns the list as it was; otherwise the new version goes first and only the newest `limit` stay.
 */
export function keepNoteVersion(versions: NoteVersion[], note: Note, date: Date = new Date(), limit = 40): NoteVersion[] {
  const list = sortedVersions(versions);
  const last = list[0];
  if (last && JSON.stringify(last.note.blocks) === JSON.stringify(note.blocks) && last.note.title === note.title) return list;
  return [{ note: deepClone(note), saved: toISO(date) }, ...list].slice(0, limit);
}

