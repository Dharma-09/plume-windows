// The workspace pages (WorkspacePages.swift): Today, Upcoming, Tasks (list, board, month), the Inbox panel, Recent,
// and a folder's or a tag's collection. Plus DayTabs (WorkspaceViews.swift), the two tabs over Today and Upcoming.
import { useState, type ReactNode } from "react";
import { CalendarDays, CalendarClock, ChevronDown, ChevronLeft, ChevronRight, Columns3, List, Plus, SquarePen, Sparkles, Sun, Table2, AlignLeft } from "lucide-react";
import {
  TASK_STATUSES, addDays, addMonths, dayTitle, firstWeekday, getCoreLocale, inbox, isSameDay, isToday, itemsInFolder, itemsTagged, overdue,
  recordOccurs, sortTasks, startOfDay, statusTitle, summaryCounts, taskDone, tasksOn, tryParseDate,
} from "@/core";
import type { CalEvent, TaskItem, TaskStatus, UUID } from "@/core/types";
import { useWorkspace } from "@/store/workspace";
import { useNav, type Section } from "@/store/nav";
import { Button, IconButton, Segmented, cx } from "@/ui";
import { addTask, changeTask, openTask, setStatus, taskDrop, useEventsBetween, useNow } from "./actions";
import { monthGrid, moveTaskToDay, plural, setTaskDay, sortForDay, todayHello } from "./model";
import { EventLine, NewTaskField, NoteCard, NoteLine, SectionTitle, TaskRow, priorityColor, statusColor } from "./rows";

const fmt = (o: Intl.DateTimeFormatOptions, d: Date) => new Intl.DateTimeFormat(getCoreLocale(), o).format(d);
const longDay = (d: Date) => fmt({ weekday: "long", day: "numeric", month: "long" }, d);

