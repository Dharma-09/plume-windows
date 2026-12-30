// Port of Sources/Plume/WorkspaceSidebar.swift: the sidebar (places, groups, page tree, folders, tags, databases),
// the icon rail it becomes when hidden, and its header and Today card. Customize sidebar, the slot order, the Teamspaces group
// and which pages are shared come from features/people (Teamspaces.swift).
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import plumeLogo from "@/assets/plume-logo.png";
import { ChevronRight, ChevronDown, ChevronsLeft, Clock, PanelLeft, Plus, Search, SquarePen, MoreHorizontal, Table2, Hash, Sparkle, Inbox, Trash2, Settings } from "lucide-react";
import type { Note, UUID, Workspace } from "@/core/types";
import { childrenOf, deleteFolder, deleteTag, duplicateNote, isInside, itemsInFolder, taskDone, tasksOn, capitalizeFirst } from "@/core";
import { useWorkspace } from "@/store/workspace";
import { useNav, sameSection, type Section } from "@/store/nav";
import { usePrefs } from "@/store/prefs";
import { cx, Menu, anchorOf, type Anchor, type MenuEntry } from "@/ui";
import { CalendarSidebarSection, CalendarSidebarMini } from "@/features/calendar";
import { TeamspacesGroup, SidebarCustomizer, useVisibleSlots, useTeamspaces, spaceOf, SLOT_ICONS, PAGE_DRAG_TYPE, type SidebarSlot } from "@/features/people";
import { databaseTemplateEntries } from "@/features/databases";
import { mainPlaces, tileColor, tint, workPlaces, THEME_META, type Place } from "./places";
import { addFolder, addTag, editNote, trashPage } from "./ops";
import { SidebarFooter } from "./SidebarFooter";

const PAGE_LIMIT = 12;
const PAGE_DRAG = PAGE_DRAG_TYPE;
const go = (section: Section) => useNav.getState().go(section);
const newPage = (o?: { folder?: UUID; tag?: UUID; parent?: UUID }) => useNav.getState().newNote(o);
const title = (n: { title: string }) => n.title || "Untitled";

/** A menu anchored at a point, opened by a button or a right-click. */
function useAnchoredMenu() {
  const [state, setState] = useState<{ anchor: Anchor; entries: MenuEntry[] } | null>(null);
  const node = state ? <Menu anchor={state.anchor} entries={state.entries} onClose={() => setState(null)} /> : null;
  const open = (e: React.MouseEvent, entries: MenuEntry[]) => {
    e.preventDefault(); e.stopPropagation();
    setState({ anchor: e.type === "contextmenu" ? { x: e.clientX, y: e.clientY } : anchorOf(e.currentTarget as Element), entries });
  };
  return [node, open] as const;
}

export function useIsOn(section: Section) {
  return useNav((s) => (sameSection(s.section, section) || (section.kind === "today" && s.section.kind === "upcoming")) && !s.searching && !s.settings);
}

// ---------------- rows ----------------

function NavRow({ place, pill, tile, emoji, indent, onContextMenu }: { place: Place; pill?: string; tile?: boolean; emoji?: string; indent?: boolean; onContextMenu?: (e: React.MouseEvent) => void }) {
  const on = useIsOn(place.section);
  const Icon = place.icon;
  return (
    <button type="button" className={cx("sb-row", on && "on")} style={indent ? { paddingLeft: 26 } : undefined} onClick={() => go(place.section)} onContextMenu={onContextMenu}>
      {emoji ? <span className="ic">{emoji}</span> : tile ? <span className="sb-tile" style={{ background: place.tint }}><Icon size={11} strokeWidth={2.4} /></span> : <span className="ic" style={{ color: place.tint }}><Icon size={16} /></span>}
      <span className="title">{place.title}</span>
      {pill && <span className="sb-pill"><Sparkle size={8} strokeWidth={3} />{pill}</span>}
      {place.count > 0 && <span className="count">{place.count}</span>}
    </button>
  );
}

