// The notes editor's state: how a page is changed (one place, so history, "updated", link titles and Recent stay right),
// the editor controller (typed text waiting to be saved, focus requests, undo/redo across blocks) and the per-editor UI
// store (chosen blocks, toast, find, AI asks). Port of BlockSelection (BlockText.swift) and WorkspaceModel.update/addNote.
import { createContext, useContext } from "react";
import { createStore, useStore, type StoreApi } from "zustand";
import { produce, type Draft } from "immer";
import {
  decodeNoteVersions, encodeNoteVersions, getNote, keepNoteVersion, makeNote, nowISO, relabelLinks, touchRecent, trashNote,
  isInside, hiddenBlocks,
} from "@/core";
import type { Block, FindMatch, Note, UUID, Workspace } from "@/core";
import { useWorkspace } from "@/store/workspace";
import { extra } from "@/store/prefs";
import { workspaceFile } from "@/platform";

// ---------------------------------------------------------------- changing a page

const lastKept = new Map<UUID, number>();
const KEEP_EVERY = 5 * 60_000;

/** Keeps the page as it was before this round of editing in its history, at most every five minutes (WorkspaceModel.update). */
function keepHistory(before: Note, after: Note) {
  if (Date.now() - (lastKept.get(before.id) ?? 0) < KEEP_EVERY) return;
  if (before.blocks === after.blocks && before.title === after.title) return;
  lastKept.set(before.id, Date.now());
  void keepVersionNow(before);
}

/** Writes a version of the page to History/<id>.json. */
export async function keepVersionNow(note: Note) {
  try {
    const list = decodeNoteVersions(await workspaceFile.versions(note.id));
    const next = keepNoteVersion(list, note, new Date());
    if (next[0] !== list[0]) await workspaceFile.keepVersion(note.id, encodeNoteVersions(next));
  } catch { /* history is a convenience: never block editing on it */ }
}

/** Changes one page. Sets `updated`, keeps page history on pauses, relabels links on rename and puts it first in Recent. */
export function commitNote(id: UUID, fn: (n: Draft<Note>) => void): boolean {
  const before = getNote(useWorkspace.getState().ws, id);
  if (!before) return false;
  const after = produce(before, fn);
  if (after === before) return false;
  keepHistory(before, after);
  useWorkspace.getState().update((w) => {
    const i = w.notes.findIndex((n) => n.id === id);
    if (i < 0) return;
    w.notes[i] = { ...(after as Note), updated: nowISO() } as Draft<Note>;
    if (after.title !== before.title) relabelLinks(w as never, id, after.title);
    if (w.recent[0] !== id) touchRecent(w as never, id);
  });
  return true;
}

/** A new page with the defaults chosen in Settings › Notes & pages. Returns it (already in the workspace). */
export interface NewNoteOptions { title?: string; folder?: UUID | null; tag?: UUID | null; parent?: UUID | null; blocks?: Block[] }

/**
 * Adds a new page to a workspace draft (inside `useWorkspace.update`), with the Settings › Notes & pages defaults
 * (prefs extra newPage.icon/font/smallText/fullWidth). It goes first in the list and in Recent. Returns the page.
 */
export function addNote(draft: Draft<Workspace> | Workspace, o?: NewNoteOptions): Note {
  const note = makeNote(o?.title ?? "", extra<string>("newPage.icon", "") || "📝");
  const font = extra<string>("newPage.font", "");
  note.font = font === "serif" || font === "mono" ? font : "";
  note.smallText = extra<boolean>("newPage.smallText", false);
  note.fullWidth = extra<boolean>("newPage.fullWidth", false);
  const ws = draft as Workspace;
  const folder = o?.folder ?? (o?.parent ? getNote(ws, o.parent)?.folder ?? undefined : undefined);
  if (folder) note.folder = folder;
  if (o?.parent) note.parent = o.parent;
  if (o?.tag) note.tags = [o.tag];
  if (o?.blocks && o.blocks.length > 0) note.blocks = o.blocks;
  ws.notes.unshift(note);
  touchRecent(ws, note.id);
  return ws.notes[0];
}

/** Makes a new page in the workspace store and returns it. */
export function createNote(o?: NewNoteOptions): Note {
  let id = "";
  useWorkspace.getState().update((w) => { id = addNote(w, o).id; });
  return getNote(useWorkspace.getState().ws, id)!;
}

