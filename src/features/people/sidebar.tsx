// The sidebar parts that live in Teamspaces.swift: the Teamspaces group (workspaces and their shared pages) and customizing
// the sidebar (order and hidden places). The shell's sidebar renders these.
import { useEffect, useState, type DragEvent, type ReactNode } from "react";
import {
  Building2, ChevronDown, ChevronRight, Clock, Eye, EyeOff, Folder, GripVertical, Hash, House, Layers, Library, Lock, Plus, Sparkles, Sun, Table, Users,
} from "lucide-react";
import { create } from "zustand";
import { Button, cx, useMenu } from "@/ui";
import { usePrefs } from "@/store/prefs";
import { useNav } from "@/store/nav";
import { useWorkspace } from "@/store/workspace";
import { account, useAccount } from "./account";
import { teamspaces, useTeamspaces } from "./teamspaces";
import { DEFAULT_HIDDEN, SIDEBAR_SLOTS, SLOT_TITLES, moveSlot, normalizeHidden, normalizeOrder, pageUUID, teamChildren, teamRoots, type SidebarSlot, type SpaceSummary, type TeamPage } from "./model";

/** The drag type of a page in the sidebar: dataTransfer.setData(PAGE_DRAG_TYPE, noteId). Drop one on a workspace to share it. */
export const PAGE_DRAG_TYPE = "application/x-plume-page";
const draggedPage = (e: DragEvent): string | null => e.dataTransfer.getData(PAGE_DRAG_TYPE) || null;
const carriesPage = (e: DragEvent) => e.dataTransfer.types.includes(PAGE_DRAG_TYPE);

// ---------------------------------------------------------------- the Teamspaces group

/**
 * The sidebar's Teamspaces group: shown when signed in with at least one workspace. Folding uses useNav.foldedGroups
 * ("Teamspaces" for the group, "space:<id>" for a workspace); page rows expand with useNav.expanded. Starts the sync.
 */
export function TeamspacesGroup() {
  const signedIn = useAccount((s) => s.signedIn);
  const spaces = useAccount((s) => s.me?.spaces ?? EMPTY);
  const problem = useTeamspaces((s) => s.problem);
  const folded = useNav((s) => s.foldedGroups.includes("Teamspaces"));
  const toggleGroup = useNav((s) => s.toggleGroup);
  useEffect(() => { if (signedIn) teamspaces.start(); }, [signedIn]);
  if (!signedIn || !spaces.length) return null;
  return (
    <div className="pp-side">
      <SidebarGroupHeader title="Teamspaces" folded={folded} onToggle={() => toggleGroup("Teamspaces")}
        accessory={<button type="button" className="pp-side-add" title="New workspace" aria-label="New workspace" onClick={() => useNav.getState().go({ kind: "people" })}><Plus size={13} /></button>} />
      {!folded && <>
        {spaces.map((s) => <TeamspaceRow key={s.id} space={s} />)}
        {problem && <div className="pp-side-problem">{problem}</div>}
      </>}
    </div>
  );
}
const EMPTY: SpaceSummary[] = [];

/** A group's name in capitals; click it to fold the group shut or open it again (WorkspaceSidebar.swift GroupHeader). */
export function SidebarGroupHeader({ title, folded, onToggle, accessory }: { title: string; folded: boolean; onToggle: () => void; accessory?: ReactNode }) {
  return (
    <div className="pp-side-header">
      <button type="button" className="pp-side-header-btn" onClick={onToggle} title={folded ? `Show ${title.toLowerCase()}` : `Hide ${title.toLowerCase()}`}>
        <span>{title.toUpperCase()}</span>
        <span className={cx("pp-side-chev", folded && "shown")}>{folded ? <ChevronRight size={10} /> : <ChevronDown size={10} />}</span>
      </button>
      {accessory && <span className="pp-side-acc">{accessory}</span>}
    </div>
  );
}

