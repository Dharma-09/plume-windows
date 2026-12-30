// Things done to blocks from several places (a row's menu, "/", the selection bar, keys while blocks are chosen).
// Ports of BlockRow.swift set/insertAfter/remove/moveToPage and NoteEditor.swift's chosen-block actions.
import { insertImage, isWriting, makeBlock, TableGrid, headingLevel, duplicateBlocks, removeBlocks, orderedIds, getNote } from "@/core";
import type { Block, BlockKind, UUID } from "@/core/types";
import { useWorkspace } from "@/store/workspace";
import { useNav } from "@/store/nav";
import { shell } from "@/platform";
import { createNote, commitNote, type EditorController } from "./state";
import { blocksMarkdown, textLines, linesToBlocks } from "./model";
import { pickImage } from "./images";

/** "5 minutes ago", "yesterday"… */
export function relative(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const s = (d.getTime() - now.getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  const a = Math.abs(s);
  if (a < 45) return rtf.format(0, "second");
  if (a < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (a < 86400) return rtf.format(Math.round(s / 3600), "hour");
  if (a < 86400 * 30) return rtf.format(Math.round(s / 86400), "day");
  if (a < 86400 * 365) return rtf.format(Math.round(s / (86400 * 30)), "month");
  return rtf.format(Math.round(s / (86400 * 365)), "year");
}

/** A new empty block after `id`, with the caret in it. */
export function insertAfter(ctrl: EditorController, id: UUID, kind: BlockKind = "text", above = false) {
  const b = makeBlock(kind);
  ctrl.change((n) => {
    const i = n.blocks.findIndex((x) => x.id === id);
    if (i >= 0) b.indent = n.blocks[i].indent;
    n.blocks.splice(i < 0 ? n.blocks.length : above ? i : i + 1, 0, b);
  });
  if (isWriting(kind)) ctrl.focus(b.id);
  return b.id;
}

/** Puts a picture (data URL) at a block's caret, splitting the paragraph, and puts the caret after it. */
export function placeImage(ctrl: EditorController, ref: string, at: UUID | null, sel?: { start: number; end: number } | null) {
  let next: UUID | null = null;
  ctrl.change((n) => { next = insertImage(n as never, ref, at, sel ? { location: sel.start, length: sel.end - sel.start } : null); });
  if (next) ctrl.focus(next);
}

/** Turns a block into another kind (BlockRow.swift set). */
export async function setKind(ctrl: EditorController, id: UUID, kind: BlockKind) {
  ctrl.flush();
  const note = ctrl.note();
  const block = note?.blocks.find((b) => b.id === id);
  if (!note || !block) return;
  if (kind === "image") {
    const ref = await pickImage().catch(() => null);
    if (ref) placeImage(ctrl, ref, id, null);
    return;
  }
  if (kind === "table" || kind === "bookmark") {
    ctrl.change((n) => {
      const i = n.blocks.findIndex((b) => b.id === id); if (i < 0) return;
      const next = makeBlock(kind);
      next.id = block.id;
      next.indent = block.indent;
      if (kind === "table") next.text = block.text === "" ? TableGrid.blank().text : new TableGrid([[block.text.replace(/[\t\n]/g, " "), "", ""], ["", "", ""], ["", "", ""]]).text;
      if (kind === "bookmark" && /^https?:\/\/\S+$/.test(block.text)) next.ref = block.text;
      n.blocks[i] = next;
      const after = makeBlock("text"); after.indent = block.indent;
      n.blocks.splice(i + 1, 0, after);
    });
    return;
  }
  if (kind === "page") {
    const page = createNote({ title: block.text, parent: note.id });
    ctrl.change((n) => { const i = n.blocks.findIndex((b) => b.id === id); if (i >= 0) { const p = makeBlock("page", page.title, page.id); p.id = id; p.indent = block.indent; n.blocks[i] = p; } });
    ctrl.flush();
    const nav = useNav.getState();
    if (!nav.expanded.includes(note.id)) nav.toggleExpanded(note.id);
    nav.openNoteById(page.id);
    return;
  }
  // "checked" means ticked on a to-do but folded on a heading: never carry one over as the other
  ctrl.change((n) => {
    const b = n.blocks.find((x) => x.id === id); if (!b) return;
    if (headingLevel(b.kind) !== null || headingLevel(kind) !== null || b.kind === "toggle" || kind === "toggle" || (b.kind === "todo") !== (kind === "todo")) b.checked = false;
    b.kind = kind;
    delete b.ref;
    delete b.databaseView;
    if (kind === "divider") b.text = "";
    if (kind === "divider") { const i = n.blocks.indexOf(b); const after = makeBlock("text"); after.indent = b.indent; n.blocks.splice(i + 1, 0, after); }
  });
  const now = ctrl.note();
  if (kind === "divider") { const i = now?.blocks.findIndex((b) => b.id === id) ?? -1; const after = now?.blocks[i + 1]; if (after) ctrl.focus(after.id); }
  else if (kind === "task") requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`[data-bt-input="${id}"]`)?.focus());
  else if (isWriting(kind)) ctrl.focus(id, now?.blocks.find((b) => b.id === id)?.text.length ?? 0);
}

