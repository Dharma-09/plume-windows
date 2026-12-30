// Databases (Sources/Plume/DatabaseViews.swift): the database page, the linked database block inside notes, and the
// "new database from template" entries the sidebar's Databases group uses.
import { useState } from "react";
import { ArrowUpRight, Bell, BellOff, ChevronDown, Copy, Ellipsis, Plus, Table2, Trash2 } from "lucide-react";
import { DATABASE_TEMPLATES, databaseUsingTemplate, getDatabase, nowISO } from "@/core";
import type { DatabaseTemplate, DatabaseViewKind, UUID } from "@/core";
import { useWorkspace } from "@/store/workspace";
import { useNav } from "@/store/nav";
import { Button, IconButton, Menu, Popover, anchorOf, type Anchor, type MenuEntry } from "@/ui";
import { addDatabase, templateTitle } from "./logic";
import { RecordsView } from "./RecordsView";
import { FieldForm } from "./FieldForm";
import { ConfirmSheet } from "./ConfirmSheet";
import { toggleNotifications } from "./save";
import "./databases.css";

export { RecordsView } from "./RecordsView";
export { RecordForm } from "./RecordForm";

/** Adds a database made from a template and opens it. Returns its id. */
export function newDatabase(template: DatabaseTemplate = "blank"): UUID {
  let id = "";
  useWorkspace.getState().update((w) => { id = addDatabase(w, template).id; });
  useNav.getState().go({ kind: "database", id });
  return id;
}

/** The sidebar's "New database from template" menu: Blank, Notes, Tasks, Projects, Contacts. */
export function databaseTemplateEntries(): MenuEntry[] {
  return DATABASE_TEMPLATES.map((t) => ({ label: templateTitle(t), onSelect: () => { newDatabase(t); } }));
}

export function DatabasePage({ id }: { id: UUID }) {
  const db = useWorkspace((s) => getDatabase(s.ws, id));
  const update = useWorkspace((s) => s.update);
  const [fieldAnchor, setFieldAnchor] = useState<Anchor | null>(null);
  const [menu, setMenu] = useState<Anchor | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  if (!db) return <div className="db-page"><div className="db-page-inner"><span className="muted">This database was deleted.</span></div></div>;

  const modify = (fn: (d: NonNullable<typeof db>) => void) => update((w) => { const d = getDatabase(w, id); if (d) fn(d); });
  const entries: MenuEntry[] = [
    { label: "New database from this template", icon: <Copy size={14} />, onSelect: () => {
      let copyId = "";
      update((w) => { const d = getDatabase(w, id); if (!d) return; const copy = databaseUsingTemplate(d, d.name + " copy"); w.databases.push(copy); copyId = copy.id; });
      if (copyId) useNav.getState().go({ kind: "database", id: copyId });
    } },
    { label: db.notify ? "Stop change notifications" : "Notify me of changes", icon: db.notify ? <BellOff size={14} /> : <Bell size={14} />, onSelect: () => { void toggleNotifications(id); } },
    { separator: true },
    { label: "Delete Database…", icon: <Trash2 size={14} />, danger: true, onSelect: () => setConfirmDelete(true) },
  ];

  return (
    <div className="db-page">
      <div className="db-page-inner">
        <div className="db-head">
          <Table2 className="db-icon" size={28} />
          <input className="db-name" placeholder="Untitled database" aria-label="Database name" value={db.name}
            onChange={(e) => { const v = e.target.value; modify((d) => { d.name = v; }); }} />
          <Button icon={<Plus size={14} />} onClick={(e) => setFieldAnchor(anchorOf(e.currentTarget))}>Field</Button>
          <IconButton title="Database options" onClick={(e) => setMenu(anchorOf(e.currentTarget))}><Ellipsis size={17} /></IconButton>
        </div>
        <div className="db-sub">{db.records.length} records · {db.fields.length} custom fields{db.notify ? " · Notifications on" : ""}</div>
        <RecordsView dbId={id} layout={db.view} setLayout={(v) => modify((d) => { d.view = v; })} />
      </div>
      {fieldAnchor && <Popover anchor={fieldAnchor} onClose={() => setFieldAnchor(null)}><FieldForm db={db} onDone={() => setFieldAnchor(null)} /></Popover>}
      {menu && <Menu anchor={menu} align="end" entries={entries} onClose={() => setMenu(null)} />}
      {confirmDelete && (
        <ConfirmSheet title={`Delete ${db.name} and its records?`} message="Linked views in notes will lose access to these records." ok="Delete"
          onCancel={() => setConfirmDelete(false)}
          onOk={() => { setConfirmDelete(false); update((w) => { w.databases = w.databases.filter((d) => d.id !== id); }); useNav.getState().go({ kind: "today" }); }} />
      )}
    </div>
  );
}

