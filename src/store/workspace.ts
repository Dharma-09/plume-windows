// The workspace (tasks, notes, folders, tags, databases, trash, templates) kept in workspace.json.
// Port of Sources/Plume/WorkspaceModel.swift: edits save a moment after the last change; edits made elsewhere
// (the panel window, another PC through OneDrive, the MCP server) are read back in when the file changes, and when
// both sides changed they are merged (core `mergeWorkspace`, a three-way merge by id).
import { create } from "zustand";
import { produce, type Draft } from "immer";
import type { UUID, Workspace } from "@/core/types";
import { decodeWorkspace, encodeWorkspace, starterWorkspace, mergeWorkspace, toggleTask } from "@/core";
import { workspaceFile } from "@/platform";

interface WorkspaceStore {
  ws: Workspace;
  ready: boolean;
  saving: boolean;
  saveError: string | null;
  /** A short notice (storage moved, merged...). Shown by the shell as a toast. */
  notice: string | null;
  /** A task just ticked off: stays in its list struck through for 3 s with Undo. */
  justDone: UUID | null;
  fading: Set<UUID>;
  /** "Moved to Trash" with a way to open it, shown briefly after a page is deleted. */
  trashed: string | null;
  /** Edit the workspace. `fn` mutates the immer draft (core functions mutate in place). Saves after a pause. */
  update: (fn: (draft: Draft<Workspace>) => void) => void;
  complete: (id: UUID) => void;
  undoDone: () => void;
  showing: (task: { id: UUID; status: string }) => boolean;
  saveNow: () => Promise<void>;
  /** Re-reads the file (used when it changed elsewhere, or after changing the storage folder). */
  reload: () => Promise<void>;
  init: () => Promise<void>;
  setNotice: (n: string | null) => void;
  setTrashed: (n: string | null) => void;
}

let modified: number | null = null;
let base: Workspace | null = null;       // the workspace as last read or saved
let revision = 0, writingRevision = 0, pending = false, inFlight = false, unreadable = false;
let saveTimer: ReturnType<typeof setTimeout> | undefined, doneTimer: ReturnType<typeof setTimeout> | undefined, trashTimer: ReturnType<typeof setTimeout> | undefined;
let pendingSince = 0;

export const useWorkspace = create<WorkspaceStore>((set, get) => ({
  ws: starterWorkspace(new Date()),
  ready: false, saving: false, saveError: null, notice: null, justDone: null, fading: new Set(), trashed: null,

  update: (fn) => {
    const next = produce(get().ws, fn);
    if (next === get().ws) return;
    set({ ws: next });
    markDirty();
  },

  complete: (id) => {
    const before = get().ws.tasks.find((t) => t.id === id);
    if (!before) return;
    get().update((w) => { toggleTask(w, id, new Date()); });
    const now = get().ws.tasks.find((t) => t.id === id);
    const fading = new Set(get().fading);
    if (before.status === "done" || !now || now.status !== "done") { fading.delete(id); set({ fading, justDone: get().justDone === id ? null : get().justDone }); return; }
    fading.add(id);
    set({ fading, justDone: id });
    clearTimeout(doneTimer);
    doneTimer = setTimeout(() => set({ fading: new Set(), justDone: null }), 3000);
  },
  undoDone: () => {
    const id = get().justDone; if (!id) return;
    const t = get().ws.tasks.find((x) => x.id === id);
    if (t?.status === "done") get().update((w) => { toggleTask(w, id, new Date()); });
    const fading = new Set(get().fading); fading.delete(id);
    set({ fading, justDone: null });
  },
  showing: (task) => task.status !== "done" || get().fading.has(task.id),

  saveNow: async () => { await save(); },
  reload: async () => { await readBack(true); },
  setNotice: (notice) => set({ notice }),
  setTrashed: (trashed) => { set({ trashed }); clearTimeout(trashTimer); if (trashed) trashTimer = setTimeout(() => set({ trashed: null }), 6000); },

  init: async () => {
    let r;
    try { r = await workspaceFile.read(); } catch (e) { unreadable = true; set({ ready: true, saveError: "Couldn’t open the workspace. The original is untouched. " + String(e) }); return; }
    modified = r.modified;
    if (r.json) {
      try { const ws = decodeWorkspace(r.json); base = ws; set({ ws, ready: true }); }
      catch (e) { unreadable = true; set({ ready: true, saveError: "Couldn’t read the workspace file. The original is untouched. " + String(e) }); return; }
    } else {
      const ws = starterWorkspace(new Date()); base = null; set({ ws, ready: true }); markDirty();
    }
    workspaceFile.onChanged(() => { void readBack(false); });
    window.addEventListener("focus", () => { void readBack(false); });
    window.addEventListener("beforeunload", () => { if (pending) void save(); });
  },
}));

