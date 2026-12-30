// Plume's own data: tasks, notes, folders and tags (Sources/PlumeCore/Workspace.swift). Events stay in the calendars
// and are linked by their identifiers. Everything is plain JSON-shaped values (see types.ts).
//
// Functions that were `mutating` in Swift take the workspace (or note) first and change it IN PLACE, so they can run on an
// immer draft; they return what the Swift returned. The others return new values and never change their arguments.

import { addDays, addMonths, addYears, isSameDay, isWeekend, nowISO, startOfDay, toISO, tryParseDate } from "./dates";
import { newId } from "./ids";
import { withoutColor } from "./inline";
import { localizedContains, trimSpaces } from "./text";
import type {
  Block, BlockKind, Folder, ISODate, Note, PersonLink, Priority, Subtask, Tag, TaskItem, TaskRepeat, TaskStatus, UUID, Workspace,
} from "./types";

// ---- enums

/** All priorities, lowest first. */
export const PRIORITIES: Priority[] = [0, 1, 2, 3, 4];
export const PRIORITY_TITLES = ["None", "Low", "Medium", "High", "Urgent"] as const;
/** "None", "Low", "Medium", "High" or "Urgent". */
export const priorityTitle = (p: Priority): string => PRIORITY_TITLES[p];

export const TASK_STATUSES: TaskStatus[] = ["backlog", "todo", "doing", "done"];
/** "Backlog", "To Do", "In Progress", "Done". */
export function statusTitle(s: TaskStatus): string {
  switch (s) { case "backlog": return "Backlog"; case "todo": return "To Do"; case "doing": return "In Progress"; case "done": return "Done"; }
}

export const TASK_REPEATS: TaskRepeat[] = ["never", "daily", "weekdays", "weekly", "monthly", "yearly"];
/** "Never", "Every day", "Every weekday", "Every week", "Every month", "Every year". */
export function repeatTitle(r: TaskRepeat): string {
  switch (r) {
    case "never": return "Never"; case "daily": return "Every day"; case "weekdays": return "Every weekday";
    case "weekly": return "Every week"; case "monthly": return "Every month"; case "yearly": return "Every year";
  }
}

/** The next date after `date` this repeats on; null for "never". Months and years clamp to the end of a short month. */
export function repeatNext(repeat: TaskRepeat, date: Date): Date | null {
  switch (repeat) {
    case "never": return null;
    case "daily": return addDays(date, 1);
    case "weekly": return addDays(date, 7);
    case "monthly": return addMonths(date, 1);
    case "yearly": return addYears(date, 1);
    case "weekdays": {
      let d = addDays(date, 1);
      while (isWeekend(d)) d = addDays(d, 1);
      return d;
    }
  }
}

export const BLOCK_KINDS: BlockKind[] = [
  "text", "heading1", "heading2", "heading3", "bullet", "numbered", "todo", "quote", "code", "callout", "divider", "task", "event",
  "note", "image", "database", "page", "toc", "toggle", "table", "bookmark",
];

/** The menu name of a block kind: "Heading 1", "Bulleted list", "To-do"... */
export function blockKindTitle(kind: BlockKind): string {
  switch (kind) {
    case "text": return "Text"; case "heading1": return "Heading 1"; case "heading2": return "Heading 2"; case "heading3": return "Heading 3";
    case "bullet": return "Bulleted list"; case "numbered": return "Numbered list"; case "todo": return "To-do"; case "quote": return "Quote";
    case "code": return "Code"; case "callout": return "Callout"; case "divider": return "Divider"; case "task": return "Task";
    case "event": return "Event"; case "note": return "Link to note"; case "image": return "Image"; case "database": return "Linked database";
    case "page": return "Page"; case "toc": return "Table of contents"; case "toggle": return "Toggle list";
    case "table": return "Table"; case "bookmark": return "Web bookmark";
  }
}

/** The Mac's SF Symbol name of a block kind (a hint for choosing a lucide icon). */
export function blockKindSymbol(kind: BlockKind): string {
  switch (kind) {
    case "text": return "text.alignleft"; case "heading1": return "textformat.size.larger"; case "heading2": return "textformat.size";
    case "heading3": return "textformat.size.smaller"; case "bullet": return "list.bullet"; case "numbered": return "list.number";
    case "todo": return "checkmark.square"; case "quote": return "text.quote"; case "code": return "chevron.left.forwardslash.chevron.right";
    case "callout": return "lightbulb"; case "divider": return "minus"; case "task": return "checklist"; case "event": return "calendar";
    case "note": return "doc.text"; case "image": return "photo"; case "database": return "tablecells"; case "page": return "doc.badge.plus";
    case "toc": return "list.bullet.indent"; case "toggle": return "chevron.right.square"; case "table": return "tablecells"; case "bookmark": return "link";
  }
}

