// Teamspaces.swift: pages shared in a workspace, as in Notion. Everyone in the workspace sees them in the sidebar.
// Each PC keeps its own copy of a shared page, in workspace.json with the other pages (as the Mac does). Plume sends your
// edits a few seconds after you make them and brings in others' edits every 15 seconds; when two people change the same
// page, the newest save wins. Which page is shared where, and the stamps of the last send and bring-in, are kept on this
// PC in teamspaces.json (the Mac keeps them in its defaults).
import { create } from "zustand";
import type { UUID } from "@/core/types";
import { isInside } from "@/core";
import { appData } from "@/platform";
import { useWorkspace } from "@/store/workspace";
import { useNav } from "@/store/nav";
import { account, call, useAccountStore } from "./account";
import { Problem, applyPulled, dropLeft, emptyTeamState, needsPush, noteFromWire, noteToWire, pageUUID, planRefresh, stamp, teamChildren, teamRoots, type TeamPage, type TeamState } from "./model";

const FILE = "teamspaces.json";
const EVERY = 15_000;
/** How long after an edit to a shared page it is sent. */
const PUSH_DELAY = 3_000;

interface TeamStore {
  /** What the server says is in each workspace. */
  pages: Record<string, TeamPage[]>;
  /** Page → the workspace it's shared in. */
  shared: Record<UUID, string>;
  problem: string | null;
  syncing: boolean;
}
export const useTeamspaces = create<TeamStore>(() => ({ pages: {}, shared: {}, problem: null, syncing: false }));

const state: TeamState = emptyTeamState();
let loaded: Promise<void> | null = null;
let timer: ReturnType<typeof setInterval> | undefined;
let pushTimer: ReturnType<typeof setTimeout> | undefined;
let busy = false;

const publish = () => useTeamspaces.setState({ shared: { ...state.shared } });
const setProblem = (e: unknown) => useTeamspaces.setState({ problem: e == null ? null : Problem.from(e, account.base()).message });

function load(): Promise<void> {
  if (loaded) return loaded;
  loaded = (async () => {
    try {
      const raw = await appData.read(FILE);
      if (raw) { const o = JSON.parse(raw) as Partial<TeamState>; Object.assign(state.shared, o.shared ?? {}); Object.assign(state.sent, o.sent ?? {}); Object.assign(state.seen, o.seen ?? {}); }
    } catch { /* start empty */ }
    publish();
  })();
  return loaded;
}
function save() {
  publish();
  void appData.write(FILE, JSON.stringify(state)).catch(() => {});
}

const note = (id: UUID) => useWorkspace.getState().ws.notes.find((n) => n.id === id);

/** The workspace a page is shared in, or undefined for a private page. */
export const spaceOf = (id: UUID): string | undefined => useTeamspaces.getState().shared[id];
/** Hook form of `spaceOf`, for the Private group (pages with no workspace) and page headers. */
export const useSpaceOf = (id: UUID | null | undefined) => useTeamspaces((s) => (id ? s.shared[id] : undefined));
export const roots = (space: string) => teamRoots(useTeamspaces.getState().pages[space] ?? []);
export const children = (page: string, space: string) => teamChildren(useTeamspaces.getState().pages[space] ?? [], page);

/** Sends a page if it changed since it was last sent. */
async function push(id: UUID) {
  const space = state.shared[id]; const n = note(id);
  if (!space || !n || !needsPush(n, state)) return;
  const body = JSON.stringify(noteToWire(n, state.shared, space));
  const text = await call("PUT", `/spaces/${space}/pages/${id}`, { raw: body, type: "application/json" });
  state.sent[id] = stamp(n.updated);
  try { const saved = JSON.parse(text) as { updatedAt?: number }; if (typeof saved.updatedAt === "number") state.seen[id] = saved.updatedAt; } catch { /* no stamp */ }
}

async function pull(id: UUID, space: string) {
  const text = await call("GET", `/spaces/${space}/pages/${id}`);
  let one: { updatedAt: number; page: unknown };
  try { one = JSON.parse(text); } catch { throw Problem.notUnderstood(); }
  const incoming = noteFromWire(one.page);
  useWorkspace.getState().update((w) => { applyPulled(w, incoming); });
  state.shared[id] = space;
  state.sent[id] = stamp(incoming.updated);
  state.seen[id] = one.updatedAt;
  save();
}

/** Reads the workspace's list and brings in pages others changed. */
async function refresh(space: string) {
  try {
    const text = await call("GET", `/spaces/${space}/pages`);
    let list: TeamPage[];
    try { list = (JSON.parse(text) as { pages: TeamPage[] }).pages ?? []; } catch { throw Problem.notUnderstood(); }
    useTeamspaces.setState((s) => ({ pages: { ...s.pages, [space]: list }, problem: null }));
    for (const id of planRefresh(space, list, state, note)) { try { await pull(id, space); } catch { /* next time */ } }
    save();
  } catch (e) { setProblem(e); }
}

