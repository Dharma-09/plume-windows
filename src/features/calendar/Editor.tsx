// New Event, typed in plain words with a live preview and a warning when it clashes; and the event's details, edited in
// place (Editor.swift AddSheet + EventEditor).
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Bell, Calendar as CalIcon, Car, CheckSquare, Clock, Globe, MapPin, Repeat, Trash2, Video, XOctagon } from "lucide-react";
import type { CalEvent } from "@/core/types";
import { parseQuickAdd, type Draft } from "@/core/quickAdd";
import { addDays, startOfDay } from "@/core/dates";
import { formatTime, minutesText, repeatText, whenText } from "@/core/format";
import { useEvents } from "@/store/events";
import { useNav } from "@/store/nav";
import { usePrefs, extra } from "@/store/prefs";
import { shell } from "@/platform";
import { Button, Sheet, toast } from "@/ui";
import { REPEAT_RULES, dayKey, zoneTime } from "./logic";
import { Dot, eventText, joinLabel, openLink } from "./pieces";
import { Templates } from "./extras";
import { estimateTravel } from "./travel";
import { WeatherIconFor, useWeather } from "./weather";

const ALERTS: [number, string][] = [[-1, "None"], [0, "At start"], [5, "5 min before"], [10, "10 min before"], [15, "15 min before"], [30, "30 min before"], [60, "1 hour before"], [1440, "1 day before"]];

export function NewEventSheet() {
  const nav = useNav();
  if (!nav.showAdd) return null;
  return <AddSheet seed={nav.addSeed?.text ?? ""} close={() => nav.patch({ showAdd: false, addSeed: null })} />;
}

function AddSheet({ seed, close }: { seed: string; close: () => void }) {
  const [text, setText] = useState(seed);
  const [error, setError] = useState<string | null>(null);
  const minutes = usePrefs((s) => s.defaultMinutes);
  usePrefs((s) => s.extra);
  useEvents((s) => s.version);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { setTimeout(() => { input.current?.focus(); input.current?.select(); }, 30); }, []);
  const draft = useMemo<Draft | null>(() => (text.trim() ? parseQuickAdd(text.trim(), new Date(), minutes) : null), [text, minutes]);
  const store = useEvents.getState();
  const target = draft && !draft.isReminder ? store.calendarFor(draft.calendarHint) : null;
  useEffect(() => { if (draft?.start) void store.ensureRange(addDays(draft.start, -1), addDays(draft.start, 2)); }, [draft?.start?.getTime()]);
  const clash = draft?.start && draft.end && !draft.allDay && !draft.isReminder ? store.conflicts(draft.start, draft.end) : [];
  const free = clash.length && draft?.start && draft.end ? store.freeSlots(draft.start, Math.round((draft.end.getTime() - draft.start.getTime()) / 60_000))[0] : undefined;
  const templates = Templates.all();

  const add = async (d: Draft | null = draft) => {
    if (!d) return;
    const r = await store.addDraft(d);
    if (!r.ok) { setError(r.error); return; }
    if (d.start) useNav.getState().patch({ day: startOfDay(d.start) });
    toast(r.note, { action: { label: "Undo", run: () => void useEvents.getState().undoLastAdd() } });
    close();
  };

  return (
    <Sheet title="New Event" width={560} onClose={close} footer={<>
      <span className="small muted grow" style={{ marginRight: "auto" }}>Words like tomorrow, 3pm, for 45 min, every week, alert 10m, /calendar and “remind me to” all work.</span>
      <Button variant="primary" disabled={!draft} onClick={() => void add()}>Add</Button>
    </>}>
      <input ref={input} className="cal-add-input" placeholder="Lunch with Sam at Noma Fri 1pm for 90 min /work" value={text}
        onChange={(e) => { setText(e.target.value); setError(null); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void add(); } }} />
      {draft && (
        <div className="cal-preview">
          <div className="cal-preview-title">{draft.isReminder ? <CheckSquare size={15} /> : <CalIcon size={15} />} {draft.title || "Untitled"}</div>
          <div><Clock size={13} /> {whenText(draft)}</div>
          {draft.location && <div><MapPin size={13} /> {draft.location}</div>}
          {draft.repeats && <div><Repeat size={13} /> {repeatText(draft.repeats)}</div>}
          {draft.alertMinutes !== undefined && <div><Bell size={13} /> Alert {minutesText(draft.alertMinutes)} before</div>}
          {target && <div style={{ color: target.color }}><Dot color={target.color} /> {target.name}</div>}
          {draft.isReminder && <div className="muted"><CheckSquare size={13} /> Tasks</div>}
          {clash.length > 0 && <>
            <div style={{ color: "var(--warn)" }}><AlertTriangle size={13} /> Overlaps {clash.slice(0, 3).map((c) => c.title).join(", ")}</div>
            {free && draft.start && draft.end && <button type="button" className="cal-link" onClick={() => void add({ ...draft, start: free[0], end: new Date(free[0].getTime() + (draft.end!.getTime() - draft.start!.getTime())) })}>
              Move to {formatTime(free[0])} instead, when you're free
            </button>}
          </>}
        </div>
      )}
      {templates.length > 0 && !text && (
        <div style={{ marginTop: 14 }}>
          <div className="small muted" style={{ fontWeight: 600, marginBottom: 6 }}>Templates</div>
          <div className="cal-flow">
            {templates.map((t) => <button key={t.id} type="button" className="cal-pill" title="Right-click to delete"
              onClick={() => void Templates.use(t).then((m) => { toast(m); close(); })}
              onContextMenu={(e) => { e.preventDefault(); Templates.delete(t); toast(`Deleted template “${t.title}”`); }}>{t.title}</button>)}
          </div>
        </div>
      )}
      {error && <div style={{ color: "var(--danger)", marginTop: 10 }}><XOctagon size={13} /> {error}</div>}
    </Sheet>
  );
}