/** Saves what is waiting now, for the app is about to quit (main.swift applicationShouldTerminate). Gives up after a few seconds. */
export async function flushWorkspace(): Promise<void> {
  for (let i = 0; i < 40 && pending && !unreadable && !useWorkspace.getState().saveError; i++) {
    await save();
    if (pending) await new Promise((r) => setTimeout(r, 50));
  }
}

function markDirty() {
  revision += 1; pending = true;
  if (unreadable || useWorkspace.getState().saveError) return;
  if (!useWorkspace.getState().saving) useWorkspace.setState({ saving: true });
  if (!pendingSince) pendingSince = Date.now();
  clearTimeout(saveTimer);
  const delay = Math.min(400, Math.max(0, 2000 - (Date.now() - pendingSince)));
  saveTimer = setTimeout(() => { void save(); }, delay);
}

async function save() {
  clearTimeout(saveTimer);
  if (!pending || unreadable || inFlight || useWorkspace.getState().saveError) return;
  const snapshot = useWorkspace.getState().ws;
  pendingSince = 0; writingRevision = revision; inFlight = true;
  try {
    modified = await workspaceFile.write(encodeWorkspace(snapshot), modified);
    base = snapshot;
    inFlight = false;
    if (revision !== writingRevision) { void save(); return; }
    pending = false;
    useWorkspace.setState({ saving: false });
  } catch (e) {
    inFlight = false;
    if (String(e).includes("conflict")) { await mergeWithFile(); return; }
    useWorkspace.setState({ saving: false, saveError: "Changes haven’t been saved. " + String(e) });
  }
}

/** The file changed under us while we had unsaved edits: lay our edits over it and save. */
async function mergeWithFile() {
  let r;
  try { r = await workspaceFile.read(); } catch (e) { useWorkspace.setState({ saving: false, saveError: "Another app changed this workspace. " + String(e) }); return; }
  if (!r.json) { modified = null; void save(); return; }
  try {
    const theirs = decodeWorkspace(r.json);
    const merged = mergeWorkspace(base ?? theirs, useWorkspace.getState().ws, theirs);
    modified = r.modified; base = theirs;
    useWorkspace.setState({ ws: merged });
    revision += 1; pending = true;
    await save();
  } catch (e) {
    useWorkspace.setState({ saving: false, saveError: "Another app changed this workspace. Save a copy before reloading. " + String(e) });
  }
}

/** Reads the file back in when someone else changed it. Never overwrites unsaved edits: merges them instead. */
async function readBack(force: boolean) {
  if (inFlight) return;
  let r;
  try { r = await workspaceFile.read(); } catch { return; }
  if (!r.json || (!force && r.modified === modified)) return;
  try {
    const theirs = decodeWorkspace(r.json);
    if (pending && base) {
      const merged = mergeWorkspace(base, useWorkspace.getState().ws, theirs);
      modified = r.modified; base = theirs;
      useWorkspace.setState({ ws: merged });
      revision += 1; markDirty();
    } else {
      modified = r.modified; base = theirs;
      useWorkspace.setState({ ws: theirs, saveError: null });
      unreadable = false;
    }
  } catch { /* half-written file: the next change event reads it again */ }
}
