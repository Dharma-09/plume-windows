// The few WorkspaceModel.swift operations the shell needs (addTask, tagID, addFolder, delete(note:)), written over
// `useWorkspace.update`. Pure parts take the draft so they can be tested.
import type { Draft } from "immer";
import type { Priority, TaskItem, UUID, Workspace } from "@/core/types";
import { isInside, makeFolder, makeTag, makeTask, parseQuickAdd, toISO, trashNote } from "@/core";
import { useWorkspace } from "@/store/workspace";

const TAG_COLORS = ["blue", "green", "orange", "pink", "purple", "teal", "red", "yellow"];

/** The tag with this name (any case), made if there is none. */
export function tagIdNamed(w: Workspace | Draft<Workspace>, name: string): UUID {
  const found = w.tags.find((t) => t.name.localeCompare(name, undefined, { sensitivity: "accent" }) === 0);
  if (found) return found.id;
  const tag = makeTag(name, TAG_COLORS[w.tags.length % TAG_COLORS.length]);
  w.tags.push(tag);
  return tag.id;
}

/** "Call mom tomorrow 6pm !! #Health": reads the date, the priority and tags as typed. Adds the task; null for empty text. */
export function addTaskTo(w: Workspace | Draft<Workspace>, text: string, now: Date = new Date()): TaskItem | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const task = makeTask(trimmed);
  let title = trimmed, bangs = 0;
  while (title.endsWith("!")) { bangs += 1; title = title.slice(0, -1); }
  title = title.trim();
  if (bangs > 0) task.priority = Math.min(4, bangs + 1) as Priority;
  const words: string[] = [];
  for (const word of title.split(" ").filter(Boolean)) {
    if (word.startsWith("#") && word.length > 1) task.tags.push(tagIdNamed(w, word.slice(1)));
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
  task.order = Math.max(0, ...w.tasks.map((t) => t.order)) + 1;
  w.tasks.push(task);
  return task;
}

export function addTask(text: string): UUID | null {
  let id: UUID | null = null;
  useWorkspace.getState().update((w) => { id = addTaskTo(w, text)?.id ?? null; });
  return id;
}

export function addFolder(name: string): UUID {
  const folder = makeFolder(name);
  useWorkspace.getState().update((w) => { w.folders.push(folder); });
  return folder.id;
}

export function addTag(name: string): UUID {
  let id = "";
  useWorkspace.getState().update((w) => { id = tagIdNamed(w, name); });
  return id;
}

/** Moves a page (and the pages inside it) to the Trash, with the "Moved to Trash" bar. */
export function trashPage(id: UUID) {
  const ws = useWorkspace.getState().ws;
  const count = 1 + ws.notes.filter((n) => n.id !== id && isInside(ws, n.id, id)).length;
  useWorkspace.getState().update((w) => { trashNote(w, id); });
  useWorkspace.getState().setTrashed(count === 1 ? "Moved to Trash" : `Moved ${count} pages to Trash`);
}

/** Changes one page through the store. */
export function editNote(id: UUID, fn: (n: Draft<Workspace>["notes"][number]) => void) {
  useWorkspace.getState().update((w) => { const n = w.notes.find((x) => x.id === id); if (n) fn(n); });
}
