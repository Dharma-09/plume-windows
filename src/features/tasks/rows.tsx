// The pieces every workspace page is made of (WorkspaceTaskRows.swift): a task as a row, its right-click menu, the
// "New task" line, section titles, an event line, a page line and a page card.
import { useState, type CSSProperties, type ReactNode } from "react";
import { Bell, CalendarClock, Calendar as CalendarIcon, Check, FileText, Flame, ListChecks, Plus, Repeat, Star } from "lucide-react";
import {
  PRIORITIES, TASK_STATUSES, addDays, dayTitle, dueText, formatTime, notePlainText, priorityTitle, startOfDay, statusTitle, taskDone, taskProgress, tryParseDate,
} from "@/core";
import type { CalEvent, Note, Priority, Tag, TaskItem, TaskStatus, UUID } from "@/core/types";
import { useWorkspace } from "@/store/workspace";
import { useNav } from "@/store/nav";
import { useEvents } from "@/store/events";
import { shell } from "@/platform";
import { cx, useMenu, tagColor, type MenuEntry } from "@/ui";
import { addTask, changeTask, dragTask, openTask, removeTask, setStatus, toggleFavorite, trashPage } from "./actions";
import { setTaskDay, taskLate } from "./model";
import { existingMeetingNote, openMeetingNotes, serviceName } from "./meetingNotes";

/** Priority colours (Priority.swiftColor). */
export function priorityColor(p: Priority): string {
  return ["var(--text-3)", "var(--t-blue)", "var(--t-yellow)", "var(--t-orange)", "var(--t-red)"][p];
}
export const statusColor = (s: TaskStatus): string => ({ backlog: "var(--t-gray)", todo: "var(--t-blue)", doing: "var(--t-orange)", done: "var(--t-green)" })[s];

export function PriorityRing({ priority, done, size = 18 }: { priority: Priority; done: boolean; size?: number }) {
  const color = priorityColor(priority);
  return (
    <span className={cx("tk-ring", done && "done")} style={{ width: size, height: size, borderColor: done ? "transparent" : color, borderWidth: priority >= 3 ? 2 : 1.5, background: !done && priority >= 2 ? `color-mix(in srgb, ${color} 14%, transparent)` : undefined }}>
      {done && <Check size={size * 0.55} strokeWidth={3.5} />}
    </span>
  );
}

export function TagChip({ tag }: { tag: Tag }) {
  return <span className="tk-tag" style={{ background: `color-mix(in srgb, ${tagColor(tag.color)} 16%, transparent)`, color: tagColor(tag.color) }}>{tag.name}</span>;
}

/** The right-click menu of a task (TaskMenu). */
export function taskMenu(task: TaskItem): MenuEntry[] {
  const ws = useWorkspace.getState().ws;
  const today = startOfDay(new Date());
  const due = (d: Date | null) => () => changeTask(task.id, (t) => setTaskDay(t, d));
  const entries: MenuEntry[] = [
    { label: taskDone(task) ? "Mark as Not Done" : "Mark as Done", onSelect: () => useWorkspace.getState().complete(task.id) },
    { label: "Open…", onSelect: () => openTask(task.id) },
    { separator: true },
    { header: "Due" },
    { label: "Today", onSelect: due(today) },
    { label: "Tomorrow", onSelect: due(addDays(today, 1)) },
    { label: "Next Week", onSelect: due(addDays(today, 7)) },
    { label: "No Date", onSelect: due(null) },
    { header: "Priority" },
    ...PRIORITIES.slice().reverse().map((p): MenuEntry => ({ label: priorityTitle(p), checked: task.priority === p, onSelect: () => changeTask(task.id, (t) => { t.priority = p; }) })),
    { header: "Status" },
    ...TASK_STATUSES.map((s): MenuEntry => ({ label: statusTitle(s), checked: task.status === s, onSelect: () => setStatus(task.id, s) })),
  ];
  if (ws.folders.length) {
    entries.push({ header: "Move to Folder" }, { label: "None", checked: !task.folder, onSelect: () => changeTask(task.id, (t) => { delete t.folder; }) },
      ...ws.folders.map((f): MenuEntry => ({ label: `${f.icon} ${f.name}`, checked: task.folder === f.id, onSelect: () => changeTask(task.id, (t) => { t.folder = f.id; }) })));
  }
  entries.push({ separator: true }, { label: "Delete Task", danger: true, onSelect: () => removeTask(task.id) });
  return entries;
}

