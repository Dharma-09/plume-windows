// Small shared pieces of the calendar: the right-click menu on any event, a ticking clock, the one-line question window,
// and the event chip/line used by several views (CalendarGrid.swift EventMenu, CalendarSidebar.swift ask()).
import { useCallback, useEffect, useRef, useState, type MouseEvent as RMouseEvent, type ReactNode } from "react";
import { Video, CalendarPlus, Info, Copy, ArrowRight, Bookmark, Trash2, NotebookPen } from "lucide-react";
import type { CalEvent } from "@/core/types";
import { addDays, startOfDay } from "@/core/dates";
import { dayTitle, spanText } from "@/core/format";
import { useEvents } from "@/store/events";
import { useNav } from "@/store/nav";
import { shell } from "@/platform";
import { Button, Menu, Sheet, toast, type Anchor, type MenuEntry } from "@/ui";
import { Templates, existingMeetingNote, openMeetingNotes } from "./extras";
import { serviceName } from "./logic";

/** Re-renders every `ms` (the Mac's Store.now ticks each minute, for "in 12 min" and the now line). */
export function useNow(ms = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

export const joinLabel = (url: string) => `Join ${serviceName(url)}`;
export const openLink = (url: string) => { void shell.open(url); };

/** Text copied by Copy: title, day and time, place, call link. */
export function eventText(e: CalEvent, full = false): string {
  const s = new Date(e.start);
  let t = `${e.title}\n${dayTitle(startOfDay(s))}, ${spanText({ allDay: e.allDay, start: s, end: new Date(e.end) }, s)}`;
  if (full && e.location) t += `\n${e.location}`;
  if (full && e.callLink) t += `\n${e.callLink}`;
  return t;
}

export function eventMenuEntries(e: CalEvent): MenuEntry[] {
  const store = useEvents.getState();
  const nav = useNav.getState();
  const editable = store.writable(e.calendarId);
  const entries: MenuEntry[] = [];
  if (e.callLink) entries.push({ label: joinLabel(e.callLink), icon: <Video size={14} />, onSelect: () => openLink(e.callLink!) });
  if (!e.allDay) entries.push({ label: existingMeetingNote(e) ? "Open Meeting Notes" : "Take Meeting Notes", icon: <NotebookPen size={14} />, onSelect: () => openMeetingNotes(e) });
  entries.push(
    { label: "Get Info", icon: <Info size={14} />, onSelect: () => nav.patch({ inspected: e }) },
    { label: "Duplicate", icon: <CalendarPlus size={14} />, onSelect: () => void store.duplicate(e.id) },
    { label: "Move to Tomorrow", icon: <ArrowRight size={14} />, disabled: !editable, onSelect: () => void store.reschedule(e.id, addDays(new Date(e.start), 1), addDays(new Date(e.end), 1)) },
    { label: "Save as Template", icon: <Bookmark size={14} />, onSelect: () => { Templates.save(e); toast(`Saved “${e.title}” as a template`); } },
    { label: "Copy", icon: <Copy size={14} />, onSelect: () => void shell.copyText(eventText(e)) },
    { separator: true },
    { label: "Delete", icon: <Trash2 size={14} />, danger: true, disabled: !editable, onSelect: () => void store.remove(e.id) },
  );
  return entries;
}

/** `const [menu, open] = useEventMenu()`; render `{menu}`; `onContextMenu={(ev) => open(ev, event)}`. */
export function useEventMenu() {
  const [state, setState] = useState<{ anchor: Anchor; event: CalEvent } | null>(null);
  const open = useCallback((ev: RMouseEvent, event: CalEvent) => { ev.preventDefault(); ev.stopPropagation(); setState({ anchor: { x: ev.clientX, y: ev.clientY }, event }); }, []);
  const node = state ? <Menu anchor={state.anchor} entries={eventMenuEntries(state.event)} onClose={() => setState(null)} /> : null;
  return [node, open] as const;
}

/** A one-line question in a small window (CalendarSidebar.swift ask()). `const [node, ask] = useAsk()`; `const name = await ask(...)`. */
export function useAsk() {
  const [q, setQ] = useState<{ title: string; message: string; placeholder?: string; value: string; done: (v: string | null) => void } | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (q) setTimeout(() => ref.current?.focus(), 30); }, [q?.title]);
  const finish = (v: string | null) => { q?.done(v); setQ(null); };
  const node = q ? (
    <Sheet title={q.title} width={380} onClose={() => finish(null)} footer={<><Button onClick={() => finish(null)}>Cancel</Button><Button variant="primary" onClick={() => finish(q.value.trim() || null)}>Save</Button></>}>
      <p className="muted" style={{ margin: "0 0 10px" }}>{q.message}</p>
      <input ref={ref} className="input" style={{ width: "100%" }} placeholder={q.placeholder} value={q.value}
        onChange={(e) => setQ({ ...q, value: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") finish(q.value.trim() || null); }} />
    </Sheet>
  ) : null;
  const ask = (title: string, message: string, placeholder = "", value = "") => new Promise<string | null>((done) => setQ({ title, message, placeholder, value, done }));
  return [node, ask] as const;
}

/** An all-day chip in a calendar's colour. */
export function Chip({ e, onClick, onContextMenu }: { e: CalEvent; onClick?: () => void; onContextMenu?: (ev: RMouseEvent) => void }) {
  return <div className="cal-chip" style={{ ["--c" as string]: e.color }} onClick={onClick} onContextMenu={onContextMenu} title={e.title}>{e.title}</div>;
}

/** A coloured dot or square. */
export const Dot = ({ color, size = 8, square = false }: { color: string; size?: number; square?: boolean }) =>
  <span style={{ width: size, height: size, borderRadius: square ? 3 : "50%", background: color, display: "inline-block", flex: "none" }} />;

/** A round button like the Mac's RoundButton style. */
export const Round = ({ title, onClick, children, size = 34 }: { title: string; onClick: (e: RMouseEvent) => void; children: ReactNode; size?: number }) =>
  <button type="button" className="cal-round" title={title} aria-label={title} style={{ width: size, height: size }} onClick={onClick}>{children}</button>;
