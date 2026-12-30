// Day and week: a time grid with the all-day strip, the now line, and events you drag to move or stretch from the
// bottom edge, both snapping to 15 minutes (CalendarGrid.swift TimeGrid, DayColumn, DraggableEvent, EventBlock).
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { Repeat, Video } from "lucide-react";
import type { CalEvent } from "@/core/types";
import { addDays, isSameDay, startOfDay } from "@/core/dates";
import { formatTime } from "@/core/format";
import { useEvents, useEventsBetween } from "@/store/events";
import { useNav } from "@/store/nav";
import { cx, toast } from "@/ui";
import { hourName, layoutDay, minutesAt, moved, snapDays, snapMinutes, snapPx, stretched } from "./logic";
import { Chip, useEventMenu, useNow } from "./pieces";
import { WeatherBadge, useWeather } from "./weather";

const HOUR = 52;
const GUTTER = 58;
const QUARTER = HOUR / 4;

export function TimeGrid({ days }: { days: Date[] }) {
  const nav = useNav();
  const now = useNow();
  const from = days[0]!, to = addDays(days[days.length - 1]!, 1);
  const all = useEventsBetween(from, to);
  const [menu, openMenu] = useEventMenu();
  const scroller = useRef<HTMLDivElement>(null);
  const columns = useRef<HTMLDivElement>(null);
  const [dayWidth, setDayWidth] = useState(100);
  const hasWeather = useWeather((s) => Object.keys(s.days).length > 0);

  useLayoutEffect(() => {
    const el = columns.current; if (!el) return;
    const measure = () => setDayWidth(el.clientWidth / Math.max(1, days.length));
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, [days.length]);
  useEffect(() => { if (scroller.current) scroller.current.scrollTop = Math.max(0, new Date().getHours() - 2) * HOUR; }, []);

  const allDay = all.filter((e) => e.allDay);
  const timed = all.filter((e) => !e.allDay);

  return (
    <div className="cal-grid">
      <div className="cal-grid-head" style={{ paddingBottom: hasWeather ? 22 : 6 }}>
        <div style={{ width: GUTTER, flex: "none" }} />
        {days.map((d) => {
          const today = isSameDay(d, now);
          return (
            <div key={d.getTime()} className="cal-dayname" onClick={() => { nav.patch({ anchor: startOfDay(d) }); nav.setMode("day"); }}>
              <span className="muted">{new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(d)}</span>
              <span className={cx("cal-daynum", today && "today")}>{d.getDate()}</span>
              <span className="cal-dayname-weather"><WeatherBadge day={d} compact={days.length > 1} /></span>
            </div>
          );
        })}
      </div>
      {allDay.length > 0 && (
        <div className="cal-allday">
          <div className="cal-allday-label" style={{ width: GUTTER }}>all-day</div>
          {days.map((d) => {
            const next = addDays(d, 1);
            const list = allDay.filter((e) => new Date(e.start) < next && new Date(e.end) > d).slice(0, 3);
            return <div key={d.getTime()} className="cal-allday-day">{list.map((e) => <Chip key={e.id + e.start} e={e} onClick={() => nav.patch({ inspected: e })} onContextMenu={(ev) => openMenu(ev, e)} />)}</div>;
          })}
        </div>
      )}
      <div className="cal-grid-scroll" ref={scroller}>
        <div className="cal-grid-body" style={{ height: HOUR * 24 }}>
          {Array.from({ length: 24 }, (_, h) => (
            <div key={h} className="cal-hour" style={{ top: h * HOUR, height: HOUR }}>
              <span className="cal-hour-label" style={{ width: GUTTER - 8 }}>{h === 0 ? "" : hourName(h)}</span>
              <span className="cal-hour-line" />
            </div>
          ))}
          <div className="cal-columns" ref={columns} style={{ left: GUTTER }}>
            {days.map((d) => <DayColumn key={d.getTime()} day={d} items={timed} now={now} dayWidth={dayWidth} openMenu={openMenu} />)}
          </div>
        </div>
      </div>
      {menu}
    </div>
  );
}

function DayColumn({ day, items, now, dayWidth, openMenu }: { day: Date; items: CalEvent[]; now: Date; dayWidth: number; openMenu: (ev: React.MouseEvent, e: CalEvent) => void }) {
  const start = startOfDay(day), end = addDays(start, 1);
  const placed = useMemo(() => layoutDay(items.filter((e) => new Date(e.start) < end && new Date(e.end) > start)), [items, start.getTime()]);
  const nav = useNav();
  return (
    <div className="cal-column" onDoubleClick={(ev) => {
      if (ev.target !== ev.currentTarget) return;
      const r = ev.currentTarget.getBoundingClientRect();
      const at = new Date(start.getTime() + minutesAt(ev.clientY - r.top, HOUR) * 60_000);
      const day = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(at);
      nav.patch({ showAdd: true, addSeed: { text: `New event ${day} ${formatTime(at)}`, start: at } });
    }}>
      {placed.map(({ item, column, columns }) => {
        const top = Math.max(0, new Date(item.start).getTime() - start.getTime()) / 3600_000 * HOUR;
        const bottom = Math.min(86400_000, new Date(item.end).getTime() - start.getTime()) / 3600_000 * HOUR;
        return <DraggableEvent key={item.id + item.start} item={item} past={new Date(item.end) < now} dayWidth={dayWidth}
          left={`calc(${(column / columns) * 100}% + 1.5px)`} width={`calc(${100 / columns}% - 3px)`} top={top + 1} height={Math.max(18, bottom - top - 2)} openMenu={openMenu} />;
      })}
      {isSameDay(now, day) && (
        <div className="cal-now" style={{ top: (now.getTime() - start.getTime()) / 3600_000 * HOUR - 1 }}><span /></div>
      )}
    </div>
  );
}

type Drag = { kind: "pending" | "move" | "grow"; x: number; y: number; dx: number; dy: number };

function DraggableEvent({ item, past, dayWidth, left, width, top, height, openMenu }: {
  item: CalEvent; past: boolean; dayWidth: number; left: string; width: string; top: number; height: number; openMenu: (ev: React.MouseEvent, e: CalEvent) => void;
}) {
  const editable = useEvents((s) => s.writable(item.calendarId));
  const [drag, setDrag] = useState<Drag | null>(null);
  const nav = useNav();

  const down = (ev: RPointerEvent<HTMLDivElement>, kind: "pending" | "grow") => {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    setDrag({ kind, x: ev.clientX, y: ev.clientY, dx: 0, dy: 0 });
  };
  const move = (ev: RPointerEvent) => {
    if (!drag) return;
    const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    if (drag.kind === "pending") {
      if (Math.hypot(dx, dy) < 5) return;
      if (editable) setDrag({ ...drag, kind: "move", dx, dy });
      else { setDrag(null); toast("This calendar is read-only."); } // Windows, subscribed and holiday calendars
      return;
    }
    setDrag({ ...drag, dx, dy });
  };
  const up = () => {
    if (!drag) return;
    const d = drag; setDrag(null);
    const s = new Date(item.start), e = new Date(item.end);
    if (d.kind === "pending") { nav.patch({ inspected: item }); return; }
    if (d.kind === "grow") {
      const minutes = snapMinutes(d.dy, HOUR);
      if (minutes) void useEvents.getState().reschedule(item.id, s, stretched(s, e, minutes));
      return;
    }
    const minutes = snapMinutes(d.dy, HOUR), days = snapDays(d.dx, dayWidth);
    if (!minutes && !days) return;
    const [ns, ne] = moved(s, e, days, minutes);
    void useEvents.getState().reschedule(item.id, ns, ne);
  };

  const moveX = drag?.kind === "move" ? snapPx(drag.dx, dayWidth) : 0;
  const moveY = drag?.kind === "move" ? snapPx(drag.dy, QUARTER) : 0;
  const grow = drag?.kind === "grow" ? snapPx(drag.dy, QUARTER) : 0;
  const h = Math.max(18, height + grow);
  const compact = h < 40;
  const active = drag && drag.kind !== "pending";
  const tip = `${item.title}\n${formatTime(new Date(item.start))} – ${formatTime(new Date(item.end))}${item.location ? `\n${item.location}` : ""}`;
  return (
    <div className={cx("cal-event", past && "past", active && "dragging")} title={active ? undefined : tip}
      style={{ left, width, top, height: h, transform: `translate(${moveX}px, ${moveY}px)`, ["--c" as string]: item.color }}
      onPointerDown={(ev) => down(ev, "pending")} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)}
      onContextMenu={(ev) => openMenu(ev, item)}>
      <div className="cal-event-body">
        <div className="cal-event-title" style={{ WebkitLineClamp: compact ? 1 : 2 }}>
          {item.title}
          {item.repeat && <Repeat size={8} style={{ marginLeft: 3 }} />}
          {item.callLink && <Video size={8} style={{ marginLeft: 3 }} />}
        </div>
        {!compact && <div className="cal-event-time">{formatTime(new Date(item.start))} – {formatTime(new Date(item.end))}</div>}
        {!compact && item.location && !item.callLink && <div className="cal-event-place">{item.location}</div>}
      </div>
      {editable && <div className="cal-event-grip" onPointerDown={(ev) => down(ev, "grow")} />}
    </div>
  );
}