/** A task as a row: ring to tick it off, title, the line of details; click opens it, drag moves it. */
export function TaskRow({ task, showDate = true, card = false }: { task: TaskItem; showDate?: boolean; card?: boolean }) {
  const tags = useWorkspace((s) => s.ws.tags);
  const complete = useWorkspace((s) => s.complete);
  const [menu, openMenu] = useMenu(() => taskMenu(task));
  const done = taskDone(task);
  const late = taskLate(task);
  const due = tryParseDate(task.due);
  const own = task.tags.map((id) => tags.find((t) => t.id === id)).filter((t): t is Tag => !!t);
  const progress = taskProgress(task);
  const hasMeta = (showDate && due) || (task.hasTime && due) || own.length > 0 || progress.total > 0 || task.habit || task.repeats !== "never"
    || task.notes !== "" || task.linkedNotes.length > 0 || task.events.length > 0 || !!task.remind;
  return (
    <div className={cx("tk-row", card && "card", done && "done")} draggable onDragStart={(e) => dragTask(e, task.id)}
      onClick={() => openTask(task.id)} onContextMenu={openMenu}>
      <button type="button" className="tk-ringbtn" title={done ? "Mark as not done" : "Mark as done"} aria-label={done ? `Mark ${task.title} as not done` : `Mark ${task.title} as done`}
        onClick={(e) => { e.stopPropagation(); complete(task.id); }}>
        <PriorityRing priority={task.priority} done={done} />
      </button>
      <div className="tk-row-main">
        <div className="tk-row-title">{task.title}</div>
        {hasMeta && (
          <div className="tk-meta">
            {showDate && due ? (
              <span className="tk-lbl" style={{ color: late ? "var(--t-red)" : task.hasTime ? "color-mix(in srgb, var(--t-red) 85%, transparent)" : undefined }}><CalendarIcon size={11} />{dueText(due, task.hasTime)}</span>
            ) : task.hasTime && due ? (
              <span style={{ color: late ? "var(--t-red)" : "color-mix(in srgb, var(--t-red) 85%, transparent)" }}>{formatTime(due)}</span>
            ) : null}
            {task.remind && <Bell size={11} />}
            {task.habit ? <span className="tk-lbl" style={{ color: "var(--t-orange)" }}><Flame size={11} fill="currentColor" />{task.streak}</span>
              : task.repeats !== "never" ? <Repeat size={11} /> : null}
            {progress.total > 0 && <span className="tk-lbl"><ListChecks size={11} />{progress.done}/{progress.total}</span>}
            {(task.notes !== "" || task.linkedNotes.length > 0) && <FileText size={11} />}
            {task.events.length > 0 && <CalendarClock size={11} />}
            {own.map((t) => <TagChip key={t.id} tag={t} />)}
          </div>
        )}
      </div>
      {task.priority >= 3 && !done && <span className="tk-bang" style={{ color: priorityColor(task.priority) }}>!</span>}
      {menu}
    </div>
  );
}

/** "New task": adds a task as you press Enter. Reads dates, "!!" for priority and #tags. */
export function NewTaskField({ placeholder = "New task", due, folder, tag, status = "todo", className }: { placeholder?: string; due?: Date | null; folder?: UUID | null; tag?: UUID | null; status?: TaskStatus; className?: string }) {
  const [text, setText] = useState("");
  return (
    <label className={cx("tk-new", className)} title={'Type a task and press Enter. "tomorrow 6pm" sets a date, "!!" the priority, #word a tag.'}>
      <Plus size={14} className="tk-new-plus" strokeWidth={3} />
      <input value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { if (addTask(text, { due, folder, tag, status })) setText(""); } }} />
    </label>
  );
}

export function SectionTitle({ title, count = 0, tint, style, children }: { title: string; count?: number; tint?: string; style?: CSSProperties; children?: ReactNode }) {
  return (
    <div className="tk-section" style={style}>
      <span style={{ color: tint }}>{title}</span>
      {count > 0 && <span className="tk-count">{count}</span>}
      <span className="grow" />
      {children}
    </div>
  );
}

