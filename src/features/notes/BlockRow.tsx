// One block: hover gutter (+ and the drag grip that also opens the block menu), its prefix (bullet, number, to-do box,
// callout icon, toggle and fold arrows) and its content. Holds Notion's keyboard rules for a block's text.
// Port of BlockRow.swift (+ the keyboard parts of BlockText.swift).
import { memo, useRef, useState } from "react";
import { ChevronRight, GripVertical, Plus, Copy, Check } from "lucide-react";
import {
  blockKindTitle, BLOCK_KINDS, CODE_LANGUAGES, codeLanguage, headingLevel, indentBlocks, isWriting, moveBlock, moveBlocks, shiftBlocks,
  splitBlock, turnBlocks, duplicateBlocks, makeBlock, splitWords, plainLine,
} from "@/core";
import type { Block, BlockKind, Note, UUID } from "@/core/types";
import type { NSRange } from "@/core/text";
import { useWorkspace } from "@/store/workspace";
import { usePrefs } from "@/store/prefs";
import { anchorOf, cx, Menu, type Anchor } from "@/ui";
import { BlockText, type KeyCtx } from "./BlockText";
import { ActionPanel, CALLOUT_ICONS, colorItems, EmojiPicker, KindIcon, MentionPicker, SlashMenu, slashList, type ActionSection, type ActionItem } from "./Menus";
import { TableBlock, BookmarkBlock, ImageBlock, TaskBlock, EventBlock, NoteLinkBlock, PageBlock, TocBlock, DatabaseLinkBlock, openLink } from "./Blocks";
import {
  backspaceAtStart, colorBackground, colorText, DIGIT_KINDS, htmlHasStructure, htmlToMarkdownLines, isHeading, makeLink, mentionAfter,
  mentionBefore, mentionText, mentionTrigger, mergeIntoPrevious, mergeNext, slashOpensAt, textLines, typedShortcut, visibleIds, wrapMarker,
} from "./model";
import { createNote, useEditor, useUI, type EditorController } from "./state";
import type { BlockApi } from "./state";
import { insertAfter, moveToPage, placeImage, relative, removeBlock, setKind, copyText } from "./actions";
import { storeImage, imageFrom } from "./images";
import { aiReady } from "./aiBridge";

export const BLOCK_DRAG = "application/x-plume-block";

const BULLETS = ["•", "◦", "▪"];

function placeholder(kind: BlockKind): string {
  switch (kind) {
    case "heading1": case "heading2": case "heading3": return blockKindTitle(kind);
    case "text": return aiReady() ? "Type / for blocks, or space for AI" : "Type / for blocks";
    case "todo": return "To-do";
    case "toggle": return "Toggle";
    case "bullet": case "numbered": return "List";
    case "quote": return "Quote";
    case "code": return "Code";
    case "callout": return "Callout";
    default: return "";
  }
}

/** The caret's position on screen, for menus opened where you type. */
function caretAnchor(el: HTMLElement): Anchor {
  const sel = window.getSelection();
  const r = sel && sel.rangeCount ? sel.getRangeAt(0).getClientRects()[0] : null;
  const box = r ?? el.getBoundingClientRect();
  return { x: box.left, y: box.bottom + 4, h: box.height };
}

// ---------------------------------------------------------------- keyboard: Notion's rules

