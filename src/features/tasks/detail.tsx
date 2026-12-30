// Everything about one task (TaskDetail.swift): subtasks, priority, status, dates, reminder, repeat, habit, tags, folder,
// and links to events, notes and people. Shown as a sheet over the window.
import { useMemo, useState, type ReactNode } from "react";
import { Calendar as CalendarIcon, CircleCheck, Circle, CircleUserRound, FileText, Flame, Plus, X, XCircle } from "lucide-react";
import {
  PRIORITIES, TASK_REPEATS, TASK_STATUSES, addDays, addHours, dayTitle, formatTime, makePersonLink, makeSubtask, priorityTitle, repeatTitle,
  setTime, startOfDay, statusTitle, taskDone, taskProgress, toISO, tryParseDate,
} from "@/core";
import type { PersonLink, TaskItem, TaskRepeat, TaskStatus, UUID } from "@/core/types";
import { useWorkspace } from "@/store/workspace";
import { useNav } from "@/store/nav";
import { useEvents } from "@/store/events";
import { shell } from "@/platform";
import { Button, Menu, Segmented, Select, Sheet, Switch, anchorOf, cx, tagColor, type Anchor, type MenuEntry } from "@/ui";
import { addNote, changeTask, removeTask, setStatus, useEventsBetween } from "./actions";
import { dateInputValue, dateTimeInputValue, fromInputValue, tagIdNamed } from "./model";
import { PriorityRing } from "./rows";

export function TaskDetail({ id, onClose }: { id: UUID; onClose: () => void }) {
  const task = useWorkspace((s) => s.ws.tasks.find((t) => t.id === id));
  if (!task) {
    return (
      <Sheet onClose={onClose} width={380}>
        <div className="td-gone"><p>This task was deleted.</p><Button onClick={onClose}>Close</Button></div>
      </Sheet>
    );
  }
  return <TaskSheet task={task} onClose={onClose} />;
}

function TaskSheet({ task, onClose }: { task: TaskItem; onClose: () => void }) {
  const id = task.id;
  const set = (change: (t: TaskItem) => void) => changeTask(id, change);
  const created = tryParseDate(task.created);
  return (
    <Sheet onClose={onClose} width={580}
      footer={<div className="td-foot">
        <span className="faint">Created {created ? created.toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : ""}</span>
        <span className="grow" />
        <Button variant="danger" onClick={() => { removeTask(id); onClose(); }}>Delete Task</Button>
      </div>}>
      <div className="td">
        <div className="td-head">
          <button type="button" className="tk-ringbtn" title={taskDone(task) ? "Mark as not done" : "Mark as done"} onClick={() => useWorkspace.getState().complete(id)}>
            <PriorityRing priority={task.priority} done={taskDone(task)} size={22} />
          </button>
          <input className="td-title" value={task.title} placeholder="Task" onChange={(e) => set((t) => { t.title = e.target.value; })}
            onKeyDown={(e) => { if (e.key === "Enter") onClose(); }} autoFocus={task.title === "" || task.title === "New task"} />
          <Button variant="primary" onClick={onClose}>Done</Button>
        </div>
        <hr className="td-rule" />
        <div className="td-body">
          <Grid task={task} set={set} />
          <Subtasks task={task} set={set} />
          <Field title="Notes">
            <textarea className="td-notes" value={task.notes} onChange={(e) => set((t) => { t.notes = e.target.value; })} />
          </Field>
          <Tags task={task} set={set} />
          <Links task={task} set={set} onClose={onClose} />
        </div>
      </div>
    </Sheet>
  );
}

type Setter = (change: (t: TaskItem) => void) => void;

function Field({ title, children }: { title: string; children: ReactNode }) {
  return <div className="td-field"><div className="td-field-title">{title}</div>{children}</div>;
}

