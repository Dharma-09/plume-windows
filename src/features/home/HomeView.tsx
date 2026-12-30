// Home: the day at a glance and one place to jot things down (HomeView.swift). What's next, today's schedule and tasks,
// the pages you were in and meeting notes, each a click away.
import { useRef, useState, type ReactNode } from "react";
import {
  BookCopy, CalendarDays, CheckSquare, ClipboardList, Clock, FilePlus2, FileText, History, LayoutGrid, ListChecks, NotebookPen, Radio, SquarePen, Sparkles,
} from "lucide-react";
import { classifyIntent, formatTime, formatWeekdayMonthDay, overdue, parseMeetingRequest, parseQuickAdd, tasksOn } from "@/core";
import type { CalEvent, Note } from "@/core/types";
import { useWorkspace } from "@/store/workspace";
import { useNav } from "@/store/nav";
import { useEvents } from "@/store/events";
import { usePrefs, extra } from "@/store/prefs";
import { useFirstName } from "@/features/shell/userName";
import { shell } from "@/platform";
import {
  TaskRow, addTask, allMeetingNotes, existingMeetingNote, meetingStart, openMeetingNotes, serviceName, useDayEvents, useNow, MEETING_FOLDER,
} from "@/features/tasks";
import { addNote, folderNamed } from "@/features/tasks/actions";
import { homeHello, untilText } from "@/features/tasks/model";
import { Building2 } from "lucide-react";
import { teamspaces, useAccount, useTeamspaces } from "@/features/people";

const rel = (d: Date, now: Date): string => {
  const secs = (d.getTime() - now.getTime()) / 1000;
  const f = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  const a = Math.abs(secs);
  if (a < 60) return f.format(Math.round(secs), "second");
  if (a < 3600) return f.format(Math.round(secs / 60), "minute");
  if (a < 86400) return f.format(Math.round(secs / 3600), "hour");
  if (a < 86400 * 30) return f.format(Math.round(secs / 86400), "day");
  if (a < 86400 * 365) return f.format(Math.round(secs / (86400 * 30)), "month");
  return f.format(Math.round(secs / (86400 * 365)), "year");
};

export function HomeView() {
  const now = useNow(30_000);
  const first = useFirstName();
  const today = useDayEvents(now).slice().sort((a, b) => a.start.localeCompare(b.start));
  const nextMeeting = today.find((e) => !e.allDay && new Date(e.end) > now) ?? null;
  return (
    <div className="hm-scroll">
      <div className="hm">
        <div className="hm-hello">
          <div className="hm-date">{formatWeekdayMonthDay(now)}</div>
          <h1>{homeHello(now.getHours(), first)}</h1>
        </div>
        <Capture />
        <div className="hm-tiles">
          <Tile title="New page" icon={<FilePlus2 size={17} />} tint="var(--t-yellow)" onClick={() => useNav.getState().newNote()} />
          <Tile title="Meeting notes" icon={<ClipboardList size={17} />} tint="var(--t-green)" onClick={() => {
            if (nextMeeting) openMeetingNotes(nextMeeting); else useNav.getState().newNote({ folder: folderNamed(MEETING_FOLDER, "🗓️") });
          }} />
          <Tile title="Ask Plume AI" icon={<Sparkles size={17} />} tint="var(--t-purple)" onClick={() => useNav.getState().go({ kind: "planner" })} />
          <Tile title="Templates" icon={<LayoutGrid size={17} />} tint="var(--t-pink)" onClick={() => useNav.getState().go({ kind: "templates" })} />
          <Tile title="Library" icon={<BookCopy size={17} />} tint="var(--t-brown)" onClick={() => useNav.getState().go({ kind: "library" })} />
        </div>
        <div className="hm-cols">
          <div className="hm-col">
            {nextMeeting && <UpNext ev={nextMeeting} now={now} />}
            <Schedule items={today} now={now} />
            <Tasks />
          </div>
          <div className="hm-col">
            <RecentPages now={now} />
            <MeetingNotesCard />
            <TeamspacesCard />
          </div>
        </div>
      </div>
    </div>
  );
}

// ---- jot something down