// ---- constructors

let lastOrder = 0;
/** A task's `order`: seconds since 1970, always increasing so tasks made in the same millisecond keep their order. */
export function nextOrder(): number {
  const now = Date.now() / 1000;
  lastOrder = now > lastOrder ? now : lastOrder + 1e-6;
  return lastOrder;
}

const iso = (v: Date | ISODate): ISODate => (v instanceof Date ? toISO(v) : v);

export function makeTag(name: string, color = "blue"): Tag { return { id: newId(), name, color }; }

export function makeFolder(name: string, icon = "📁", parent?: UUID | null): Folder {
  const f: Folder = { id: newId(), name, icon };
  if (parent) f.parent = parent;
  return f;
}

export function makeSubtask(title: string, done = false): Subtask { return { id: newId(), title, done }; }

/** A new open task. `due` may be a Date or an ISO string. */
export function makeTask(title: string, due?: Date | ISODate | null): TaskItem {
  const t: TaskItem = {
    id: newId(), title, notes: "", status: "todo", priority: 0, hasTime: false, repeats: "never", habit: false, streak: 0,
    subtasks: [], tags: [], events: [], linkedNotes: [], people: [], created: nowISO(), order: nextOrder(),
  };
  if (due) t.due = iso(due);
  return t;
}

/** A new block. `ref` links a task, note, event, database, page, image or bookmark address. */
export function makeBlock(kind: BlockKind = "text", text = "", ref?: string | null): Block {
  const b: Block = { id: newId(), kind, text, checked: false, indent: 0, color: "" };
  if (ref !== undefined && ref !== null) b.ref = ref;
  return b;
}

/** A new page with one empty block. */
export function makeNote(title: string, icon = "📝"): Note {
  const now = nowISO();
  return {
    id: newId(), title, icon, cover: "", blocks: [makeBlock()], fullWidth: false, locked: false, font: "", smallText: false,
    tags: [], favorite: false, published: false, events: [], people: [], created: now, updated: now,
  };
}

export function makePersonLink(id: string, name: string): PersonLink { return { id, name }; }

/** An empty workspace. */
export function makeWorkspace(): Workspace {
  return { version: 1, tasks: [], notes: [], folders: [], tags: [], recent: [], databases: [], trash: [], templates: [] };
}

/** A first workspace, so the window is not empty on first run. */
export function starterWorkspace(now: Date = new Date()): Workspace {
  const w = makeWorkspace();
  const work = makeFolder("Work", "💼"), personal = makeFolder("Personal", "🏡");
  w.folders = [work, personal];
  const health = makeTag("Health", "green"), ideas = makeTag("Ideas", "purple"), workTag = makeTag("Work", "blue");
  w.tags = [health, ideas, workTag];
  const welcome = makeNote("Welcome to Plume", "⭐️");
  welcome.favorite = true;
  welcome.blocks = [
    makeBlock("heading2", "Your day, in one place"),
    makeBlock("text", "Plume puts your calendar, tasks and notes side by side. Events come from the calendars on your PC; tasks and notes live in your own OneDrive folder."),
    makeBlock("todo", "Check this off to see it done"),
    makeBlock("bullet", "Type # for a heading, - for a list, [] for a to-do, > for a quote, --- for a line"),
    makeBlock("bullet", "Link a task or an event with the + button beside any block"),
    makeBlock("callout", "Ask the planner to sum up your morning or plan your day: it uses your own Claude, ChatGPT, Gemini or Grok key."),
  ];
  w.notes = [welcome];
  const t1 = makeTask("Plan the week", startOfDay(now));
  t1.priority = 3;
  t1.tags = [workTag.id];
  t1.folder = work.id;
  t1.subtasks = [makeSubtask("Look at the calendar"), makeSubtask("Pick three things that matter")];
  const t2 = makeTask("Walk for 30 minutes", startOfDay(now));
  t2.habit = true;
  t2.repeats = "daily";
  t2.tags = [health.id];
  const t3 = makeTask("Read something new");
  w.tasks = [t1, t2, t3];
  return w;
}

// ---- task and note properties

