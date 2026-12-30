// The calendar itself: the toolbar and the day, week, month, year, tasks or agenda (CalendarWindow.swift CalendarBody,
// CalendarSidebar.swift Toolbar, MoreMenu, SearchBox).
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Ellipsis, Plus, Search, Sparkles, XCircle } from "lucide-react";
import { addDays, startOfDay } from "@/core/dates";
import { useEvents } from "@/store/events";
import { useNav, type ViewMode } from "@/store/nav";
import { usePrefs } from "@/store/prefs";
import { shell } from "@/platform";
import { cx, toast, useMenu, type MenuEntry } from "@/ui";
import { availabilityText, stepAnchor, visibleDays, windowTitle } from "./logic";
import { Round } from "./pieces";
import { TimeGrid } from "./TimeGrid";
import { AgendaView, MonthView, SearchResults, YearView } from "./Views";
import { TodoView, planDay } from "@/features/tasks";
import { CalendarSets, Templates } from "./extras";
import { useWeather } from "./weather";

const MODES: ViewMode[] = ["day", "week", "month", "year", "tasks", "agenda"];
const title = (m: ViewMode) => m[0]!.toUpperCase() + m.slice(1);

const typing = (t: EventTarget | null) => { const el = t as HTMLElement | null; return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable); };

export function CalendarPage() {
  const nav = useNav();
  const hideWeekends = usePrefs((s) => s.hideWeekends);
  const weekNumbers = usePrefs((s) => s.weekNumbers);
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const showSearch = search.trim().length > 0;
  const days = useMemo(() => visibleDays(nav.anchor, nav.mode, hideWeekends), [nav.anchor.getTime(), nav.mode, hideWeekends]);
  const [t1, t2] = windowTitle(nav.anchor, nav.mode, weekNumbers);

  useEffect(() => { void useWeather.getState().refresh(); }, []);
  useEffect(() => { if (showSearch) { const n = new Date(); void useEvents.getState().ensureRange(addDays(n, -365), addDays(n, 365)); } }, [showSearch]);

  // keyboard: Ctrl+N new event, Ctrl+Shift+1…6 views, Ctrl+T today, Ctrl+←/→, Ctrl+F search, Ctrl+Z undo, Alt+1… calendar sets
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const n = useNav.getState();
      if (n.settings || n.showAdd || n.inspected || n.palette) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const digit = /^Digit([1-9])$/.exec(e.code)?.[1];
      let done = true;
      if (ctrl && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "n") n.patch({ showAdd: true, addSeed: null });
      else if (ctrl && e.shiftKey && digit && Number(digit) <= 6) n.setMode(MODES[Number(digit) - 1]!);
      else if (ctrl && !e.shiftKey && e.key.toLowerCase() === "t") n.patch({ anchor: startOfDay(new Date()) });
      else if (ctrl && e.key === "ArrowLeft" && !typing(e.target)) n.patch({ anchor: stepAnchor(n.anchor, n.mode, -1) });
      else if (ctrl && e.key === "ArrowRight" && !typing(e.target)) n.patch({ anchor: stepAnchor(n.anchor, n.mode, 1) });
      else if (ctrl && !e.shiftKey && e.key.toLowerCase() === "f") { searchRef.current?.focus(); searchRef.current?.select(); }
      else if (ctrl && !e.shiftKey && e.key.toLowerCase() === "z" && !typing(e.target)) void useEvents.getState().undo().then((name) => toast(name ? `Undone: ${name}` : "Nothing to undo"));
      else if (e.altKey && !ctrl && digit) { const i = Number(digit); if (i === 1) CalendarSets.use(null); else { const s = CalendarSets.names()[i - 2]; if (s) CalendarSets.use(s); else done = false; } }
      else done = false;
      if (done) { e.preventDefault(); e.stopImmediatePropagation(); }
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, []);

  const [more, openMore] = useMenu((): MenuEntry[] => {
    const templates = Templates.all();
    return [
      ...(templates.length ? [{ header: "New from Template" }, ...templates.map((t) => ({ label: t.title, onSelect: () => void Templates.use(t).then((m) => toast(m)) })), { separator: true }] : []),
      { label: "Copy My Free Times", onSelect: async () => {
        const s = useEvents.getState(); const now = new Date();
        await s.ensureRange(startOfDay(now), addDays(now, 22));
        await shell.copyText(availabilityText((d) => s.freeSlots(d, 30), now));
        toast("Your free times for the next 5 working days are copied. Paste them in any message.", { ms: 5000 });
      } },
      { label: "Plan My Day", onSelect: () => void planDay().then((d) => toast(d.length ? d.join(" · ") : "Nothing due today needs a slot.", { ms: 5000 })) },
      { separator: true },
      { label: "Accounts…", onSelect: () => nav.openSettings("accounts") },
      { label: "Settings…", onSelect: () => nav.openSettings("calendars") },
    ];
  });

  return (
    <div className="cal-page">
      <div className="cal-toolbar">
        <Round title="New event (Ctrl+N)" onClick={() => nav.patch({ showAdd: true, addSeed: null })}><Plus size={16} strokeWidth={2.4} /></Round>
        <span className="grow" />
        <div className="cal-modes">
          {MODES.map((m, i) => (
            <button key={m} type="button" className={cx(nav.mode === m && !showSearch && "on")} title={`${title(m)} (Ctrl+Shift+${i + 1})`} onClick={() => { nav.setMode(m); setSearch(""); }}>{title(m)}</button>
          ))}
        </div>
        <span className="grow" />
        <Round title="More" onClick={openMore}><Ellipsis size={16} strokeWidth={2.4} /></Round>
        <Round title="Ask Plume (Ctrl+K)" onClick={() => nav.patch({ showAsk: true })}><Sparkles size={16} strokeWidth={2.2} /></Round>
        <div className="cal-searchbox">
          <Search size={14} className="muted" />
          <input ref={searchRef} placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { setSearch(""); (e.target as HTMLInputElement).blur(); } }} />
          {search && <button type="button" title="Clear" onClick={() => setSearch("")}><XCircle size={14} /></button>}
        </div>
      </div>
      <div className="cal-titlebar">
        <h1><b>{t1}</b>{t2 && <span> {t2}</span>}</h1>
        <span className="grow" />
        {nav.mode !== "tasks" && <>
          <Round size={30} title="Previous (Ctrl+←)" onClick={() => nav.patch({ anchor: stepAnchor(nav.anchor, nav.mode, -1) })}><ChevronLeft size={16} /></Round>
          <button type="button" className="cal-pill" title="Today (Ctrl+T)" onClick={() => nav.patch({ anchor: startOfDay(new Date()) })}>Today</button>
          <Round size={30} title="Next (Ctrl+→)" onClick={() => nav.patch({ anchor: stepAnchor(nav.anchor, nav.mode, 1) })}><ChevronRight size={16} /></Round>
        </>}
      </div>
      <div className="cal-body">
        {showSearch ? <SearchResults text={search} onPick={() => setSearch("")} />
          : nav.mode === "day" || nav.mode === "week" ? <TimeGrid days={days} />
          : nav.mode === "month" ? <MonthView />
          : nav.mode === "year" ? <YearView />
          : nav.mode === "tasks" ? <TodoView />
          : <AgendaView />}
      </div>
      {more}
    </div>
  );
}
