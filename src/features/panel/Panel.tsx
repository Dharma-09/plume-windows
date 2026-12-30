// The tray quick panel (Panel.swift): type to add, what Plume understood, a month to pick a day, the days ahead and
// the tasks due. Its own window (panel.html, 380×560), its own stores.
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as RMouseEvent } from "react";
import {
  AlertTriangle, Bell, CalendarDays, Check, CheckCircle2, ChevronLeft, ChevronRight, Circle, Clock, Link2, MapPin, PenLine, Pin,
  Repeat, Settings, Sparkles, Sun, Video, XCircle,
} from "lucide-react";
import type { CalEvent, TaskItem } from "@/core/types";
import { parseQuickAdd, type Draft } from "@/core/quickAdd";
import { addDays, firstWeekday, isSameDay, isToday, startOfDay, tryParseDate } from "@/core/dates";
import { dayDetail, dayTitle, dueText, minutesText, repeatText, soon, spanText, whenText } from "@/core/format";
import { useEvents } from "@/store/events";
import { usePrefs } from "@/store/prefs";
import { useWorkspace } from "@/store/workspace";
import { license, on, shell, windows } from "@/platform";
import { Menu, cx, useMenu, type Anchor, type MenuEntry } from "@/ui";
import { addDraft, targetFor } from "./add";
import { agendaDays, dayKey, localDate, monthDays, monthDots, panelTasks, parseDeepLink, taskOverdue } from "./logic";
import { meetingLinkOf, serviceName } from "../meetings/logic";
import "./panel.css";

const PIN_KEY = "panel.pinned";
const LOCAL = "local";

function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

export function Panel() {
  const [text, setText] = useState("");
  const [toast, setToast] = useState<{ ok: boolean; text: string; undo?: () => Promise<void> } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();
  const field = useRef<HTMLInputElement>(null);
  const defaultMinutes = usePrefs((s) => s.defaultMinutes);
  const daysAhead = usePrefs((s) => s.daysAhead);
  const [selected, setSelected] = useState(() => startOfDay(new Date()));
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const events = useEvents((s) => s.events);
  const ensureRange = useEvents((s) => s.ensureRange);

  const draft = useMemo<Draft | null>(() => (text.trim() ? parseQuickAdd(text.trim(), new Date(), defaultMinutes) : null), [text, defaultMinutes]);

  const focus = useCallback(() => { requestAnimationFrame(() => { field.current?.focus(); field.current?.select(); }); }, []);
  const load = useCallback((force = false) => {
    const from = new Date(Math.min(addDays(month, -7).getTime(), selected.getTime()));
    const to = new Date(Math.max(addDays(month, 45).getTime(), addDays(selected, daysAhead + 1).getTime()));
    void ensureRange(from, to, force).catch(() => {});
  }, [month, selected, daysAhead, ensureRange]);
  useEffect(() => { load(); }, [load]);

  // focus the line whenever the panel shows; read again what may have changed while hidden
  useEffect(() => {
    focus();
    const onFocus = () => { focus(); load(true); };
    window.addEventListener("focus", onFocus);
    const un = on("panel://shown", () => { focus(); load(true); setSelected((d) => d); });
    // plume://add?text=… fills the line
    const unLink = shell.onDeepLink((url) => {
      const d = parseDeepLink(url);
      if (d?.host === "add" && d.query.text !== undefined) { setText(d.query.text); focus(); }
    });
    return () => { window.removeEventListener("focus", onFocus); void un.then((f) => f()); void unLink.then((f) => f()); };
  }, [focus, load]);

  // Esc: clear the line, else close
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.activeElement === field.current && text) { setText(""); return; }
      void windows.hidePanel();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [text]);

  const show = (ok: boolean, t: string, undo?: () => Promise<void>) => {
    setToast({ ok, text: t, undo });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), undo ? 6000 : 2400);
  };
  const add = async () => {
    if (!draft) return;
    const r = await addDraft(draft);
    if (r.ok) {
      setText("");
      if (draft.start) { const d = startOfDay(draft.start); setSelected(d); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); }
      show(true, r.note, r.undo);
    } else show(false, r.note);
  };
  const undo = async () => { const u = toast?.undo; setToast(null); if (u) { await u(); show(true, "Undone"); } };

  return (
    <div className="pn">
      <div className="pn-add">
        <div className={cx("pn-bar", text && "typing")}>
          <PenLine size={15} className="pn-pen" />
          <input ref={field} className="pn-field" value={text} placeholder="Lunch with Sam Fri 1pm at Noma" spellCheck={false}
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void add(); } }} />
          {text && <button className="pn-clear" title="Clear" onClick={() => { setText(""); focus(); }}><XCircle size={15} /></button>}
        </div>
        {draft && <DraftPreview draft={draft} />}
        {toast && (
          <div className={cx("pn-toast", toast.ok ? "ok" : "warn")}>
            {toast.ok ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}<span>{toast.text}</span>
            {toast.undo && <button onClick={() => void undo()}>Undo</button>}
          </div>
        )}
      </div>
      <MonthGrid month={month} setMonth={setMonth} selected={selected} setSelected={setSelected} events={events} />
      <div className="pn-rule" />
      <AgendaList selected={selected} />
      <div className="pn-rule" />
      <Footer selected={selected} />
    </div>
  );
}