/** Moves the page, with the pages inside it, to the Trash and says so. */
export function deleteNote(id: UUID) {
  const ws = useWorkspace.getState().ws;
  const count = 1 + ws.notes.filter((n) => n.id !== id && isInside(ws, n.id, id)).length;
  useWorkspace.getState().update((w) => { trashNote(w as never, id, new Date()); });
  useWorkspace.getState().setTrashed(count === 1 ? "Moved to Trash" : `Moved ${count} pages to Trash`);
}

// ---------------------------------------------------------------- per-editor UI state

export interface Anchor { x: number; y: number; w?: number; h?: number }
export interface Popup { kind: "slash"; block: UUID; start: number; anchor: Anchor }
export interface MentionAsk { block: UUID; range: { location: number; length: number }; dates: boolean; anchor: Anchor }

export interface EditorUI {
  /** Blocks chosen as whole blocks. */
  picked: Set<UUID>;
  anchor: UUID | null;
  head: UUID | null;
  toast: string | null;
  find: string;
  findCurrent: FindMatch | null;
  finding: boolean;
  askAI: UUID | null;
  draftAI: UUID | null;
  blocksAI: UUID[];
  writing: boolean;
  slash: Popup | null;
  slashQuery: string;
  slashIndex: number;
  mention: MentionAsk | null;
  /** the block hovered, for its gutter */
  hover: UUID | null;
}

export type EditorUIStore = StoreApi<EditorUI>;
export const makeUIStore = () => createStore<EditorUI>(() => ({
  picked: new Set(), anchor: null, head: null, toast: null, find: "", findCurrent: null, finding: false,
  askAI: null, draftAI: null, blocksAI: [], writing: false, slash: null, slashQuery: "", slashIndex: 0, mention: null, hover: null,
}));

// ---------------------------------------------------------------- the controller

/** What a block's text editor offers the rest of the editor. */
export interface BlockApi {
  el: HTMLElement;
  /** current text (what's in the DOM) */
  text: () => string;
  selection: () => { start: number; end: number } | null;
  select: (start: number, end?: number) => void;
  /** replaces the whole text (an edit that can be undone) and selects `sel` */
  setText: (text: string, start: number, end?: number) => void;
  /** redraws the DOM with `text` without recording an edit (after undo/redo, when the store text may not have changed) */
  redraw: (text: string) => void;
}

interface Snapshot { title: string; blocks: Block[]; focus: { id: UUID; start: number; end: number } | null }

export class EditorController {
  noteId: UUID;
  ui: EditorUIStore = makeUIStore();
  /** typed text not yet in the store, by block id (the note's own id is its title) */
  pending = new Map<UUID, string>();
  apis = new Map<UUID, BlockApi>();
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  private wantFocus: { id: UUID; start: number; end: number } | null = null;
  private undoStack: Snapshot[] = [];
  private redoStack: Snapshot[] = [];
  private lastTyping: { id: UUID; at: number } | null = null;

  constructor(noteId: UUID) { this.noteId = noteId; }

  note(): Note | undefined { return getNote(useWorkspace.getState().ws, this.noteId); }
  /** The page with text still being typed laid over it. */
  live(): Note | undefined {
    const n = this.note();
    if (!n || this.pending.size === 0) return n;
    return produce(n, (d) => {
      for (const [id, text] of this.pending) {
        if (id === d.id) d.title = text;
        else { const b = d.blocks.find((x) => x.id === id); if (b) b.text = text; }
      }
    });
  }
  hidden(): Set<UUID> { const n = this.note(); return n ? hiddenBlocks(n) : new Set(); }
  get locked(): boolean { return this.note()?.locked ?? false; }

  // ---- typing

