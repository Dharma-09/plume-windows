// Deleted pages, for 30 days: restore one, look inside it, or delete it for good; and the "Moved to Trash" bar (Trash.swift).
import { useEffect, useState } from "react";
import { Eye, EyeOff, RotateCcw, Search, Trash2, Undo2 } from "lucide-react";
import { deleteNoteForever, getNote, notePlainText, purgeTrash, restoreNote, TRASH_DAYS, localizedContains } from "@/core";
import type { TrashedNote } from "@/core/types";
import { useWorkspace } from "@/store/workspace";
import { useNav } from "@/store/nav";
import { Button, useConfirm, useMenu, cx } from "@/ui";
import { blocksMarkdown } from "./model";
import { relative } from "./actions";

const title = (n?: { title: string } | null) => (n ? n.title || "Untitled" : "");

function restore(item: TrashedNote) {
  useWorkspace.getState().update((w) => { restoreNote(w as never, item.note.id, new Date()); });
  useNav.getState().openNoteById(item.note.id);
}

export function TrashPage() {
  const trash = useWorkspace((s) => s.ws.trash);
  const [query, setQuery] = useState("");
  const [opened, setOpened] = useState<string | null>(null);
  const [confirm, ask] = useConfirm();
  useEffect(() => { useWorkspace.getState().update((w) => { purgeTrash(w as never, new Date()); }); }, []);
  const all = trash.filter((t) => !t.with).slice().sort((a, b) => b.deleted.localeCompare(a.deleted));
  const q = query.trim();
  const shown = q === "" ? all : all.filter((t) => localizedContains(t.note.title, q) || localizedContains(notePlainText(t.note), q));
  return (
    <div className="trash">
      <div className="trash-head">
        <h1 className="trash-title">Trash</h1>
        <p className="muted">Deleted pages stay here for {TRASH_DAYS} days, then go for good.</p>
        <div className="trash-tools">
          <div className="np-search" style={{ maxWidth: 320, flex: 1 }}>
            <Search size={14} className="faint" />
            <input placeholder="Search the trash" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <span className="grow" />
          <Button variant="danger" disabled={all.length === 0} onClick={() => ask(`Delete all ${all.length} pages in the Trash for good? This can't be undone.`, "Empty Trash",
            () => useWorkspace.getState().update((w) => { w.trash = []; }))}>Empty Trash…</Button>
        </div>
      </div>
      {shown.length === 0 ? (
        <div className="trash-empty"><Trash2 size={38} className="faint" /><div className="muted">{q ? "Nothing in the trash matches." : "The trash is empty."}</div></div>
      ) : (
        <div className="trash-list">
          {shown.map((item) => <TrashRow key={item.note.id} item={item} open={opened === item.note.id}
            toggle={() => setOpened(opened === item.note.id ? null : item.note.id)}
            doom={() => ask(`Delete “${title(item.note)}” for good? This can't be undone.`, "Delete Forever",
              () => useWorkspace.getState().update((w) => { deleteNoteForever(w as never, item.note.id); }))} />)}
        </div>
      )}
      {confirm}
    </div>
  );
}

function TrashRow({ item, open, toggle, doom }: { item: TrashedNote; open: boolean; toggle: () => void; doom: () => void }) {
  const ws = useWorkspace((s) => s.ws);
  const inside = ws.trash.filter((t) => t.with === item.note.id).length;
  const left = Math.max(0, TRASH_DAYS - Math.floor((Date.now() - new Date(item.deleted).getTime()) / 86_400_000));
  const parent = getNote(ws, item.note.parent);
  const [menu, openMenu] = useMenu(() => [{ label: "Restore", onSelect: () => restore(item) }, { label: "Delete Forever…", danger: true, onSelect: doom }]);
  const detail = [`Deleted ${relative(item.deleted)}`, inside > 0 ? `${inside} page${inside === 1 ? "" : "s"} inside` : null, parent ? `from ${parent.icon} ${title(parent)}` : null].filter(Boolean).join(" · ");
  return (
    <div className="trash-row" onContextMenu={openMenu}>
      <div className="trash-row-top">
        <span className="trash-icon">{item.note.icon}</span>
        <div className="trash-text"><div className="trash-name">{title(item.note)}</div><div className="faint trash-detail">{detail}</div></div>
        <span className={cx("trash-left", left <= 3 && "soon")}>{left === 1 ? "1 day left" : `${left} days left`}</span>
        <button type="button" className="iconbtn" title={open ? "Hide preview" : "Preview"} onClick={toggle}>{open ? <EyeOff size={15} /> : <Eye size={15} />}</button>
        <Button size="sm" icon={<RotateCcw size={13} />} title="Put the page back where it was" onClick={() => restore(item)}>Restore</Button>
        <button type="button" className="iconbtn danger" title="Delete forever" onClick={doom}><Trash2 size={15} /></button>
      </div>
      {open && <pre className="trash-preview selectable">{blocksMarkdown(item.note.blocks).slice(0, 1200)}</pre>}
      {menu}
    </div>
  );
}

/** "Moved to Trash", with Undo and a way to the trash, after a page is deleted. */
export function TrashToast() {
  const trashed = useWorkspace((s) => s.trashed);
  if (!trashed) return null;
  return (
    <div className="trash-toast">
      <Trash2 size={14} className="muted" />
      <span>{trashed}</span>
      <button type="button" className="trash-toast-undo" onClick={() => {
        const item = useWorkspace.getState().ws.trash.find((t) => !t.with);
        if (item) restore(item);   // show the page that came back
        useWorkspace.getState().setTrashed(null);
      }}><Undo2 size={13} /> Undo</button>
      <button type="button" className="trash-toast-open" onClick={() => { useNav.getState().go({ kind: "trash" }); useWorkspace.getState().setTrashed(null); }}>Open Trash</button>
    </div>
  );
}