/** status, priority, dates, reminder, repeat, habit, folder */
function Grid({ task, set }: { task: TaskItem; set: Setter }) {
  const folders = useWorkspace((s) => s.ws.folders);
  const due = tryParseDate(task.due);
  const remind = tryParseDate(task.remind);
  return (
    <div className="td-grid">
      <span className="td-k">Status</span>
      <Select value={task.status} onChange={(v: TaskStatus) => setStatus(task.id, v)} options={TASK_STATUSES.map((s) => ({ value: s, label: statusTitle(s) }))} className="td-w160" />

      <span className="td-k">Priority</span>
      <div><Segmented value={task.priority} onChange={(p) => set((t) => { t.priority = p; })} options={PRIORITIES.map((p) => ({ value: p, label: priorityTitle(p) }))} /></div>

      <span className="td-k">Due</span>
      <div className="td-line">
        <Switch label="Due" checked={!!due} onChange={(on) => set((t) => {
          if (on) t.due = toISO(startOfDay(new Date())); else { delete t.due; t.hasTime = false; }
        })} />
        {due && <>
          {task.hasTime
            ? <input type="datetime-local" className="input" value={dateTimeInputValue(due)} onChange={(e) => { const d = fromInputValue(e.target.value); if (d) set((t) => { t.due = toISO(d); }); }} />
            : <input type="date" className="input" value={dateInputValue(due)} onChange={(e) => { const d = fromInputValue(e.target.value); if (d) set((t) => { t.due = toISO(d); }); }} />}
          <label className="td-check"><input type="checkbox" checked={task.hasTime} onChange={(e) => {
            const on = e.target.checked;
            set((t) => { t.hasTime = on; if (on && due.getHours() === 0) t.due = toISO(setTime(due, 9, 0, 0)); });
          }} />Time</label>
        </>}
      </div>

      <span className="td-k">Remind me</span>
      <div className="td-line">
        <Switch label="Remind me" checked={!!remind} onChange={(on) => set((t) => {
          if (on) t.remind = toISO((task.hasTime ? due : null) ?? addHours(new Date(), 1)); else delete t.remind;
        })} />
        {remind && <input type="datetime-local" className="input" value={dateTimeInputValue(remind)} onChange={(e) => { const d = fromInputValue(e.target.value); if (d) set((t) => { t.remind = toISO(d); }); }} />}
      </div>

      <span className="td-k">Repeat</span>
      <div className="td-line">
        <Select value={task.repeats} onChange={(v: TaskRepeat) => set((t) => { t.repeats = v; })} options={TASK_REPEATS.map((r) => ({ value: r, label: repeatTitle(r) }))} className="td-w160" />
        <label className="td-check"><input type="checkbox" checked={task.habit} onChange={(e) => {
          const on = e.target.checked;
          set((t) => { t.habit = on; if (on) { t.repeats = "daily"; if (!t.due) t.due = toISO(startOfDay(new Date())); } });
        }} />Daily habit</label>
        {task.habit && <span className="td-streak"><Flame size={13} fill="currentColor" />{task.streak} day streak</span>}
      </div>

      <span className="td-k">Folder</span>
      <Select value={task.folder ?? ""} onChange={(v: string) => set((t) => { if (v) t.folder = v; else delete t.folder; })}
        options={[{ value: "", label: "Inbox" }, ...folders.map((f) => ({ value: f.id, label: `${f.icon} ${f.name}` }))]} className="td-w200" />
    </div>
  );
}

