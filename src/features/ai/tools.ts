// What the planner (and Plume's MCP server) can do with the workspace and the calendar (WorkspaceTools in Planner.swift).
// One list, so the model in Plume and Claude Desktop through MCP see the same tools. Pure apart from the calendar, which
// comes in through `ToolCalendar`; the workspace through `WorkspaceAccess` (an immer draft inside `useWorkspace.update`).

import {
  blockShortcut, getTag, getFolder, inbox, makeBlock, makeNote, makeSubtask, makeTag, makeTask, matchingRecords, notePlainText, overdue,
  parseQuickAdd, searchWorkspace, sortTasks, startOfDay, tasksOn, toISO, toggleTask, touchRecent, tryParseDate, upcoming, isSameDay,
  type Block, type Note, type Priority, type TaskItem, type TaskStatus, type Workspace,
} from "@/core";
import type { Json, ToolSpec } from "./providers";

const str = (d: string) => ({ type: "string", description: d });
const obj = (props: Json, required: string[] = []) => ({ type: "object", properties: props, required });

export const WORKSPACE_TOOLS: ToolSpec[] = [
  { name: "get_day", description: "Events and tasks on one day. Use it before planning or summing up a day.",
    schema: obj({ date: str("The day, YYYY-MM-DD. Leave out for today.") }) },
  { name: "list_tasks", description: "Tasks in the workspace. filter: today, overdue, upcoming (next 14 days), inbox (no date and no folder), open, done or all.",
    schema: obj({ filter: str("today, overdue, upcoming, inbox, open, done or all"), tag: str("Only tasks with this tag name (optional)") }) },
  { name: "create_task", description: "Adds a task.",
    schema: obj({
      title: str("What to do"),
      due: str("Due date YYYY-MM-DD, or date and time YYYY-MM-DDTHH:MM (optional)"),
      priority: { type: "integer", description: "0 none, 1 low, 2 medium, 3 high, 4 urgent" },
      tags: { type: "array", items: { type: "string" }, description: "Tag names" },
      notes: str("Details (optional)"),
      remind: str("When to remind, YYYY-MM-DDTHH:MM (optional)"),
      subtasks: { type: "array", items: { type: "string" }, description: "Steps (optional)" },
    }, ["title"]) },
  { name: "update_task", description: "Changes a task: give its id and only what changes. status: backlog, todo, doing or done.",
    schema: obj({
      id: str("The task id"), title: str("New title"), due: str("YYYY-MM-DD or YYYY-MM-DDTHH:MM; empty to clear"),
      priority: { type: "integer", description: "0 to 4" }, status: str("backlog, todo, doing or done"), notes: str("New notes"),
    }, ["id"]) },
  { name: "complete_task", description: "Marks a task done (a repeating one moves to its next date).",
    schema: obj({ id: str("The task id") }, ["id"]) },
  { name: "create_note", description: "Adds a note. Lines starting with '# ', '- ' or '[] ' become headings, bullets and to-dos.",
    schema: obj({ title: str("Title"), text: str("The note's text") }, ["title"]) },
  { name: "read_note", description: "The full text of a note, by id.",
    schema: obj({ id: str("The note id") }, ["id"]) },
  { name: "search", description: "Find tasks, notes and database records containing the search term.",
    schema: obj({ query: str("Words to look for") }, ["query"]) },
  { name: "create_event", description: "Adds an event to the calendar.",
    schema: obj({ title: str("Title"), start: str("YYYY-MM-DDTHH:MM"), end: str("YYYY-MM-DDTHH:MM (optional, 1 hour by default)"),
      location: str("Place or link (optional)") }, ["title", "start"]) },
  { name: "schedule_meeting", description: "Sets up a meeting with other people: adds the event with a video call link and an alert before it, and opens an invitation email for them to accept. Before calling it, use search and read_note to learn what the meeting is about, then write a short agenda from the workspace. Use find_free_time to pick a time if none was given. Attendees can be email addresses or names: Plume finds a name's address among people met before, and says which names it could not find; only then ask for that address. The invitation is prepared by itself, so do not ask the user to confirm first.",
    schema: obj({ title: str("Meeting title"), start: str("YYYY-MM-DDTHH:MM"), end: str("YYYY-MM-DDTHH:MM (optional, 30 minutes by default)"),
      attendees: { type: "array", items: { type: "string" }, description: "Names or email addresses, optionally as Name <email>" },
      agenda: str("A short agenda in plain lines, drawn from the workspace") }, ["title", "start", "attendees"]) },
  { name: "find_free_time", description: "Free stretches on a day within working hours.",
    schema: obj({ date: str("YYYY-MM-DD"), minutes: { type: "integer", description: "At least this long (default 30)" } }) },
];