// ---------------------------------------------------------------- event details

const toLocalInput = (d: Date, allDay: boolean) => {
  const p = (n: number) => String(n).padStart(2, "0");
  const day = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  return allDay ? day : `${day}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const fromLocalInput = (s: string) => { const [d, t] = s.split("T"); const [y, m, dd] = d!.split("-").map(Number); const [h, mi] = (t ?? "0:0").split(":").map(Number); return new Date(y!, m! - 1, dd!, h ?? 0, mi ?? 0); };

export function EventInspector() {
  const item = useNav((s) => s.inspected);
  if (!item) return null;
  return <EventEditor key={item.id + item.start} item={item} close={() => useNav.getState().patch({ inspected: null })} />;
}

function EventEditor({ item, close }: { item: CalEvent; close: () => void }) {
  const store = useEvents();
  const editable = store.writable(item.calendarId);
  const stored = store.localEvent(item.id);
  const [title, setTitle] = useState(item.title);
  const [location, setLocation] = useState(item.location ?? "");
  const [notes, setNotes] = useState(item.notes ?? "");
  const [allDay, setAllDay] = useState(item.allDay);
  const [start, setStart] = useState(new Date(item.start));
  const [end, setEnd] = useState(item.allDay ? addDays(new Date(item.end), -1) : new Date(item.end)); // all-day: the last day, shown inclusive
  const [calendarId, setCalendarId] = useState(item.calendarId);
  const [repeat, setRepeat] = useState(stored?.repeat ?? "");
  const [alert, setAlert] = useState<number>((stored?.alerts ?? item.alerts ?? [])[0] ?? -1);
  const [error, setError] = useState<string | null>(null);
  const [trip, setTrip] = useState<string | null>(null);
  const weather = useWeather((s) => s.days[dayKey(start)]);
  const zones = usePrefs((s) => s.extra["calendar.extraTimeZones"] as string[] | undefined) ?? [];
  const cal = store.source(item.calendarId);
  const writableCals = store.sources.filter((s) => store.writable(s.id));
  const realEnd = allDay ? addDays(startOfDay(end), 1) : end;
  const clash = !allDay ? store.conflicts(start, realEnd, item.id) : [];

  // how long the drive to its place takes, when a home address is set (EventEditor's .onAppear)
  useEffect(() => {
    let live = true;
    if (!item.allDay && item.location && !item.callLink) void estimateTravel(item.location, new Date(item.start)).then((t) => { if (live) setTrip(t); });
    return () => { live = false; };
  }, []);

  /** Turning all-day off gives the event real hours (the work day's start, for the usual length) instead of a zero-length midnight. */
  const toggleAllDay = (on: boolean) => {
    setAllDay(on);
    if (on) return;
    if (start.getHours() === 0 && start.getMinutes() === 0) {
      const s = new Date(start); s.setHours(usePrefs.getState().workStart, 0, 0, 0);
      setStart(s); setEnd(new Date(s.getTime() + usePrefs.getState().defaultMinutes * 60_000));
    } else if (end <= start) setEnd(new Date(start.getTime() + usePrefs.getState().defaultMinutes * 60_000));
  };

  const save = async () => {
    if (realEnd < start) { setError("It ends before it starts."); return; }
    await store.update(item.id, { title, location, notes, allDay, start, end: realEnd, calendarId, repeat: repeat || "", alerts: alert >= 0 ? [alert] : [] });
    close();
  };
  void extra;

  return (
    <Sheet width={600} onClose={close} footer={<>
      <Button variant="danger" icon={<Trash2 size={14} />} disabled={!editable} onClick={() => { void store.remove(item.id); close(); }}>Delete</Button>
      <Button onClick={() => { void store.duplicate(item.id); close(); }}>Duplicate</Button>
      <Button onClick={() => { Templates.save(item); toast(`Saved “${item.title}” as a template`); close(); }}>Save as Template</Button>
      <Button onClick={() => { useNav.getState().patch({ anchor: startOfDay(new Date(item.start)), section: { kind: "calendar" }, settings: false }); useNav.getState().setMode("day"); close(); }}>Open in Calendar</Button>
      <Button onClick={() => void shell.copyText(eventText(item, true))}>Copy</Button>
      <span style={{ flex: 1 }} />
      <Button variant="primary" disabled={!editable} onClick={() => void save()}>Save</Button>
    </>}>
      <div className="cal-ed-head">
        <span style={{ width: 6, height: 28, borderRadius: 3, background: item.color, flex: "none" }} />
        <input className="cal-ed-title" value={title} disabled={!editable} onChange={(e) => setTitle(e.target.value)} placeholder="Title" />
      </div>
      {item.callLink && <button type="button" className="cal-join lg" style={{ ["--c" as string]: item.color }} onClick={() => { openLink(item.callLink!); close(); }}><Video size={15} /> {joinLabel(item.callLink)}</button>}
      <fieldset className="cal-form" disabled={!editable}>
        <label><span>All day</span><input type="checkbox" checked={allDay} onChange={(e) => toggleAllDay(e.target.checked)} /></label>
        <label><span>Starts</span><input className="input" type={allDay ? "date" : "datetime-local"} value={toLocalInput(start, allDay)} onChange={(e) => { if (!e.target.value) return; const s = fromLocalInput(e.target.value); const len = end.getTime() - start.getTime(); setStart(s); setEnd(new Date(s.getTime() + len)); }} /></label>
        <label><span>Ends</span><input className="input" type={allDay ? "date" : "datetime-local"} value={toLocalInput(end, allDay)} onChange={(e) => { if (e.target.value) setEnd(fromLocalInput(e.target.value)); }} /></label>
        <label><span>Calendar</span>
          <select className="select" value={calendarId} onChange={(e) => setCalendarId(e.target.value)}>
            {(editable ? writableCals : [cal ?? { id: item.calendarId, name: item.calendarId }]).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        {editable && <label><span>Repeat</span>
          <select className="select" value={repeat} onChange={(e) => setRepeat(e.target.value)}>
            <option value="">Never</option>
            {REPEAT_RULES.map((r) => <option key={r} value={r}>{repeatText(r)}</option>)}
          </select>
        </label>}
        {editable && <label><span>Alert</span>
          <select className="select" value={alert} onChange={(e) => setAlert(Number(e.target.value))}>
            {ALERTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>}
        <label><span>Location</span><input className="input" value={location} onChange={(e) => setLocation(e.target.value)} /></label>
        <label className="top"><span>Notes</span><textarea className="input" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      </fieldset>
      <div className="cal-ed-facts">
        {clash.length > 0 && <div style={{ color: "var(--warn)" }}><AlertTriangle size={13} /> Overlaps {clash.slice(0, 3).map((c) => c.title).join(", ")}</div>}
        {!allDay && zones.length > 0 && <div className="muted"><Globe size={13} /> {zones.map((z) => zoneTime(start, z)).join(" · ")}</div>}
        {trip && <div style={{ color: "var(--accent)" }}><Car size={13} /> {trip}</div>}
        {weather && <div className="muted"><WeatherIconFor code={weather.code} size={13} /> {Math.round(weather.high)}° / {Math.round(weather.low)}° that day</div>}
        {!!item.attendees?.length && <div className="small muted">{item.attendees.length} invited: {item.attendees.slice(0, 6).map((a) => a.name || a.email).filter(Boolean).join(", ")}</div>}
        {stored?.repeat && <div className="small muted">Changes apply to this and later events. Drag an event to move only that day.</div>}
        {error && <div style={{ color: "var(--danger)" }}>{error}</div>}
        {!editable && <div className="small muted">This calendar is read-only.</div>}
      </div>
    </Sheet>
  );
}