function Subtasks({ task, set }: { task: TaskItem; set: Setter }) {
  const [text, setText] = useState("");
  const p = taskProgress(task);
  return (
    <Field title={task.subtasks.length === 0 ? "Subtasks" : `Subtasks  ${p.done}/${p.total}`}>
      {p.total > 0 && <div className="td-progress"><span style={{ width: `${(p.done / Math.max(1, p.total)) * 100}%` }} /></div>}
      {task.subtasks.map((s, i) => (
        <div key={s.id} className="td-sub">
          <button type="button" className="td-subcheck" onClick={() => set((t) => { if (t.subtasks[i]) t.subtasks[i].done = !t.subtasks[i].done; })}
            title={s.done ? "Mark as not done" : "Mark as done"}>
            {s.done ? <CircleCheck size={16} color="var(--t-green)" fill="color-mix(in srgb, var(--t-green) 20%, transparent)" /> : <Circle size={16} />}
          </button>
          <input className={cx("td-plain", s.done && "struck")} value={s.title} onChange={(e) => set((t) => { if (t.subtasks[i]) t.subtasks[i].title = e.target.value; })} />
          <button type="button" className="td-x" title="Remove" onClick={() => set((t) => { t.subtasks.splice(i, 1); })}><X size={12} /></button>
        </div>
      ))}
      <div className="td-sub">
        <Plus size={14} className="faint" />
        <input className="td-plain" placeholder="Add a subtask" value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            const title = text.trim();
            if (!title) return;
            set((t) => { t.subtasks.push(makeSubtask(title)); });
            setText("");
          }} />
      </div>
    </Field>
  );
}

function Tags({ task, set }: { task: TaskItem; set: Setter }) {
  const tags = useWorkspace((s) => s.ws.tags);
  const [text, setText] = useState("");
  return (
    <Field title="Tags">
      <div className="td-wrap">
        {tags.map((tag) => {
          const on = task.tags.includes(tag.id);
          const c = tagColor(tag.color);
          return (
            <button key={tag.id} type="button" className="td-tag" onClick={() => set((t) => { t.tags = on ? t.tags.filter((x) => x !== tag.id) : [...t.tags, tag.id]; })}
              style={{ background: `color-mix(in srgb, ${c} ${on ? 25 : 7}%, transparent)`, borderColor: `color-mix(in srgb, ${c} ${on ? 60 : 20}%, transparent)`, color: on ? c : "var(--text-2)" }}>
              {tag.name}
            </button>
          );
        })}
        <input className="input td-w110" placeholder="New tag" value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            const name = text.trim().replace(/^#+|#+$/g, "");
            if (!name) return;
            useWorkspace.getState().update((w) => {
              const tagId = tagIdNamed(w, name);
              const t = w.tasks.find((x) => x.id === task.id);
              if (t && !t.tags.includes(tagId)) t.tags.push(tagId);
            });
            setText("");
          }} />
      </div>
    </Field>
  );
}

