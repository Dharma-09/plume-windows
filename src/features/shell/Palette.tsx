// Port of Sources/Plume/Palette.swift. Ctrl+P: one box to go anywhere or do anything. Pages (by title or by what they say),
// tasks, databases, folders, tags, the app's places, and actions, ranked by how well they match what is typed.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Circle, CircleCheck, Copy, CornerDownLeft, FilePlus, Hash, Keyboard, LayoutGrid, ListChecks, PanelLeft, Search, Settings, Sparkles, SquarePen, Star, Table2, Trash2, Inbox } from "lucide-react";
import type { Note, TaskItem, UUID, Workspace } from "@/core/types";
import { NOTE_TEMPLATES, ancestorsOf, applyNoteTemplate, applyTemplateNote, dayTitle, duplicateNote, getNote, getTask, noteTemplateIcon, noteTemplateTitle, notePlainText, parseDate, taskDone } from "@/core";
import { useWorkspace } from "@/store/workspace";
import { useNav, type Section } from "@/store/nav";
import { usePrefs } from "@/store/prefs";
import { cx } from "@/ui";
import { fuzzyScore, fuzzySnippet, rankPalette } from "./fuzzy";
import { useSidebarLayout, visibleSlots } from "@/features/people";
import { mainPlaces, tint, THEME_META } from "./places";
import { editNote, trashPage } from "./ops";
import { addTask } from "@/features/tasks";

type Icon = { emoji: string } | { icon: LucideIcon; color: string };
interface PaletteItem { id: string; group: string; title: string; subtitle: string; icon: Icon; hint: string; run: () => void; score: number }
const item = (o: Partial<PaletteItem> & Pick<PaletteItem, "id" | "group" | "title" | "icon" | "run">): PaletteItem => ({ subtitle: "", hint: "", score: 0, ...o });

const PRIORITY_TINTS = ["secondary", "blue", "yellow", "orange", "red"];
const nav = () => useNav.getState();
const go = (section: Section) => nav().go(section);
const titleOf = (n: { title: string }) => n.title || "Untitled";

/** A new page, then changed by `fn` (a template). */
function newPageWith(fn?: (n: Note) => Note | void | undefined) {
  nav().newNote();
  const id = nav().openNote;
  const plain = id ? getNote(useWorkspace.getState().ws, id) : undefined;
  if (!plain || !fn) return;
  const copy = JSON.parse(JSON.stringify(plain)) as Note;
  const result = fn(copy) ?? copy;
  useWorkspace.getState().update((w) => { const i = w.notes.findIndex((n) => n.id === plain.id); if (i >= 0) w.notes[i] = result; });
}