export const taskDone = (t: TaskItem): boolean => t.status === "done";
/** Important: high or urgent. */
export const taskImportant = (t: TaskItem): boolean => t.priority >= 3;
export const taskProgress = (t: TaskItem): { done: number; total: number } => ({ done: t.subtasks.filter((s) => s.done).length, total: t.subtasks.length });

/** The note's words, for search and for the AI: title and block texts (colour markup removed), one per line. */
export function notePlainText(note: Note): string {
  return [note.title, ...note.blocks.map((b) => withoutColor(b.text))].filter((s) => s !== "").join("\n");
}

/** Markdown-style shortcuts typed at the start of a block: "# " heading, "- " bullet, "[] " to-do, "> " quote…
 * Returns the block's new kind and its text without the marker, or null when the text starts with none. */
export function blockShortcut(text: string): [BlockKind, string] | null {
  const pairs: [string, BlockKind][] = [["### ", "heading3"], ["## ", "heading2"], ["# ", "heading1"], ["- ", "bullet"], ["* ", "bullet"],
    ["1. ", "numbered"], ["[] ", "todo"], ["[ ] ", "todo"], ["> ", "quote"], ["``` ", "code"], ["! ", "callout"]];
  for (const [marker, kind] of pairs) if (text.startsWith(marker)) return [kind, text.slice(marker.length)];
  if (text === "---") return ["divider", ""];
  return null;
}

// ---- finding things

export const getTask = (ws: Workspace, id: UUID | null | undefined): TaskItem | undefined => ws.tasks.find((t) => t.id === id);
export const getNote = (ws: Workspace, id: UUID | null | undefined): Note | undefined => ws.notes.find((n) => n.id === id);
export const getTag = (ws: Workspace, id: UUID | null | undefined): Tag | undefined => ws.tags.find((t) => t.id === id);
export const getFolder = (ws: Workspace, id: UUID | null | undefined): Folder | undefined => ws.folders.find((f) => f.id === id);

const dueDate = (t: TaskItem): Date | null => tryParseDate(t.due);
const dueTime = (t: TaskItem): number | null => dueDate(t)?.getTime() ?? null;

/** Open tasks due before today. */
export function overdue(ws: Workspace, now: Date = new Date()): TaskItem[] {
  const today = startOfDay(now).getTime();
  return sortTasks(ws.tasks.filter((t) => !taskDone(t) && (dueTime(t) ?? Infinity) < today));
}

/** Tasks for one day: open ones due that day, and ones finished that day. */
export function tasksOn(ws: Workspace, day: Date): TaskItem[] {
  return sortTasks(ws.tasks.filter((t) => {
    const d = dueDate(t);
    if (d && isSameDay(d, day)) return true;
    const c = tryParseDate(t.completed);
    if (c && taskDone(t) && !t.due && isSameDay(c, day)) return true;
    return false;
  }));
}

/** The inbox: open tasks with no day and no folder. */
export function inbox(ws: Workspace): TaskItem[] {
  return sortTasks(ws.tasks.filter((t) => !taskDone(t) && !t.due && !t.folder));
}

/** Open tasks due in the next `days` days (today included), by day. */
export function upcoming(ws: Workspace, days = 14, now: Date = new Date()): { day: Date; tasks: TaskItem[] }[] {
  const start = startOfDay(now);
  const out: { day: Date; tasks: TaskItem[] }[] = [];
  for (let i = 0; i < days; i++) {
    const day = addDays(start, i);
    const list = ws.tasks.filter((t) => { const d = dueDate(t); return !taskDone(t) && d !== null && isSameDay(d, day); });
    if (list.length > 0) out.push({ day, tasks: sortTasks(list) });
  }
  return out;
}

const byUpdatedDesc = (a: Note, b: Note): number => (tryParseDate(b.updated)?.getTime() ?? 0) - (tryParseDate(a.updated)?.getTime() ?? 0);

export function itemsInFolder(ws: Workspace, id: UUID): { tasks: TaskItem[]; notes: Note[] } {
  return { tasks: sortTasks(ws.tasks.filter((t) => t.folder === id)), notes: ws.notes.filter((n) => n.folder === id).sort(byUpdatedDesc) };
}

export function itemsTagged(ws: Workspace, id: UUID): { tasks: TaskItem[]; notes: Note[] } {
  return { tasks: sortTasks(ws.tasks.filter((t) => t.tags.includes(id))), notes: ws.notes.filter((n) => n.tags.includes(id)).sort(byUpdatedDesc) };
}

