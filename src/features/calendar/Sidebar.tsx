// The calendars and their accounts, shown in the sidebar when Calendar is picked: the next thing on (with Join), calendar
// sets, each account's calendars to tick, Add Account…, and the mini month (CalendarSidebar.swift).
import { useMemo } from "react";
import { Check, ChevronLeft, ChevronRight, Layers, Moon, PlusCircle, Sun, SunMoon, Video } from "lucide-react";
import type { CalSource } from "@/core/types";
import { addMonths, isSameDay, startOfDay } from "@/core/dates";
import { dayTitle, formatTime } from "@/core/format";
import { useEvents, useEventsBetween, useNextEvent } from "@/store/events";
import { useNav } from "@/store/nav";
import { usePrefs, type Theme } from "@/store/prefs";
import { cx, useMenu, toast, type MenuEntry } from "@/ui";
import { GROUP_RANK, countdown, dayColors, monthGrid, sourceGroup, visibleDays } from "./logic";
import { joinLabel, openLink, useAsk, useNow } from "./pieces";
import { CalendarSets } from "./extras";
import { weekdayNames } from "./Views";


export function CalendarSidebarSection() {
  return (
    <div className="cal-side">
      <UpNext />
      <div className="cal-side-sets"><SetPicker /><span className="grow" /><ThemeButton /></div>
      <CalendarsList />
    </div>
  );
}

/** The mini month, pinned under the scrolling sidebar like the Mac's (WorkspaceSidebar.swift). */
export function CalendarSidebarMini() {
  return <div className="cal-side-mini"><MiniMonth /></div>;
}

/** The calendars grouped by account, each with a tick in its colour. Alt-click: the whole account; Alt+Shift-click: only this one. */
export function CalendarsList() {
  const sources = useEvents((s) => s.sources);
  const country = useEvents((s) => s.country);
  const hidden = usePrefs((s) => s.hiddenCalendars);
  const nav = useNav();
  const groups = useMemo(() => {
    const map = new Map<string, CalSource[]>();
    for (const s of sources) { const g = sourceGroup(s); map.set(g, [...(map.get(g) ?? []), s]); }
    return [...map.entries()].sort((a, b) => (GROUP_RANK[a[1][0]!.kind] - GROUP_RANK[b[1][0]!.kind]) || a[0].localeCompare(b[0]));
  }, [sources]);
  void country;
  const toggle = (e: React.MouseEvent, s: CalSource, group: CalSource[]) => {
    const store = useEvents.getState();
    const on = !hidden.includes(s.id);
    if (e.altKey && e.shiftKey) usePrefs.getState().set({ hiddenCalendars: sources.map((x) => x.id).filter((id) => id !== s.id).sort() });
    else if (e.altKey) for (const other of group) store.setShown(other.id, !on);
    else store.setShown(s.id, !on);
  };
  return (
    <div className="cal-side-list">
      {groups.map(([title, list]) => (
        <div key={title} className="cal-side-group">
          <div className="cal-side-group-title">{title}</div>
          {list.map((s) => {
            const on = !hidden.includes(s.id);
            return (
              <button key={s.id} type="button" className="cal-side-row" onClick={(e) => toggle(e, s, list)} title="Alt-click: the whole account. Alt+Shift-click: only this one.">
                <span className="cal-check" style={{ borderColor: s.color, background: on ? s.color : "transparent" }}>{on && <Check size={10} strokeWidth={4} color="#fff" />}</span>
                <span className="cal-side-name">{s.name}</span>
              </button>
            );
          })}
        </div>
      ))}
      <button type="button" className="cal-side-add" onClick={() => nav.openSettings("accounts")}><PlusCircle size={14} /> Add Account…</button>
    </div>
  );
}