function buildItems(w: Workspace, q: string): PaletteItem[] {
  const n = nav();
  const items: PaletteItem[] = [];
  const path = (note: Note) => ancestorsOf(w, note.id).map(titleOf).join(" / ");
  const page = (note: Note, group: string, subtitle: string) =>
    item({ id: `${group}-${note.id}`, group, title: titleOf(note), subtitle, icon: { emoji: note.icon }, run: () => n.openNoteById(note.id) });
  const task = (t: TaskItem, group: string) => item({
    id: `${group}-${t.id}`, group, title: t.title, subtitle: t.due ? `Due ${dayTitle(parseDate(t.due))}` : "Task",
    icon: { icon: taskDone(t) ? CircleCheck : Circle, color: tint(PRIORITY_TINTS[t.priority] ?? "secondary") }, run: () => n.patch({ openTask: t.id }),
  });

  if (q === "") {
    for (const id of w.recent.slice(0, 8)) {
      const note = getNote(w, id);
      if (note) { items.push(page(note, "Recent", path(note))); continue; }
      const t = getTask(w, id);
      if (t) items.push(task(t, "Recent"));
    }
  } else {
    for (const note of w.notes) {
      const s = fuzzyScore(titleOf(note), q);
      if (s !== null) { items.push({ ...page(note, "Pages", path(note)), score: s + (note.favorite ? 30 : 0) }); continue; }
      const snippet = fuzzySnippet(notePlainText(note), q);
      if (snippet) items.push({ ...page(note, "Pages", snippet), score: 150 });
    }
    for (const t of w.tasks) {
      if (taskDone(t)) continue;
      const s = fuzzyScore(t.title, q);
      if (s !== null) items.push({ ...task(t, "Tasks"), score: s });
    }
    items.push(item({ id: "create-page", group: "Create", title: `New page “${q}”`, icon: { icon: FilePlus, color: "var(--accent)" }, run: () => newPageWith((p) => { p.title = q; }) }));
    items.push(item({ id: "create-task", group: "Create", title: `New task “${q}”`, subtitle: "Dates and times in the words are understood, like “Fri 3pm”", icon: { icon: ListChecks, color: tint("green") },
      run: () => { const t = addTask(q); if (t) n.patch({ openTask: t.id }); } }));
    items.push(item({ id: "search-all", group: "Create", title: `Search everything for “${q}”`, icon: { icon: Search, color: tint("secondary") }, hint: "Ctrl+F", run: () => n.patch({ query: q, searching: true, settings: false }) }));
    items.push(item({ id: "ask-ai", group: "Create", title: `Ask Plume AI: “${q}”`, icon: { icon: Sparkles, color: tint("purple") }, run: () => n.ask(q) }));
  }

  for (const p of mainPlaces(w, visibleSlots(useSidebarLayout.getState()))) {
    items.push(item({ id: `go-${p.title}`, group: "Go to", title: p.title, icon: { icon: p.icon, color: p.tint }, run: () => go(p.section) }));
  }
  items.push(item({ id: "go-trash", group: "Go to", title: "Trash", subtitle: w.trash.length === 0 ? "" : w.trash.length === 1 ? "1 page" : `${w.trash.length} pages`, icon: { icon: Trash2, color: tint("secondary") }, run: () => go({ kind: "trash" }) }));
  for (const db of w.databases) items.push(item({ id: `db-${db.id}`, group: "Databases", title: db.name || "Untitled", subtitle: `${db.records.length} records`, icon: { icon: Table2, color: tint("teal") }, run: () => go({ kind: "database", id: db.id }) }));
  for (const f of w.folders) items.push(item({ id: `folder-${f.id}`, group: "Folders", title: f.name, icon: { emoji: f.icon }, run: () => go({ kind: "folder", id: f.id }) }));
  for (const t of w.tags) items.push(item({ id: `tag-${t.id}`, group: "Tags", title: t.name, icon: { icon: Hash, color: tint(t.color) }, run: () => go({ kind: "tag", id: t.id }) }));
  items.push(...actions(w));
  return items;
}

function actions(w: Workspace): PaletteItem[] {
  const n = nav();
  const list: PaletteItem[] = [item({ id: "new-page", group: "Actions", title: "New page", icon: { icon: SquarePen, color: "var(--accent)" }, hint: "Ctrl+N", run: () => n.newNote() })];
  const open = n.section.kind === "notes" ? getNote(w, n.openNote) : undefined;
  if (open) {
    const id: UUID = open.id;
    list.push(item({ id: "new-sub", group: "Actions", title: `New page inside “${titleOf(open)}”`, icon: { icon: FilePlus, color: "var(--accent)" }, run: () => n.newNote({ parent: id }) }));
    list.push(item({ id: "fav", group: "Actions", title: open.favorite ? "Remove from Favorites" : "Add to Favorites", icon: { icon: Star, color: tint("yellow") }, run: () => editNote(id, (x) => { x.favorite = !x.favorite; }) }));
    list.push(item({ id: "dup", group: "Actions", title: "Duplicate this page", icon: { icon: Copy, color: tint("secondary") },
      run: () => { let c: UUID | undefined; useWorkspace.getState().update((d) => { c = duplicateNote(d, id)?.id; }); if (c) n.openNoteById(c); } }));
    list.push(item({ id: "trash-page", group: "Actions", title: "Move this page to Trash", icon: { icon: Trash2, color: tint("red") }, run: () => { n.patch({ openNote: null }); trashPage(id); } }));
  }
  list.push(item({ id: "gallery", group: "Actions", title: "Browse templates", icon: { icon: LayoutGrid, color: tint("pink") }, run: () => go({ kind: "templates" }) }));
  for (const t of NOTE_TEMPLATES) {
    list.push(item({ id: `tpl-${t}`, group: "Actions", title: `New page: ${noteTemplateTitle(t)}`, icon: { emoji: noteTemplateIcon(t) }, run: () => newPageWith((p) => { applyNoteTemplate(t, p); }) }));
  }
  for (const saved of w.templates) {
    list.push(item({ id: `mytpl-${saved.id}`, group: "Actions", title: `New page: ${titleOf(saved)}`, subtitle: "Your template", icon: { emoji: saved.icon }, run: () => newPageWith((p) => applyTemplateNote(saved, p)) }));
  }
  const theme = usePrefs.getState().theme;
  const T = THEME_META[theme] ?? THEME_META.system;
  list.push(
    item({ id: "shortcuts", group: "Actions", title: "Keyboard shortcuts", icon: { icon: Keyboard, color: tint("secondary") }, hint: "Ctrl+/", run: () => n.patch({ shortcuts: true }) }),
    item({ id: "ask", group: "Actions", title: "Ask Plume AI", icon: { icon: Sparkles, color: tint("purple") }, hint: "Ctrl+K", run: () => n.patch({ showAsk: true }) }),
    item({ id: "sidebar", group: "Actions", title: n.hideSidebar ? "Show sidebar" : "Hide sidebar", icon: { icon: PanelLeft, color: tint("secondary") }, hint: "Ctrl+\\", run: () => n.patch({ hideSidebar: !n.hideSidebar }) }),
    item({ id: "inbox", group: "Actions", title: n.showInbox ? "Hide the inbox" : "Show the inbox", icon: { icon: Inbox, color: tint("secondary") }, run: () => n.patch({ showInbox: !n.showInbox }) }),
    item({ id: "theme", group: "Actions", title: `Change appearance (now ${T.title})`, icon: { icon: T.icon, color: tint("secondary") }, run: () => usePrefs.getState().set({ theme: T.next }) }),
    item({ id: "settings", group: "Actions", title: "Settings", icon: { icon: Settings, color: tint("secondary") }, hint: "Ctrl+,", run: () => n.openSettings() }),
  );
  return list;
}