/** Done tasks last; then by time, priority and the order they were made in. Returns a new array. */
export function sortTasks(list: TaskItem[]): TaskItem[] {
  const before = (a: TaskItem, b: TaskItem): boolean => {
    if (taskDone(a) !== taskDone(b)) return !taskDone(a);
    const x = dueTime(a), y = dueTime(b);
    if (x !== null && y !== null && x !== y) return x < y;
    if (x !== null && y === null) return true;
    if (x === null && y !== null) return false;
    if (a.priority !== b.priority) return a.priority > b.priority;
    return a.order < b.order;
  };
  return list.slice().sort((a, b) => (before(a, b) ? -1 : before(b, a) ? 1 : 0));
}

/** Tasks and pages containing the text (case- and accent-insensitive); nothing for an empty search. */
export function searchWorkspace(ws: Workspace, text: string): { tasks: TaskItem[]; notes: Note[] } {
  const q = trimSpaces(text);
  if (q === "") return { tasks: [], notes: [] };
  return {
    tasks: ws.tasks.filter((t) => localizedContains(t.title, q) || localizedContains(t.notes, q) || t.subtasks.some((s) => localizedContains(s.title, q))),
    notes: ws.notes.filter((n) => localizedContains(notePlainText(n), q)),
  };
}

// ---- changing things (in place)

/**
 * Ticks a task off, or back on. A repeating task gets its next date instead of staying done; a habit
 * counts up its streak when done on consecutive days. Returns the task, or undefined when there is none with that id.
 */
export function toggleTask(ws: Workspace, id: UUID, now: Date = new Date()): TaskItem | undefined {
  const t = ws.tasks.find((x) => x.id === id);
  if (!t) return undefined;
  if (taskDone(t)) {
    t.status = "todo";
    delete t.completed;
    return t;
  }
  const dueD = dueDate(t);
  const next = t.repeats !== "never" ? repeatNext(t.repeats, dueD ?? startOfDay(now)) : null;
  if (next) {
    if (t.habit) {
      const today = startOfDay(now).getTime();
      const completed = tryParseDate(t.completed);
      const last = completed ? startOfDay(completed).getTime() : null;
      const yesterday = addDays(startOfDay(now), -1).getTime();
      if (last === today) { /* done already today: the streak stands */ } else if (last === yesterday) t.streak += 1; else t.streak = 1;
    }
    t.completed = toISO(now);
    t.due = toISO(next);
    const remind = tryParseDate(t.remind);
    if (remind) { const nr = repeatNext(t.repeats, remind); if (nr) t.remind = toISO(nr); }
    for (const s of t.subtasks) s.done = false;
  } else {
    t.status = "done";
    t.completed = toISO(now);
  }
  return t;
}

/** Notes that an item was opened: newest first, twelve kept. */
export function touchRecent(ws: Workspace, id: UUID): void {
  ws.recent = [id, ...ws.recent.filter((x) => x !== id)].slice(0, 12);
}

/** Deletes a folder and its sub-folders; tasks and pages in it move out to no folder. */
export function deleteFolder(ws: Workspace, id: UUID): void {
  ws.folders = ws.folders.filter((f) => f.id !== id && f.parent !== id);
  for (const t of ws.tasks) if (t.folder === id) delete t.folder;
  for (const n of ws.notes) if (n.folder === id) delete n.folder;
}

/** Deletes a tag and takes it off every task and page. */
export function deleteTag(ws: Workspace, id: UUID): void {
  ws.tags = ws.tags.filter((t) => t.id !== id);
  for (const t of ws.tasks) t.tags = t.tags.filter((x) => x !== id);
  for (const n of ws.notes) n.tags = n.tags.filter((x) => x !== id);
}

/** Habits due today or before, not yet done today. */
export function habitsToday(ws: Workspace, now: Date = new Date()): TaskItem[] {
  const end = addDays(startOfDay(now), 1).getTime();
  return ws.tasks.filter((t) => t.habit && !taskDone(t) && (dueTime(t) ?? -Infinity) < end);
}

/** A short line for the top of Today: how many events, habits and important tasks there are. */
export function summaryCounts(ws: Workspace, events: number, now: Date = new Date()): { events: number; habits: number; important: number } {
  const today = [...tasksOn(ws, now), ...overdue(ws, now)];
  return { events, habits: habitsToday(ws, now).length, important: today.filter((t) => !taskDone(t) && taskImportant(t) && !t.habit).length };
}
