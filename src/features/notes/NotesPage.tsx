// Notes: a list beside the open note, and tabs over it (NotesView.swift). Each tab keeps its own Back and Forward.
import { useEffect, useMemo, useRef, useState } from "react";
import { create } from "zustand";
import { ChevronLeft, ChevronRight, FileText, Plus, Search, SquarePen, Star, X, XCircle } from "lucide-react";
import { notePlainText, plainLine, newId, localizedContains } from "@/core";
import type { Note, UUID } from "@/core/types";
import { useWorkspace } from "@/store/workspace";
import { useNav } from "@/store/nav";
import { usePrefs } from "@/store/prefs";
import { Button, cx, useMenu } from "@/ui";
import { NoteEditor } from "./NoteEditor";
import { commitNote, deleteNote } from "./state";

/** Drag type of a page (the sidebar can take it to move a page inside another). */
export const PAGE_DRAG = "application/x-plume-page";

// ---------------------------------------------------------------- tabs

interface Tab { id: string; note: UUID; back: UUID[]; forward: UUID[] }
interface Tabs { tabs: Tab[]; current: number; moving: boolean }
const useTabs = create<Tabs>(() => ({ tabs: [], current: 0, moving: false }));

function show(id: UUID) {
  const nav = useNav.getState();
  useTabs.setState({ moving: nav.openNote !== id });
  nav.patch({ openNote: id });
}
/** Opening a page elsewhere (the list, a link) opens it in the current tab and keeps where you were for Back. */
function follow(open: UUID) {
  const s = useTabs.getState();
  if (s.moving) { useTabs.setState({ moving: false }); }
  if (s.tabs.length === 0) { useTabs.setState({ tabs: [{ id: newId(), note: open, back: [], forward: [] }], current: 0 }); return; }
  const t = s.tabs[s.current];
  if (!t || t.note === open) return;
  if (s.moving) { useTabs.setState({ tabs: s.tabs.map((x, i) => (i === s.current ? { ...x, note: open } : x)) }); return; }
  useTabs.setState({ tabs: s.tabs.map((x, i) => (i === s.current ? { ...x, back: [...x.back, x.note], forward: [], note: open } : x)) });
}
function go(step: number) {
  const s = useTabs.getState();
  const t = s.tabs[s.current]; if (!t) return;
  let next: Tab;
  if (step < 0 && t.back.length) next = { ...t, back: t.back.slice(0, -1), forward: [...t.forward, t.note], note: t.back[t.back.length - 1] };
  else if (step > 0 && t.forward.length) next = { ...t, forward: t.forward.slice(0, -1), back: [...t.back, t.note], note: t.forward[t.forward.length - 1] };
  else return;
  useTabs.setState({ tabs: s.tabs.map((x, i) => (i === s.current ? next : x)) });
  show(next.note);
}
function pick(i: number) { const s = useTabs.getState(); if (!s.tabs[i]) return; useTabs.setState({ current: i }); show(s.tabs[i].note); }
function newTab(open: UUID) { const s = useTabs.getState(); useTabs.setState({ tabs: [...s.tabs, { id: newId(), note: open, back: [], forward: [] }], current: s.tabs.length }); }
function closeTab(i: number) {
  const s = useTabs.getState();
  if (s.tabs.length < 2) return;
  const tabs = s.tabs.filter((_, j) => j !== i);
  const current = s.current >= i ? Math.max(0, s.current - 1) : s.current;
  useTabs.setState({ tabs, current });
  show(tabs[current].note);
}
/** Pages moved to the Trash leave their tabs and histories. */
function prune(alive: Set<UUID>, open: UUID | null) {
  const s = useTabs.getState();
  let tabs = s.tabs.map((t) => ({ ...t, back: t.back.filter((x) => alive.has(x)), forward: t.forward.filter((x) => alive.has(x)) }));
  tabs = tabs.filter((t) => alive.has(t.note) || t.note === open);
  if (tabs.length === 0 && open) tabs = [{ id: newId(), note: open, back: [], forward: [] }];
  const changed = tabs.length !== s.tabs.length || tabs.some((t, i) => t.back.length !== s.tabs[i]?.back.length || t.forward.length !== s.tabs[i]?.forward.length);
  if (changed) useTabs.setState({ tabs, current: Math.min(s.current, Math.max(0, tabs.length - 1)) });
}

function NoteTabs({ open }: { open: UUID }) {
  const { tabs, current } = useTabs();
  const notes = useWorkspace((s) => s.ws.notes);
  const ids = useMemo(() => new Set(notes.map((n) => n.id)), [notes]);
  useEffect(() => { follow(open); }, [open]);
  useEffect(() => { prune(ids, open); }, [ids, open]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      if (e.key === "[") { e.preventDefault(); go(-1); }
      else if (e.key === "]") { e.preventDefault(); go(1); }
      else if (e.key.toLowerCase() === "t") { e.preventDefault(); newTab(open); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open]);
  const tab = tabs[current];
  return (
    <div className="nt">
      <button type="button" className="iconbtn" disabled={!tab?.back.length} onClick={() => go(-1)} title="Back (Ctrl+[)" aria-label="Back"><ChevronLeft size={15} /></button>
      <button type="button" className="iconbtn" disabled={!tab?.forward.length} onClick={() => go(1)} title="Forward (Ctrl+])" aria-label="Forward"><ChevronRight size={15} /></button>
      <div className="nt-strip">
        {tabs.map((t, i) => {
          const n = notes.find((x) => x.id === t.note);
          return <TabPill key={t.id} icon={n?.icon ?? ""} name={n?.title ?? ""} selected={i === current} closable={tabs.length > 1}
            pick={() => pick(i)} close={() => closeTab(i)} rename={(name) => { const clean = name.trim(); if (n && clean !== n.title) commitNote(n.id, (d) => { d.title = clean; }); }} />;
        })}
        <button type="button" className="iconbtn" onClick={() => newTab(open)} title="New tab (Ctrl+T)" aria-label="New tab"><Plus size={15} /></button>
      </div>
    </div>
  );
}