// ---------------- what Plume understood ----------------

function DraftPreview({ draft }: { draft: Draft }) {
  useEvents((s) => s.sources);
  useWorkspace((s) => s.ws.folders);
  const target = targetFor(draft);
  const color = target.kind === "calendar" ? target.source.color : "#ff9500";
  const name = target.kind === "calendar" ? target.source.name : target.name;
  let host: string | null = null;
  if (draft.url) { try { host = new URL(draft.url).host; } catch { host = draft.url; } }
  return (
    <div className="pn-draft">
      <span className="pn-stripe" style={{ background: color }} />
      <div className="pn-draft-body">
        <div className="pn-draft-title">
          <span className={cx(!draft.title && "muted")}>{draft.title || "Untitled"}</span>
          {draft.isReminder && <span className="pn-badge">Reminder</span>}
        </div>
        <Detail icon={<Clock size={13} />} text={whenText(draft)} />
        {draft.location && <Detail icon={<MapPin size={13} />} text={draft.location} />}
        {draft.repeats && <Detail icon={<Repeat size={13} />} text={repeatText(draft.repeats)} />}
        {draft.alertMinutes !== undefined && <Detail icon={<Bell size={13} />} text={`Alert ${minutesText(draft.alertMinutes)} before`} />}
        {host && <Detail icon={<Link2 size={13} />} text={host} />}
        <div className="pn-draft-foot">
          <span className="pn-dot" style={{ background: color }} /><span className="muted">{name || (draft.isReminder ? "Reminders" : "Calendar")}</span>
          <span className="grow" /><span className="faint">↵ to add</span>
        </div>
      </div>
    </div>
  );
}
const Detail = ({ icon, text }: { icon: JSX.Element; text: string }) => <div className="pn-detail">{icon}<span>{text}</span></div>;

// ---------------- month ----------------