  /** Text typed into a block (or the title): saved a moment later, or at once when something else needs the page. */
  typed(id: UUID, text: string) {
    this.pending.set(id, text);
    clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => this.flush(), 350);
  }

  flush() {
    clearTimeout(this.flushTimer);
    if (this.pending.size === 0) return;
    const entries = [...this.pending];
    this.pending.clear();
    commitNote(this.noteId, (d) => {
      for (const [id, text] of entries) {
        if (id === d.id) { if (d.title !== text) d.title = text; }
        else { const b = d.blocks.find((x) => x.id === id); if (b && b.text !== text) b.text = text; }
      }
    });
  }

  // ---- undo across blocks

  private snapshot(): Snapshot | null {
    const n = this.live();
    if (!n) return null;
    return { title: n.title, blocks: n.blocks as Block[], focus: this.currentFocus() };
  }
  private currentFocus(): Snapshot["focus"] {
    const el = document.activeElement as HTMLElement | null;
    const id = el?.closest<HTMLElement>("[data-bt]")?.dataset.bt;
    if (!id) return null;
    const sel = this.apis.get(id)?.selection();
    return sel ? { id, start: sel.start, end: sel.end } : null;
  }
  /** Remembers the page before an edit. Typing in one block coalesces until a pause. */
  checkpoint(typingIn?: UUID) {
    const now = Date.now();
    if (typingIn && this.lastTyping && this.lastTyping.id === typingIn && now - this.lastTyping.at < 1200) { this.lastTyping.at = now; return; }
    this.lastTyping = typingIn ? { id: typingIn, at: now } : null;
    const s = this.snapshot();
    if (!s) return;
    this.undoStack.push(s);
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
  }
  get canUndo() { return this.undoStack.length > 0; }

  private restore(s: Snapshot) {
    this.pending.clear();
    commitNote(this.noteId, (d) => { d.title = s.title; d.blocks = s.blocks as Draft<Block>[]; });
    // the text typed just before may have been flushed and rolled back in one go: the store text is then unchanged and React would not redraw
    for (const [bid, api] of this.apis) {
      const want = bid === this.noteId ? s.title : s.blocks.find((x) => x.id === bid)?.text;
      if (want !== undefined && api.text() !== want) api.redraw(want);
    }
    const picked = this.ui.getState().picked;
    const ids = new Set(s.blocks.map((b) => b.id));
    this.ui.setState({ toast: null, picked: new Set([...picked].filter((id) => ids.has(id))) });
    if (s.focus) this.focus(s.focus.id, s.focus.start, s.focus.end);
  }
  undo(): boolean {
    this.flush();
    const s = this.undoStack.pop();
    if (!s) return false;
    const now = this.snapshot();
    if (now) this.redoStack.push(now);
    this.lastTyping = null;
    this.restore(s);
    return true;
  }
  redo(): boolean {
    this.flush();
    const s = this.redoStack.pop();
    if (!s) return false;
    const now = this.snapshot();
    if (now) this.undoStack.push(now);
    this.lastTyping = null;
    this.restore(s);
    return true;
  }

  /** A change to the page's blocks that Ctrl+Z can take back. */
  change(fn: (n: Draft<Note>) => void, o?: { undo?: boolean }) {
    this.flush();
    if (o?.undo !== false) this.checkpoint();
    commitNote(this.noteId, fn);
  }

  // ---- focus

  /** Puts the caret in a block (or the title, with the note's id) once it is on screen. */
  focus(id: UUID, start = 0, end = start) {
    this.wantFocus = { id, start, end };
    if (this.ui.getState().picked.size > 0) this.ui.setState({ picked: new Set(), anchor: null, head: null });
    requestAnimationFrame(() => this.applyFocus());
  }
  applyFocus() {
    const f = this.wantFocus;
    if (!f) return;
    const api = this.apis.get(f.id);
    if (!api) return;
    this.wantFocus = null;
    api.el.focus({ preventScroll: true });
    const len = api.text().length;
    api.select(Math.min(f.start, len), Math.min(f.end, len));
    const r = api.el.getBoundingClientRect();
    if (r.top < 60 || r.bottom > window.innerHeight - 40) api.el.scrollIntoView({ block: "nearest" });
  }
  /** Called by a block's editor when it mounts, so a focus asked before it existed lands. */
  wants(id: UUID) { return this.wantFocus?.id === id; }

  // ---- chosen blocks

  pick(ids: Set<UUID>, head: UUID | null) {
    const a = document.activeElement as HTMLElement | null;
    if (a && a.closest("[data-bt]")) a.blur();
    const s = this.ui.getState();
    const anchor = s.anchor && ids.has(s.anchor) ? s.anchor : head;
    this.ui.setState({ picked: ids, head, anchor });
  }
  clearPick() { this.ui.setState({ picked: new Set(), anchor: null, head: null }); }

  say(text: string) {
    this.ui.setState({ toast: text });
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.ui.setState({ toast: null }), 5000);
  }

  dispose() { this.flush(); clearTimeout(this.toastTimer); }
}

export const EditorContext = createContext<EditorController | null>(null);
export function useEditor(): EditorController {
  const c = useContext(EditorContext);
  if (!c) throw new Error("useEditor outside NoteEditor");
  return c;
}
export function useUI<T>(pick: (s: EditorUI) => T): T { return useStore(useEditor().ui, pick); }
