// Pure task logic of the Tasks area: WorkspaceModel.addTask / setStatus / tagID, the Tasks list groups (Tasks.swift),
// free time and "Plan my day" (Store.swift), the reminders to ring (WorkspaceModel.scheduleReminders) and small
// date helpers for the pages. No React, no Tauri: the functions that change things mutate the workspace in place
// (so they run inside `useWorkspace.getState().update(draft => ...)`), like core.
import {
  addDays, addMinutes, dueText, makeDate, pageReminders, parseQuickAdd, setTime, startOfDay, toISO, touchRecent, tryParseDate,
  makeTag, makeTask, toggleTask, taskDone,
} from "@/core";
import type { CalEvent, Priority, TaskItem, TaskStatus, UUID, Workspace } from "@/core/types";

// ---- tags

const TAG_PALETTE = ["blue", "green", "orange", "pink", "purple", "teal", "red", "yellow"];

/** The id of the tag with this name (any case), made now when there is none. */
export function tagIdNamed(ws: Workspace, name: string): UUID {
  const found = ws.tags.find((t) => t.name.toLowerCase() === name.toLowerCase());
  if (found) return found.id;
  const tag = makeTag(name, TAG_PALETTE[ws.tags.length % TAG_PALETTE.length]);
  ws.tags.push(tag);
  return tag.id;
}

// ---- adding a task from a typed line

export interface NewTaskOptions { due?: Date | null; folder?: UUID | null; tag?: UUID | null; status?: TaskStatus }

/**
 * "Call mom tomorrow 6pm !! #Health": reads the date, the priority ("!" medium, "!!" high, "!!!" urgent) and #tags as
 * typed, and adds the task. Returns it, or null for an empty line. (WorkspaceModel.addTask)
 */
export function addTaskFromText(ws: Workspace, text: string, o: NewTaskOptions = {}, now: Date = new Date()): TaskItem | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const task = makeTask(trimmed, o.due ?? null);
  task.status = o.status ?? "todo";
  let title = trimmed;
  let bangs = 0;
  while (title.endsWith("!")) { bangs += 1; title = title.slice(0, -1); }
  title = title.trim();
  // "call mom !! #Health": a standalone "!!" before a #tag counts too, not only a trailing one
  if (bangs === 0) {
    const bare = title.split(" ").filter((w) => /^!{1,3}$/.test(w));
    if (bare.length) { bangs = bare[bare.length - 1].length; title = title.split(" ").filter((w) => !/^!{1,3}$/.test(w)).join(" "); }
  }
  if (bangs > 0) task.priority = Math.min(4, bangs + 1) as Priority;
  const words: string[] = [];
  for (const word of title.split(" ").filter((w) => w !== "")) {
    if (word.startsWith("#") && word.length > 1) {
      const id = tagIdNamed(ws, word.slice(1));
      if (!task.tags.includes(id)) task.tags.push(id);
    } else words.push(word);
  }
  title = words.join(" ");
  const draft = o.due ? null : parseQuickAdd(title, now);
  if (draft && draft.whenSaid && draft.start) {
    task.title = draft.title === "" ? title : draft.title;
    task.due = toISO(draft.start);
    task.hasTime = !draft.allDay;
    if (task.hasTime) task.remind = toISO(draft.start);
  } else {
    task.title = title;
  }
  if (o.folder) task.folder = o.folder;
  if (o.tag && !task.tags.includes(o.tag)) task.tags.push(o.tag);
  task.order = ws.tasks.reduce((m, t) => Math.max(m, t.order), 0) + 1;
  ws.tasks.push(task);
  return task;
}

// ---- changing tasks

/** Changes one task in place and notes it as recently used (WorkspaceModel.update(task)). */
export function editTask(ws: Workspace, id: UUID, change: (t: TaskItem) => void): void {
  const t = ws.tasks.find((x) => x.id === id);
  if (!t) return;
  change(t);
  touchRecent(ws, id);
}

/** Moves a task to a status column; "done" ticks it off (repeats roll on), leaving done clears the completion. */
export function setTaskStatus(ws: Workspace, id: UUID, status: TaskStatus, now: Date = new Date()): void {
  const t = ws.tasks.find((x) => x.id === id);
  if (!t) return;
  if (status === "done" && !taskDone(t)) { toggleTask(ws, id, now); return; }
  t.status = status;
  if (status !== "done") delete t.completed;
}