function Links({ task, set, onClose }: { task: TaskItem; set: Setter; onClose: () => void }) {
  const ws = useWorkspace((s) => s.ws);
  const loaded = useEvents((s) => s.events);
  const today = startOfDay(new Date());
  const nearby = useEventsBetween(addDays(today, -7), addDays(today, 21));
  const [menu, setMenu] = useState<{ anchor: Anchor; entries: MenuEntry[] } | null>(null);
  const [person, setPerson] = useState("");
  // no system contacts on Windows: suggest the people already linked anywhere in the workspace
  const known = useMemo(() => {
    const all = new Map<string, PersonLink>();
    for (const t of ws.tasks) for (const p of t.people) all.set(p.id, p);
    for (const n of ws.notes) for (const p of n.people) all.set(p.id, p);
    return [...all.values()];
  }, [ws]);
  const q = person.trim().toLowerCase();
  const found = q ? known.filter((p) => p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q)).slice(0, 8) : [];
  const addPerson = (p: PersonLink) => { set((t) => { if (!t.people.some((x) => x.id === p.id)) t.people.push(p); }); setPerson(""); };
  const typedPerson = (): PersonLink => {
    const text = person.trim();
    const email = /[^\s<>]+@[^\s<>]+\.[^\s<>]+/.exec(text)?.[0];
    const name = text.replace(/<?[^\s<>]+@[^\s<>]+\.[^\s<>]+>?/, "").trim() || email || text;
    return makePersonLink(email ? email.toLowerCase() : "name:" + name.toLowerCase(), name);
  };

  const eventMenu = (): MenuEntry[] => nearby.length === 0 ? [{ label: "No events nearby", disabled: true }] : nearby.slice(0, 40).map((e) => {
    const start = new Date(e.start);
    return { label: `${dayTitle(start)} ${e.allDay ? "" : formatTime(start)} · ${e.title}`, onSelect: () => set((t) => { if (!t.events.includes(e.id)) t.events.push(e.id); }) };
  });
  const noteMenu = (): MenuEntry[] => [
    { label: "New Note", onSelect: () => { const n = addNote(task.title); set((t) => { t.linkedNotes.push(n.id); }); } },
    { separator: true },
    ...ws.notes.slice(0, 40).map((n): MenuEntry => ({ label: `${n.icon} ${n.title === "" ? "Untitled" : n.title}`, onSelect: () => set((t) => { if (!t.linkedNotes.includes(n.id)) t.linkedNotes.push(n.id); }) })),
  ];

  return (
    <Field title="Links">
      <div className="td-links">
        {task.events.map((ref) => {
          const e = loaded.find((x) => x.id === ref);
          const start = e ? new Date(e.start) : null;
          return <LinkChip key={ref} icon={<CalendarIcon size={14} />} title={e && start ? `${e.title || "Event"} · ${dayTitle(start)} ${formatTime(start)}` : "Event not found"}
            action={e ? () => { if (e.callLink) void shell.open(e.callLink); else useNav.getState().patch({ inspected: e }); } : undefined}
            remove={() => set((t) => { t.events = t.events.filter((x) => x !== ref); })} />;
        })}
        {task.linkedNotes.map((ref) => {
          const n = ws.notes.find((x) => x.id === ref);
          return <LinkChip key={ref} icon={<FileText size={14} />} title={n ? `${n.icon} ${n.title === "" ? "Untitled" : n.title}` : "Note not found"}
            action={n ? () => { onClose(); useNav.getState().openNoteById(n.id); } : undefined}
            remove={() => set((t) => { t.linkedNotes = t.linkedNotes.filter((x) => x !== ref); })} />;
        })}
        {task.people.map((p) => (
          <LinkChip key={p.id} icon={<CircleUserRound size={14} />} title={p.name} action={() => { onClose(); useNav.getState().go({ kind: "people" }); }}
            remove={() => set((t) => { t.people = t.people.filter((x) => x.id !== p.id); })} />
        ))}
        <div className="td-line">
          <Button icon={<CalendarIcon size={13} />} onClick={(e) => setMenu({ anchor: anchorOf(e.currentTarget), entries: eventMenu() })}>Event</Button>
          <Button icon={<FileText size={13} />} onClick={(e) => setMenu({ anchor: anchorOf(e.currentTarget), entries: noteMenu() })}>Note</Button>
          <input className="input td-w150" placeholder="Add a person…" value={person} onChange={(e) => setPerson(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && person.trim()) addPerson(found[0] ?? typedPerson()); if (e.key === "Escape" && person) { e.stopPropagation(); setPerson(""); } }} />
        </div>
        {person.trim() !== "" && (
          <div className="td-people">
            {found.map((p) => <button key={p.id} type="button" onClick={() => addPerson(p)}>{p.name}</button>)}
            {!found.some((p) => p.name.toLowerCase() === q) && <button type="button" onClick={() => addPerson(typedPerson())}>Add “{person.trim()}”</button>}
          </div>
        )}
      </div>
      {menu && <Menu anchor={menu.anchor} entries={menu.entries} onClose={() => setMenu(null)} />}
    </Field>
  );
}

function LinkChip({ icon, title, action, remove }: { icon: ReactNode; title: string; action?: () => void; remove: () => void }) {
  return (
    <div className="td-chip">
      <span className="faint">{icon}</span>
      {action ? <button type="button" className="td-linkbtn" onClick={action}>{title}</button> : <span>{title}</span>}
      <span className="grow" />
      <button type="button" className="td-x" title="Remove link" onClick={remove}><XCircle size={14} /></button>
    </div>
  );
}