/** Big title with a grey line under it (PageHeader). */
export function PageTitle({ title, detail, children }: { title: ReactNode; detail?: ReactNode; children?: ReactNode }) {
  return (
    <div className="tk-head">
      <div>
        <h1 className="tk-title">{title}</h1>
        {detail && <div className="tk-detail">{detail}</div>}
      </div>
      {children && <div className="tk-head-tools">{children}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- Day tabs

/** Today and Upcoming share one page: two tabs at its top switch between them (Ctrl+1 and Ctrl+2 still do). */
export function DayTabs() {
  const section = useNav((s) => s.section);
  const go = useNav((s) => s.go);
  const tab = (title: string, icon: ReactNode, target: Section) => (
    <button type="button" className={cx("tk-daytab", section.kind === target.kind && "on")} onClick={() => go(target)}>{icon}{title}</button>
  );
  return <div className="tk-daytabs">{tab("Today", <Sun size={14} />, { kind: "today" })}{tab("Upcoming", <CalendarClock size={14} />, { kind: "upcoming" })}</div>;
}

// ---------------------------------------------------------------- Today

export function TodayPage() {
  const day = useNav((s) => s.day);
  const nav = useNav.getState;
  const ws = useWorkspace((s) => s.ws);
  const showing = useWorkspace((s) => s.showing);
  const fading = useWorkspace((s) => s.fading);
  const today = isToday(day);
  const events = sortForDay(useEventsBetween(startOfDay(day), addDays(startOfDay(day), 1)));
  const late = today ? overdue(ws) : [];
  const tasks = tasksOn(ws, day);
  const open = tasks.filter((t) => showing(t));
  const done = tasks.filter((t) => taskDone(t) && !fading.has(t.id));
  const [over, setOver] = useState(false);
  const notes = ws.notes.filter((n) => { const u = tryParseDate(n.updated); return u && isSameDay(u, day); });
  const dropOnDay = taskDrop((ids) => ids.forEach((id) => changeTask(id, (t) => setTaskDay(t, day))), setOver);
  return (
    <div className="tk-scroll">
      <div className="tk-page">
        <div className="tk-head">
          <div>
            <h1 className="tk-title">{today ? "Today" : dayTitle(day)}</h1>
            <div className="tk-detail">{fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" }, day)}</div>
          </div>
          <div className="tk-head-tools">
            <Button disabled={today} onClick={() => nav().patch({ day: startOfDay(new Date()) })}>Today</Button>
            <IconButton title="Previous day" onClick={() => nav().step(-1)}><ChevronLeft size={16} /></IconButton>
            <IconButton title="Next day" onClick={() => nav().step(1)}><ChevronRight size={16} /></IconButton>
          </div>
        </div>
        <DateStrip />
        <Greeting day={day} events={events.length} />

        {late.length > 0 && (
          <div className="tk-group">
            <SectionTitle title="Overdue" count={late.length} tint="var(--t-red)" />
            {late.map((t) => <TaskRow key={t.id} task={t} />)}
          </div>
        )}
        <div className={cx("tk-group tk-drop", over && "over")} {...dropOnDay}>
          <SectionTitle title="Tasks" count={open.length} />
          {open.map((t) => <TaskRow key={t.id} task={t} showDate={false} />)}
          <NewTaskField placeholder={today ? "Add a task for today" : `Add a task for ${dayTitle(day)}`} due={day} className="tk-new-gap" />
          {done.map((t) => <TaskRow key={t.id} task={t} showDate={false} />)}
        </div>
        <div className="tk-group">
          <SectionTitle title="Events" count={events.length} />
          {events.length === 0 && <div className="tk-empty">Nothing on.</div>}
          {events.map((e) => <EventLine key={e.id + e.start} ev={e} />)}
          <button type="button" className="tk-plain" onClick={() => nav().patch({ showAdd: true, addSeed: { text: today ? "" : fmt({ month: "short", day: "numeric" }, day) + " ", start: day } })}>
            <Plus size={13} /> New event
          </button>
        </div>
        {ws.databases.map((db) => {
          const scheduled = db.records.filter((r) => recordOccurs(r, day));
          if (!scheduled.length) return null;
          return (
            <div className="tk-group" key={db.id}>
              <SectionTitle title={db.name} count={scheduled.length} />
              {scheduled.map((r) => (
                <button key={r.id} type="button" className="tk-link" onClick={() => nav().go({ kind: "database", id: db.id })}><Table2 size={13} /> {r.title}</button>
              ))}
            </div>
          );
        })}
        {notes.length > 0 && (
          <div className="tk-group">
            <SectionTitle title="Notes" count={notes.length} />
            {notes.map((n) => <NoteLine key={n.id} note={n} />)}
          </div>
        )}
      </div>
    </div>
  );
}

/** Twelve days around the one shown, each with a dot when something is on. */
function DateStrip() {
  const day = useNav((s) => s.day);
  const ws = useWorkspace((s) => s.ws);
  const first = addDays(startOfDay(day), -3);
  const events = useEventsBetween(first, addDays(first, 12));
  return (
    <div className="tk-strip">
      {Array.from({ length: 12 }, (_, i) => {
        const d = addDays(first, i);
        const on = isSameDay(d, day);
        const end = addDays(d, 1);
        const busy = tasksOn(ws, d).some((t) => !taskDone(t)) || events.some((e) => new Date(e.start) < end && new Date(e.end) > d);
        return (
          <button key={i} type="button" className={cx("tk-strip-day", on && "on", isToday(d) && "today")} onClick={() => useNav.getState().patch({ day: d })}>
            <span className="wd">{fmt({ weekday: "short" }, d)}</span>
            <span className="n">{d.getDate()}</span>
            <span className="dot" style={{ opacity: busy ? 1 : 0 }} />
          </button>
        );
      })}
    </div>
  );
}

/** "Good evening, you have 2 events, 1 daily habit and 2 important", with the AI's day summary and plan. */
function Greeting({ day, events }: { day: Date; events: number }) {
  const ws = useWorkspace((s) => s.ws);
  const now = useNow(60_000);
  const counts = summaryCounts(ws, events, day);
  const ask = useNav((s) => s.ask);
  return (
    <div className="tk-greeting">
      <div className="tk-greeting-line">
        <span>{todayHello(now.getHours())}, you have</span>
        <Pill color="var(--t-red)">{plural(counts.events, "event")}</Pill>
        <Pill color="var(--t-orange)">{plural(counts.habits, "daily habit")}</Pill>
        <span>and</span>
        <Pill color="var(--t-purple)">{counts.important} important</Pill>
      </div>
      <div className="tk-greeting-tools">
        <Button size="sm" icon={<AlignLeft size={13} />} onClick={() => ask(`Sum up my day for ${longDay(day)}: what is on, what matters most and what is overdue.`)}>Sum up my day</Button>
        <Button size="sm" icon={<Sparkles size={13} />} onClick={() => ask(`Plan my day for ${longDay(day)}. Fit my open tasks into the free time between my events, most important first, and tell me the plan.`)}>Plan my day</Button>
      </div>
    </div>
  );
}

export function Pill({ color, children }: { color: string; children: ReactNode }) {
  return <span className="tk-pill" style={{ color, background: `color-mix(in srgb, ${color} 15%, transparent)` }}>{children}</span>;
}

// ---------------------------------------------------------------- Upcoming

export function UpcomingPage() {
  const ws = useWorkspace((s) => s.ws);
  const start = startOfDay(new Date());
  const events = useEventsBetween(start, addDays(start, 14));
  return (
    <div className="tk-scroll">
      <div className="tk-page">
        <PageTitle title="Upcoming" detail="The next two weeks" />
        {Array.from({ length: 14 }, (_, i) => {
          const day = addDays(start, i);
          return <UpcomingDay key={i} day={day} first={i === 0} tasks={tasksOn(ws, day).filter((t) => !taskDone(t))}
            events={sortForDay(events.filter((e) => isSameDay(startOfDay(new Date(e.start)), day)))} />;
        })}
      </div>
    </div>
  );
}

function UpcomingDay({ day, first, tasks, events }: { day: Date; first: boolean; tasks: TaskItem[]; events: CalEvent[] }) {
  const [over, setOver] = useState(false);
  return (
    <div className={cx("tk-group tk-drop", over && "over")} {...taskDrop((ids) => ids.forEach((id) => changeTask(id, (t) => setTaskDay(t, day))), setOver)}>
      <div className="tk-dayhead">
        <span className="t" style={{ color: first ? "var(--t-red)" : undefined }}>{dayTitle(day)}</span>
        <span className="d">{fmt({ weekday: "long", day: "numeric", month: "short" }, day)}</span>
      </div>
      <hr className="tk-rule" />
      {events.map((e) => <EventLine key={e.id + e.start} ev={e} />)}
      {tasks.map((t) => <TaskRow key={t.id} task={t} showDate={false} />)}
      {tasks.length === 0 && events.length === 0 && <div className="tk-empty faint">Nothing planned</div>}
    </div>
  );
}

// ---------------------------------------------------------------- Tasks

export function TasksPage() {
  const layout = useNav((s) => s.tasksLayout);
  const open = useWorkspace((s) => s.ws.tasks.filter((t) => !taskDone(t)).length);
  return (
    <div className="tk-col">
      <div className="tk-page tk-page-head">
        <PageTitle title="Tasks" detail={`${open} open`}>
          <Segmented value={layout === "board" || layout === "calendar" ? layout : "list"} onChange={(v) => useNav.getState().patch({ tasksLayout: v })}
            options={[
              { value: "list", label: <span className="tk-seg"><List size={13} />List</span> },
              { value: "board", label: <span className="tk-seg"><Columns3 size={13} />Board</span> },
              { value: "calendar", label: <span className="tk-seg"><CalendarDays size={13} />Calendar</span> },
            ]} />
        </PageTitle>
      </div>
      {layout === "board" ? <TaskBoard /> : layout === "calendar" ? <TaskMonth /> : <TaskList />}
    </div>
  );
}

function TaskList() {
  const ws = useWorkspace((s) => s.ws);
  const showDone = useNav((s) => s.showDone);
  const today = startOfDay(new Date());
  const late = overdue(ws);
  const todays = tasksOn(ws, today).filter((t) => !taskDone(t));
  const later = sortTasks(ws.tasks.filter((t) => { const d = tryParseDate(t.due); return !taskDone(t) && !!d && startOfDay(d) > today; }));
  const undated = sortTasks(ws.tasks.filter((t) => !taskDone(t) && !t.due));
  const done = ws.tasks.filter(taskDone).sort((a, b) => (tryParseDate(b.completed)?.getTime() ?? 0) - (tryParseDate(a.completed)?.getTime() ?? 0));
  return (
    <div className="tk-scroll">
      <div className="tk-page tk-page-body">
        <NewTaskField />
        <ListGroup title="Overdue" list={late} tint="var(--t-red)" />
        <ListGroup title="Today" list={todays} due={today} />
        <ListGroup title="Upcoming" list={later} />
        <ListGroup title="No date" list={undated} clearDue />
        {done.length > 0 && (
          <div className="tk-group">
            <button type="button" className="tk-section tk-fold" onClick={() => useNav.getState().patch({ showDone: !showDone })}>
              {showDone ? <ChevronDown size={12} /> : <ChevronRight size={12} />}<span>Done</span><span className="tk-count">{done.length}</span>
            </button>
            {showDone && done.slice(0, 50).map((t) => <TaskRow key={t.id} task={t} />)}
          </div>
        )}
      </div>
    </div>
  );
}

function ListGroup({ title, list, tint, due, clearDue }: { title: string; list: TaskItem[]; tint?: string; due?: Date; clearDue?: boolean }) {
  const [over, setOver] = useState(false);
  if (!list.length && !due) return null;
  const drop = due || clearDue ? taskDrop((ids) => ids.forEach((id) => changeTask(id, (t) => setTaskDay(t, due ?? null))), setOver) : {};
  return (
    <div className={cx("tk-group tk-drop", over && "over")} {...drop}>
      <SectionTitle title={title} count={list.length} tint={tint} />
      {list.map((t) => <TaskRow key={t.id} task={t} showDate={!due} />)}
    </div>
  );
}

/** Kanban: a column for each status; drag a card to move it. */
function TaskBoard() {
  const ws = useWorkspace((s) => s.ws);
  return (
    <div className="tk-board">
      {TASK_STATUSES.map((status) => <BoardColumn key={status} status={status} list={sortTasks(ws.tasks.filter((t) => t.status === status))} />)}
    </div>
  );
}

function BoardColumn({ status, list }: { status: TaskStatus; list: TaskItem[] }) {
  const [over, setOver] = useState(false);
  return (
    <div className={cx("tk-column", over && "over")} {...taskDrop((ids) => ids.forEach((id) => setStatus(id, status)), setOver)}>
      <div className="tk-column-head">
        <span className="tk-dot" style={{ background: statusColor(status) }} />
        <span className="t">{statusTitle(status)}</span>
        <span className="tk-count">{list.length}</span>
      </div>
      <div className="tk-column-body">
        {(status === "done" ? list.slice(0, 40) : list).map((t) => <TaskRow key={t.id} task={t} card />)}
        {status !== "done" && <NewTaskField placeholder="Add" status={status} />}
      </div>
    </div>
  );
}

/** A month of tasks; drag one to another day to move it, double-click a day for a new task. */
function TaskMonth() {
  const month = useNav((s) => s.month);
  const ws = useWorkspace((s) => s.ws);
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const fw = firstWeekday();
  const days = monthGrid(first, fw);
  const names = days.slice(0, 7).map((d) => fmt({ weekday: "short" }, d));
  const setMonth = (d: Date) => useNav.getState().patch({ month: d });
  return (
    <div className="tk-month-wrap">
      <div className="tk-month-head">
        <span className="t">{fmt({ month: "long", year: "numeric" }, first)}</span>
        <span className="grow" />
        <Button onClick={() => { const n = new Date(); setMonth(new Date(n.getFullYear(), n.getMonth(), 1)); }}>Today</Button>
        <IconButton title="Previous month" onClick={() => setMonth(addMonths(first, -1))}><ChevronLeft size={16} /></IconButton>
        <IconButton title="Next month" onClick={() => setMonth(addMonths(first, 1))}><ChevronRight size={16} /></IconButton>
      </div>
      <div className="tk-month-names">{names.map((n, i) => <span key={i}>{n}</span>)}</div>
      <div className="tk-month">
        {days.map((d) => <MonthCell key={d.getTime()} day={d} inMonth={d.getMonth() === first.getMonth()} tasks={tasksOn(ws, d)} />)}
      </div>
    </div>
  );
}

function MonthCell({ day, inMonth, tasks }: { day: Date; inMonth: boolean; tasks: TaskItem[] }) {
  const [over, setOver] = useState(false);
  const today = isToday(day);
  return (
    <div className={cx("tk-cell", !inMonth && "out", over && "over")}
      onDoubleClick={() => { const t = addTask("New task", { due: day }); if (t) openTask(t.id); }}
      {...taskDrop((ids) => ids.forEach((id) => changeTask(id, (t) => moveTaskToDay(t, day))), setOver)}>
      <span className={cx("tk-cell-n", today && "today")}>{day.getDate()}</span>
      {tasks.slice(0, 4).map((t) => (
        <div key={t.id} className={cx("tk-cell-task", taskDone(t) && "done")} draggable
          onDragStart={(e) => { e.dataTransfer.setData("application/x-plume-task", t.id); e.dataTransfer.setData("text/plain", t.id); }}
          onClick={(e) => { e.stopPropagation(); openTask(t.id); }}>
          <span className="tk-dot sm" style={{ background: t.priority === 0 ? "var(--accent)" : priorityColor(t.priority) }} />
          <span className="one">{t.title}</span>
        </div>
      ))}
      {tasks.length > 4 && <span className="tk-cell-more">+{tasks.length - 4} more</span>}
    </div>
  );
}

// ---------------------------------------------------------------- Inbox

/** The panel beside Today, Upcoming, Tasks (list), Recent and collections: overdue, loose tasks and pages, today. */
export function InboxPanel() {
  const ws = useWorkspace((s) => s.ws);
  const filter = useNav((s) => s.inboxFilter);
  const showTasks = filter !== 2, showNotes = filter !== 1;
  const loose = ws.notes.filter((n) => !n.folder).sort((a, b) => b.updated.localeCompare(a.updated)).slice(0, 12);
  const late = overdue(ws);
  const box = inbox(ws);
  const today = tasksOn(ws, new Date()).filter((t) => !taskDone(t));
  return (
    <aside className="tk-inbox">
      <div className="tk-inbox-head">
        <span className="t">Inbox</span>
        <Segmented value={filter} onChange={(v) => useNav.getState().patch({ inboxFilter: v })}
          options={[{ value: 0, label: "All" }, { value: 1, label: "Tasks" }, { value: 2, label: "Notes" }]} />
      </div>
      <NewTaskField />
      <div className="tk-inbox-list">
        {showTasks && late.length > 0 && <>
          <SectionTitle title="Overdue" count={late.length} tint="var(--t-red)" />
          {late.map((t) => <TaskRow key={t.id} task={t} />)}
        </>}
        <SectionTitle title="Inbox" count={(showTasks ? box.length : 0) + (showNotes ? loose.length : 0)} />
        {showTasks && box.map((t) => <TaskRow key={t.id} task={t} />)}
        {showNotes && loose.map((n) => <NoteLine key={n.id} note={n} />)}
        {showTasks && today.length > 0 && <>
          <SectionTitle title="Today" count={today.length} />
          {today.map((t) => <TaskRow key={t.id} task={t} showDate={false} />)}
        </>}
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------- Recent

export function RecentPage() {
  const ws = useWorkspace((s) => s.ws);
  const favorites = ws.notes.filter((n) => n.favorite);
  return (
    <div className="tk-scroll">
      <div className="tk-page tk-tight">
        <PageTitle title="Recent" detail="Your favorites, then what you opened or changed last" />
        {favorites.length > 0 && <>
          <SectionTitle title="Favorites" count={favorites.length} />
          {favorites.map((n) => <NoteLine key={n.id} note={n} />)}
          <SectionTitle title="Recently Opened" count={Math.min(ws.recent.length, 40)} style={{ paddingTop: 20 }} />
        </>}
        {ws.recent.slice(0, 40).map((id) => {
          const task = ws.tasks.find((t) => t.id === id);
          if (task) return <TaskRow key={id} task={task} />;
          const note = ws.notes.find((n) => n.id === id);
          return note ? <NoteLine key={id} note={note} /> : null;
        })}
        {ws.recent.length === 0 && <div className="muted">Nothing yet.</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- folder / tag

export function CollectionPage({ folder, tag }: { folder?: UUID | null; tag?: UUID | null }) {
  const ws = useWorkspace((s) => s.ws);
  const items = folder ? itemsInFolder(ws, folder) : tag ? itemsTagged(ws, tag) : { tasks: [], notes: [] };
  const f = folder ? ws.folders.find((x) => x.id === folder) : undefined;
  const t = tag ? ws.tags.find((x) => x.id === tag) : undefined;
  const title = f ? `${f.icon} ${f.name}` : t ? `#${t.name}` : "";
  return (
    <div className="tk-scroll">
      <div className="tk-page tk-wide">
        <div className="tk-head">
          <h1 className="tk-title">{title}</h1>
          <div className="tk-head-tools">
            <Button icon={<SquarePen size={14} />} onClick={() => useNav.getState().newNote({ folder: folder ?? undefined, tag: tag ?? undefined })}>New Note</Button>
          </div>
        </div>
        <NewTaskField placeholder={`New task in ${title}`} folder={folder} tag={tag} />
        <div className="tk-group">
          <SectionTitle title="Tasks" count={items.tasks.filter((x) => !taskDone(x)).length} />
          {items.tasks.map((x) => <TaskRow key={x.id} task={x} />)}
        </div>
        {items.notes.length > 0 && <>
          <SectionTitle title="Notes" count={items.notes.length} />
          <div className="tk-cards">{items.notes.map((n) => <NoteCard key={n.id} note={n} />)}</div>
        </>}
      </div>
    </div>
  );
}