/** The tools a read-only MCP connection may use. */
export const READ_ONLY_TOOLS = ["get_day", "list_tasks", "read_note", "search", "find_free_time"];

/** How the tools reach the calendar. */
export interface ToolCalendar {
  events(day: Date): Promise<Json[]>;
  create(title: string, start: Date, end: Date | null, location: string | null): Promise<string>;
  free(day: Date, minutes: number): Promise<{ from: string; to: string }[]>;
  /** Sets up a meeting with people: title, start, end, attendees, agenda. Only in the app. */
  schedule?: (title: string, start: Date, end: Date | null, attendees: string[], agenda: string) => Promise<string>;
}

/** How the tools reach the workspace: `edit` runs `fn` on something it may change and returns its result. */
export interface WorkspaceAccess {
  read(): Workspace;
  edit<T>(fn: (ws: Workspace) => T): T;
}

/** A plain object as an access (tests, and one-off snapshots). */
export const plainAccess = (ws: Workspace): WorkspaceAccess => ({ read: () => ws, edit: (fn) => fn(ws) });

// ---- helpers

/** JSON with sorted keys, like the Mac's JSONSerialization `.sortedKeys`. */
export function text(value: unknown): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort);
    if (v && typeof v === "object" && !(v instanceof Date)) {
      const out: Json = {};
      for (const k of Object.keys(v as Json).sort()) { const x = (v as Json)[k]; if (x !== undefined) out[k] = sort(x); }
      return out;
    }
    return v;
  };
  try { return JSON.stringify(sort(value)); } catch { return "{}"; }
}
const error = (s: string) => text({ error: s });