/** A row that folds the rows under it open and shut, with a chevron like a page with sub-pages. */
function FoldRow({ title, icon, open, onToggle }: { title: string; icon: ReactNode; open: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="sb-row" style={{ paddingLeft: 2, gap: 4 }} onClick={onToggle} aria-label={open ? `Collapse ${title}` : `Expand ${title}`}>
      <span className={cx("chev", open && "open")}><ChevronRight size={11} strokeWidth={2.6} /></span>
      <span className="ic">{icon}</span>
      <span className="title" style={{ paddingLeft: 4 }}>{title}</span>
    </button>
  );
}

/** A group's name; click it to fold the group shut or open it again. */
function GroupHeader({ title, children, onDrop }: { title: string; children?: ReactNode; onDrop?: (id: UUID) => void }) {
  const folded = useNav((s) => s.foldedGroups.includes(title));
  const [target, setTarget] = useState(false);
  const dropProps = onDrop ? {
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes(PAGE_DRAG)) { e.preventDefault(); setTarget(true); } },
    onDragLeave: () => setTarget(false),
    onDrop: (e: DragEvent) => { setTarget(false); const id = e.dataTransfer.getData(PAGE_DRAG); if (id) { e.preventDefault(); onDrop(id); } },
  } : {};
  return (
    <div className={cx("sb-group", target && "target")} {...dropProps}>
      <button type="button" className="name" title={folded ? `Show ${title.toLowerCase()}` : `Hide ${title.toLowerCase()}`} onClick={() => useNav.getState().toggleGroup(title)}>
        {title}
        <span className={cx("fold", folded && "shown")}>{folded ? <ChevronRight size={10} strokeWidth={3} /> : <ChevronDown size={10} strokeWidth={3} />}</span>
      </button>
      <span className="acc">{children}</span>
    </div>
  );
}

function AddButton({ help, onClick }: { help: string; onClick: (e: React.MouseEvent) => void }) {
  return <button type="button" className="sb-add" title={help} aria-label={help} onClick={onClick}><Plus size={13} strokeWidth={2.4} /></button>;
}

/** A sidebar row that does something rather than going somewhere. */
function ActionRow({ title, icon, onClick }: { title: string; icon: ReactNode; onClick: () => void }) {
  return <button type="button" className="sb-row quiet" onClick={onClick}><span className="ic">{icon}</span><span className="title">{title}</span></button>;
}

