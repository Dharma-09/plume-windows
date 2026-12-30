// The blocks that aren't plain text: table, web bookmark, image, task, event, link to a note, child page, table of
// contents and linked database (BlockRow.swift content, PageExtras.swift TableBlockView/BookmarkBlockView, NotePicture).
import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { ArrowUpRight, Calendar, CheckSquare, FileQuestion, FileText, Globe, Image as ImageIcon, Link2, ListChecks, Plus, Square, Table2 } from "lucide-react";
import {
  TableGrid, linkPreviewFromText, linkPreviewText, parseLinkPreview, makeTask, getTask, getNote, noteHeadings, headingLevel, dueText,
  tryParseDate, dayTitle, formatTime, makeDatabase, getDatabase,
} from "@/core";
import type { Block, Note, UUID } from "@/core/types";
import { useWorkspace } from "@/store/workspace";
import { useNav } from "@/store/nav";
import { useEvents } from "@/store/events";
import { http, shell } from "@/platform";
import { Button, Spinner, useMenu, cx, Menu, anchorOf, type Anchor, type MenuEntry } from "@/ui";
import { DatabaseBlock } from "@/features/databases";
import { commitNote, useEditor, createNote } from "./state";
import { imagePath, useImageSrc } from "./images";

const DBBlock = DatabaseBlock as unknown as ComponentType<Record<string, unknown>>;