export interface DatabaseBlockProps {
  /** The database id (the block's `ref`); empty or unknown shows "Link a database". */
  id?: string | null;
  /** The block's own view (`databaseView`), overriding the database's. */
  view?: DatabaseViewKind | null;
  /** The note and block this view lives in: when given, changing the view or linking a database writes to the block. */
  noteId?: UUID;
  blockId?: UUID;
  /** Or handle those writes yourself. */
  onViewChange?: (v: DatabaseViewKind) => void;
  onLink?: (dbId: UUID, view: DatabaseViewKind) => void;
}

/** A linked database inside a note (LinkedDatabase in DatabaseViews.swift). */
export function DatabaseBlock({ id, view, noteId, blockId, onViewChange, onLink }: DatabaseBlockProps) {
  const db = useWorkspace((s) => getDatabase(s.ws, id ?? null));
  const databases = useWorkspace((s) => s.ws.databases);
  const update = useWorkspace((s) => s.update);
  const [menu, setMenu] = useState<Anchor | null>(null);

  const writeBlock = (fn: (b: { ref?: string | null; databaseView?: DatabaseViewKind | null }) => void) => {
    if (!blockId) return;
    update((w) => {
      for (const n of w.notes) {
        if (noteId && n.id !== noteId) continue;
        const b = n.blocks.find((x) => x.id === blockId);
        if (b) { fn(b); n.updated = nowISO(); return; }
      }
    });
  };
  const setView = (v: DatabaseViewKind) => { if (onViewChange) onViewChange(v); else writeBlock((b) => { b.databaseView = v; }); };
  const link = (dbId: UUID, v: DatabaseViewKind) => { if (onLink) onLink(dbId, v); else writeBlock((b) => { b.ref = dbId; b.databaseView = v; }); };

  if (db) {
    return (
      <div className="db-block" contentEditable={false} onKeyDown={(e) => { if (e.currentTarget.contains(e.target as Node)) e.stopPropagation(); }} onPaste={(e) => { if (e.currentTarget.contains(e.target as Node)) e.stopPropagation(); }}>
        <button type="button" className="db-block-title" onClick={() => useNav.getState().go({ kind: "database", id: db.id })}>
          <ArrowUpRight size={15} />{db.name === "" ? "Untitled" : db.name}
        </button>
        <RecordsView dbId={db.id} layout={view ?? db.view} setLayout={setView} />
      </div>
    );
  }
  const entries: MenuEntry[] = [
    ...databases.map((d) => ({ label: d.name === "" ? "Untitled" : d.name, onSelect: () => link(d.id, d.view) })),
    ...(databases.length ? [{ separator: true }] : []),
    { label: "New database", onSelect: () => {
      let made = null as { id: UUID; view: DatabaseViewKind } | null;
      update((w) => { const d = addDatabase(w, "blank"); made = { id: d.id, view: d.view }; });
      if (made) link(made.id, made.view);
    } },
  ];
  return (
    <div className="db-block" contentEditable={false}>
      <Button style={{ width: "fit-content" }} onClick={(e) => setMenu(anchorOf(e.currentTarget))}>Link a database<ChevronDown size={13} /></Button>
      {menu && <Menu anchor={menu} entries={entries} onClose={() => setMenu(null)} />}
    </div>
  );
}