function IconView({ icon }: { icon: Icon }): ReactNode {
  if ("emoji" in icon) return icon.emoji;
  const I = icon.icon;
  return <I size={16} color={icon.color} />;
}

export function Palette() {
  const ws = useWorkspace((s) => s.ws);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const q = query.trim();
  const items = useMemo(() => rankPalette(buildItems(ws, q), q), [ws, q]);
  const close = () => nav().patch({ palette: false });

  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => { setChosen(0); }, [q]);
  useLayoutEffect(() => { list.current?.querySelector(`[data-i="${chosen}"]`)?.scrollIntoView({ block: "nearest" }); }, [chosen]);

  const run = (i: number) => {
    const it = items[i];
    if (!it) return;
    close();
    setTimeout(it.run, 0);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setChosen((c) => Math.min(c + 1, Math.max(0, items.length - 1))); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setChosen((c) => Math.max(c - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); run(chosen); }
  };

  return (
    <div className="pal-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="pal" role="dialog" aria-label="Search or jump to" onKeyDown={onKey}>
        <div className="pal-in">
          <Search size={18} />
          <input ref={input} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search pages, tasks, or type a command…" aria-label="Search" />
          <span className="pal-key">esc</span>
        </div>
        <div className="pal-list" ref={list}>
          {items.map((it, i) => (
            <div key={it.id}>
              {(i === 0 || items[i - 1]!.group !== it.group) && <div className={cx("pal-group", i === 0 && "first")}>{it.group}</div>}
              <div className={cx("pal-row", i === chosen && "on")} data-i={i} onMouseMove={() => { if (chosen !== i) setChosen(i); }} onClick={() => run(i)}>
                <span className="ic"><IconView icon={it.icon} /></span>
                <span className="txt"><div className="t">{it.title}</div>{it.subtitle && <div className="s">{it.subtitle}</div>}</span>
                {it.hint && <span className="h">{it.hint}</span>}
                {i === chosen && <CornerDownLeft size={13} style={{ color: "var(--text-2)" }} />}
              </div>
            </div>
          ))}
          {items.length === 0 && <div className="pal-none">Nothing matches “{query}”</div>}
        </div>
        <div className="pal-foot">
          <span><span className="k">↑↓</span>move</span><span><span className="k">↵</span>open</span><span><span className="k">esc</span>close</span>
          <span className="grow" />
          <span>{items.length} results</span>
        </div>
      </div>
    </div>
  );
}