function TeamspaceRow({ space }: { space: SpaceSummary }) {
  const key = "space:" + space.id;
  const open = useNav((s) => !s.foldedGroups.includes(key));
  const list = useTeamspaces((s) => s.pages[space.id]);
  const [target, setTarget] = useState(false);
  const [menu, openMenu] = useMenu(() => [
    { label: "New Page", onSelect: () => teamspaces.newPage(space.id) },
    { label: "Members and Settings", onSelect: () => account.openSpace(space.id) },
  ]);
  const roots = teamRoots(list ?? []);
  return (
    <div>
      <div className={cx("pp-side-row", target && "target")} role="button" tabIndex={0} onClick={() => useNav.getState().toggleGroup(key)}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); useNav.getState().toggleGroup(key); } }}
        onContextMenu={openMenu}
        onDragOver={(e) => { if (carriesPage(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setTarget(true); } }}
        onDragLeave={() => setTarget(false)}
        onDrop={(e) => { setTarget(false); const id = draggedPage(e); if (id) { e.preventDefault(); void teamspaces.share(id.toUpperCase(), space.id); } }}>
        <span className="pp-side-icon">{space.icon}</span>
        <span className="pp-ellipsis pp-side-name">{space.name}</span>
        <span className="pp-side-hover pp-side-chev"><ChevronRight size={10} style={{ transform: open ? "rotate(90deg)" : undefined }} /></span>
        <span className="grow" />
        <button type="button" className="pp-side-add pp-side-hover" title={`New page in ${space.name}`} aria-label={`New page in ${space.name}`}
          onClick={(e) => { e.stopPropagation(); teamspaces.newPage(space.id); }}><Plus size={13} /></button>
      </div>
      {open && <>
        {roots.map((p) => <TeamPageRow key={p.id} page={p} space={space.id} list={list ?? []} depth={1} />)}
        {!roots.length && <div className="pp-side-empty">No pages yet. Drag a page here, or click +.</div>}
      </>}
      {menu}
    </div>
  );
}

function TeamPageRow({ page, space, list, depth }: { page: TeamPage; space: string; list: TeamPage[]; depth: number }) {
  const id = pageUUID(page.id);
  const local = useWorkspace((s) => (id ? s.ws.notes.find((n) => n.id === id) : undefined));
  const open = useNav((s) => !!id && s.expanded.includes(id));
  const on = useNav((s) => s.section.kind === "notes" && !!id && s.openNote === id && !s.searching && !s.settings);
  const kids = teamChildren(list, page.id);
  const [menu, openMenu] = useMenu(() => id ? [
    { label: "Add Page Inside", onSelect: () => teamspaces.newPage(space, id) },
    { separator: true },
    { label: "Make Private (take out of the workspace)", onSelect: () => void teamspaces.makePrivate(id) },
  ] : []);
  const title = local?.title ?? page.title;
  return (
    <div>
      <div className={cx("pp-side-row page", on && "on")} style={{ paddingLeft: 2 + depth * 14 }} role="button" tabIndex={0}
        onClick={() => void teamspaces.open(page, space)} onKeyDown={(e) => { if (e.key === "Enter") void teamspaces.open(page, space); }}
        onContextMenu={openMenu} draggable={!!id && !!local} onDragStart={(e) => { if (id) e.dataTransfer.setData(PAGE_DRAG_TYPE, id); }}>
        <button type="button" className="pp-side-disclose" style={{ opacity: kids.length ? 1 : 0 }} disabled={!kids.length} aria-label={open ? "Collapse" : "Expand"}
          onClick={(e) => { e.stopPropagation(); if (id) useNav.getState().toggleExpanded(id); }}>
          <ChevronRight size={11} style={{ transform: open ? "rotate(90deg)" : undefined }} />
        </button>
        <span className="pp-side-pageicon">{local?.icon ?? (page.icon || "📝")}</span>
        <span className="pp-ellipsis grow">{title || "Untitled"}</span>
        {id && <button type="button" className="pp-side-add pp-side-hover" title="Add a page inside" aria-label="Add a page inside"
          onClick={(e) => { e.stopPropagation(); teamspaces.newPage(space, id); }}><Plus size={13} /></button>}
      </div>
      {open && kids.map((k) => <TeamPageRow key={k.id} page={k} space={space} list={list} depth={depth + 1} />)}
      {menu}
    </div>
  );
}

// ---------------------------------------------------------------- customizing the sidebar

export const SLOT_ICONS: Record<SidebarSlot, typeof House> = {
  home: House, today: Sun, work: Layers, planner: Sparkles, library: Library, people: Users, recent: Clock,
  teamspaces: Building2, private: Lock, databases: Table, folders: Folder, tags: Hash,
};