/** Removes one block, putting the caret at the end of the one before (BlockRow.swift remove). */
export function removeBlock(ctrl: EditorController, id: UUID) {
  let prev: Block | undefined;
  ctrl.change((n) => {
    const i = n.blocks.findIndex((b) => b.id === id); if (i < 0) return;
    n.blocks.splice(i, 1);
    if (n.blocks.length === 0) n.blocks.push(makeBlock());
    prev = n.blocks[Math.max(0, i - 1)] as Block;
  });
  const p = prev as Block | undefined;
  if (p && isWriting(p.kind)) ctrl.focus(p.id, p.text.length);
}

/** Takes blocks out of the page and adds them to the end of another. */
export function moveToPage(ctrl: EditorController, ids: UUID[], target: UUID) {
  ctrl.flush();
  const note = ctrl.note();
  const other = getNote(useWorkspace.getState().ws, target);
  if (!note || !other) return;
  const set = new Set(ids);
  const moving = note.blocks.filter((b) => set.has(b.id));
  if (moving.length === 0) return;
  commitNote(target, (o) => { o.blocks.push(...(moving as Block[])); });
  ctrl.change((n) => { n.blocks = n.blocks.filter((b) => !set.has(b.id)); if (n.blocks.length === 0) n.blocks.push(makeBlock()); });
  ctrl.clearPick();
  ctrl.say(moving.length === 1 ? `Moved to “${other.title || "Untitled"}”` : `Moved ${moving.length} blocks`);
}

// ---- chosen blocks (NoteEditor.swift)

export function deletePicked(ctrl: EditorController) {
  const picked = ctrl.ui.getState().picked;
  const count = picked.size;
  if (count === 0) return;
  let land: UUID | null = null;
  ctrl.change((n) => { land = removeBlocks(n as never, picked); });
  ctrl.ui.setState({ picked: new Set(), anchor: land, head: land });
  ctrl.say(count === 1 ? "Block deleted" : `${count} blocks deleted`);
}

export function copyPicked(ctrl: EditorController) {
  const n = ctrl.live(); if (!n) return;
  const picked = ctrl.ui.getState().picked;
  void shell.copyText(blocksMarkdown(n.blocks.filter((b) => picked.has(b.id))));
}

export function duplicatePicked(ctrl: EditorController) {
  let copies: UUID[] = [];
  const picked = ctrl.ui.getState().picked;
  ctrl.change((n) => { copies = duplicateBlocks(n as never, picked); });
  ctrl.pick(new Set(copies), copies[copies.length - 1] ?? null);
}

/** Pastes lines of text or markdown after the chosen blocks, as blocks of their own. */
export async function pasteAfterPicked(ctrl: EditorController): Promise<boolean> {
  let value = "";
  try { value = await navigator.clipboard.readText(); } catch { return false; }
  const n = ctrl.note(); if (!n || value === "") return false;
  const ids = orderedIds(n, ctrl.ui.getState().picked);
  const last = ids[ids.length - 1]; if (!last) return false;
  const blocks = linesToBlocks(textLines(value));
  ctrl.change((d) => { const i = d.blocks.findIndex((b) => b.id === last); d.blocks.splice(i + 1, 0, ...blocks); });
  ctrl.pick(new Set(blocks.map((b) => b.id)), blocks[blocks.length - 1]?.id ?? null);
  return true;
}

export function copyText(ctrl: EditorController, text: string, said: string) { void shell.copyText(text).then(() => ctrl.say(said)); }