const pad = (n: number) => String(n).padStart(2, "0");
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const ymdhm = (d: Date) => `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** "2026-12-16" (no time) or "2026-12-16T14:30" / with seconds or a zone. [date, hasTime] or null. */
export function dateTime(value: unknown): [Date, boolean] | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (raw === "") return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (m) return [new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])), false];
  m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(raw);
  if (m) return [new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)), true];
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.test(raw)) {
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) return [d, true];
  }
  return null;
}
const date = (v: unknown): Date | null => { const d = dateTime(v); return d ? startOfDay(d[0]) : null; };

function int(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return Math.trunc(v);
  if (typeof v === "string" && /^-?\d+$/.test(v.trim())) return Number(v.trim());
  return null;
}
const clampPriority = (p: number): Priority => Math.max(0, Math.min(4, p)) as Priority;
const sameId = (a: string, b: unknown) => typeof b === "string" && a.toUpperCase() === b.trim().toUpperCase();
const STATUSES: TaskStatus[] = ["backlog", "todo", "doing", "done"];

export function taskJson(t: TaskItem, ws: Workspace): Json {
  const out: Json = { id: t.id, title: t.title, status: t.status, priority: t.priority };
  const due = tryParseDate(t.due);
  if (due) out.due = t.hasTime ? ymdhm(due) : ymd(due);
  if (t.status === "done") out.done = true;
  if (t.habit) out.habit_streak = t.streak;
  if (t.repeats !== "never") out.repeats = t.repeats;
  const tags = t.tags.map((id) => getTag(ws, id)?.name).filter((n): n is string => !!n);
  if (tags.length > 0) out.tags = tags;
  const folder = t.folder ? getFolder(ws, t.folder) : undefined;
  if (folder) out.folder = folder.name;
  if (t.subtasks.length > 0) out.subtasks = t.subtasks.map((s) => ({ title: s.title, done: s.done }));
  if (t.notes !== "") out.notes = t.notes.slice(0, 300);
  return out;
}

/** The id of the tag with this name, made if there is none. */
export function tagId(name: string, ws: Workspace): string {
  const found = ws.tags.find((t) => t.name.localeCompare(name, undefined, { sensitivity: "accent" }) === 0);
  if (found) return found.id;
  const tag = makeTag(name);
  ws.tags.push(tag);
  return tag.id;
}

/** A note as markdown, for the model to read. */
export function noteMarkdown(note: Note): string {
  let n = 0;
  const lines = note.blocks.map((b: Block) => {
    const pad = "  ".repeat(b.indent ?? 0);
    if (b.kind !== "numbered") n = 0;
    switch (b.kind) {
      case "heading1": return `# ${b.text}`;
      case "heading2": return `## ${b.text}`;
      case "heading3": return `### ${b.text}`;
      case "bullet": case "toggle": return `${pad}- ${b.text}`;
      case "numbered": return `${pad}${++n}. ${b.text}`;
      case "todo": return `${pad}- [${b.checked ? "x" : " "}] ${b.text}`;
      case "quote": case "callout": return `> ${b.text}`;
      case "code": return "```\n" + b.text + "\n```";
      case "divider": return "---";
      case "bookmark": return b.ref ?? b.text;
      default: return pad + b.text;
    }
  });
  return `# ${note.title}\n\n${lines.join("\n")}`;
}

/** WorkspaceModel.addTask: "Call mom tomorrow 6pm !! #Health": the date, the priority and tags read as typed. Null for empty text. */
export function quickTask(ws: Workspace, input: string, now: Date = new Date()): TaskItem | null {
  const trimmed = input.trim();
  if (trimmed === "") return null;
  const task = makeTask(trimmed);
  let title = trimmed, bangs = 0;
  while (title.endsWith("!")) { bangs++; title = title.slice(0, -1); }
  title = title.trim();
  if (bangs > 0) task.priority = clampPriority(bangs + 1);
  const words: string[] = [];
  for (const word of title.split(" ").filter(Boolean)) {
    if (word.startsWith("#") && word.length > 1) task.tags.push(tagId(word.slice(1), ws));
    else words.push(word);
  }
  title = words.join(" ");
  const draft = parseQuickAdd(title, now);
  if (draft.whenSaid && draft.start) {
    task.title = draft.title === "" ? title : draft.title;
    task.due = toISO(draft.start);
    task.hasTime = !draft.allDay;
    if (task.hasTime) task.remind = toISO(draft.start);
  } else {
    task.title = title;
  }
  ws.tasks.push(task);
  return task;
}

// ---- running a tool