function Capture() {
  const [jot, setJot] = useState("");
  const [focused, setFocused] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const text = jot.trim();

  /** A task or a calendar entry gets done right here, with a short note; anything else (or a meeting with people) opens Plume AI. */
  const askAI = async () => {
    if (!text) return;
    setJot("");
    const nav = useNav.getState();
    if (parseMeetingRequest(text)) { nav.ask(text); return; }
    const intent = classifyIntent(text);
    if (intent?.kind === "task") {
      const task = addTask(intent.text);
      if (task) { nav.notify("Task added: " + task.title); return; }
    } else if (intent?.kind === "event") {
      const p = usePrefs.getState();
      const draft = parseQuickAdd(intent.text, new Date(), p.defaultMinutes);
      const title = (draft.title || intent.text).replace(/^./, (c) => c.toUpperCase());
      if (draft.start && draft.end) {
        const alert = draft.allDay ? undefined : draft.alertMinutes ?? (p.defaultAlert > 0 ? p.defaultAlert : 30);
        const r = await useEvents.getState().add({
          title, start: draft.start, end: draft.end, allDay: draft.allDay, location: draft.location, url: draft.url, repeat: draft.repeats,
          alerts: alert === undefined ? undefined : [alert], calendarId: p.defaultCalendar ?? undefined,
        });
        if (r.ok) { nav.notify("Added to calendar: " + title); return; }
      }
    }
    nav.ask(text);
  };
  const saveNote = () => {
    if (!text) return;
    const lines = text.split(/\r?\n/);
    const title = (lines.shift() ?? "").slice(0, 120);
    const note = addNote(title, { blocks: lines });
    setJot("");
    useNav.getState().openNoteById(note.id);
  };
  const saveTask = () => { if (!text) return; addTask(text); setJot(""); };

  return (
    <div className={"hm-capture" + (focused ? " focused" : "")} onClick={() => ref.current?.focus()}>
      <div className="hm-capture-line">
        <SquarePen size={16} className="hm-capture-icon" />
        <textarea ref={ref} rows={1} value={jot} placeholder="Ask Plume AI, or jot something down…"
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          onChange={(e) => { setJot(e.target.value); const t = e.target; t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 8 * 22) + "px"; }}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            if (e.ctrlKey && e.shiftKey) { e.preventDefault(); saveTask(); }
            else if (e.ctrlKey) { e.preventDefault(); saveNote(); }
            else if (!e.shiftKey && !e.altKey) { e.preventDefault(); void askAI(); }
          }} />
      </div>
      {text && (
        <div className="hm-capture-tools">
          <CaptureButton main title="Ask Plume AI" icon={<Sparkles size={13} />} onClick={() => void askAI()} />
          <CaptureButton title="Save as page" icon={<FileText size={13} />} onClick={saveNote} />
          <CaptureButton title="Add as task" icon={<ListChecks size={13} />} onClick={saveTask} />
          <span className="grow" />
          <span className="hm-hint">↵ asks AI · Ctrl+↵ page · Ctrl+Shift+↵ task</span>
        </div>
      )}
    </div>
  );
}

function CaptureButton({ title, icon, main, onClick }: { title: string; icon: ReactNode; main?: boolean; onClick: () => void }) {
  return <button type="button" className={"hm-capbtn" + (main ? " main" : "")} onClick={(e) => { e.stopPropagation(); onClick(); }}>{icon}{title}</button>;
}

function Tile({ title, icon, tint, onClick }: { title: string; icon: ReactNode; tint: string; onClick: () => void }) {
  return <button type="button" className="hm-tile" onClick={onClick}><span style={{ color: tint }}>{icon}</span><span>{title}</span></button>;
}

function Card({ title, icon, tint, more, onMore, children }: { title: string; icon: ReactNode; tint: string; more?: string; onMore?: () => void; children: ReactNode }) {
  return (
    <section className="hm-card">
      <div className="hm-card-head">
        <span className="hm-card-title" style={{ color: tint }}>{icon}{title}</span>
        {more && <button type="button" className="hm-more" onClick={onMore}>{more}</button>}
      </div>
      {children}
    </section>
  );
}

// ---- the day

function UpNext({ ev, now }: { ev: CalEvent; now: Date }) {
  const ws = useWorkspace((s) => s.ws);
  const start = new Date(ev.start), end = new Date(ev.end);
  const live = start <= now;
  return (
    <Card title={live ? "Happening now" : "Up next"} icon={live ? <Radio size={14} /> : <Clock size={14} />} tint={live ? "var(--t-red)" : "var(--t-blue)"}>
      <div className="hm-next">
        <span className="hm-next-bar" style={{ background: ev.color }} />
        <div>
          <div className="hm-next-title">{ev.title}</div>
          <div className="hm-next-when">{formatTime(start)}–{formatTime(end)}{live ? "" : ` · in ${untilText(start, now)}`}</div>
        </div>
      </div>
      <div className="hm-next-tools">
        {ev.callLink && <button type="button" className="hm-capbtn main" onClick={() => {
          void shell.open(ev.callLink!);
          if (extra("meetings.notesAuto", true)) openMeetingNotes(ev);
        }}>Join {serviceName(ev.callLink)}</button>}
        <button type="button" className="hm-capbtn" onClick={() => openMeetingNotes(ev)}>{existingMeetingNote(ws, ev) ? "Open notes" : "Take notes"}</button>
      </div>
    </Card>
  );
}