function RenameField({ initial, onDone }: { initial: string; onDone: (name: string | null) => void }) {
  const [text, setText] = useState(initial);
  const done = useRef(false);
  const finish = (name: string | null) => { if (done.current) return; done.current = true; onDone(name === null ? null : name.trim() || null); };
  return (
    <input className="input sb-rename" autoFocus placeholder="Name" value={text} onChange={(e) => setText(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => { if (e.key === "Enter") finish(text); else if (e.key === "Escape") { e.stopPropagation(); finish(null); } }}
      onBlur={() => finish(text)} />
  );
}

// ---------------- the page tree ----------------

function PageTreeRow({ note, depth }: { note: Note; depth: number }) {
  const ws = useWorkspace((s) => s.ws);
  const open = useNav((s) => s.expanded.includes(note.id));
  const on = useNav((s) => s.section.kind === "notes" && s.openNote === note.id && !s.searching && !s.settings);
  const [target, setTarget] = useState(false);
  const [menu, openMenu] = useAnchoredMenu();
  const kids = childrenOf(ws, note.id).sort((a, b) => a.created.localeCompare(b.created));
  const update = useWorkspace.getState().update;

  const entries = (): MenuEntry[] => [
    { label: "Add Page Inside", onSelect: () => newPage({ parent: note.id }) },
    { label: note.favorite ? "Remove from Favorites" : "Add to Favorites", onSelect: () => editNote(note.id, (n) => { n.favorite = !n.favorite; }) },
    { label: "Duplicate", onSelect: () => { let id: UUID | undefined; update((w) => { id = duplicateNote(w, note.id)?.id; }); if (id) useNav.getState().openNoteById(id); } },
    ...(note.parent ? [{ label: "Move to Top Level", onSelect: () => editNote(note.id, (n) => { n.parent = null; }) }] : []),
    { separator: true },
    { label: "Move to Trash", danger: true, onSelect: () => { if (useNav.getState().openNote === note.id) useNav.getState().patch({ openNote: null }); trashPage(note.id); } },
  ];

  return (
    <>
      <div
        className={cx("sb-row", on && "on", target && "target")}
        style={{ paddingLeft: 2 + depth * 14, gap: 4 }}
        draggable
        onDragStart={(e) => { e.dataTransfer.setData(PAGE_DRAG, note.id); e.dataTransfer.setData("text/plain", title(note)); e.dataTransfer.effectAllowed = "move"; }}
        onDragOver={(e) => { if (e.dataTransfer.types.includes(PAGE_DRAG)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setTarget(true); } }}
        onDragLeave={() => setTarget(false)}
        onDrop={(e) => {
          setTarget(false);
          const id = e.dataTransfer.getData(PAGE_DRAG);
          // drag a page onto another to put it inside
          const w = useWorkspace.getState().ws;
          if (!id || isInside(w, note.id, id)) return;
          e.preventDefault();
          editNote(id, (n) => { n.parent = note.id; });
          if (!useNav.getState().expanded.includes(note.id)) useNav.getState().toggleExpanded(note.id);
        }}
        onClick={() => useNav.getState().openNoteById(note.id)}
        onContextMenu={(e) => openMenu(e, entries())}
      >
        <button type="button" className={cx("chev", open && "open", kids.length === 0 && "none")} aria-label={open ? "Collapse" : "Expand"}
          onClick={(e) => { e.stopPropagation(); useNav.getState().toggleExpanded(note.id); }}><ChevronRight size={11} strokeWidth={2.6} /></button>
        <span className="ic">{note.icon}</span>
        <span className="title">{title(note)}</span>
        <button type="button" className="plus" title="Add a page inside" aria-label="Add a page inside" onClick={(e) => { e.stopPropagation(); newPage({ parent: note.id }); }}><Plus size={12} strokeWidth={2.4} /></button>
      </div>
      {open && kids.length > 0 && (
        // the thread that ties sub-pages to their page, as in an outline
        <div className="sb-nest" style={{ ["--thread" as string]: `${9 + depth * 14}px` }}>
          {kids.map((k) => <PageTreeRow key={k.id} note={k} depth={depth + 1} />)}
        </div>
      )}
      {menu}
    </>
  );
}

// ---------------- groups ----------------

function WorkGroup({ ws }: { ws: Workspace }) {
  const open = useNav((s) => !s.foldedGroups.includes("Workspace"));
  const items = workPlaces(ws);
  const Icon = SLOT_ICONS.work;
  return (
    <>
      <FoldRow title="Workspace" icon={<Icon size={16} color={tint("indigo")} />} open={open} onToggle={() => useNav.getState().toggleGroup("Workspace")} />
      {open && <div className="sb-nest">{items.map((p) => <NavRow key={p.title} place={p} indent />)}</div>}
    </>
  );
}

function PrivateGroup({ ws }: { ws: Workspace }) {
  const folded = useNav((s) => s.foldedGroups.includes("Private"));
  useTeamspaces((s) => s.shared);   // re-render when pages are shared or unshared
  const roots = childrenOf(ws, null).filter((n) => spaceOf(n.id) === undefined).sort((a, b) => b.created.localeCompare(a.created));
  return (
    <>
      <GroupHeader title="Private" onDrop={(id) => { if (useWorkspace.getState().ws.notes.find((n) => n.id === id)?.parent) editNote(id, (n) => { n.parent = null; }); }}>
        <AddButton help="New page" onClick={() => newPage()} />
      </GroupHeader>
      {!folded && (
        <div className="sb-list">
          {roots.slice(0, PAGE_LIMIT).map((n) => <PageTreeRow key={n.id} note={n} depth={0} />)}
          {roots.length > PAGE_LIMIT && <ActionRow title="View all" icon={<MoreHorizontal size={15} />} onClick={() => go({ kind: "library" })} />}
          {roots.length === 0 && <div className="sb-empty">No pages yet</div>}
        </div>
      )}
    </>
  );
}

function DatabasesGroup({ ws }: { ws: Workspace }) {
  const folded = useNav((s) => s.foldedGroups.includes("Databases"));
  const [menu, openMenu] = useAnchoredMenu();
  const templates = (): MenuEntry[] => databaseTemplateEntries();
  return (
    <>
      <GroupHeader title="Databases"><AddButton help="New database from template" onClick={(e) => openMenu(e, templates())} /></GroupHeader>
      {!folded && <div className="sb-list">{ws.databases.map((db) => (
        <NavRow key={db.id} tile place={{ section: { kind: "database", id: db.id }, title: db.name || "Untitled", icon: Table2, tint: tileColor(db.name), count: db.records.length }} />
      ))}</div>}
      {menu}
    </>
  );
}

const FOLDER_ICONS = ["📁", "💼", "🏠", "🎓", "💡", "🛒", "✈️", "💪", "🎨", "📚"];
const TAG_MENU_COLORS = ["blue", "green", "orange", "pink", "purple", "teal", "red", "yellow", "gray"];

function FoldersGroup({ ws }: { ws: Workspace }) {
  const folded = useNav((s) => s.foldedGroups.includes("Folders"));
  const renaming = useNav((s) => s.renaming);
  const [menu, openMenu] = useAnchoredMenu();
  const update = useWorkspace.getState().update;
  return (
    <>
      <GroupHeader title="Folders">
        <AddButton help="New folder" onClick={() => { const id = addFolder("New Folder"); useNav.getState().go({ kind: "folder", id }); useNav.getState().patch({ renaming: id }); }} />
      </GroupHeader>
      {!folded && <div className="sb-list">{ws.folders.map((f) => {
        if (renaming === f.id) return <RenameField key={f.id} initial={f.name} onDone={(name) => { if (name) update((w) => { const x = w.folders.find((y) => y.id === f.id); if (x) x.name = name; }); useNav.getState().patch({ renaming: null }); }} />;
        const items = itemsInFolder(ws, f.id);
        const entries = (): MenuEntry[] => [
          { label: "Rename", onSelect: () => useNav.getState().patch({ renaming: f.id }) },
          { header: "Icon" },
          ...FOLDER_ICONS.map((icon) => ({ label: icon, checked: f.icon === icon, onSelect: () => update((w) => { const x = w.folders.find((y) => y.id === f.id); if (x) x.icon = icon; }) })),
          { separator: true },
          { label: "New Note in Folder", onSelect: () => newPage({ folder: f.id }) },
          { separator: true },
          { label: "Delete Folder", danger: true, onSelect: () => { update((w) => { deleteFolder(w, f.id); }); const s = useNav.getState().section; if (s.kind === "folder" && s.id === f.id) go({ kind: "today" }); } },
        ];
        return <NavRow key={f.id} emoji={f.icon} onContextMenu={(e) => openMenu(e, entries())}
          place={{ section: { kind: "folder", id: f.id }, title: f.name, icon: Hash, tint: tint("secondary"), count: items.tasks.filter((t) => !taskDone(t)).length + items.notes.length }} />;
      })}</div>}
      {menu}
    </>
  );
}

function TagsGroup({ ws }: { ws: Workspace }) {
  const folded = useNav((s) => s.foldedGroups.includes("Tags"));
  const renaming = useNav((s) => s.renaming);
  const [menu, openMenu] = useAnchoredMenu();
  const update = useWorkspace.getState().update;
  return (
    <>
      <GroupHeader title="Tags">
        <AddButton help="New tag" onClick={() => { const id = addTag(`New Tag ${useWorkspace.getState().ws.tags.length + 1}`); useNav.getState().patch({ renaming: id }); }} />
      </GroupHeader>
      {!folded && <div className="sb-list">{ws.tags.map((t) => {
        if (renaming === t.id) return <RenameField key={t.id} initial={/^New Tag \d+$/.test(t.name) ? "" : t.name} onDone={(name) => { if (name) update((w) => { const x = w.tags.find((y) => y.id === t.id); if (x) x.name = name; }); useNav.getState().patch({ renaming: null }); }} />;
        const entries = (): MenuEntry[] => [
          { label: "Rename", onSelect: () => useNav.getState().patch({ renaming: t.id }) },
          { header: "Colour" },
          ...TAG_MENU_COLORS.map((c) => ({ label: capitalizeFirst(c), checked: t.color === c, icon: <span className="ap-swatch" style={{ background: tint(c), border: "none" }} />, onSelect: () => update((w) => { const x = w.tags.find((y) => y.id === t.id); if (x) x.color = c; }) })),
          { separator: true },
          { label: "Delete Tag", danger: true, onSelect: () => { update((w) => { deleteTag(w, t.id); }); const s = useNav.getState().section; if (s.kind === "tag" && s.id === t.id) go({ kind: "today" }); } },
        ];
        return <NavRow key={t.id} onContextMenu={(e) => openMenu(e, entries())} place={{ section: { kind: "tag", id: t.id }, title: t.name, icon: Hash, tint: tint(t.color), count: 0 }} />;
      })}</div>}
      {menu}
    </>
  );
}

function SlotView({ slot, ws }: { slot: SidebarSlot; ws: Workspace }) {
  switch (slot) {
    case "teamspaces": return <TeamspacesGroup />;
    case "private": return <PrivateGroup ws={ws} />;
    case "databases": return <DatabasesGroup ws={ws} />;
    case "folders": return <FoldersGroup ws={ws} />;
    case "tags": return <TagsGroup ws={ws} />;
    case "work": return <WorkGroup ws={ws} />;
    default: {
      const place = mainPlaces(ws, [slot])[0];
      return place ? <NavRow place={place} pill={place.section.kind === "planner" ? "AI" : undefined} /> : null;
    }
  }
}

// ---------------- header, Today card ----------------

/** Shows or hides the sidebar. Lives in the sidebar's header, or atop the icon rail when the sidebar is hidden. */
export function SidebarToggle({ rail }: { rail?: boolean }) {
  const hidden = useNav((s) => s.hideSidebar);
  const label = `${hidden ? "Show sidebar" : "Hide sidebar"} (Ctrl+\\)`;
  return rail
    ? <button type="button" className="rail-btn" title={label} aria-label={hidden ? "Show sidebar" : "Hide sidebar"} onClick={() => useNav.getState().patch({ hideSidebar: !hidden })}><PanelLeft size={16} /></button>
    : <button type="button" className="sb-toggle" title={label} aria-label={hidden ? "Show sidebar" : "Hide sidebar"} onClick={() => useNav.getState().patch({ hideSidebar: !hidden })}><ChevronsLeft size={13} strokeWidth={2.4} /></button>;
}

function SidebarHeader() {
  const onRecent = useIsOn({ kind: "recent" });
  return (
    <div className="sb-head">
      <img className="sb-logo" src={plumeLogo} alt="" draggable={false} />
      <span className="sb-name">Plume</span>
      <button type="button" className={cx("sb-hbtn", onRecent && "on")} title="Recent" aria-label="Recent" onClick={() => go({ kind: "recent" })}><Clock size={15} /></button>
      <button type="button" className="sb-hbtn" title="New page (Ctrl+N)" aria-label="New page" onClick={() => newPage()}><SquarePen size={15} /></button>
      <SidebarToggle />
    </div>
  );
}

/** How much of today's list is done, as a ring; opens Today. */
function TodayCard({ ws }: { ws: Workspace }) {
  const tasks = tasksOn(ws, new Date());
  const done = tasks.filter(taskDone).length, total = tasks.length;
  const part = total === 0 ? 0 : done / total;
  const r = 7.5, c = 2 * Math.PI * r;
  return (
    <button type="button" className="sb-card" title="Open Today" onClick={() => go({ kind: "today" })}>
      <svg width="18" height="18" viewBox="0 0 18 18" style={{ flex: "none" }}>
        <circle cx="9" cy="9" r={r} fill="none" stroke="var(--border-strong)" strokeWidth="3" />
        <circle cx="9" cy="9" r={r} fill="none" stroke="var(--t-orange)" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${c * part} ${c}`} transform="rotate(-90 9 9)" style={{ transition: "stroke-dasharray 0.3s ease-out" }} opacity={part > 0 ? 1 : 0} />
      </svg>
      <span className="grow">{total === 0 ? "Nothing due today" : `Today · ${done} of ${total} done`}</span>
      {total > 0 && <span className="pct">{Math.round(part * 100)}%</span>}
    </button>
  );
}

// ---------------- the sidebar ----------------

export function WorkSidebar() {
  const ws = useWorkspace((s) => s.ws);
  const slots = useVisibleSlots();
  const onCalendar = useNav((s) => s.section.kind === "calendar" && !s.settings);
  const [customizing, setCustomizing] = useState(false);
  return (
    <nav className="sb" aria-label="Sidebar">
      <SidebarHeader />
      {customizing ? <div className="sb-custom-host"><SidebarCustomizer onDone={() => setCustomizing(false)} /></div> : (
        <>
          <div className="sb-scroll">
            <button type="button" className="sb-search" onClick={() => useNav.getState().patch({ palette: true })}>
              <Search size={14} /><span className="grow">Search or jump to…</span><span className="key">Ctrl+P</span>
            </button>
            {slots.map((slot) => <SlotView key={slot} slot={slot} ws={ws} />)}
            {onCalendar && <div className="sb-cal"><CalendarSidebarSection /></div>}
          </div>
          {onCalendar && <CalendarSidebarMini />}
          <div className="sb-bottom">
            <TodayCard ws={ws} />
            <SidebarFooter onCustomize={() => setCustomizing(true)} />
          </div>
        </>
      )}
    </nav>
  );
}

// ---------------- the icon rail ----------------


function RailButton({ title, on, badge, onClick, children }: { title: string; on?: boolean; badge?: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" className={cx("rail-btn", on && "on")} title={title} aria-label={title} onClick={onClick}>{children}{badge && <span className="badge" />}</button>;
}

/** What the sidebar becomes when it is hidden: one column of icons, so every place is still a click away. */
export function IconRail() {
  const ws = useWorkspace((s) => s.ws);
  const slots = useVisibleSlots();
  const nav = useNav();
  const theme = usePrefs((s) => s.theme);
  const isOn = (s: Section) => (sameSection(nav.section, s) || (s.kind === "today" && nav.section.kind === "upcoming")) && !nav.searching && !nav.settings;
  const T = THEME_META[theme] ?? THEME_META.system;
  const ThemeIcon = T.icon;
  return (
    <nav className="rail" aria-label="Sidebar">
      <div className="rail-scroll">
        <SidebarToggle rail />
        <div className="rail-div" />
        <RailButton title="Search or jump to (Ctrl+P)" on={nav.palette} onClick={() => nav.patch({ palette: true })}><Search size={16} /></RailButton>
        <RailButton title="New page" onClick={() => newPage()}><SquarePen size={16} /></RailButton>
        <div className="rail-div" />
        {mainPlaces(ws, slots).map((p) => {
          const Icon = p.icon;
          return <RailButton key={p.title} title={p.title} on={isOn(p.section)} badge={p.section.kind === "today" && p.count > 0} onClick={() => go(p.section)}><Icon size={16} color={p.tint} /></RailButton>;
        })}
        {ws.databases.length > 0 && <div className="rail-div" />}
        {ws.databases.map((db) => <RailButton key={db.id} title={db.name || "Untitled"} on={isOn({ kind: "database", id: db.id })} onClick={() => go({ kind: "database", id: db.id })}><Table2 size={16} color={tint("teal")} /></RailButton>)}
        {ws.folders.length > 0 && <div className="rail-div" />}
        {ws.folders.map((f) => <RailButton key={f.id} title={f.name} on={isOn({ kind: "folder", id: f.id })} onClick={() => go({ kind: "folder", id: f.id })}>{f.icon}</RailButton>)}
      </div>
      <div className="rail-foot">
        <RailButton title={nav.showInbox ? "Hide the inbox" : "Show the inbox"} onClick={() => nav.patch({ showInbox: !nav.showInbox })}><Inbox size={16} color={nav.showInbox ? "var(--accent)" : undefined} /></RailButton>
        <RailButton title="Trash" on={isOn({ kind: "trash" })} onClick={() => go({ kind: "trash" })}><Trash2 size={16} /></RailButton>
        <RailButton title="Settings" onClick={() => nav.openSettings()}><Settings size={16} /></RailButton>
        <RailButton title={`Appearance: ${T.title}`} onClick={() => usePrefs.getState().set({ theme: T.next })}><ThemeIcon size={16} /></RailButton>
      </div>
    </nav>
  );
}

/** Keeps the open folder's rename field from lingering when the folder disappears. */
export function useRenameCleanup() {
  const ws = useWorkspace((s) => s.ws);
  const renaming = useNav((s) => s.renaming);
  useEffect(() => {
    if (renaming && !ws.folders.some((f) => f.id === renaming) && !ws.tags.some((t) => t.id === renaming)) useNav.getState().patch({ renaming: null });
  }, [ws, renaming]);
}