/** The keys of a block's text. Returns true when handled. */
export function blockKey(ctrl: EditorController, id: UUID, e: KeyboardEvent, c: KeyCtx): boolean {
  const note = ctrl.live();
  if (!note) return false;
  const i = note.blocks.findIndex((b) => b.id === id);
  const block = note.blocks[i];
  if (!block) return false;
  const ui = ctrl.ui.getState();
  const mod = e.ctrlKey || e.metaKey, shift = e.shiftKey, alt = e.altKey;
  const key = e.key;
  const locked = note.locked;
  const caret = c.start, collapsed = c.start === c.end;

  // the "/" menu, while open on this block
  if (ui.slash?.block === id) {
    const kinds = slashList(ui.slashQuery);
    if (key === "ArrowDown") { ctrl.ui.setState({ slashIndex: Math.min(ui.slashIndex + 1, Math.max(0, kinds.length - 1)) }); return true; }
    if (key === "ArrowUp") { ctrl.ui.setState({ slashIndex: Math.max(ui.slashIndex - 1, 0) }); return true; }
    if ((key === "Enter" || key === "Tab") && kinds.length > 0) { pickSlash(ctrl, id, kinds[ui.slashIndex] ?? kinds[0], c.api); return true; }
    if (key === "Escape") { ctrl.ui.setState({ slash: null }); return true; }
  }

  const hidden = ctrl.hidden();
  const visible = visibleIds(note, hidden);
  const navigate = (dir: number, end: boolean) => {
    const list = dir < 0 ? note.blocks.slice(0, i).reverse() : note.blocks.slice(i + 1);
    const target = list.find((b) => isWriting(b.kind) && !hidden.has(b.id));
    if (target) { ctrl.focus(target.id, end ? (ctrl.pending.get(target.id) ?? target.text).length : 0); return true; }
    if (dir < 0) { ctrl.focus(note.id, note.title.length); return true; }
    return false;
  };
  const range: NSRange = { location: c.start, length: c.end - c.start };

  // Ctrl+Alt+0…8 turns the block into another kind (read from the key's code: Alt changes the character)
  if (mod && alt && /^Digit[0-8]$/.test(e.code)) { if (!locked) void setKind(ctrl, id, DIGIT_KINDS[Number(e.code.slice(5))]); return true; }
  if (mod && shift && !alt) {
    if (key === "ArrowUp" || key === "ArrowDown") {
      if (locked) return true;
      const step = key === "ArrowUp" ? -1 : 1;
      ctrl.change((n) => { shiftBlocks(n as never, [id], step); });
      ctrl.focus(id, c.start, c.end);
      return true;
    }
    if (key === "L" || key === "l") { copyText(ctrl, `plume://note/${note.id}#${id}`, "Copied link to block"); return true; }
    if ((key === "X" || key === "x" || key === "S" || key === "s") && block.kind !== "code") { if (!locked) edit(c.api, wrapMarker(c.text, range, "~~")); return true; }
  }
  if (mod && !shift && !alt) {
    switch (key.toLowerCase()) {
      case "b": if (block.kind !== "code" && !locked) edit(c.api, wrapMarker(c.text, range, "**")); return true;
      case "i": if (block.kind !== "code" && !locked) edit(c.api, wrapMarker(c.text, range, "*")); return true;
      case "e": if (block.kind !== "code" && !locked) edit(c.api, wrapMarker(c.text, range, "`")); return true;
      case "u": return true; // Plume's markdown has no underline
      case "k":
        if (block.kind === "code" || locked) return false;
        void navigator.clipboard.readText().catch(() => "").then((clip) => edit(c.api, makeLink(c.text, range, clip)));
        return true;
      case "d": {
        if (locked) return true;
        let copy: UUID | undefined;
        ctrl.change((n) => { copy = duplicateBlocks(n as never, [id])[0]; });
        if (copy) ctrl.focus(copy, c.start, c.end);
        return true;
      }
      case "enter": {
        if (locked) return true;
        if (block.kind === "todo" || block.kind === "toggle" || isHeading(block.kind)) {
          ctrl.change((n) => { const b = n.blocks.find((x) => x.id === id); if (b) b.checked = !b.checked; });
          return true;
        }
        return false;
      }
      case "a":
        if (c.start === 0 && c.end === c.text.length) { ctrl.pick(new Set(note.blocks.map((b) => b.id)), id); return true; }
        return false;
    }
  }
  if (mod || alt) return false;

  switch (key) {
    case "Enter": {
      if (locked) return true;
      if (block.kind === "code" || shift) { edit(c.api, { text: c.text.slice(0, c.start) + "\n" + c.text.slice(c.end), sel: { location: c.start + 1, length: 0 } }); return true; }
      split(ctrl, id, range, ["", ""]);
      return true;
    }
    case "Backspace": {
      if (locked) return true;
      if (collapsed) {
        const m = mentionBefore(c.text, caret);
        if (m) { edit(c.api, { text: c.text.slice(0, m.location) + c.text.slice(m.location + m.length), sel: { location: m.location, length: 0 } }); return true; }
      }
      if (!collapsed || caret !== 0) return false;
      const prevId = visible[visible.indexOf(id) - 1];
      const prev = prevId ? note.blocks.find((b) => b.id === prevId) ?? null : null;
      const act = backspaceAtStart({ ...block, text: c.text }, prev);
      switch (act) {
        case "turnText":
          ctrl.change((n) => { const b = n.blocks.find((x) => x.id === id); if (b) { b.kind = "text"; b.checked = false; delete b.ref; } });
          ctrl.focus(id, 0); return true;
        case "outdent":
          ctrl.change((n) => { indentBlocks(n as never, [id], -1); });
          ctrl.focus(id, 0); return true;
        case "merge": {
          let to: { id: UUID; caret: number } | null = null;
          ctrl.change((n) => { to = mergeIntoPrevious(n as never, id, hidden); });
          const t = to as { id: UUID; caret: number } | null;
          if (t) ctrl.focus(t.id, t.caret);
          return true;
        }
        case "pickPrevious": ctrl.pick(new Set([prev!.id]), prev!.id); return true;
        case "removeAndPickPrevious":
          ctrl.change((n) => { n.blocks = n.blocks.filter((b) => b.id !== id); });
          ctrl.pick(new Set([prev!.id]), prev!.id); return true;
        case "none":
          if (c.text === "" && note.blocks.length > 1) ctrl.change((n) => { n.blocks = n.blocks.filter((b) => b.id !== id); });
          ctrl.focus(note.id, note.title.length);
          return true;
      }
      return true;
    }
    case "Delete": {
      if (locked) return true;
      if (collapsed) {
        const m = mentionAfter(c.text, caret);
        if (m && m.location === caret) { edit(c.api, { text: c.text.slice(0, m.location) + c.text.slice(m.location + m.length), sel: { location: m.location, length: 0 } }); return true; }
      }
      if (!collapsed || caret !== c.text.length) return false;
      let at: number | null = null;
      ctrl.change((n) => { at = mergeNext(n as never, id); });
      if (at !== null) ctrl.focus(id, at);
      return true;
    }
    case "Tab": {
      if (locked) return true;
      if (block.kind === "code" && !shift) { edit(c.api, { text: c.text.slice(0, c.start) + "\t" + c.text.slice(c.end), sel: { location: c.start + 1, length: 0 } }); return true; }
      if (!shift && i === 0) return true;
      if (shift && block.indent === 0) return true;
      ctrl.change((n) => { indentBlocks(n as never, [id], shift ? -1 : 1); });
      ctrl.focus(id, c.start, c.end);
      return true;
    }
    case "Escape":
      ctrl.ui.setState({ anchor: id });
      ctrl.pick(new Set([id]), id);
      return true;
    case "ArrowUp":
      if (shift) { if (c.start === 0) { extend(ctrl, note, hidden, id, -1); return true; } return false; }
      if (collapsed && c.firstLine) return navigate(-1, true);
      return false;
    case "ArrowDown":
      if (shift) { if (c.end === c.text.length) { extend(ctrl, note, hidden, id, 1); return true; } return false; }
      if (collapsed && c.lastLine) return navigate(1, false);
      return false;
    case "ArrowLeft":
      if (shift || !collapsed) return false;
      { const m = mentionBefore(c.text, caret); if (m) { c.api.select(m.location); return true; } }
      if (caret === 0) return navigate(-1, true);
      return false;
    case "ArrowRight":
      if (shift || !collapsed) return false;
      { const m = mentionAfter(c.text, caret); if (m) { c.api.select(m.location + m.length); return true; } }
      if (caret === c.text.length) return navigate(1, false);
      return false;
    case " ":
      // space on an empty line asks AI to write here, as in Notion
      if (c.text === "" && block.kind === "text" && !locked && aiReady()) { ctrl.ui.setState({ draftAI: id, writing: true }); return true; }
      return false;
  }
  return false;
}