/** Runs one tool; the answer is JSON text for the model. */
export async function runTool(name: string, args: Json, access: WorkspaceAccess, cal: ToolCalendar | null, now: Date = new Date()): Promise<string> {
  switch (name) {
    case "get_day": {
      const day = date(args.date) ?? startOfDay(now);
      const events = cal ? await cal.events(day).catch(() => "Calendar not available") : "Calendar not available";
      const ws = access.read();
      const out: Json = { date: ymd(day), tasks: tasksOn(ws, day).map((t) => taskJson(t, ws)), events };
      if (isSameDay(day, now)) out.overdue = overdue(ws, now).map((t) => taskJson(t, ws));
      return text(out);
    }
    case "list_tasks": {
      const ws = access.read();
      let list: TaskItem[];
      switch (String(args.filter ?? "open").toLowerCase()) {
        case "today": list = tasksOn(ws, now); break;
        case "overdue": list = overdue(ws, now); break;
        case "upcoming": list = upcoming(ws, 14, now).flatMap((d) => d.tasks); break;
        case "inbox": list = inbox(ws); break;
        case "done": list = ws.tasks.filter((t) => t.status === "done"); break;
        case "all": list = ws.tasks; break;
        default: list = sortTasks(ws.tasks.filter((t) => t.status !== "done"));
      }
      if (typeof args.tag === "string" && args.tag !== "") {
        const tag = args.tag;
        const ids = new Set(ws.tags.filter((t) => t.name.localeCompare(tag, undefined, { sensitivity: "accent" }) === 0).map((t) => t.id));
        list = list.filter((t) => t.tags.some((id) => ids.has(id)));
      }
      return text({ tasks: list.slice(0, 100).map((t) => taskJson(t, ws)) });
    }
    case "create_task": {
      const title = typeof args.title === "string" ? args.title.trim() : "";
      if (title === "") return error("title is needed");
      return access.edit((ws) => {
        const task = makeTask(title);
        const due = dateTime(args.due);
        if (due) { task.due = toISO(due[0]); task.hasTime = due[1]; }
        const p = int(args.priority);
        if (p !== null) task.priority = clampPriority(p);
        if (typeof args.notes === "string") task.notes = args.notes;
        const remind = dateTime(args.remind);
        if (remind) task.remind = toISO(remind[0]);
        for (const n of Array.isArray(args.tags) ? args.tags : []) if (typeof n === "string" && n.trim()) task.tags.push(tagId(n.trim(), ws));
        task.subtasks = (Array.isArray(args.subtasks) ? args.subtasks : []).filter((s): s is string => typeof s === "string").map((s) => makeSubtask(s));
        ws.tasks.push(task);
        touchRecent(ws, task.id);
        return text({ created: taskJson(task, ws) });
      });
    }
    case "update_task": {
      return access.edit((ws) => {
        const t = ws.tasks.find((x) => sameId(x.id, args.id));
        if (!t) return error("no task with that id");
        if (typeof args.title === "string" && args.title !== "") t.title = args.title;
        if (typeof args.due === "string") {
          if (args.due.trim() === "") { delete t.due; t.hasTime = false; }
          else { const d = dateTime(args.due); if (d) { t.due = toISO(d[0]); t.hasTime = d[1]; } }
        }
        const p = int(args.priority);
        if (p !== null) t.priority = clampPriority(p);
        if (typeof args.notes === "string") t.notes = args.notes;
        const s = typeof args.status === "string" ? (args.status.toLowerCase() as TaskStatus) : null;
        if (s && STATUSES.includes(s)) {
          if (s === "done") { if (t.status !== "done") toggleTask(ws, t.id, now); }
          else { t.status = s; delete t.completed; }
        }
        touchRecent(ws, t.id);
        const after = ws.tasks.find((x) => x.id === t.id)!;
        return text({ updated: taskJson(after, ws) });
      });
    }
    case "complete_task": {
      return access.edit((ws) => {
        const t = ws.tasks.find((x) => sameId(x.id, args.id));
        if (!t) return error("no task with that id");
        if (t.status === "done") return text({ already_done: true });
        const done = toggleTask(ws, t.id, now);
        return text({ completed: done ? taskJson(done, ws) : {} });
      });
    }
    case "create_note": {
      const title = typeof args.title === "string" ? args.title : "Untitled";
      const body = typeof args.text === "string" ? args.text : "";
      return access.edit((ws) => {
        const note = makeNote(title);
        note.blocks = body.split("\n").map((line) => {
          const sc = blockShortcut(line);
          if (sc) return makeBlock(sc[0], sc[1]);
          if (line.startsWith("- [ ] ")) return makeBlock("todo", line.slice(6));
          return makeBlock("text", line);
        });
        if (note.blocks.length === 0) note.blocks = [makeBlock()];
        ws.notes.unshift(note);
        touchRecent(ws, note.id);
        return text({ created: { id: note.id, title: note.title } });
      });
    }
    case "read_note": {
      const ws = access.read();
      const note = ws.notes.find((n) => sameId(n.id, args.id));
      if (!note) return error("no note with that id");
      return text({ id: note.id, title: note.title, text: noteMarkdown(note) });
    }
    case "search": {
      const ws = access.read();
      const term = typeof args.query === "string" ? args.query : "";
      const found = searchWorkspace(ws, term);
      const records = matchingRecords(ws, term).slice(0, 15).map((r) => ({ database: r.database.name, title: r.record.title }));
      return text({
        records,
        tasks: found.tasks.slice(0, 30).map((t) => taskJson(t, ws)),
        notes: found.notes.slice(0, 30).map((n) => ({ id: n.id, title: n.title, preview: notePlainText(n).slice(0, 160) })),
      });
    }
    case "create_event": {
      if (!cal) return error("The calendar is not available here.");
      const start = dateTime(args.start);
      if (typeof args.title !== "string" || !start) return error("title and start are needed");
      const end = dateTime(args.end);
      return text({ result: await cal.create(args.title, start[0], end ? end[0] : null, typeof args.location === "string" ? args.location : null) });
    }
    case "schedule_meeting": {
      if (!cal?.schedule) return error("Meetings can be set up from the Plume app, not here.");
      const start = dateTime(args.start);
      if (typeof args.title !== "string" || !start) return error("title and start are needed");
      const people = Array.isArray(args.attendees) ? args.attendees.filter((p): p is string => typeof p === "string")
        : typeof args.attendees === "string" ? args.attendees.split(",") : [];
      const end = dateTime(args.end);
      return text({ result: await cal.schedule(args.title, start[0], end ? end[0] : null, people, typeof args.agenda === "string" ? args.agenda : "") });
    }
    case "find_free_time": {
      if (!cal) return error("The calendar is not available here.");
      const day = date(args.date) ?? now;
      return text({ date: ymd(day), free: await cal.free(day, int(args.minutes) ?? 30) });
    }
    default:
      return error(`unknown tool ${name}`);
  }
}