function TabPill({ icon, name, selected, closable, pick, close, rename }: { icon: string; name: string; selected: boolean; closable: boolean; pick: () => void; close: () => void; rename: (s: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const done = useRef(false);
  const start = () => { pick(); setDraft(name); done.current = false; setEditing(true); };
  const finish = (keep: boolean) => { if (done.current) return; done.current = true; if (keep) rename(draft); setEditing(false); };
  const [menu, openMenu] = useMenu(() => [{ label: "Rename", onSelect: start }, ...(closable ? [{ label: "Close Tab", onSelect: close }] : [])]);
  return (
    <div className={cx("nt-pill", selected && "on")} title={editing ? "" : "Click the open tab to rename it"}
      onClick={() => { if (editing) return; if (selected) start(); else pick(); }} onDoubleClick={start} onContextMenu={openMenu}
      onAuxClick={(e) => { if (e.button === 1 && closable) close(); }}>
      {icon && <span>{icon}</span>}
      {editing ? (
        <input className="nt-rename" autoFocus value={draft} placeholder="Untitled" onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setDraft(e.target.value)} onBlur={() => finish(true)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); finish(true); } else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); } }} />
      ) : <span className="nt-name">{name || "Untitled"}</span>}
      {closable && !editing && <button type="button" className="nt-close" aria-label="Close tab" onClick={(e) => { e.stopPropagation(); close(); }}><X size={10} strokeWidth={3} /></button>}
      {menu}
    </div>
  );
}

// ---------------------------------------------------------------- the page

const updatedFmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function NotesPage({ filter: given }: { filter?: "all" | "favorites" } = {}) {
  const section = useNav((s) => s.section);
  const filter = given ?? (section.kind === "favorites" ? "favorites" : "all");
  const allNotes = useWorkspace((s) => s.ws.notes);
  const openNote = useNav((s) => s.openNote);
  const [query, setQuery] = useState("");
  const hideList = usePrefs((s) => s.extra["notes.hideList"] === true);
  const setExtra = usePrefs((s) => s.setExtra);

  const all = useMemo(() => allNotes.filter((n) => filter === "all" || n.favorite).slice().sort((a, b) => b.updated.localeCompare(a.updated)), [allNotes, filter]);
  const q = query.trim();
  const notes = q === "" ? all : all.filter((n) => localizedContains(n.title, q) || localizedContains(notePlainText(n), q));
  // the open note stays open even when it doesn't match the search: a new note is empty, and hiding it behind the
  // search looked like New Note did nothing
  const open = openNote && all.some((n) => n.id === openNote) ? openNote : notes[0]?.id ?? null;
  const toggleList = () => setExtra("notes.hideList", !hideList);
  const newNote = () => { setQuery(""); useNav.getState().newNote(); };

  return (
    <div className="np">
      {(!hideList || !open) && (
        <aside className="np-list">
          <div className="np-head">
            <span className="np-title">{filter === "all" ? "Notes" : "Favorites"}</span>
            <button type="button" className="iconbtn" title="New note (Ctrl+Alt+N)" aria-label="New note" onClick={newNote}><SquarePen size={16} /></button>
          </div>
          <div className="np-search">
            <Search size={14} className="faint" />
            <input placeholder="Search notes" value={query} onChange={(e) => setQuery(e.target.value)} />
            {q && <button type="button" className="np-clear" aria-label="Clear search" onClick={() => setQuery("")}><XCircle size={14} /></button>}
          </div>
          <div className="np-items">
            {notes.map((n) => <NoteRow key={n.id} note={n} open={n.id === open} />)}
            {notes.length === 0 && <div className="np-empty">{q ? "No matching notes." : filter === "all" ? "No notes yet." : "Star a note to keep it here."}</div>}
          </div>
        </aside>
      )}
      <section className="np-main">
        {open ? (
          <>
            <NoteTabs open={open} />
            <NoteEditor key={open} id={open} hideList={hideList} onToggleList={toggleList} />
          </>
        ) : (
          <div className="np-none"><FileText size={40} className="faint" /><Button onClick={newNote}>New Note</Button></div>
        )}
      </section>
    </div>
  );
}

function NoteRow({ note, open }: { note: Note; open: boolean }) {
  const first = note.blocks.find((b) => b.text !== "");
  const [menu, openMenu] = useMenu(() => [
    { label: note.favorite ? "Remove from Favorites" : "Add to Favorites", onSelect: () => commitNote(note.id, (n) => { n.favorite = !n.favorite; }) },
    { label: "Move to Trash", danger: true, onSelect: () => deleteNote(note.id) },
  ]);
  return (
    <div className={cx("np-row", open && "on")} draggable onDragStart={(e) => { e.dataTransfer.setData(PAGE_DRAG, note.id); e.dataTransfer.setData("text/plain", `[${note.title || "Untitled"}](plume://note/${note.id})`); }}
      onClick={() => useNav.getState().patch({ openNote: note.id })} onContextMenu={openMenu}>
      <div className="np-row-top">
        <span>{note.icon}</span>
        <span className="np-row-title">{note.title || "Untitled"}</span>
        {note.favorite && <Star size={11} fill="#f5b400" color="#f5b400" />}
      </div>
      <div className="np-row-text">{first ? plainLine(first.text) : "Empty note"}</div>
      <div className="np-row-date">{updatedFmt.format(new Date(note.updated))}</div>
      {menu}
    </div>
  );
}
