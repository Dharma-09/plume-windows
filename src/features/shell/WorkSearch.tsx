// WorkspacePages.swift `WorkSearch` (Ctrl+F): tasks, notes, database records and calendar events matching the words.
import { useEffect, useRef } from "react";
import { Search } from "lucide-react";
import { matchingRecords, searchWorkspace } from "@/core";
import { useWorkspace } from "@/store/workspace";
import { useNav } from "@/store/nav";
import { useEvents } from "@/store/events";
import { Button } from "@/ui";
import { EventLine, NoteLine, TaskRow } from "@/features/tasks";

function SectionTitle({ title, count }: { title: string; count: number }) {
  return <div className="wsearch-sec">{title}<span className="n">{count}</span></div>;
}

export function WorkSearch() {
  const ws = useWorkspace((s) => s.ws);
  const query = useNav((s) => s.query);
  useEvents((s) => s.events);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus(); input.current?.select();   // an earlier query is there to type over
    const from = new Date(); from.setDate(from.getDate() - 90);
    const to = new Date(); to.setDate(to.getDate() + 365);
    void useEvents.getState().ensureRange(from, to);
  }, []);
  // Esc leaves the search from anywhere in the page (not just the box), unless a sheet or popover is open on top
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector(".scrim, .popover, .pal-scrim")) return;
      useNav.getState().patch({ searching: false });
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  const found = searchWorkspace(ws, query);
  const records = matchingRecords(ws, query);
  const events = query.length < 2 ? [] : useEvents.getState().search(query).slice(0, 20);
  const nav = useNav.getState;
  const nothing = query !== "" && found.tasks.length === 0 && found.notes.length === 0 && records.length === 0 && events.length === 0;

  return (
    <div className="wsearch">
      <div className="wsearch-bar">
        <Search size={18} />
        <input ref={input} value={query} placeholder="Search tasks, notes, records and events" aria-label="Search"
          onChange={(e) => nav().patch({ query: e.target.value })}
          onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); nav().patch({ searching: false }); } }} />
        <Button onClick={() => nav().patch({ searching: false, query: "" })}>Done</Button>
      </div>
      <div className="wsearch-list">
        <div>
          {found.tasks.length > 0 && <SectionTitle title="Tasks" count={found.tasks.length} />}
          {found.tasks.slice(0, 30).map((t) => <TaskRow key={t.id} task={t} />)}
          {found.notes.length > 0 && <SectionTitle title="Notes" count={found.notes.length} />}
          {found.notes.slice(0, 30).map((n) => <NoteLine key={n.id} note={n} />)}
          {records.length > 0 && <SectionTitle title="Records" count={records.length} />}
          {records.slice(0, 30).map(({ database, record }) => (
            <button key={record.id} type="button" className="wlink" onClick={() => nav().go({ kind: "database", id: database.id })}>{`${record.title} · ${database.name}`}</button>
          ))}
          {events.length > 0 && <SectionTitle title="Events" count={events.length} />}
          {events.map((ev) => <EventLine key={ev.id + ev.start} ev={ev} showDay />)}
          {nothing && <div className="wempty">Nothing matches “{query}”.</div>}
        </div>
      </div>
    </div>
  );
}