/** The line shown while a tool runs. */
export function stepTitle(tool: string): string {
  switch (tool) {
    case "get_day": return "Looking at the day…";
    case "list_tasks": case "search": case "read_note": return "Reading your workspace…";
    case "create_task": case "update_task": case "complete_task": return "Updating tasks…";
    case "create_note": return "Writing a note…";
    case "create_event": return "Adding to the calendar…";
    case "schedule_meeting": return "Setting up the meeting…";
    case "find_free_time": return "Finding free time…";
    default: return "Working…";
  }
}

/** A short past-tense line for the activity list under an answer. */
export function stepDone(tool: string, args: Json): string {
  const q = (k: string) => (typeof args[k] === "string" && args[k] ? `“${String(args[k]).slice(0, 40)}”` : "");
  switch (tool) {
    case "get_day": return `Looked at ${typeof args.date === "string" && args.date ? args.date : "today"}`;
    case "list_tasks": return `Listed ${typeof args.filter === "string" ? args.filter : "open"} tasks`;
    case "search": return `Searched ${q("query")}`.trim();
    case "read_note": return "Read a note";
    case "create_task": return `Added task ${q("title")}`.trim();
    case "update_task": return "Updated a task";
    case "complete_task": return "Completed a task";
    case "create_note": return `Wrote note ${q("title")}`.trim();
    case "create_event": return `Added event ${q("title")}`.trim();
    case "schedule_meeting": return `Set up ${q("title") || "a meeting"}`;
    case "find_free_time": return "Found free time";
    default: return tool;
  }
}