export function deleteTask(ws: Workspace, id: UUID): void { ws.tasks = ws.tasks.filter((t) => t.id !== id); }

/** Dropped on a day: that day, no time (Today, Upcoming, the Tasks list). */
export function setTaskDay(t: TaskItem, day: Date | null): void {
  if (day) t.due = toISO(startOfDay(day)); else delete t.due;
  t.hasTime = false;
}

/** Dropped on a day of the month view: keeps its time of day when it has one. */
export function moveTaskToDay(t: TaskItem, day: Date): void {
  const old = tryParseDate(t.due);
  if (old && t.hasTime) t.due = toISO(setTime(day, old.getHours(), old.getMinutes(), 0));
  else t.due = toISO(startOfDay(day));
}

/** Past its time (timed tasks) or its day. */
export function taskLate(t: TaskItem, now: Date = new Date()): boolean {
  const due = tryParseDate(t.due);
  if (!due || taskDone(t)) return false;
  return t.hasTime ? due.getTime() < now.getTime() : startOfDay(due).getTime() < startOfDay(now).getTime();
}

// ---- the Tasks list (Tasks.swift): open tasks grouped by when they are due

export type TodoGroupName = "Overdue" | "Today" | "Next 7 days" | "Later" | "Someday";

export function todoGroups(tasks: TaskItem[], now: Date = new Date()): [TodoGroupName, TaskItem[]][] {
  const today = startOfDay(now).getTime();
  const tomorrow = addDays(startOfDay(now), 1).getTime();
  const week = addDays(startOfDay(now), 7).getTime();
  const open = tasks.filter((t) => !taskDone(t)).slice().sort((a, b) => {
    const x = tryParseDate(a.due)?.getTime() ?? Infinity, y = tryParseDate(b.due)?.getTime() ?? Infinity;
    return x !== y ? x - y : a.title.localeCompare(b.title);
  });
  const due = (t: TaskItem) => tryParseDate(t.due)?.getTime() ?? null;
  const floor = (t: TaskItem) => (t.hasTime ? now.getTime() : today);
  const out: [TodoGroupName, TaskItem[]][] = [];
  const add = (name: TodoGroupName, f: (t: TaskItem) => boolean) => { const list = open.filter(f); if (list.length) out.push([name, list]); };
  add("Overdue", (t) => (due(t) ?? Infinity) < floor(t));
  add("Today", (t) => { const d = due(t); return d !== null && d >= floor(t) && d < tomorrow; });
  add("Next 7 days", (t) => { const d = due(t); return d !== null && d >= tomorrow && d < week; });
  add("Later", (t) => (due(t) ?? -Infinity) >= week);
  add("Someday", (t) => due(t) === null);
  return out;
}

// ---- free time (Store.freeSlots)

/** The next quarter hour, seconds dropped. */
export function roundUpQuarter(d: Date): Date {
  const add = (15 - (d.getMinutes() % 15)) % 15;
  const r = addMinutes(d, add);
  r.setSeconds(0, 0);
  return r;
}

/** Free stretches of at least `minutes` on a day, within working hours, not before now. `events` are the day's events. */
export function freeSlotsIn(events: Pick<CalEvent, "start" | "end" | "allDay">[], day: Date, minutes = 30, startHour = 9, endHour = 18, now: Date = new Date()): [Date, Date][] {
  let cursor = setTime(day, startHour, 0, 0);
  const close = setTime(day, endHour, 0, 0);
  const soonest = roundUpQuarter(now);
  if (soonest > cursor) cursor = soonest;
  const dayStart = startOfDay(day).getTime(), dayEnd = addDays(startOfDay(day), 1).getTime();
  const busy = events
    .map((e) => ({ allDay: e.allDay, start: new Date(e.start), end: new Date(e.end) }))
    .filter((e) => !e.allDay && e.start.getTime() < dayEnd && e.end.getTime() > dayStart)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const need = minutes * 60_000;
  const slots: [Date, Date][] = [];
  for (const e of busy) {
    if (e.start > cursor && e.start.getTime() - cursor.getTime() >= need) slots.push([cursor, e.start < close ? e.start : close]);
    if (e.end > cursor) cursor = e.end;
    if (cursor >= close) break;
  }
  if (close.getTime() - cursor.getTime() >= need) slots.push([cursor, close]);
  return slots;
}

