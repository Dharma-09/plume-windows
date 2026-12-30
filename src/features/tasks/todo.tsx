// The to-do list of the calendar window's Tasks mode (Tasks.swift): every open task grouped by when it is due, with
// "Plan My Day" to book them into free time. On the Mac these were Apple Reminders; here they are Plume's own tasks.
// (The Mac's "From your mail" panel read Apple Mail through AppleScript; Windows has no such mail store to read, so it
// is left out rather than shown as a dead panel.)
import { useEffect, useRef, useState } from "react";
import { Circle, Plus } from "lucide-react";
import { addDays, dayTitle, dueText, formatTime, startOfDay, toISO, tryParseDate } from "@/core";
import type { TaskItem } from "@/core/types";
import { useWorkspace } from "@/store/workspace";
import { useEvents } from "@/store/events";
import { usePrefs } from "@/store/prefs";
import { Button, useMenu } from "@/ui";
import { addTask, changeTask, openTask } from "./actions";
import { freeSlotsIn, tasksToPlan, todoGroups } from "./model";
import { priorityColor } from "./rows";

/** Free stretches on a day: the calendar store's answer, else the same rule over the events loaded. */
function slotsOn(day: Date, minutes: number): [Date, Date][] {
  const store = useEvents.getState();
  const found = store.freeSlots(day, minutes);
  if (found.length) return found;
  const p = usePrefs.getState();
  return freeSlotsIn(store.on(day), day, minutes, p.workStart, p.workEnd);
}

/** Books a task into the first free stretch from now, as a calendar block, and sets its due time to match. (Store.schedule) */
export async function scheduleTask(task: TaskItem, minutes = 30): Promise<string> {
  let day = startOfDay(new Date());
  await useEvents.getState().ensureRange(day, addDays(day, 14));
  for (let i = 0; i < 14; i++) {
    const slot = slotsOn(day, minutes)[0];
    if (slot) {
      const start = slot[0], end = new Date(start.getTime() + minutes * 60_000);
      const r = await useEvents.getState().add({ title: task.title, start, end, allDay: false, notes: "Planned by Plume from your task list.", alerts: [0] });
      if (!r.ok) return r.error;
      changeTask(task.id, (t) => { t.due = toISO(start); t.hasTime = true; });
      return `${task.title}: ${dayTitle(day)} at ${formatTime(start)}`;
    }
    day = addDays(day, 1);
  }
  return "No free time in the next two weeks.";
}

/** Fits today's undated and overdue tasks into free time, one by one. (Store.planDay) */
export async function planDay(): Promise<string[]> {
  const out: string[] = [];
  for (const t of tasksToPlan(useWorkspace.getState().ws.tasks)) out.push(await scheduleTask(t));
  return out;
}

/** A short message that fades after a few seconds. */
function useNote(): [string | null, (s: string) => void] {
  const [text, setText] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  return [text, (s) => { setText(s); clearTimeout(timer.current); timer.current = setTimeout(() => setText(null), 6000); }];
}

export function TodoView() {
  const tasks = useWorkspace((s) => s.ws.tasks);
  const [text, setText] = useState("");
  const [note, show] = useNote();
  const groups = todoGroups(tasks);
  const add = () => { if (text.trim() && addTask(text)) setText(""); };
  return (
    <div className="todo">
      <div className="todo-bar">
        <Plus size={18} className="tk-new-plus" strokeWidth={3} />
        <input value={text} placeholder="New task: “Send invoice Friday 10am”, “Buy milk”" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); }} />
        <Button title="Books today's tasks into your free time" onClick={async () => {
          const done = await planDay();
          show(done.length === 0 ? "Nothing due today needs a slot." : "Planned: " + done.join(" · "));
        }}>Plan My Day</Button>
      </div>
      {note && <div className="todo-note">{note}</div>}
      {groups.length === 0 ? <div className="todo-empty">Nothing to do. Type a task above.</div> : (
        <div className="todo-list">
          {groups.map(([name, list]) => (
            <div key={name} className="todo-group">
              <div className="todo-group-title" style={{ color: name === "Overdue" ? "var(--t-red)" : undefined }}>{name}</div>
              {list.map((t) => <TodoRow key={t.id} task={t} show={show} />)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function TodoRow({ task, show }: { task: TaskItem; show: (s: string) => void }) {
  const folders = useWorkspace((s) => s.ws.folders);
  const complete = useWorkspace((s) => s.complete);
  const due = tryParseDate(task.due);
  const list = folders.find((f) => f.id === task.folder)?.name ?? "Inbox";
  const [menu, openMenu] = useMenu(() => [
    { label: "Schedule in Next Free Slot", onSelect: () => void scheduleTask(task).then(show) },
    { label: "Schedule 1 Hour", onSelect: () => void scheduleTask(task, 60).then(show) },
    { label: "Mark Done", onSelect: () => complete(task.id) },
  ]);
  return (
    <div className="todo-row" onContextMenu={openMenu} onDoubleClick={() => openTask(task.id)}>
      <button type="button" className="todo-check" title="Mark Done" onClick={() => complete(task.id)}><Circle size={17} color={task.priority ? priorityColor(task.priority) : "var(--t-orange)"} /></button>
      <div className="todo-main">
        <div className="todo-title">{task.title}</div>
        <div className="todo-meta">
          {due && <span>{dueText(due, task.hasTime)}</span>}
          <span>{list}</span>
          {task.priority >= 3 && <span style={{ color: "var(--t-red)" }}>!!</span>}
        </div>
      </div>
      <Button size="sm" className="todo-schedule" title="Book it into your next free half hour" onClick={() => void scheduleTask(task).then(show)}>Schedule</Button>
      {menu}
    </div>
  );
}