interface LayoutStore {
  order: SidebarSlot[];
  hidden: SidebarSlot[];
  setOrder: (o: SidebarSlot[]) => void;
  toggle: (slot: SidebarSlot) => void;
  reset: () => void;
}
const ORDER_KEY = "sidebar.order", HIDDEN_KEY = "sidebar.hidden";
const fromPrefs = () => {
  const x = usePrefs.getState().extra;
  return { order: normalizeOrder(x[ORDER_KEY] as string[] | undefined), hidden: normalizeHidden(x[HIDDEN_KEY] as string[] | undefined) };
};
/**
 * The sidebar's order and what's hidden, kept on this PC (prefs extra "sidebar.order" / "sidebar.hidden").
 * `visibleSlots(state)` gives the slots to draw, in order.
 */
export const useSidebarLayout = create<LayoutStore>((set, get) => ({
  ...fromPrefs(),
  setOrder: (order) => { set({ order }); usePrefs.getState().setExtra(ORDER_KEY, order); },
  toggle: (slot) => {
    const hidden = get().hidden.includes(slot) ? get().hidden.filter((s) => s !== slot) : [...get().hidden, slot];
    set({ hidden }); usePrefs.getState().setExtra(HIDDEN_KEY, hidden);
  },
  reset: () => {
    set({ order: [...SIDEBAR_SLOTS], hidden: [...DEFAULT_HIDDEN] });
    usePrefs.getState().setExtra(ORDER_KEY, [...SIDEBAR_SLOTS]); usePrefs.getState().setExtra(HIDDEN_KEY, [...DEFAULT_HIDDEN]);
  },
}));
// another window changed it
usePrefs.subscribe((s, prev) => {
  if (s.extra[ORDER_KEY] !== prev.extra[ORDER_KEY] || s.extra[HIDDEN_KEY] !== prev.extra[HIDDEN_KEY]) useSidebarLayout.setState(fromPrefs());
});
export const visibleSlots = (s: { order: SidebarSlot[]; hidden: SidebarSlot[] }) => s.order.filter((x) => !s.hidden.includes(x));
export const useVisibleSlots = () => { const order = useSidebarLayout((s) => s.order); const hidden = useSidebarLayout((s) => s.hidden); return visibleSlots({ order, hidden }); };

/** Drag rows to reorder them; the eye hides or shows one. Done goes back. Shown in place of the sidebar's contents. */
export function SidebarCustomizer({ onDone }: { onDone: () => void }) {
  const { order, hidden, setOrder, toggle, reset } = useSidebarLayout();
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  useEffect(() => { const h = (e: KeyboardEvent) => { if (e.key === "Enter" && !(e.target instanceof HTMLInputElement)) onDone(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [onDone]);
  return (
    <div className="pp-custom">
      <div className="pp-custom-title">Customize sidebar</div>
      <div className="pp-small muted" style={{ padding: "0 16px 6px" }}>Drag to reorder. Click the eye to hide or show.</div>
      <div className="pp-custom-list">
        {order.map((slot, i) => {
          const off = hidden.includes(slot);
          const Icon = SLOT_ICONS[slot];
          return (
            <div key={slot} className={cx("pp-custom-row", over === i && dragging !== null && dragging !== i && "over")} draggable
              onDragStart={(e) => { setDragging(i); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", slot); }}
              onDragOver={(e) => { if (dragging !== null) { e.preventDefault(); setOver(i); } }}
              onDrop={(e) => { e.preventDefault(); if (dragging !== null && dragging !== i) setOrder(moveSlot(order, dragging, i)); setDragging(null); setOver(null); }}
              onDragEnd={() => { setDragging(null); setOver(null); }}>
              <GripVertical size={14} className="faint" />
              <Icon size={15} className={off ? "faint" : "muted"} />
              <span className={cx("grow", off && "faint")}>{SLOT_TITLES[slot]}</span>
              <button type="button" className="iconbtn" title={off ? `Show ${SLOT_TITLES[slot]}` : `Hide ${SLOT_TITLES[slot]}`} aria-label={off ? `Show ${SLOT_TITLES[slot]}` : `Hide ${SLOT_TITLES[slot]}`} onClick={() => toggle(slot)}>
                {off ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          );
        })}
      </div>
      <div className="pp-vstack" style={{ gap: 6, padding: 12 }}>
        <Button variant="primary" size="lg" style={{ justifyContent: "center" }} onClick={onDone}>Done</Button>
        <button type="button" className="pp-link pp-small" style={{ alignSelf: "center" }} onClick={reset}>Reset to default</button>
      </div>
    </div>
  );
}