function edit(api: BlockApi, e: { text: string; sel: NSRange }) { api.setText(e.text, e.sel.location, e.sel.location + e.sel.length); }

function extend(ctrl: EditorController, note: Note, hidden: Set<UUID>, id: UUID, step: number) {
  const visible = visibleIds(note, hidden);
  const at = visible.indexOf(id);
  const next = visible[Math.max(0, Math.min(visible.length - 1, at + step))];
  ctrl.ui.setState({ anchor: id });
  ctrl.pick(new Set([id, next]), next);
}

/** Splits a block at the selection, inserting lines (Return, or pasted lines). */
export function split(ctrl: EditorController, id: UUID, range: NSRange, lines: string[]) {
  let next: UUID | null = null;
  ctrl.change((n) => {
    const b = n.blocks.find((x) => x.id === id);
    // a new line under a folded heading would vanish into the fold: open it first
    if (b && isHeading(b.kind) && b.checked) b.checked = false;
    next = splitBlock(n as never, id, range, lines);
  });
  if (next) ctrl.focus(next, lines[lines.length - 1].length);
}

/** A kind chosen in the "/" menu: the "/query" goes, then the block turns (or a new one comes below when it has words). */
export function pickSlash(ctrl: EditorController, id: UUID, kind: BlockKind, api: BlockApi | undefined) {
  const s = ctrl.ui.getState();
  ctrl.ui.setState({ slash: null, slashQuery: "", slashIndex: 0 });
  if (!s.slash || !api) return;
  const text = api.text();
  const end = Math.min(text.length, s.slash.start + 1 + s.slashQuery.length);
  const rest = text.slice(0, s.slash.start) + text.slice(end);
  ctrl.typed(id, rest);
  ctrl.flush();
  if (rest.trim() === "") void setKind(ctrl, id, kind);
  else {
    ctrl.focus(id, s.slash.start);
    const nid = insertAfter(ctrl, id, "text");
    void setKind(ctrl, nid, kind);
  }
}