/** Calendar sets: pick one to see only its calendars. Alt+1 all, Alt+2… each set. */
export function SetPicker() {
  usePrefs((s) => s.extra);
  const [askNode, ask] = useAsk();
  const current = CalendarSets.current();
  const [menu, open] = useMenu((): MenuEntry[] => {
    const names = CalendarSets.names();
    return [
      { label: "All Calendars", hint: "Alt+1", checked: !current, onSelect: () => CalendarSets.use(null) },
      ...names.slice(0, 8).map((n, i) => ({ label: n, hint: `Alt+${i + 2}`, checked: n === current, onSelect: () => CalendarSets.use(n) })),
      { separator: true },
      { label: "Save Shown Calendars as a Set…", onSelect: async () => { const n = await ask("New calendar set", "Name it, such as Work or Family. It keeps the calendars ticked now."); if (n) { CalendarSets.saveCurrent(n); toast(`Saved “${n}”`); } } },
      ...(current ? [
        { label: `Update “${current}” to What's Shown`, onSelect: () => CalendarSets.saveCurrent(current) },
        { label: `Delete “${current}”`, danger: true, onSelect: () => { CalendarSets.delete(current); CalendarSets.use(null); } },
      ] : []),
    ];
  });
  return <>
    <button type="button" className="cal-side-set" onClick={open}><Layers size={14} /> {current ?? "All Calendars"}</button>
    {menu}{askNode}
  </>;
}

/** Cycles System, Light and Dark. */
export function ThemeButton() {
  const theme = usePrefs((s) => s.theme);
  const next: Record<Theme, Theme> = { system: "light", light: "dark", dark: "system" };
  const Icon = theme === "light" ? Sun : theme === "dark" ? Moon : SunMoon;
  const label = theme[0]!.toUpperCase() + theme.slice(1);
  return <button type="button" className="iconbtn" title={`Appearance: ${label}`} aria-label={`Appearance: ${label}`} onClick={() => usePrefs.getState().set({ theme: next[theme] })}><Icon size={15} /></button>;
}

/** The next thing on, with Join when it is a call. */
export function UpNext() {
  const now = useNow(30_000);
  const next = useNextEvent(now);
  const nav = useNav();
  if (!next) return null;
  const s = new Date(next.start);
  return (
    <div className="cal-upnext" style={{ ["--c" as string]: next.color }} onClick={() => nav.patch({ inspected: next })}>
      <div className="cal-upnext-label">{s <= now ? "NOW" : "UP NEXT"}</div>
      <div className="cal-upnext-title">{next.title}</div>
      <div className="small muted">{dayTitle(startOfDay(s))}, {formatTime(s)} – {formatTime(new Date(next.end))}</div>
      <div className="cal-upnext-count">{countdown(next, now)}</div>
      {next.callLink && <button type="button" className="cal-join" onClick={(e) => { e.stopPropagation(); openLink(next.callLink!); }}><Video size={14} /> {joinLabel(next.callLink)}</button>}
    </div>
  );
}

export function MiniMonth() {
  const nav = useNav();
  const now = useNow();
  const hideWeekends = usePrefs((s) => s.hideWeekends);
  const month = new Date(nav.anchor.getFullYear(), nav.anchor.getMonth(), 1);
  const days = useMemo(() => monthGrid(month), [month.getTime()]);
  const events = useEventsBetween(days[0]!, new Date(days[41]!.getTime() + 86400_000));
  const busy = useMemo(() => dayColors(events), [events]);
  const picked = nav.mode === "month" || nav.mode === "year" ? [] : visibleDays(nav.anchor, nav.mode, hideWeekends);
  const pick = (day: Date) => {
    nav.patch({ anchor: startOfDay(day) });
    if (nav.mode === "year" || nav.mode === "month") nav.setMode("day");
    if (nav.section.kind !== "calendar") nav.go({ kind: "calendar" });
  };
  return (
    <div className="cal-mini">
      <div className="cal-mini-head">
        <button type="button" className="iconbtn" title="Previous month" onClick={() => nav.patch({ anchor: addMonths(month, -1) })}><ChevronLeft size={14} /></button>
        <span className="grow" style={{ textAlign: "center", fontWeight: 600 }}>{new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(month)}</span>
        <button type="button" className="iconbtn" title="Next month" onClick={() => nav.patch({ anchor: addMonths(month, 1) })}><ChevronRight size={14} /></button>
      </div>
      <div className="cal-mini-grid">
        {weekdayNames("narrow").map((n, i) => <span key={"w" + i} className="cal-mini-wd">{n}</span>)}
        {days.map((d) => {
          const today = isSameDay(d, now);
          const inMonth = d.getMonth() === month.getMonth();
          const sel = picked.some((p) => isSameDay(p, d));
          return (
            <span key={d.getTime()} className={cx("cal-mini-day", today && "today", sel && !today && "picked", !inMonth && "out")} onClick={() => pick(d)}>
              {d.getDate()}
              <span className="cal-mini-dots">{(busy.get(d.getTime()) ?? []).map((c, i) => <i key={i} style={{ background: c }} />)}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}