function Schedule({ items, now }: { items: CalEvent[]; now: Date }) {
  return (
    <Card title="Today" icon={<CalendarDays size={14} />} tint="var(--t-red)" more="Calendar" onMore={() => useNav.getState().go({ kind: "calendar" })}>
      {items.length === 0 ? <div className="hm-empty">Nothing on the calendar today.</div> : (
        <div className="hm-list">
          {items.slice(0, 8).map((ev) => {
            const past = !ev.allDay && new Date(ev.end) < now;
            return (
              <div key={ev.id + ev.start} className="hm-sched" onClick={() => useNav.getState().patch({ inspected: ev })}>
                <span className="hm-sched-time">{ev.allDay ? "All day" : formatTime(new Date(ev.start))}</span>
                <span className="hm-sched-dot" style={{ background: ev.color }} />
                <span className="hm-sched-title" style={{ color: past ? "var(--text-2)" : undefined }}>{ev.title}</span>
                {!ev.allDay && <button type="button" className="hm-icon" title="Meeting notes" onClick={(e) => { e.stopPropagation(); openMeetingNotes(ev); }}><NotebookPen size={14} /></button>}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function Tasks() {
  const ws = useWorkspace((s) => s.ws);
  const fading = useWorkspace((s) => s.fading);
  const showing = useWorkspace((s) => s.showing);
  const now = new Date();
  const todays = tasksOn(ws, now);
  const due = [
    ...overdue(ws, now),
    ...ws.tasks.filter((t) => fading.has(t.id) && !todays.some((x) => x.id === t.id)),
    ...todays.filter((t) => showing(t)),
  ];
  return (
    <Card title="Tasks" icon={<CheckSquare size={14} />} tint="var(--t-green)" more="All tasks" onMore={() => useNav.getState().go({ kind: "tasks" })}>
      {due.length === 0 ? <div className="hm-empty">Nothing due today. Nice.</div> : (
        <div className="hm-tasks">{due.slice(0, 7).map((t) => <TaskRow key={t.id} task={t} />)}</div>
      )}
    </Card>
  );
}

// ---- pages

function RecentPages({ now }: { now: Date }) {
  const ws = useWorkspace((s) => s.ws);
  const pages = ws.recent.map((id) => ws.notes.find((n) => n.id === id)).filter((n): n is Note => !!n).slice(0, 6);
  return (
    <Card title="Jump back in" icon={<History size={14} />} tint="var(--t-orange)" more="Library" onMore={() => useNav.getState().go({ kind: "library" })}>
      {pages.length === 0 ? <div className="hm-empty">Pages you open show here.</div> : (
        <div className="hm-recent">
          {pages.map((n) => (
            <button key={n.id} type="button" className="hm-recent-page" onClick={() => useNav.getState().openNoteById(n.id)}>
              <span className="hm-recent-icon">{n.icon}</span>
              <span className="hm-recent-title">{n.title === "" ? "Untitled" : n.title}</span>
              <span className="hm-recent-when">{rel(new Date(n.updated), now)}</span>
            </button>
          ))}
        </div>
      )}
    </Card>
  );
}

function MeetingNotesCard() {
  const ws = useWorkspace((s) => s.ws);
  const notes = allMeetingNotes(ws).slice(0, 5);
  return (
    <Card title="Meeting notes" icon={<ClipboardList size={14} />} tint="var(--t-green)" more="All" onMore={() => useNav.getState().go({ kind: "library" })}>
      {notes.length === 0 ? <div className="hm-empty">When a meeting starts, Plume opens a notes page for it. They're kept here.</div> : (
        <div className="hm-list">
          {notes.map((n) => {
            const at = meetingStart(n);
            return <PageLine key={n.id} icon={n.icon} title={n.title} detail={`${at.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}, ${formatTime(at)}`}
              onClick={() => useNav.getState().openNoteById(n.id)} />;
          })}
        </div>
      )}
    </Card>
  );
}

function PageLine({ icon, title, detail, onClick }: { icon: string; title: string; detail: string; onClick: () => void }) {
  return (
    <button type="button" className="hm-pageline" onClick={onClick}>
      <span className="hm-pageline-icon">{icon}</span>
      <span className="hm-pageline-title">{title === "" ? "Untitled" : title}</span>
      <span className="grow" />
      <span className="hm-pageline-detail">{detail}</span>
    </button>
  );
}


/** Pages shared in your workspaces, newest first (the Teamspaces card of HomeView.swift); only when signed in with a workspace. */
function TeamspacesCard() {
  const signedIn = useAccount((s) => s.signedIn);
  const spaces = useAccount((s) => s.me?.spaces);
  const lists = useTeamspaces((s) => s.pages);
  if (!signedIn || !spaces || spaces.length === 0) return null;
  const pages = spaces.flatMap((sp) => (lists[sp.id] ?? []).map((page) => ({ sp, page }))).sort((a, b) => b.page.updatedAt - a.page.updatedAt).slice(0, 5);
  return (
    <Card title="Teamspaces" icon={<Building2 size={14} />} tint="var(--t-teal)" more="People" onMore={() => useNav.getState().go({ kind: "people" })}>
      {pages.length === 0 ? <div className="hm-empty">Drag a page onto a workspace in the sidebar to share it.</div> : (
        <div className="hm-list">
          {pages.map(({ sp, page }) => (
            <PageLine key={page.id} icon={page.icon === "" ? "📝" : page.icon} title={page.title} detail={sp.name} onClick={() => { void teamspaces.open(page, sp.id); }} />
          ))}
        </div>
      )}
    </Card>
  );
}
