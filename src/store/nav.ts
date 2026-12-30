// Where the main window is (Sources/Plume/WorkspaceViews.swift WorkNav + CalendarWindow.swift WindowModel). One store.
// Persisted bits (hideSidebar, tasksLayout, showInbox, expanded, foldedGroups, viewMode) live in localStorage.
import { create } from "zustand";
import type { CalEvent, UUID } from "@/core/types";
import { toast } from "@/ui";

export type Section =
  | { kind: "home" } | { kind: "today" } | { kind: "upcoming" } | { kind: "calendar" } | { kind: "notes" } | { kind: "tasks" }
  | { kind: "events" } | { kind: "favorites" } | { kind: "recent" } | { kind: "planner" } | { kind: "trash" } | { kind: "templates" }
  | { kind: "people" } | { kind: "library" }
  | { kind: "folder"; id: UUID } | { kind: "tag"; id: UUID } | { kind: "database"; id: UUID };
export type SectionKind = Section["kind"];
export type ViewMode = "day" | "week" | "month" | "year" | "tasks" | "agenda";
export type SettingsPaneId = "profile" | "general" | "notes" | "calendars" | "accounts" | "meetings" | "workspace" | "connections" | "ask" | "license" | "feedback" | "about";

const ls = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem("plume.nav." + k); return v === null ? d : (JSON.parse(v) as T); } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem("plume.nav." + k, JSON.stringify(v)); } catch { /* ignore */ } },
};
const startOfDay = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };

interface Nav {
  section: Section;
  day: Date;                       // the day Today / Upcoming / the calendar's mini month show
  openTask: UUID | null;
  openNote: UUID | null;
  hideSidebar: boolean;
  tasksLayout: "list" | "board" | string;
  showInbox: boolean;
  inboxFilter: number;
  searching: boolean;
  query: string;
  palette: boolean;                // Ctrl+P
  shortcuts: boolean;              // Ctrl+/
  showDone: boolean;
  month: Date;                     // first of the month shown by the sidebar mini calendar
  plannerPrompt: string | null;    // a question waiting for the planner ("Plan my day")
  expanded: UUID[];                // page tree nodes opened
  foldedGroups: string[];
  renaming: UUID | null;
  // calendar window
  mode: ViewMode;
  anchor: Date;
  showAsk: boolean;
  showAdd: boolean;                // the New Event sheet
  addSeed: { text?: string; start?: Date } | null;
  inspected: CalEvent | null;
  settings: boolean;               // Settings shown in place of the workspace
  settingsPane: SettingsPaneId;
  // actions
  go: (section: Section) => void;
  openNoteById: (id: UUID) => void;
  newNote: (o?: { folder?: UUID; tag?: UUID; parent?: UUID }) => void;   // implemented by features/notes via registerNewNote
  ask: (text: string) => void;
  notify: (text: string) => void;
  step: (days: number) => void;
  setMode: (m: ViewMode) => void;
  toggleExpanded: (id: UUID) => void;
  toggleGroup: (name: string) => void;
  patch: (p: Partial<Nav>) => void;
  openSettings: (pane?: SettingsPaneId) => void;
}

let newNoteImpl: (o?: { folder?: UUID; tag?: UUID; parent?: UUID }) => UUID = () => { throw new Error("notes not registered"); };
/** features/notes registers how a page is created (it needs the workspace store); nav.newNote then opens it. */
export function registerNewNote(fn: typeof newNoteImpl) { newNoteImpl = fn; }

export const useNav = create<Nav>((set, get) => ({
  section: { kind: "home" }, day: startOfDay(new Date()), openTask: null, openNote: null,
  hideSidebar: ls.get("hideSidebar", false), tasksLayout: ls.get("tasksLayout", "list"), showInbox: ls.get("showInbox", true), inboxFilter: 0,
  searching: false, query: "", palette: false, shortcuts: false, showDone: false,
  month: new Date(new Date().getFullYear(), new Date().getMonth(), 1), plannerPrompt: null,
  expanded: ls.get<UUID[]>("expanded", []), foldedGroups: ls.get<string[]>("foldedGroups", []), renaming: null,
  mode: ls.get<ViewMode>("viewMode", "week"), anchor: startOfDay(new Date()), showAsk: false, showAdd: false, addSeed: null, inspected: null,
  settings: false, settingsPane: "general",

  go: (section) => set({ section, searching: false, settings: false }),
  openNoteById: (id) => set({ openNote: id, section: { kind: "notes" }, settings: false, searching: false }),
  newNote: (o) => {
    const id = newNoteImpl(o);
    const expanded = o?.parent && !get().expanded.includes(o.parent) ? [...get().expanded, o.parent] : get().expanded;
    ls.set("expanded", expanded);
    set({ expanded, openNote: id, section: { kind: "notes" }, settings: false, searching: false });
  },
  ask: (text) => set({ plannerPrompt: text, section: { kind: "planner" }, settings: false, searching: false }),
  notify: (text) => toast(text, { ms: 2000 }),
  step: (days) => { const d = new Date(get().day); d.setDate(d.getDate() + days); set({ day: d }); },
  setMode: (mode) => { ls.set("viewMode", mode); set({ mode }); },
  toggleExpanded: (id) => { const s = new Set(get().expanded); s.has(id) ? s.delete(id) : s.add(id); const expanded = [...s]; ls.set("expanded", expanded); set({ expanded }); },
  toggleGroup: (name) => { const s = new Set(get().foldedGroups); s.has(name) ? s.delete(name) : s.add(name); const foldedGroups = [...s]; ls.set("foldedGroups", foldedGroups); set({ foldedGroups }); },
  patch: (p) => {
    if ("hideSidebar" in p) ls.set("hideSidebar", p.hideSidebar);
    if ("tasksLayout" in p) ls.set("tasksLayout", p.tasksLayout);
    if ("showInbox" in p) ls.set("showInbox", p.showInbox);
    set(p as Partial<Nav>);
  },
  openSettings: (pane) => set({ settings: true, settingsPane: pane ?? get().settingsPane }),
}));
export const sameSection = (a: Section, b: Section) => a.kind === b.kind && (("id" in a ? a.id : null) === ("id" in b ? b.id : null));