export const teamspaces = {
  /** Keeps shared pages in step: now, then every 15 seconds, and a few seconds after a shared page is edited. Safe to call often. */
  start() {
    if (timer) return;
    timer = setInterval(() => { void teamspaces.sync(); }, EVERY);
    void teamspaces.sync();
  },
  stop() { clearInterval(timer); timer = undefined; },

  async sync() {
    await load();
    await account.ready();
    if (!useAccountStore.getState().signedIn || busy) return;
    busy = true; useTeamspaces.setState({ syncing: true });
    try {
      // your edits first, so the newest save wins
      for (const id of Object.keys(state.shared)) { if (note(id)) { try { await push(id); } catch { /* next time */ } } }
      const me = useAccountStore.getState().me;
      const spaces = (me?.spaces ?? []).map((s) => s.id);
      for (const space of spaces) await refresh(space);
      // pages of workspaces you left stay on this PC, as private pages
      if (me) dropLeft(state, spaces);
      save();
    } finally { busy = false; useTeamspaces.setState({ syncing: false }); }
  },

  /** Sends shared pages edited since they were last sent (a few seconds after an edit). */
  async pushChanged() {
    await load();
    if (!useAccountStore.getState().signedIn || busy) return;
    busy = true;
    try {
      for (const id of Object.keys(state.shared)) { const n = note(id); if (n && needsPush(n, state)) { try { await push(id); } catch (e) { setProblem(e); } } }
      save();
    } finally { busy = false; }
  },

  /** Moves a page, with the pages inside it, into a workspace. */
  async share(id: UUID, space: string) {
    await load();
    const ws = useWorkspace.getState().ws;
    if (!ws.notes.some((n) => n.id === id)) return;
    const family = [id, ...ws.notes.filter((n) => n.id !== id && isInside(ws, n.id, id)).map((n) => n.id)];
    try {
      for (const page of family) {
        const old = state.shared[page];
        if (old && old !== space) { try { await call("DELETE", `/spaces/${old}/pages/${page}`); } catch { /* gone already */ } }
        state.shared[page] = space;
        delete state.sent[page];
        await push(page);
      }
      setProblem(null);
      save();
      await refresh(space);
    } catch (e) {
      for (const page of family) if (state.sent[page] === undefined) delete state.shared[page];
      setProblem(e);
      save();
    }
  },

  /** Takes a page (and the pages inside it) out of its workspace: it stays on this PC as a private page. */
  async makePrivate(id: UUID) {
    await load();
    const space = state.shared[id]; if (!space) return;
    const ws = useWorkspace.getState().ws;
    const family = [id, ...ws.notes.filter((n) => n.id !== id && isInside(ws, n.id, id) && state.shared[n.id] === space).map((n) => n.id)];
    try {
      for (const page of family) {
        await call("DELETE", `/spaces/${space}/pages/${page}`);
        delete state.shared[page]; delete state.sent[page]; delete state.seen[page];
      }
      setProblem(null);
    } catch (e) { setProblem(e); }
    save();
    await refresh(space);
  },

  /** Makes a new page straight in a workspace (inside `parent` when given) and opens it. */
  newPage(space: string, parent?: UUID) {
    const nav = useNav.getState();
    nav.newNote(parent ? { parent } : undefined);
    const id = useNav.getState().openNote;
    if (id) void teamspaces.share(id, space);
  },

  /** Opens a shared page, bringing it to this PC first if someone else made it. */
  async open(page: TeamPage, space: string) {
    const id = pageUUID(page.id); if (!id) return;
    if (note(id)) { useNav.getState().openNoteById(id); return; }
    try { await pull(id, space); if (note(id)) useNav.getState().openNoteById(id); }
    catch (e) { setProblem(e); }
  },
};

// Edits to shared pages go out a few seconds after they are made.
if (typeof window !== "undefined") {
  void load();
  let lastNotes = useWorkspace.getState().ws.notes;
  useWorkspace.subscribe((s) => {
    if (s.ws.notes === lastNotes) return;
    lastNotes = s.ws.notes;
    const changed = Object.keys(state.shared).some((id) => { const n = s.ws.notes.find((x) => x.id === id); return !!n && needsPush(n, state); });
    if (!changed) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => { void teamspaces.pushChanged(); }, PUSH_DELAY);
  });
  // start and stop with the sign-in
  useAccountStore.subscribe((s, prev) => { if (s.signedIn && !prev.signedIn) teamspaces.start(); if (!s.signedIn && prev.signedIn) teamspaces.stop(); });
}
