// Store-bound task actions and hooks shared by the Tasks and Home pages (the WorkspaceModel methods the Swift views call).
import { useEffect, useMemo, useState, type DragEvent } from "react";
import {
  addDays, isInside, makeBlock, makeFolder, makeNote, startOfDay, touchRecent, trashNote,
} from "@/core";
import type { CalEvent, Note, TaskItem, TaskStatus, UUID } from "@/core/types";
import { useWorkspace } from "@/store/workspace";
import { useEvents } from "@/store/events";
import { usePrefs } from "@/store/prefs";
import { useNav } from "@/store/nav";
import { addTaskFromText, deleteTask, editTask, setTaskStatus, type NewTaskOptions } from "./model";

const ws = () => useWorkspace.getState();

/** Adds a task from a typed line ("tomorrow 6pm !! #Health"); returns it, or null for an empty line. */
export function addTask(text: string, o: NewTaskOptions = {}): TaskItem | null {
  let made: TaskItem | null = null;
  ws().update((w) => { made = addTaskFromText(w, text, o); });
  return made;
}
export const changeTask = (id: UUID, change: (t: TaskItem) => void) => ws().update((w) => editTask(w, id, change));
export const setStatus = (id: UUID, status: TaskStatus) => ws().update((w) => setTaskStatus(w, id, status));
export const removeTask = (id: UUID) => ws().update((w) => deleteTask(w, id));
export const openTask = (id: UUID) => useNav.getState().patch({ openTask: id });

/** A new page with a title, kept in the workspace (WorkspaceModel.addNote). Does not open it. */
export function addNote(title = "", o: { folder?: UUID | null; blocks?: string[]; icon?: string; events?: string[] } = {}): Note {
  const note = makeNote(title);
  if (o.icon) note.icon = o.icon;
  if (o.folder) note.folder = o.folder;
  if (o.events) note.events = o.events;
  if (o.blocks) note.blocks = o.blocks.length ? o.blocks.map((t) => makeBlock("text", t)) : [makeBlock()];
  ws().update((w) => { w.notes.unshift(note); touchRecent(w, note.id); });
  return note;
}

/** Moves a page (and the pages inside it) to the trash, with the "Moved to Trash" bar. */
export function trashPage(id: UUID): void {
  const w = ws().ws;
  const count = 1 + w.notes.filter((n) => n.id !== id && isInside(w, n.id, id)).length;
  ws().update((d) => trashNote(d, id));
  ws().setTrashed(count === 1 ? "Moved to Trash" : `Moved ${count} pages to Trash`);
}

export function toggleFavorite(id: UUID): void {
  ws().update((w) => { const n = w.notes.find((x) => x.id === id); if (n) n.favorite = !n.favorite; });
}

/** The id of a folder by name, made with the icon when there is none. */
export function folderNamed(name: string, icon: string): UUID {
  const found = ws().ws.folders.find((f) => f.name === name);
  if (found) return found.id;
  const f = makeFolder(name, icon);
  ws().update((w) => { w.folders.push(f); });
  return f.id;
}

// ---- hooks

/** Events overlapping [from, to), loading the range from the calendars first. Hidden calendars are left out. */
export function useEventsBetween(from: Date, to: Date): CalEvent[] {
  const events = useEvents((s) => s.events);
  const hidden = usePrefs((s) => s.hiddenCalendars);
  const declined = usePrefs((s) => s.showDeclined);
  const f = from.getTime(), t = to.getTime();
  useEffect(() => { void useEvents.getState().ensureRange(new Date(f), new Date(t)); }, [f, t]);
  return useMemo(() => useEvents.getState().between(new Date(f), new Date(t)), [events, hidden, declined, f, t]);
}

/** One day's events. */
export function useDayEvents(day: Date): CalEvent[] {
  const start = startOfDay(day);
  return useEventsBetween(start, addDays(start, 1));
}

/** The time now, refreshed every `ms` (for "in 12 min" and what has ended). */
export function useNow(ms = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const id = setInterval(() => setNow(new Date()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

/** Workspace changes made by drag and drop: the dragged task's id travels as text. */
export const TASK_MIME = "application/x-plume-task";
export function dragTask(e: DragEvent, id: UUID): void {
  e.dataTransfer.setData(TASK_MIME, id);
  e.dataTransfer.setData("text/plain", id);
  e.dataTransfer.effectAllowed = "move";
}
/** The task ids in a drop, or none when it is not a task. */
export function droppedTasks(e: DragEvent): UUID[] {
  const id = e.dataTransfer.getData(TASK_MIME) || e.dataTransfer.getData("text/plain");
  return id && ws().ws.tasks.some((t) => t.id === id) ? [id] : [];
}
/** Props that make an element a drop target for tasks. */
export function taskDrop(onDrop: (ids: UUID[]) => void, setOver?: (on: boolean) => void) {
  return {
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes(TASK_MIME)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setOver?.(true); } },
    onDragLeave: () => setOver?.(false),
    onDrop: (e: DragEvent) => { const ids = droppedTasks(e); setOver?.(false); if (ids.length) { e.preventDefault(); onDrop(ids); } },
  };
}