/** The right-click menu of an event (EventMenu). */
export function eventMenu(ev: CalEvent): MenuEntry[] {
  const events = useEvents.getState();
  const start = new Date(ev.start), end = new Date(ev.end);
  const out: MenuEntry[] = [];
  if (ev.callLink) out.push({ label: `Join ${serviceName(ev.callLink)}`, onSelect: () => void shell.open(ev.callLink!) });
  if (!ev.allDay) out.push({ label: existingMeetingNote(useWorkspace.getState().ws, ev) ? "Open Meeting Notes" : "Take Meeting Notes", onSelect: () => openMeetingNotes(ev) });
  out.push(
    { label: "Get Info", onSelect: () => useNav.getState().patch({ inspected: ev }) },
    { label: "Duplicate", onSelect: () => void events.duplicate(ev.id) },
    { label: "Move to Tomorrow", onSelect: () => void events.reschedule(ev.id, addDays(start, 1), addDays(end, 1)) },
    { label: "Copy", onSelect: () => void shell.copyText(`${ev.title}\n${dayTitle(start)}, ${ev.allDay ? "All day" : `${formatTime(start)} – ${formatTime(end)}`}`) },
    { separator: true },
    { label: "Delete", danger: true, onSelect: () => void events.remove(ev.id) },
  );
  return out;
}

export function EventLine({ ev, showDay = false }: { ev: CalEvent; showDay?: boolean }) {
  const [menu, openMenu] = useMenu(() => eventMenu(ev));
  const start = new Date(ev.start), end = new Date(ev.end);
  return (
    <div className="tk-row tk-event" onClick={() => useNav.getState().patch({ inspected: ev })} onContextMenu={openMenu}>
      <span className="tk-dot" style={{ background: ev.color }} />
      <div className="tk-row-main">
        <div className="tk-row-title one">{ev.title}</div>
        <div className="tk-meta">
          {showDay && <span>{dayTitle(start)}</span>}
          <span style={{ color: "color-mix(in srgb, var(--t-red) 85%, transparent)" }}>{ev.allDay ? "All day" : `${formatTime(start)} – ${formatTime(end)}`}</span>
          {ev.location && <span className="one">{ev.location}</span>}
        </div>
      </div>
      {ev.callLink && <button type="button" className="tk-join" style={{ background: ev.color }} onClick={(e) => { e.stopPropagation(); void shell.open(ev.callLink!); }}>Join</button>}
      {menu}
    </div>
  );
}

/** A page as a line: icon, title, the start of its text; a star when it is a favourite. */
export function NoteLine({ note }: { note: Note }) {
  const [menu, openMenu] = useMenu(() => [
    { label: note.favorite ? "Remove from Favorites" : "Add to Favorites", onSelect: () => toggleFavorite(note.id) },
    { label: "Move to Trash", onSelect: () => trashPage(note.id) },
  ]);
  const preview = note.blocks.map((b) => b.text).filter((t) => t !== "").join(" ");
  return (
    <div className="tk-row tk-noteline" onClick={() => useNav.getState().openNoteById(note.id)} onContextMenu={openMenu}>
      <span className="tk-icon">{note.icon}</span>
      <div className="tk-row-main">
        <div className="tk-row-title one">{note.title === "" ? "Untitled" : note.title}</div>
        {preview && <div className="tk-meta one">{preview}</div>}
      </div>
      {note.favorite && <Star size={12} fill="var(--t-yellow)" color="var(--t-yellow)" />}
      {menu}
    </div>
  );
}

const COVERS: Record<string, string> = {
  sunset: "var(--t-orange), var(--t-pink)", ocean: "var(--t-blue), var(--t-teal)", forest: "var(--t-green), var(--t-mint)",
  lavender: "var(--t-purple), color-mix(in srgb, var(--t-pink) 70%, transparent)", sand: "color-mix(in srgb, var(--t-yellow) 80%, transparent), color-mix(in srgb, var(--t-orange) 80%, transparent)",
  rose: "var(--t-pink), color-mix(in srgb, var(--t-red) 80%, transparent)", night: "var(--t-indigo), #000",
};
/** A page cover: a picture (data URL or file) or one of the named gradients. */
export function coverStyle(name: string): CSSProperties {
  if (/^(data:|https?:|file:|asset:)/.test(name)) return { backgroundImage: `url("${name}")`, backgroundSize: "cover", backgroundPosition: "center" };
  return { backgroundImage: `linear-gradient(135deg, ${COVERS[name] ?? "var(--t-gray), rgba(0,0,0,0.8)"})` };
}

export function NoteCard({ note }: { note: Note }) {
  return (
    <div className="tk-notecard" onClick={() => useNav.getState().openNoteById(note.id)}>
      {note.cover !== "" && <div className="tk-cover" style={coverStyle(note.cover)} />}
      <div className="tk-notecard-title"><span>{note.icon}</span><span className="one">{note.title === "" ? "Untitled" : note.title}</span></div>
      <div className="tk-notecard-text">{notePlainText(note).split("\n").join(" ")}</div>
      <span className="grow" />
      <div className="tk-notecard-date">{new Date(note.updated).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</div>
    </div>
  );
}