/** Opens a link from a page: pages and days inside Plume, and only web, mail and call links outside. */
export function openLink(url: string, say: (s: string) => void) {
  const ws = useWorkspace.getState().ws;
  const nav = useNav.getState();
  if (url.startsWith("plume://note/")) {
    const id = url.slice("plume://note/".length).split("#")[0].toUpperCase();
    if (getNote(ws, id)) nav.openNoteById(id);
    else if (ws.trash.some((t) => t.note.id === id)) useWorkspace.getState().setNotice("That page is in the Trash. Restore it from Trash to open it.");
    else useWorkspace.getState().setNotice("That page was deleted.");
    return;
  }
  if (url.startsWith("plume://remind/")) {
    const d = /(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(url);
    if (d) {
      const date = new Date(+d[1], +d[2] - 1, +d[3], +d[4], +d[5]);
      say(date > new Date() ? `Reminder at ${new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date)}` : "This reminder has rung");
    }
    return;
  }
  if (url.startsWith("plume://date/")) {
    const [y, m, d] = url.slice("plume://date/".length).split("-").map(Number);
    if (y && m && d) { nav.patch({ day: new Date(y, m - 1, d) }); nav.go({ kind: "today" }); }
    return;
  }
  // a page can come from someone else (a shared page, a template), so only web, mail and call links open
  if (!/^(https?|mailto|tel):/i.test(url)) { useWorkspace.getState().setNotice("Plume opens only web, email and call links."); return; }
  void shell.open(url);
}

/** Sets fields of one block of the open page (an edit that can be undone). */
function useSetBlock(id: UUID) {
  const ctrl = useEditor();
  return (fn: (b: Block) => void, undo = true) => ctrl.change((n) => { const b = n.blocks.find((x) => x.id === id); if (b) fn(b as Block); }, { undo });
}

// ---------------------------------------------------------------- table

export function TableBlock({ block, locked }: { block: Block; locked: boolean }) {
  const ctrl = useEditor();
  const grid = useMemo(() => TableGrid.fromText(block.text), [block.text]);
  const [menu, setMenu] = useState<{ anchor: Anchor; r: number; c: number } | null>(null);
  const edit = (fn: (g: TableGrid) => void, typing = false) => {
    const g = TableGrid.fromText(block.text);
    fn(g);
    if (g.text === block.text) return;
    ctrl.flush();
    ctrl.checkpoint(typing ? block.id : undefined);
    commitNote(ctrl.noteId, (n) => { const b = n.blocks.find((x) => x.id === block.id); if (b) b.text = g.text; });
  };
  const move = (e: React.KeyboardEvent<HTMLInputElement>, r: number, c: number) => {
    const go = (rr: number, cc: number) => { const el = (e.currentTarget.closest("table") as HTMLTableElement).querySelector<HTMLInputElement>(`[data-cell="${rr}-${cc}"]`); if (el) { e.preventDefault(); el.focus(); el.select(); } };
    if (e.key === "Tab") go(e.shiftKey ? (c === 0 ? r - 1 : r) : (c === grid.width - 1 ? r + 1 : r), e.shiftKey ? (c === 0 ? grid.width - 1 : c - 1) : (c === grid.width - 1 ? 0 : c + 1));
    else if (e.key === "Enter" || e.key === "ArrowDown") go(r + 1, c);
    else if (e.key === "ArrowUp") go(r - 1, c);
  };
  const entries = (r: number, c: number): MenuEntry[] => [
    { label: "Insert Row Above", onSelect: () => edit((g) => g.addRow(r)) },
    { label: "Insert Row Below", onSelect: () => edit((g) => g.addRow(r + 1)) },
    { label: "Insert Column Left", onSelect: () => edit((g) => g.addColumn(c)) },
    { label: "Insert Column Right", onSelect: () => edit((g) => g.addColumn(c + 1)) },
    { separator: true },
    { label: "Delete Row", danger: true, disabled: grid.rows.length < 2, onSelect: () => edit((g) => g.removeRow(r)) },
    { label: "Delete Column", danger: true, disabled: grid.width < 2, onSelect: () => edit((g) => g.removeColumn(c)) },
  ];
  return (
    <div className="tb">
      <div className="tb-scroll">
        <table className="tb-grid">
          <tbody>
            {grid.rows.map((row, r) => (
              <tr key={r} className={r === 0 ? "head" : undefined}>
                {row.map((cell, c) => (
                  <td key={c} onContextMenu={(e) => { if (locked) return; e.preventDefault(); setMenu({ anchor: { x: e.clientX, y: e.clientY }, r, c }); }}>
                    <input data-cell={`${r}-${c}`} value={cell} readOnly={locked} spellCheck
                      onChange={(e) => edit((g) => g.set(r, c, e.target.value), true)}
                      onKeyDown={(e) => move(e, r, c)} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!locked && (
        <div className="tb-add">
          <button type="button" onClick={() => edit((g) => g.addRow())}><Plus size={12} /> Row</button>
          <button type="button" onClick={() => edit((g) => g.addColumn())}><Plus size={12} /> Column</button>
        </div>
      )}
      {menu && <Menu anchor={menu.anchor} entries={entries(menu.r, menu.c)} onClose={() => setMenu(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------- bookmark

async function fetchPreview(url: string): Promise<string> {
  try {
    const r = await http.fetch({ url, headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Plume" }, timeoutMs: 10_000 });
    return linkPreviewText(parseLinkPreview(r.body.slice(0, 400_000), url));
  } catch {
    let host = url; try { host = new URL(url).host || url; } catch { /* keep */ }
    return linkPreviewText({ title: host, summary: "", image: "" });
  }
}

export function BookmarkBlock({ block, locked }: { block: Block; locked: boolean }) {
  const set = useSetBlock(block.id);
  const [address, setAddress] = useState("");
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const fetching = useRef(false);
  const load = async (url: string) => {
    if (fetching.current) return;
    fetching.current = true; setLoading(true);
    const text = await fetchPreview(url);
    fetching.current = false; setLoading(false);
    set((b) => { if (b.ref === url) b.text = text; }, false);
  };
  useEffect(() => { if (block.ref && block.text === "") void load(block.ref); /* eslint-disable-next-line */ }, [block.ref]);
  const [menu, openMenu] = useMenu(() => [
    { label: "Copy Link", onSelect: () => void shell.copyText(block.ref ?? "") },
    { label: "Refresh Preview", onSelect: () => { if (block.ref) void load(block.ref); } },
  ]);
  if (block.ref) {
    const p = linkPreviewFromText(block.text);
    let host = block.ref; try { host = new URL(block.ref).host || block.ref; } catch { /* keep */ }
    return (
      <div className="bm" title={block.ref} onClick={() => openLink(block.ref!, () => {})} onContextMenu={openMenu}>
        <div className="bm-text">
          <div className="bm-title">{p.title || host}</div>
          {p.summary && <div className="bm-summary">{p.summary}</div>}
          <div className="bm-host"><Globe size={12} />{host}{loading && <Spinner />}</div>
        </div>
        {p.image.startsWith("http") && <img className="bm-image" src={p.image} alt="" draggable={false} onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />}
        {menu}
      </div>
    );
  }
  return (
    <div className="bm-empty">
      <Link2 size={15} className="faint" />
      <input className="bm-input" placeholder="Paste a web address and press Return" value={address} readOnly={locked}
        onChange={(e) => { setAddress(e.target.value); setFailed(false); }}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          const value = address.trim();
          let url: URL | null = null;
          try { url = /\s/.test(value) ? null : new URL(/^https?:/i.test(value) ? value : "https://" + value); } catch { url = null; }
          if (!url || !url.host) { setFailed(true); return; }
          const href = url.href;
          set((b) => { b.ref = href; b.text = ""; });
        }} />
      {loading && <Spinner />}
      {failed && <span className="bm-bad">Not a web address</span>}
    </div>
  );
}

// ---------------------------------------------------------------- image

export function ImageBlock({ block, locked }: { block: Block; locked: boolean }) {
  const [attempt, setAttempt] = useState(0);
  const src = useImageSrc(block.ref, attempt);
  const set = useSetBlock(block.id);
  const ctrl = useEditor();
  const [caption, setCaption] = useState(block.text);
  useEffect(() => setCaption(block.text), [block.text]);
  const [menu, openMenu] = useMenu(() => [
    { label: "Open Image", disabled: !block.ref || block.ref.startsWith("data:"), onSelect: () => { void imagePath(block.ref).then((p) => { if (p) void shell.open(p); }); } },
    { label: "Copy Image", disabled: !src, onSelect: () => { void copyImage(src!).then(() => ctrl.say("Copied image"), () => ctrl.say("Couldn’t copy the image")); } },
    { label: "Save Image…", disabled: !src?.startsWith("data:"), onSelect: () => {
      const [head, b64] = src!.split(",");
      const ext = /image\/(\w+)/.exec(head)?.[1]?.replace("jpeg", "jpg") ?? "png";
      void shell.saveFile({ name: (block.text || "Image") + "." + ext, content: b64, base64: true, filters: [{ name: "Image", extensions: [ext] }] });
    } },
  ]);
  return (
    <div className="img">
      {src ? <img src={src} alt={block.text || "Note image"} onContextMenu={openMenu} draggable={false} />
        : src === null ? <div className="img-missing"><ImageIcon size={16} /> Image unavailable <Button size="sm" onClick={() => setAttempt((a) => a + 1)}>Retry</Button></div>
        : <Spinner />}
      <input className="img-caption" placeholder="Add a caption" value={caption} readOnly={locked}
        onChange={(e) => setCaption(e.target.value)}
        onBlur={() => { if (caption !== block.text) set((b) => { b.text = caption; }); }}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
      {menu}
    </div>
  );
}

async function copyImage(src: string) {
  const blob = await (await fetch(src)).blob();
  let png = blob;
  if (blob.type !== "image/png") {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext("2d")!.drawImage(img, 0, 0);
    png = await new Promise<Blob>((res) => c.toBlob((b) => res(b!), "image/png"));
  }
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}

// ---------------------------------------------------------------- task

/** A task block: type a title to make a task, then it shows the task itself. */
export function TaskBlock({ block, locked, onMade }: { block: Block; locked: boolean; onMade: () => void }) {
  const task = useWorkspace((s) => getTask(s.ws, block.ref));
  const complete = useWorkspace((s) => s.complete);
  const ctrl = useEditor();
  const [title, setTitle] = useState(block.text);
  if (task) {
    const due = tryParseDate(task.due);
    const done = task.status === "done";
    return (
      <div className="tk">
        <button type="button" className={cx("tk-check", done && "on")} disabled={locked} onClick={() => complete(task.id)} aria-label={done ? "Mark as not done" : "Mark as done"}>
          {done ? <CheckSquare size={16} /> : <Square size={16} />}
        </button>
        <span className={cx("tk-title", done && "done")} onClick={() => useNav.getState().patch({ openTask: task.id })}>{task.title || "Untitled task"}</span>
        {due && <span className="tk-due">{dueText(due, task.hasTime)}</span>}
      </div>
    );
  }
  return (
    <div className="tk">
      <ListChecks size={16} className="faint" />
      <input className="tk-input" data-bt-input={block.id} placeholder="New task: type it and press Return" value={title} readOnly={locked}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || title.trim() === "") return;
          e.preventDefault();
          const t = makeTask(title.trim());
          useWorkspace.getState().update((w) => { w.tasks.push(t); });
          ctrl.change((n) => { const b = n.blocks.find((x) => x.id === block.id); if (b) { b.ref = t.id; b.text = t.title; } });
          onMade();
        }} />
    </div>
  );
}

// ---------------------------------------------------------------- event

export function EventBlock({ block, locked }: { block: Block; locked: boolean }) {
  const events = useEvents((s) => s.events);
  const ensure = useEvents((s) => s.ensureRange);
  const set = useSetBlock(block.id);
  useEffect(() => {
    const from = new Date(); from.setHours(0, 0, 0, 0); from.setDate(from.getDate() - 3);
    const to = new Date(); to.setDate(to.getDate() + 21);
    void ensure(from, to);
  }, [ensure]);
  const event = block.ref ? events.find((e) => e.id === block.ref) : undefined;
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  if (event) {
    const start = new Date(event.start), end = new Date(event.end);
    return (
      <div className="ev">
        <span className="ev-bar" style={{ background: event.color }} />
        <div className="ev-text">
          <div className="ev-title">{event.title || "Event"}</div>
          <div className="ev-when">{dayTitle(start)} · {event.allDay ? "All day" : `${formatTime(start)} – ${formatTime(end)}`}</div>
        </div>
        {event.callLink && <Button variant="primary" size="sm" onClick={() => void shell.open(event.callLink!)}>Join</Button>}
      </div>
    );
  }
  const now = new Date();
  const soon = events.filter((e) => new Date(e.end) > new Date(now.getTime() - 3 * 86400_000) && new Date(e.start) < new Date(now.getTime() + 21 * 86400_000)).slice(0, 50);
  return (
    <>
      <button type="button" className="pick-link" disabled={locked} onClick={(e) => setAnchor(anchorOf(e.currentTarget))}>
        <Calendar size={15} />{block.text ? `${block.text} (not found)` : "Pick an event to link"}
      </button>
      {anchor && <Menu anchor={anchor} onClose={() => setAnchor(null)} entries={soon.length === 0 ? [{ label: "No events in the next 3 weeks", disabled: true }] :
        soon.map((e) => ({ label: `${dayTitle(new Date(e.start))} ${e.allDay ? "" : formatTime(new Date(e.start))} · ${e.title}`, onSelect: () => set((b) => { b.ref = e.id; b.text = e.title; }) }))} />}
    </>
  );
}

// ---------------------------------------------------------------- link to a note

export function NoteLinkBlock({ block, noteId, locked }: { block: Block; noteId: UUID; locked: boolean }) {
  const linked = useWorkspace((s) => getNote(s.ws, block.ref));
  const notes = useWorkspace((s) => s.ws.notes);
  const set = useSetBlock(block.id);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  if (linked) {
    return (
      <button type="button" className="nl" onClick={() => useNav.getState().openNoteById(linked.id)}>
        <span>{linked.icon}</span><span className="nl-title">{linked.title || "Untitled"}</span><ArrowUpRight size={13} />
      </button>
    );
  }
  return (
    <>
      <button type="button" className="pick-link" disabled={locked} onClick={(e) => setAnchor(anchorOf(e.currentTarget))}><FileText size={15} />Pick a note to link</button>
      {anchor && <Menu anchor={anchor} onClose={() => setAnchor(null)} entries={[
        { label: "New Note", onSelect: () => { const n = createNote(); set((b) => { b.ref = n.id; }); } },
        { separator: true },
        ...notes.filter((n) => n.id !== noteId).slice(0, 50).map((n) => ({ label: `${n.icon} ${n.title || "Untitled"}`, onSelect: () => set((b) => { b.ref = n.id; b.text = n.title; }) })),
      ]} />}
    </>
  );
}

// ---------------------------------------------------------------- child page

export function PageLink({ page, onOpen }: { page: Pick<Note, "icon" | "title">; onOpen: () => void }) {
  return (
    <button type="button" className="pl" onClick={onOpen}>
      <span className="pl-icon">{page.icon}</span><span className="pl-title">{page.title || "Untitled"}</span>
    </button>
  );
}

export function PageBlock({ block }: { block: Block }) {
  const page = useWorkspace((s) => getNote(s.ws, block.ref));
  if (!page) return <div className="pl-gone"><FileQuestion size={15} /> This page was deleted</div>;
  return <PageLink page={page} onOpen={() => useNav.getState().openNoteById(page.id)} />;
}

// ---------------------------------------------------------------- table of contents

export function TocBlock({ note }: { note: Note }) {
  const ctrl = useEditor();
  const heads = noteHeadings(note);
  return (
    <div className="toc">
      {heads.length === 0 && <div className="faint">Add headings to fill the table of contents</div>}
      {heads.map((h) => (
        <button type="button" key={h.id} className="toc-row" style={{ paddingLeft: ((headingLevel(h.kind) ?? 1) - 1) * 16 }}
          onClick={() => {
            if (h.checked) ctrl.change((n) => { const b = n.blocks.find((x) => x.id === h.id); if (b) b.checked = false; }, { undo: false });
            ctrl.focus(h.id, 0);
          }}>
          {h.text.replace(/\{[a-z_]+:([^}]*)\}/g, "$1")}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- linked database

export function DatabaseLinkBlock({ block, noteId }: { block: Block; noteId: UUID; locked: boolean }) {
  // the databases area draws the linked database (or its picker) and saves view/link changes itself
  return <div className="dbb"><DBBlock id={block.ref ?? null} view={block.databaseView ?? undefined} noteId={noteId} blockId={block.id} /></div>;
}