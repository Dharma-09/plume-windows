// Month, year, agenda and search (CalendarGrid.swift MonthView/YearView, CalendarPieces.swift AgendaView/SearchResults).
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import type { CalEvent } from "@/core/types";
import { addDays, firstWeekday, isLocaleWeekend, isSameDay, startOfDay } from "@/core/dates";
import { dayTitle, formatTime } from "@/core/format";
import { useEvents, useEventsBetween } from "@/store/events";
import { useNav } from "@/store/nav";
import { Button, cx } from "@/ui";
import { byAllDayThenStart, dayCounts, monthGrid } from "./logic";
import { Chip, joinLabel, openLink, useEventMenu, useNow } from "./pieces";
import { WeatherBadge } from "./weather";

const weekdayNames = (style: "short" | "narrow") => {
  const first = firstWeekday();
  const f = new Intl.DateTimeFormat(undefined, { weekday: style });
  // Jan 4 2026 is a Sunday
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(2026, 0, 4 + ((first - 1 + i) % 7))));
};
export { weekdayNames };

// ---------------------------------------------------------------- month

export function MonthView() {
  const nav = useNav();
  const now = useNow();
  const month = new Date(nav.anchor.getFullYear(), nav.anchor.getMonth(), 1);
  const days = useMemo(() => monthGrid(month), [month.getTime()]);
  const all = useEventsBetween(days[0]!, addDays(days[41]!, 1));
  const [menu, openMenu] = useEventMenu();
  const grid = useRef<HTMLDivElement>(null);
  const [rowHeight, setRowHeight] = useState(100);
  useLayoutEffect(() => {
    const el = grid.current; if (!el) return;
    const measure = () => setRowHeight(el.clientHeight / 6);
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fits = Math.max(0, Math.floor((rowHeight - 34) / 19));

  return (
    <div className="cal-month">
      <div className="cal-month-head">{weekdayNames("short").map((s, i) => <div key={i}>{s}</div>)}</div>
      <div className="cal-month-grid" ref={grid}>
        {days.map((day) => {
          const next = addDays(day, 1);
          const items = all.filter((e) => new Date(e.start) < next && new Date(e.end) > day).sort(byAllDayThenStart);
          const inMonth = day.getMonth() === month.getMonth();
          const today = isSameDay(day, now);
          const shown = items.slice(0, items.length > fits ? Math.max(0, fits - 1) : fits);
          return (
            <div key={day.getTime()} className={cx("cal-month-cell", isLocaleWeekend(day) && "weekend")} onDoubleClick={() => { nav.patch({ anchor: startOfDay(day) }); nav.setMode("day"); }}>
              <div className="cal-month-cell-top">
                {inMonth && <WeatherBadge day={day} compact />}
                <span className="grow" />
                <span className={cx("cal-daynum small", today && "today", !inMonth && "out")}>{day.getDate()}</span>
              </div>
              {shown.map((e) => e.allDay
                ? <Chip key={e.id + e.start} e={e} onClick={() => nav.patch({ inspected: e })} onContextMenu={(ev) => openMenu(ev, e)} />
                : (
                  <div key={e.id + e.start} className="cal-month-line" onClick={() => nav.patch({ inspected: e })} onContextMenu={(ev) => openMenu(ev, e)}>
                    <span className="bar" style={{ background: e.color }} />
                    <span className="title">{e.title}</span>
                    <span className="time">{formatTime(new Date(e.start))}</span>
                  </div>
                ))}
              {items.length > fits && <div className="cal-month-more">{items.length - Math.max(0, fits - 1)} more</div>}
            </div>
          );
        })}
      </div>
      {menu}
    </div>
  );
}

// ---------------------------------------------------------------- year

export function YearView() {
  const nav = useNav();
  const now = useNow();
  const year = nav.anchor.getFullYear();
  const all = useEventsBetween(new Date(year, 0, 1), new Date(year + 1, 0, 1));
  const counts = useMemo(() => dayCounts(all), [all]);
  const names = weekdayNames("narrow");
  return (
    <div className="cal-year">
      {Array.from({ length: 12 }, (_, m) => {
        const month = new Date(year, m, 1);
        const current = now.getFullYear() === year && now.getMonth() === m;
        return (
          <div key={m} className="cal-year-month">
            <div className="cal-year-title" style={{ color: current ? "var(--t-red)" : undefined }}>{new Intl.DateTimeFormat(undefined, { month: "long" }).format(month)}</div>
            <div className="cal-year-days">
              {names.map((n, i) => <span key={"h" + i} className="faint cal-year-wd">{n}</span>)}
              {monthGrid(month).map((day) => {
                const inMonth = day.getMonth() === m;
                const today = isSameDay(day, now);
                const n = inMonth ? counts.get(day.getTime()) ?? 0 : 0;
                return (
                  <span key={day.getTime()} className={cx("cal-year-day", today && "today", !inMonth && "out")}
                    style={!today && n ? { background: `color-mix(in srgb, var(--accent) ${Math.min(50, n * 12)}%, transparent)` } : undefined}
                    onClick={() => { if (inMonth) { nav.patch({ anchor: startOfDay(day) }); nav.setMode("day"); } }}>
                    {day.getDate()}
                  </span>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- agenda

export function AgendaView() {
  const nav = useNav();
  const start = startOfDay(new Date(Math.max(startOfDay(nav.anchor).getTime(), startOfDay(new Date()).getTime())));
  const items = useEventsBetween(start, addDays(start, 30));
  const [menu, openMenu] = useEventMenu();
  const days = useMemo(() => {
    const map = new Map<number, CalEvent[]>();
    for (const e of items) { const k = Math.max(startOfDay(new Date(e.start)).getTime(), start.getTime()); map.set(k, [...(map.get(k) ?? []), e]); }
    return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([k, list]) => [new Date(k), list.sort(byAllDayThenStart)] as const);
  }, [items, start.getTime()]);
  const long = (d: Date) => new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long" }).format(d);
  return (
    <div className="cal-agenda">
      {days.length === 0 && <div className="muted" style={{ padding: 40 }}>Nothing in the next 30 days.</div>}
      {days.map(([day, list]) => {
        const name = dayTitle(day);
        return (
          <section key={day.getTime()}>
            <header className="cal-agenda-head">
              {/\d/.test(name) ? <b>{long(day)}</b> : <><b>{name}</b><span className="muted">{long(day)}</span></>}
              <span className="grow" />
              <WeatherBadge day={day} />
              <span className="faint small">{list.length} event{list.length === 1 ? "" : "s"}</span>
            </header>
            {list.map((e) => <AgendaRow key={e.id + e.start} e={e} onMenu={(ev) => openMenu(ev, e)} />)}
          </section>
        );
      })}
      {menu}
    </div>
  );
}

function AgendaRow({ e, onMenu }: { e: CalEvent; onMenu: (ev: React.MouseEvent) => void }) {
  const nav = useNav();
  const cal = useEvents((s) => s.source(e.calendarId)?.name ?? "");
  return (
    <div className="cal-agenda-row" onDoubleClick={() => nav.patch({ inspected: e })} onContextMenu={onMenu}>
      <div className="cal-agenda-time">
        <div>{e.allDay ? "all day" : formatTime(new Date(e.start))}</div>
        {!e.allDay && <div className="muted small">{formatTime(new Date(e.end))}</div>}
      </div>
      <span className="cal-agenda-bar" style={{ background: e.color }} />
      <div className="grow">
        <div className="cal-agenda-title">{e.title}</div>
        <div className="small muted cal-agenda-meta">
          <span style={{ color: e.color }}>{cal}</span>
          {e.location && <span><MapPin size={11} /> {e.location}</span>}
        </div>
      </div>
      {e.callLink && <button className="cal-join sm" style={{ ["--c" as string]: e.color }} onClick={() => openLink(e.callLink!)}>Join</button>}
    </div>
  );
}

// ---------------------------------------------------------------- search

export function SearchResults({ text, onPick }: { text: string; onPick: () => void }) {
  const nav = useNav();
  const version = useEvents((s) => s.version);
  const names = useEvents((s) => s.sources);
  const found = useMemo(() => useEvents.getState().search(text), [text, version]);
  const [menu, openMenu] = useEventMenu();
  const when = (e: CalEvent) => new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(new Date(e.start));
  return (
    <div className="cal-search">
      <h3>{found.length === 0 ? `No events match “${text}”` : `${found.length} events`}</h3>
      {found.map((e) => (
        <div key={e.id + e.start} className="cal-search-row" onClick={() => { nav.patch({ anchor: startOfDay(new Date(e.start)) }); nav.setMode("day"); onPick(); }} onContextMenu={(ev) => openMenu(ev, e)}>
          <span className="cal-agenda-bar" style={{ background: e.color, height: 34 }} />
          <div className="grow">
            <div className="cal-agenda-title">{e.title}</div>
            <div className="small muted">{when(e)} · {e.allDay ? "All day" : formatTime(new Date(e.start))} · {names.find((s) => s.id === e.calendarId)?.name ?? ""}</div>
          </div>
          {e.callLink && <Button size="sm" onClick={(ev) => { ev.stopPropagation(); openLink(e.callLink!); }}>{joinLabel(e.callLink)}</Button>}
        </div>
      ))}
      {menu}
    </div>
  );
}
