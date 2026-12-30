// Adding what was typed (Store.swift `add` + `calendar(for:)`): an event goes to the calendar its "/hint" names, else
// the default calendar; a reminder becomes a Plume task (Windows has no Reminders), in the folder its "/hint" names.
// Returns what to say and a way to undo it.
import type { Draft } from "@/core/quickAdd";
import type { CalSource, Priority, TaskItem, UUID } from "@/core/types";
import { makeTask } from "@/core/workspace";
import { minutesText } from "@/core/format";
import { useEvents, LOCAL_SOURCE } from "@/store/events";
import { usePrefs } from "@/store/prefs";
import { useWorkspace } from "@/store/workspace";

export type AddResult = { ok: true; note: string; undo: () => Promise<void> } | { ok: false; note: string };

const writable = (s: CalSource) => s.kind !== "ics" && s.kind !== "holidays" && !s.hidden;

function byHint<T>(pool: T[], name: (x: T) => string, hint: string | undefined): T | undefined {
  const h = hint?.toLowerCase();
  if (!h) return undefined;
  return pool.find((x) => name(x).toLowerCase() === h) ?? pool.find((x) => name(x).toLowerCase().startsWith(h)) ?? pool.find((x) => name(x).toLowerCase().includes(h));
}

/** Where a draft goes: a calendar (event) or a folder (reminder). For the preview and for adding. */
export function targetFor(draft: Draft): { kind: "calendar"; source: CalSource } | { kind: "folder"; id: UUID | null; name: string } {
  const p = usePrefs.getState();
  if (draft.isReminder) {
    const folders = useWorkspace.getState().ws.folders;
    const f = byHint(folders, (x) => x.name, draft.calendarHint) ?? folders.find((x) => x.id === p.defaultList);
    return { kind: "folder", id: f?.id ?? null, name: f?.name ?? "Tasks" };
  }
  const pool = useEvents.getState().sources.filter(writable);
  const s = byHint(pool, (x) => x.name, draft.calendarHint) ?? pool.find((x) => x.id === p.defaultCalendar) ?? pool.find((x) => x.id === LOCAL_SOURCE.id) ?? LOCAL_SOURCE;
  return { kind: "calendar", source: s };
}

const priorityOf = (p: number | undefined): Priority => (p === 1 ? 3 : p === 5 ? 2 : p === 9 ? 1 : 0);

function taskFrom(draft: Draft, folder: UUID | null, alert: number | null): TaskItem {
  const task = makeTask(draft.title, draft.start ?? null);
  task.hasTime = !!draft.start && !draft.allDay;
  if (draft.start && !draft.allDay) task.remind = new Date(draft.start.getTime() - (alert ?? 0) * 60_000).toISOString();
  if (draft.repeats) task.repeats = draft.repeats;
  task.priority = priorityOf(draft.priority);
  if (draft.url) task.notes = draft.url;
  if (folder) task.folder = folder;
  return task;
}

export async function addDraft(draft: Draft): Promise<AddResult> {
  if (!draft.title.trim()) return { ok: false, note: "Type what it is first." };
  const target = targetFor(draft);
  const ws = useWorkspace.getState();
  if (target.kind === "folder") {
    const task = taskFrom(draft, target.id, draft.alertMinutes ?? null);
    ws.update((w) => { w.tasks.push(task); });
    return { ok: true, note: `Reminder added to ${target.name}`, undo: async () => { useWorkspace.getState().update((w) => { w.tasks = w.tasks.filter((x) => x.id !== task.id); }); } };
  }
  const p = usePrefs.getState();
  const start = draft.start ?? new Date();
  const end = draft.end ?? new Date(start.getTime() + 3_600_000);
  const alert = draft.alertMinutes ?? (draft.allDay ? null : p.defaultAlert);
  const r = await useEvents.getState().add({
    title: draft.title, start, end, allDay: draft.allDay, location: draft.location, url: draft.url, notes: draft.notes || undefined,
    calendarId: target.source.id, repeat: draft.repeats, alerts: alert !== null && alert >= 0 ? [alert] : undefined,
  });
  if (!r.ok) return { ok: false, note: r.error };
  let note = `Added to ${target.source.name}`;
  if (alert !== null && alert > 0) note += `, alert ${minutesText(alert)} before`;
  // a matching task, so the meeting also shows in the task list
  let taskId: UUID | null = null;
  if (p.alsoReminder && !draft.allDay) {
    const task = taskFrom({ ...draft, isReminder: true, allDay: false, start, repeats: undefined }, null, alert);
    task.events = [r.id];
    taskId = task.id;
    ws.update((w) => { w.tasks.push(task); });
    note += " and a reminder";
  }
  const id = r.id;
  return {
    ok: true, note,
    undo: async () => {
      await useEvents.getState().remove(id);
      if (taskId) useWorkspace.getState().update((w) => { w.tasks = w.tasks.filter((x) => x.id !== taskId); });
    },
  };
}