function MonthGrid({ month, setMonth, selected, setSelected, events }: { month: Date; setMonth: (d: Date) => void; selected: Date; setSelected: (d: Date) => void; events: CalEvent[] }) {
  const between = useEvents((s) => s.between);
  usePrefs((s) => s.hiddenCalendars);
  const first = firstWeekday();
  const days = useMemo(() => monthDays(month, first), [month, first]);
  const dots = useMemo(() => monthDots(between(addDays(month, -7), addDays(month, 45))), [events, month, between]); // eslint-disable-line
  const letters = useMemo(() => {
    const f = new Intl.DateTimeFormat(undefined, { weekday: "narrow" });
    return Array.from({ length: 7 }, (_, i) => f.format(new Date(2026, 1, (first - 1 + i) % 7 + 1))); // Feb 1 2026 is a Sunday
  }, [first]);
  const today = new Date();
  const thisMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const onToday = isSameDay(selected, today) && month.getTime() === thisMonth.getTime();
  const step = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  return (
    <div className="pn-month">
      <div className="pn-month-head">
        <b>{month.toLocaleDateString(undefined, { month: "long" })}</b>
        <span className="muted">{month.getFullYear()}</span>
        <span className="grow" />
        <button className="pn-pill" disabled={onToday} onClick={() => { setMonth(thisMonth); setSelected(startOfDay(today)); }}>Today</button>
        <button className="pn-icon" title="Previous month" onClick={() => step(-1)}><ChevronLeft size={13} /></button>
        <button className="pn-icon" title="Next month" onClick={() => step(1)}><ChevronRight size={13} /></button>
      </div>
      <div className="pn-week">{letters.map((l, i) => <span key={i}>{l}</span>)}</div>
      <div className="pn-days">
        {days.map((d) => {
          const inMonth = d.getMonth() === month.getMonth();
          const sel = isSameDay(d, selected), tod = isToday(d);
          return (
            <div key={d.getTime()} className="pn-day" onClick={() => setSelected(startOfDay(d))}>
              <span className={cx("pn-num", sel && "sel", tod && "today", !inMonth && "out")}>{d.getDate()}</span>
              <span className="pn-dots" style={{ opacity: inMonth ? 1 : 0.4 }}>{(dots.get(dayKey(d)) ?? []).map((c, i) => <i key={i} style={{ background: c }} />)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------- days ahead ----------------

function AgendaList({ selected }: { selected: Date }) {
  const now = useNow();
  const daysAhead = usePrefs((s) => s.daysAhead);
  const showReminders = usePrefs((s) => s.showReminders);
  usePrefs((s) => s.hiddenCalendars); usePrefs((s) => s.showDeclined);
  const events = useEvents((s) => s.events);
  const between = useEvents((s) => s.between);
  const ws = useWorkspace((s) => s.ws);
  const showing = useWorkspace((s) => s.showing);
  const fading = useWorkspace((s) => s.fading);
  const agenda = useMemo(() => agendaDays(between(selected, addDays(selected, daysAhead)), selected, daysAhead), [events, selected, daysAhead, between]); // eslint-disable-line
  const tasks = useMemo(() => (showReminders ? panelTasks(ws.tasks, selected, showing) : []), [ws.tasks, selected, showReminders, showing, fading]);
  return (
    <div className="pn-list">
      {tasks.length > 0 && (
        <section>
          <Header title="Reminders" detail={String(tasks.length)} />
          {tasks.map((t) => <ReminderRow key={t.id} task={t} />)}
        </section>
      )}
      {agenda.map(({ day, items }) => (
        <section key={day.getTime()}>
          <Header title={dayTitle(day)} detail={dayDetail(day)} />
          {items.length === 0 && <div className="pn-empty"><Sun size={14} color="#f5b400" /><span className="muted">Nothing planned</span></div>}
          {items.map((e) => <EventRow key={e.id + e.start} item={e} day={day} now={now} />)}
        </section>
      ))}
      {agenda.length <= 1 && (agenda[0]?.items.length ?? 0) === 0 && <div className="pn-clear-days faint">Your next {daysAhead} days are clear.</div>}
    </div>
  );
}

const Header = ({ title, detail }: { title: string; detail: string }) => <div className="pn-head"><b>{title}</b><span className="muted">{detail}</span></div>;

function EventRow({ item, day, now }: { item: CalEvent; day: Date; now: Date }) {
  const start = new Date(item.start), end = new Date(item.end);
  const happening = !item.allDay && start <= now && end > now;
  const past = end <= now;
  const link = meetingLinkOf(item);
  const sources = useEvents((s) => s.sources);
  const calendar = sources.find((s) => s.id === item.calendarId)?.name ?? "";
  const showIn = () => { void windows.showMain(`calendar:day:${localDate(start)}`); void windows.hidePanel(); };
  const [menu, openMenu] = useMenu(() => {
    const entries: MenuEntry[] = [];
    if (link) entries.push({ label: "Join Call", onSelect: () => void shell.open(link) });
    entries.push({ label: "Show in Plume", onSelect: showIn });
    entries.push({ label: "Copy", onSelect: () => void shell.copyText(`${item.title}\n${dayTitle(day)}, ${spanText({ allDay: item.allDay, start, end }, day)}` + (item.location ? `\n${item.location}` : "")) });
    if (item.calendarId === LOCAL || sources.find((s) => s.id === item.calendarId)?.kind === "local") {
      entries.push({ separator: true }, { label: "Delete", danger: true, onSelect: () => void useEvents.getState().remove(item.id) });
    }
    return entries;
  });
  const soonText = !happening ? soon(start, now) : null;
  return (
    <div className={cx("pn-row", happening && "now", past && "past")} style={happening ? { background: `color-mix(in srgb, ${item.color} 12%, transparent)` } : undefined}
      title={`${item.title} · ${calendar}`} onDoubleClick={showIn} onContextMenu={openMenu}>
      <span className="pn-stripe tall" style={{ background: item.color }} />
      <div className="pn-row-main">
        <div className="pn-row-title">{item.title}</div>
        <div className="pn-row-sub">{spanText({ allDay: item.allDay, start, end }, day)}{item.location && !link ? <> · {item.location}</> : null}</div>
      </div>
      {happening ? <span className="pn-now" style={{ background: item.color }}>Now</span> : soonText ? <span className="pn-soon" style={{ color: item.color }}>{soonText}</span> : null}
      {link && !past && (
        <button className="pn-join" style={{ background: item.color }} title={serviceName(link)} onClick={(e) => { e.stopPropagation(); void shell.open(link); }}>
          <Video size={12} /> Join
        </button>
      )}
      {menu}
    </div>
  );
}

function ReminderRow({ task }: { task: TaskItem }) {
  const [done, setDone] = useState(false);
  const folders = useWorkspace((s) => s.ws.folders);
  const list = folders.find((f) => f.id === task.folder)?.name ?? "Tasks";
  const due = tryParseDate(task.due);
  const color = ["", "#007aff", "#ff9500", "#ff3b30", "#ff3b30"][task.priority] || "#ff9500";
  return (
    <div className="pn-row task">
      <button className="pn-check" title="Mark as done" style={{ color }} onClick={() => { setDone(true); setTimeout(() => useWorkspace.getState().complete(task.id), 350); }}>
        {done ? <CheckCircle2 size={16} /> : <><Circle size={16} className="off" /><Check size={11} className="hov" /></>}
      </button>
      <div className="pn-row-main">
        <div className={cx("pn-row-title normal", done && "struck")}>{task.title}</div>
        {due && <div className={cx("pn-row-sub", taskOverdue(task) && "late")}>{dueText(due, task.hasTime)}</div>}
      </div>
      <span className="pn-list-name faint">{list}</span>
    </div>
  );
}

// ---------------- the bottom ----------------

function Footer({ selected }: { selected: Date }) {
  const [pinned, setPinned] = useState(() => usePrefs.getState().extra[PIN_KEY] === true);
  const [licence, setLicence] = useState("");
  const [menuAt, setMenuAt] = useState<Anchor | null>(null);
  useEffect(() => {
    void windows.pinPanel(pinned).catch(() => {});
    void license.get().then((s) => setLicence(s.menuTitle)).catch(() => {});
    const un = license.onChanged((s) => setLicence(s.menuTitle));
    return () => { void un.then((f) => f()); };
  }, []); // eslint-disable-line
  const pin = () => { const v = !pinned; setPinned(v); usePrefs.getState().setExtra(PIN_KEY, v); void windows.pinPanel(v); };
  const go = (route?: string) => { void windows.showMain(route); void windows.hidePanel(); };
  return (
    <div className="pn-foot">
      <button className="pn-fbtn" title="The full calendar: day, week, month and year" onClick={() => go(`calendar::${localDate(selected)}`)}><CalendarDays size={14} /> Open Plume</button>
      <button className="pn-fbtn" title="Ask Plume about your days" onClick={() => go("ask")}><Sparkles size={14} /> Ask</button>
      <button className={cx("pn-fbtn", pinned && "on")} title={pinned ? "Unpin: close when you click elsewhere" : "Pin: keep Plume open while you work"} onClick={pin}>
        <Pin size={14} style={{ transform: pinned ? "none" : "rotate(45deg)" }} />
      </button>
      <span className="grow" />
      <span className="pn-licence faint">{licence.startsWith("Free") ? licence : ""}</span>
      <button className="pn-fbtn" title="Settings" onClick={(e: RMouseEvent) => { const r = e.currentTarget.getBoundingClientRect(); setMenuAt({ x: r.right, y: r.top - 4, w: 0, h: r.height }); }}><Settings size={14} /></button>
      {menuAt && <Menu anchor={menuAt} align="end" onClose={() => setMenuAt(null)} entries={[
        { label: "Settings…", onSelect: () => go("settings") },
        { label: "Report a Bug…", onSelect: () => go("settings:feedback") },
        { separator: true },
        { label: "Quit Plume", onSelect: () => void windows.quit() },
      ]} />}
    </div>
  );
}