// ---------------------------------------------------------------- the row

export interface BlockRowProps {
  block: Block;
  note: Note; // only for toc / menus; rows compare by block
  number: number;
  picked: boolean;
  locked: boolean;
  find: string;
  findCurrent: NSRange | null;
  /** a heading or toggle above is folded: nothing; this row is visible */
  hasFolded?: boolean;
}

export const BlockRow = memo(function BlockRow({ block, note, number, picked, locked, find, findCurrent }: BlockRowProps) {
  const ctrl = useEditor();
  const id = block.id;
  const slash = useUI((s) => (s.slash?.block === id ? s.slash : null));
  const slashQuery = useUI((s) => (s.slash?.block === id ? s.slashQuery : ""));
  const slashIndex = useUI((s) => (s.slash?.block === id ? s.slashIndex : 0));
  const mention = useUI((s) => (s.mention?.block === id ? s.mention : null));
  const spell = usePrefs((s) => s.noteWritingAssistance);
  const [menu, setMenu] = useState<Anchor | null>(null);
  const [drop, setDrop] = useState<"above" | "below" | null>(null);
  const [calloutPick, setCalloutPick] = useState<Anchor | null>(null);
  const [langMenu, setLangMenu] = useState<Anchor | null>(null);
  const rowRef = useRef<HTMLDivElement>(null);

  // ---- typing: markdown shortcuts, "/", "[[" and "@"
  const onTyped = (text: string, caret: number, api: BlockApi) => {
    const sc = typedShortcut(block.kind, text);
    if (sc) {
      const [kind, rest] = sc;
      ctrl.change((n) => {
        const b = n.blocks.find((x) => x.id === id); if (!b) return;
        b.kind = kind; b.text = rest;
        if (kind === "divider") { const i = n.blocks.indexOf(b); const after = makeBlock("text"); after.indent = b.indent; n.blocks.splice(i + 1, 0, after); }
      });
      if (kind === "divider") { const n = ctrl.note(); const i = n?.blocks.findIndex((b) => b.id === id) ?? -1; const after = n?.blocks[i + 1]; if (after) ctrl.focus(after.id); }
      else ctrl.focus(id, Math.max(0, caret - (text.length - rest.length)));
      return;
    }
    const ui = ctrl.ui.getState();
    if (ui.slash?.block === id) {
      const st = ui.slash.start;
      if (caret <= st || text[st] !== "/") { ctrl.ui.setState({ slash: null }); }
      else {
        const q = text.slice(st + 1, caret);
        if (/\s\s/.test(q) || (/\s$/.test(q) && slashList(q).length === 0) || q.length > 30) ctrl.ui.setState({ slash: null });
        else ctrl.ui.setState({ slashQuery: q, slashIndex: 0 });
      }
      return;
    }
    if (block.kind !== "code" && isWriting(block.kind)) {
      const at = slashOpensAt(text, caret);
      if (at !== null) { ctrl.ui.setState({ slash: { kind: "slash", block: id, start: at, anchor: caretAnchor(api.el) }, slashQuery: "", slashIndex: 0 }); return; }
      const m = mentionTrigger(text, caret);
      if (m) ctrl.ui.setState({ mention: { block: id, range: m.range, dates: m.dates, anchor: caretAnchor(api.el) } });
    }
  };

  // ---- pasting: pictures become image blocks; lines and HTML become blocks
  const onPaste = (data: DataTransfer, sel: { start: number; end: number }, api: BlockApi): boolean => {
    const file = imageFrom(data);
    if (file) { void storeImage(file).then((ref) => placeImage(ctrl, ref, id, sel)); return true; }
    if (block.kind === "code") return false;
    const plain = data.getData("text/plain") ?? "";
    const html = data.getData("text/html") ?? "";
    let lines = textLines(plain);
    if (html && htmlHasStructure(html)) { const h = htmlToMarkdownLines(html); if (h.length > 0) lines = h; }
    if (lines.length > 1) { split(ctrl, id, { location: sel.start, length: sel.end - sel.start }, lines); return true; }
    if (lines.length === 1 && lines[0] !== plain) {
      const t = api.text();
      const next = t.slice(0, sel.start) + lines[0] + t.slice(sel.end);
      api.setText(next, sel.start + lines[0].length);
      onTyped(next, sel.start + lines[0].length, api);
      return true;
    }
    if (lines.length === 1) {
      const t = api.text();
      const next = t.slice(0, sel.start) + lines[0] + t.slice(sel.end);
      api.setText(next, sel.start + lines[0].length);
      // a pasted web address into an empty line offers nothing more; a markdown line ("- x") turns the block
      onTyped(next, sel.start + lines[0].length, api);
      return true;
    }
    return false;
  };

  const onDragOut = (target: UUID | null) => {
    if (target === null) { ctrl.clearPick(); return; }
    const n = ctrl.note(); if (!n) return;
    const visible = visibleIds(n, ctrl.hidden());
    const a = visible.indexOf(id), b = visible.indexOf(target);
    if (a < 0 || b < 0) return;
    ctrl.ui.setState({ anchor: id });
    ctrl.pick(new Set(visible.slice(Math.min(a, b), Math.max(a, b) + 1)), target);
  };

  // ---- grip: click chooses the block (shift: a range, ctrl: add) and opens its menu; drag moves it
  const grip = (e: React.MouseEvent) => {
    const n = ctrl.note(); if (!n) return;
    const s = ctrl.ui.getState();
    if (e.shiftKey && (s.anchor ?? s.head)) {
      const hidden = ctrl.hidden();
      const ids = n.blocks.map((b) => b.id);
      const a = ids.indexOf((s.anchor ?? s.head)!), b = ids.indexOf(id);
      if (a >= 0 && b >= 0) { const anchor = s.anchor ?? s.head; ctrl.pick(new Set(ids.slice(Math.min(a, b), Math.max(a, b) + 1).filter((x) => !hidden.has(x))), id); ctrl.ui.setState({ anchor }); }
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      const ids = new Set(s.picked); ids.has(id) ? ids.delete(id) : ids.add(id);
      ctrl.pick(ids, id); return;
    }
    ctrl.flush();
    if (!s.picked.has(id)) { ctrl.ui.setState({ anchor: id }); ctrl.pick(new Set([id]), id); }
    setMenu(anchorOf(e.currentTarget));
  };
  const dragStart = (e: React.DragEvent) => {
    ctrl.flush();
    e.dataTransfer.setData(BLOCK_DRAG, id);
    e.dataTransfer.effectAllowed = "move";
    if (rowRef.current) e.dataTransfer.setDragImage(rowRef.current, 20, 12);
  };
  const dragOver = (e: React.DragEvent) => {
    const t = e.dataTransfer.types;
    if (!t.includes(BLOCK_DRAG) && !t.includes("Files")) return;
    e.preventDefault();
    const r = rowRef.current!.getBoundingClientRect();
    setDrop(e.clientY < r.top + r.height / 2 ? "above" : "below");
  };
  const dropHere = (e: React.DragEvent) => {
    const where = drop;
    setDrop(null);
    const file = imageFrom(e.dataTransfer);
    if (file) { e.preventDefault(); void storeImage(file).then((ref) => placeImage(ctrl, ref, id, null)); return; }
    const source = e.dataTransfer.getData(BLOCK_DRAG);
    if (!source) return;
    e.preventDefault();
    const n = ctrl.note(); if (!n || locked) return;
    const i = n.blocks.findIndex((b) => b.id === id);
    const target = where === "above" ? id : n.blocks[i + 1]?.id ?? null;
    const picked = ctrl.ui.getState().picked;
    ctrl.change((d) => {
      // dragging one of the chosen blocks moves all of them
      if (picked.has(source) && picked.size > 1) { if (target === null || !picked.has(target)) moveBlocks(d as never, picked, target); }
      else if (source !== target) moveBlock(d as never, source, target);
    });
  };

  const toggleFold = () => ctrl.change((n) => { const b = n.blocks.find((x) => x.id === id); if (b) b.checked = !b.checked; });
  const recolor = (name: string) => ctrl.change((n) => {
    const picked = ctrl.ui.getState().picked;
    const ids = picked.has(id) ? picked : new Set([id]);
    for (const b of n.blocks) if (ids.has(b.id)) b.color = name;
  });

  // ---- the block menu: turn into, colour, link, duplicate, move, delete, AI
  const blockMenu = (): ActionSection[] => {
    const ws = useWorkspace.getState().ws;
    const picked = ctrl.ui.getState().picked;
    const ids = picked.has(id) && picked.size > 1 ? [...picked] : [id];
    const more: ActionItem[] = [
      { title: "Add block below", icon: <Plus size={14} />, run: () => insertAfter(ctrl, id) },
      { title: "Indent", keys: "Tab", run: () => ctrl.change((n) => { indentBlocks(n as never, ids, 1); }) },
      { title: "Outdent", keys: "Shift+Tab", run: () => ctrl.change((n) => { indentBlocks(n as never, ids, -1); }) },
      { title: "Move up", run: () => ctrl.change((n) => { shiftBlocks(n as never, ids, -1); }) },
      { title: "Move down", run: () => ctrl.change((n) => { shiftBlocks(n as never, ids, 1); }) },
      { title: "Move to top", run: () => ctrl.change((n) => { moveBlocks(n as never, ids, n.blocks.find((b) => !ids.includes(b.id))?.id ?? null); }) },
      { title: "Move to bottom", run: () => ctrl.change((n) => { moveBlocks(n as never, ids, null); }) },
    ];
    if (isHeading(block.kind)) more.unshift({ title: block.checked ? "Unfold section" : "Fold section", icon: <ChevronRight size={14} />, run: toggleFold });
    return [
      { title: blockKindTitle(block.kind), items: [
        { title: "Turn into", detail: blockKindTitle(block.kind), sub: BLOCK_KINDS.map((k) => ({ title: blockKindTitle(k), icon: <KindIcon kind={k} />, checked: block.kind === k,
          run: () => { if (ids.length > 1 && isWriting(k)) ctrl.change((n) => { turnBlocks(n as never, ids, k); }); else void setKind(ctrl, id, k); } })) },
        { title: "Color", sub: colorItems(block.color, recolor) },
      ] },
      { items: [
        { title: "Copy link to block", keys: "Ctrl+Shift+L", run: () => copyText(ctrl, `plume://note/${note.id}#${id}`, "Copied link to block") },
        { title: "Duplicate", keys: "Ctrl+D", run: () => { let c: UUID[] = []; ctrl.change((n) => { c = duplicateBlocks(n as never, ids); }); if (ids.length > 1) ctrl.pick(new Set(c), c[c.length - 1]); } },
        { title: "Move to", keys: "Ctrl+Shift+P", sub: ws.notes.filter((n) => n.id !== note.id).slice(0, 80).map((o) => ({ title: `${o.icon} ${o.title || "Untitled"}`, run: () => moveToPage(ctrl, ids, o.id) })) },
        { title: "Delete", keys: "Del", danger: true, run: () => { if (ids.length > 1) { ctrl.change((n) => { n.blocks = n.blocks.filter((b) => !ids.includes(b.id)); if (!n.blocks.length) n.blocks.push(makeBlock()); }); ctrl.clearPick(); ctrl.say(`${ids.length} blocks deleted`); } else { ctrl.clearPick(); removeBlock(ctrl, id); } } },
      ] },
      { items: [
        { title: "Ask AI", run: () => ctrl.ui.setState(ids.length > 1 ? { blocksAI: ids, writing: true } : { askAI: id, writing: true }) },
        { title: "More", sub: more },
      ] },
    ];
  };
  const words = splitWords(block.text).length;
  const footer = [`Last edited ${relative(note.updated)}`, `${words} words, ${plainLine(block.text).length} characters`];

  // ---- content
  const writing = isWriting(block.kind);
  const tint = colorText(block.color);
  const bg = colorBackground(block.color);
  const lang = codeLanguage(block);
  let content: React.ReactNode;
  switch (block.kind) {
    case "divider": content = <div className="br-divider"><hr /></div>; break;
    case "image": content = <ImageBlock block={block} locked={locked} />; break;
    case "database": content = <DatabaseLinkBlock block={block} noteId={note.id} locked={locked} />; break;
    case "table": content = <TableBlock block={block} locked={locked} />; break;
    case "bookmark": content = <BookmarkBlock block={block} locked={locked} />; break;
    case "task": content = <TaskBlock block={block} locked={locked} onMade={() => insertAfter(ctrl, id)} />; break;
    case "event": content = <EventBlock block={block} locked={locked} />; break;
    case "note": content = <NoteLinkBlock block={block} noteId={note.id} locked={locked} />; break;
    case "page": content = <PageBlock block={block} />; break;
    case "toc": content = <TocBlock note={note} />; break;
    default: {
      let prefix: React.ReactNode = null;
      switch (block.kind) {
        case "bullet": prefix = <span className="br-bullet">{BULLETS[block.indent % 3]}</span>; break;
        case "numbered": prefix = <span className="br-number">{number}.</span>; break;
        case "todo": prefix = (
          <button type="button" className={cx("br-check", block.checked && "on")} disabled={locked} aria-label={block.checked ? "Mark as not done" : "Mark as done"}
            onMouseDown={(e) => e.preventDefault()} onClick={() => ctrl.change((n) => { const b = n.blocks.find((x) => x.id === id); if (b) b.checked = !b.checked; })}>
            {block.checked && <Check size={12} strokeWidth={3} />}
          </button>); break;
        case "callout": prefix = <button type="button" className="br-callout-icon" disabled={locked} title="Change the callout's icon" onClick={(e) => setCalloutPick(anchorOf(e.currentTarget))}>{block.ref ?? "💡"}</button>; break;
        case "toggle": prefix = (
          <button type="button" className={cx("br-toggle", !block.checked && "open")} onMouseDown={(e) => e.preventDefault()} onClick={toggleFold}
            title={block.checked ? "Open toggle" : "Close toggle"} aria-label={block.checked ? "Open toggle" : "Close toggle"}><ChevronRight size={14} strokeWidth={2.4} /></button>); break;
        default:
          if (isHeading(block.kind) && block.checked) prefix = (
            <button type="button" className="br-toggle" onMouseDown={(e) => e.preventDefault()} onClick={toggleFold} title="Show this section" aria-label="Show section"><ChevronRight size={14} strokeWidth={2.4} /></button>);
      }
      content = (
        <div className={cx("br-line", block.kind === "callout" && "callout", block.kind === "code" && "code", block.kind === "quote" && "quote")}
          style={block.kind === "callout" && bg ? { background: "transparent" } : undefined}>
          {prefix}
          <BlockText id={id} text={block.text} kind={block.kind} editable={!locked} spellcheck={spell && block.kind !== "code"}
            className={cx("k-" + block.kind, block.kind === "todo" && block.checked && "done")}
            placeholder={placeholder(block.kind)} language={lang} find={find} findCurrent={findCurrent} label={blockKindTitle(block.kind)}
            onKey={(e, c) => blockKey(ctrl, id, e, c)} onTyped={onTyped} onPaste={onPaste} onLink={(u) => openLink(u, (s) => ctrl.say(s))} onDragOut={onDragOut} />
          {isHeading(block.kind) && !block.checked && (
            <button type="button" className="br-fold" onMouseDown={(e) => e.preventDefault()} onClick={toggleFold} title="Fold this section away" aria-label="Fold section"><ChevronRight size={12} strokeWidth={2.4} /></button>)}
          {block.kind === "code" && (
            <div className="br-code-chrome" onMouseDown={(e) => e.preventDefault()}>
              <button type="button" disabled={locked} title="Language, for the colours" onClick={(e) => setLangMenu(anchorOf(e.currentTarget))}>{lang || "Auto"}</button>
              <button type="button" title="Copy the code" onClick={() => copyText(ctrl, ctrl.pending.get(id) ?? block.text, "Copied code")}><Copy size={12} /> Copy</button>
            </div>)}
        </div>
      );
    }
  }

  return (
    <div ref={rowRef} data-block={id}
      className={cx("br", "br-" + block.kind, picked && "picked", isHeading(block.kind) && "heading", drop && "drop-" + drop)}
      style={{ color: tint ?? undefined }}
      onDragOver={dragOver} onDragLeave={() => setDrop(null)} onDrop={dropHere}>
      <div className="br-gutter" style={{ left: block.indent * 26 }} contentEditable={false} hidden={locked}>
        <button type="button" className="br-add" title="Click to add a block below, Alt-click to add above" aria-label="Add block"
          onClick={(e) => { ctrl.flush(); const nid = insertAfter(ctrl, id, "text", e.altKey); requestAnimationFrame(() => { const api = ctrl.apis.get(nid); if (api) { api.setText("/", 1); ctrl.ui.setState({ slash: { kind: "slash", block: nid, start: 0, anchor: caretAnchor(api.el) }, slashQuery: "", slashIndex: 0 }); } }); }}>
          <Plus size={16} />
        </button>
        <span className="br-grip" draggable role="button" tabIndex={-1} aria-label="Drag to move, click for block actions"
          title="Drag to move. Click for actions: shift-click for a range, Ctrl-click to add" onClick={grip} onDragStart={dragStart}>
          <GripVertical size={16} />
        </span>
      </div>
      <div className="br-body" style={{ marginLeft: block.indent * 26, background: bg ?? undefined }}>{content}</div>
      {menu && <ActionPanel anchor={menu} sections={blockMenu()} footer={footer} onClose={() => setMenu(null)} />}
      {slash && <SlashMenu anchor={slash.anchor} query={slashQuery} index={slashIndex} onHover={(i) => ctrl.ui.setState({ slashIndex: i })}
        onPick={(k) => pickSlash(ctrl, id, k, ctrl.apis.get(id))} onClose={() => ctrl.ui.setState({ slash: null })} />}
      {mention && <MentionPicker anchor={mention.anchor} current={note.id} dates={mention.dates}
        onClose={() => { ctrl.ui.setState({ mention: null }); ctrl.focus(id, mention.range.location + mention.range.length); }}
        onNewPage={(title) => { const p = createNote({ title, parent: note.id }); return { id: p.id, title: p.title }; }}
        onPick={(label, url) => {
          ctrl.ui.setState({ mention: null });
          const api = ctrl.apis.get(id); if (!api) return;
          const t = api.text();
          const link = mentionText(label, url);
          const r = mention.range.location + mention.range.length <= t.length ? mention.range : { location: t.length, length: 0 };
          const next = t.slice(0, r.location) + link + t.slice(r.location + r.length);
          api.setText(next, r.location + link.length);
        }} />}
      {calloutPick && <EmojiPicker anchor={calloutPick} icons={CALLOUT_ICONS} onClose={() => setCalloutPick(null)}
        onPick={(emoji) => ctrl.change((n) => { const b = n.blocks.find((x) => x.id === id); if (b) b.ref = emoji; })} />}
      {langMenu && <Menu anchor={langMenu} onClose={() => setLangMenu(null)} entries={CODE_LANGUAGES.map((l) => ({ label: l, checked: (lang || "Plain") === l,
        onSelect: () => ctrl.change((n) => { const b = n.blocks.find((x) => x.id === id); if (b) { if (l === "Plain") delete b.ref; else b.ref = l; } }) }))} />}
    </div>
  );
}, (a, b) => a.block === b.block && a.number === b.number && a.picked === b.picked && a.locked === b.locked && a.find === b.find
  && a.findCurrent === b.findCurrent && (a.block.kind !== "toc" || a.note.blocks === b.note.blocks) && a.note.id === b.note.id);
