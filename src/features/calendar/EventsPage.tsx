// Section "Events": the next two weeks, a day at a time, events then tasks (WorkspacePages.swift UpcomingView, EventLine).
import { useMemo } from "react";
import { Circle, CheckCircle2 } from "lucide-react";
import type { CalEvent, TaskItem } from "@/core/types";
import { addDays, startOfDay } from "@/core/dates";
import { dayTitle, formatTime } from "@/core/format";
import { tasksOn } from "@/core/workspace";
import { useEventsBetween } from "@/store/events";
import { useNav } from "@/store/nav";
import { useWorkspace } from "@/store/workspace";
import { cx } from "@/ui";
import { byAllDayThenStart } from "./logic";
import { openLink, useEventMenu, useNow } from "./pieces";

export function EventsPage() {
  const now = useNow();
  const start = startOfDay(now);
  const events = useEventsBetween(start, addDays(start, 14));
  const ws = useWorkspace((s) => s.ws);
  const fading = useWorkspace((s) => s.fading);
  const [menu, openMenu] = useEventMenu();
  const byDay = useMemo(() => {
    const m = new Map<number, CalEvent[]>();
    for (const e of events) { const k = Math.max(startOfDay(new Date(e.start)).getTime(), start.getTime()); m.set(k, [...(m.get(k) ?? []), e]); }
    return m;
  }, [events, start.getTime()]);
  const short = (d: Date) => new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "short" }).format(d);
  return (
    <div className="cal-events-page">
      <div className="cal-events-inner">
        <h1 className="cal-page-title">Upcoming</h1>
        <div className="muted" style={{ marginBottom: 18 }}>The next two weeks</div>
        {Array.from({ length: 14 }, (_, i) => {
          const day = addDays(start, i);
          const items = (byDay.get(day.getTime()) ?? []).sort(byAllDayThenStart);
          const tasks = tasksOn(ws, day).filter((t) => t.status !== "done" || fading.has(t.id));
          return (
            <section key={day.getTime()} className="cal-events-day">
              <div className="cal-events-head"><b style={{ color: i === 0 ? "var(--t-red)" : undefined }}>{dayTitle(day)}</b><span className="muted">{short(day)}</span></div>
              {items.map((e) => <EventLine key={e.id + e.start} e={e} onMenu={(ev) => openMenu(ev, e)} />)}
              {tasks.map((t) => <TaskLine key={t.id} t={t} />)}
              {items.length === 0 && tasks.length === 0 && <div className="faint small" style={{ padding: "4px 10px" }}>Nothing planned</div>}
            </section>
          );
        })}
      </div>
      {menu}
    </div>
  );
}

/** One event as a line: colour dot, title, time and place, Join. */
export function EventLine({ e, showDay = false, onMenu }: { e: CalEvent; showDay?: boolean; onMenu?: (ev: React.MouseEvent) => void }) {
  const nav = useNav();
  const s = new Date(e.start);
  return (
    <div className="cal-event-line" onClick={() => nav.patch({ inspected: e })} onContextMenu={onMenu}>
      <span className="cal-dot" style={{ background: e.color }} />
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="ellipsis">{e.title}</div>
        <div className="small muted cal-event-line-meta">
          {showDay && <span>{dayTitle(startOfDay(s))}</span>}
          <span style={{ color: "color-mix(in srgb, var(--t-red) 85%, transparent)" }}>{e.allDay ? "All day" : `${formatTime(s)} – ${formatTime(new Date(e.end))}`}</span>
          {e.location && <span className="ellipsis">{e.location}</span>}
        </div>
      </div>
      {e.callLink && <button type="button" className="cal-join sm" style={{ ["--c" as string]: e.color }} onClick={(ev) => { ev.stopPropagation(); openLink(e.callLink!); }}>Join</button>}
    </div>
  );
}

function TaskLine({ t }: { t: TaskItem }) {
  const complete = useWorkspace((s) => s.complete);
  const nav = useNav();
  const done = t.status === "done";
  return (
    <div className={cx("cal-event-line", done && "done")} onClick={() => nav.patch({ openTask: t.id })}>
      <button type="button" className="cal-task-check" title="Mark Done" onClick={(ev) => { ev.stopPropagation(); complete(t.id); }}>{done ? <CheckCircle2 size={15} /> : <Circle size={15} />}</button>
      <div className="grow">
        <div style={{ textDecoration: done ? "line-through" : undefined }}>{t.title}</div>
        {t.hasTime && t.due && <div className="small muted">{formatTime(new Date(t.due))}</div>}
      </div>
    </div>
  );
}