/** Tasks "Plan my day" books: due today or before (or with no time left today), at most eight. (Store.planDay) */
export function tasksToPlan(tasks: TaskItem[], now: Date = new Date()): TaskItem[] {
  const tomorrow = addDays(startOfDay(now), 1).getTime();
  return tasks
    .filter((t) => !taskDone(t))
    .filter((t) => {
      const d = tryParseDate(t.due)?.getTime() ?? -Infinity;
      return d < tomorrow && !(t.hasTime && d > now.getTime());
    })
    .sort((a, b) => (tryParseDate(a.due)?.getTime() ?? Infinity) - (tryParseDate(b.due)?.getTime() ?? Infinity) || a.title.localeCompare(b.title))
    .slice(0, 8);
}

// ---- reminders (WorkspaceModel.scheduleReminders)

export interface Ring { key: string; at: Date; title: string; body: string; task?: UUID; note?: UUID }

/** Every alert still ahead after `after`: open tasks with a reminder, and "@remind" mentions in pages. Soonest first. */
export function upcomingRings(ws: Workspace, after: Date = new Date()): Ring[] {
  const out: Ring[] = [];
  for (const t of ws.tasks) {
    const at = tryParseDate(t.remind);
    if (taskDone(t) || !at || at.getTime() <= after.getTime()) continue;
    const due = tryParseDate(t.due);
    out.push({ key: `plume.task.${t.id}.${Math.trunc(at.getTime() / 1000)}`, at, title: t.title, body: due ? `Due ${dueText(due, t.hasTime, at)}` : "Reminder", task: t.id });
  }
  for (const r of pageReminders(ws, after)) {
    const note = ws.notes.find((n) => n.id === r.note);
    const title = note ? (note.title === "" ? "Untitled" : note.title) : "Plume";
    out.push({
      key: `plume.page.${r.note}.${r.block}.${Math.trunc(r.date.getTime() / 1000)}`, at: r.date,
      title: r.text === "" ? title : r.text, body: r.text === "" ? "Reminder" : `In ${title}`, note: r.note,
    });
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}

// ---- words and inputs

/** "Good morning" before noon, "Good afternoon" before six, then "Good evening" (Today's greeting). */
export function todayHello(hour: number): string { return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"; }
/** Home's greeting: the small hours count as evening. */
export function homeHello(hour: number, firstName = ""): string {
  const part = hour < 5 ? "Good evening" : hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  return firstName ? `${part}, ${firstName}` : part;
}
/** "1 event", "2 events". */
export const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "35 min", "1 h 5 min" until a meeting (HomeView.until). */
export function untilText(date: Date, now: Date): string {
  const minutes = Math.trunc((date.getTime() - now.getTime()) / 60_000);
  return minutes < 60 ? `${Math.max(1, minutes)} min` : `${Math.trunc(minutes / 60)} h ${minutes % 60} min`;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** "2026-12-23" for <input type="date">, in local time. */
export const dateInputValue = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** "2026-12-23T14:30" for <input type="datetime-local">. */
export const dateTimeInputValue = (d: Date): string => `${dateInputValue(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
/** Reads either input value back as a local date; null when empty or wrong. */
export function fromInputValue(v: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(v);
  if (!m) return null;
  return makeDate(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0));
}

/** Days of a month grid: six weeks from the week holding the 1st. `first` is 1 Sunday ... 7 Saturday. */
export function monthGrid(firstOfMonth: Date, first: number): Date[] {
  const lead = (firstOfMonth.getDay() + 1 - first + 7) % 7;
  const start = addDays(firstOfMonth, -lead);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

/** Events sorted for a day list: all-day ones first, then by start. */
export function sortForDay<T extends Pick<CalEvent, "allDay" | "start">>(events: T[]): T[] {
  return events.slice().sort((a, b) => (a.allDay === b.allDay ? new Date(a.start).getTime() - new Date(b.start).getTime() : a.allDay ? -1 : 1));
}
