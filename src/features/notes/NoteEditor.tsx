// The page editor (NoteEditor.swift): toolbar, cover and icon, title, folder and tags, templates for an empty page, the
// blocks, pages inside and backlinks; the find bar, the bar for chosen blocks, the toast with Undo, and the keys that
// act on whole blocks. Typewriter mode replaces the editor while it is on.
import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import {
  Maximize2, Minimize2, Check, RefreshCw, AlertTriangle, Mic, Square as StopIcon, Keyboard, Sparkles, Lock, Star, MoreHorizontal, ChevronRight,
  Folder as FolderIcon, Hash, X, Link2, Clipboard, CopyPlus, CornerUpRight, History, Type, Trash2, FilePlus2, ListChecks, Image as ImageIcon,
  LayoutTemplate, Download, FileText,
} from "lucide-react";
import {
  ancestorsOf, applyNoteTemplate, applyTemplateNote, backlinks, childrenOf, duplicateNote, getFolder, getNote, getTag, hiddenBlocks, indentBlocks,
  isInside, isWriting, makeBlock, noteAsTemplate, noteWordCount, notePlainText, NOTE_TEMPLATES, noteTemplateIcon, noteTemplateTitle, shiftBlocks,
  splitBlock, touchRecent, turnBlocks, insertImage, moveBlock, moveBlocks,
} from "@/core";
import type { Note, UUID, Block } from "@/core/types";
import { useWorkspace } from "@/store/workspace";
import { useNav } from "@/store/nav";
import { usePrefs } from "@/store/prefs";
import { shell } from "@/platform";
import { Menu, anchorOf, cx, tagColor, type Anchor, type MenuEntry } from "@/ui";
import { TypewriterMode } from "@/features/typewriter";
import { BlockText, type KeyCtx } from "./BlockText";
import { BlockRow, BLOCK_DRAG } from "./BlockRow";
import { PageLink } from "./Blocks";
import { ActionPanel, EmojiPicker, MORE_ICONS, NOTE_ICONS, type ActionSection } from "./Menus";
import { FindBar, FormatBar, SelectionBar, EditorToast } from "./Bars";
import { ShareButton, exportMarkdownFile, exportPdf } from "./Share";
import { HistorySheet, WritingAssistant, useDictation } from "./Sheets";
import { EditorContext, EditorController, commitNote, createNote, deleteNote, useUI } from "./state";
import { copyPicked, deletePicked, duplicatePicked, pasteAfterPicked, placeImage, relative, copyText } from "./actions";
import { DIGIT_KINDS, isBlank, listNumbers, noteMarkdown, textLines, visibleIds, htmlHasStructure, htmlToMarkdownLines, linesToBlocks } from "./model";
import { COVERS, coverGradient, coverIsImage, useImageSrc, pickCoverImage, storeImage, imageFrom, migrateDataImages } from "./images";

const Typewriter = TypewriterMode as unknown as ComponentType<{ noteId: UUID; onClose: () => void }>;

export interface NoteEditorProps { id: UUID; hideList?: boolean; onToggleList?: () => void }

export function NoteEditor({ id, hideList, onToggleList }: NoteEditorProps) {
  const ctrl = useMemo(() => new EditorController(id), [id]);
  useEffect(() => () => { ctrl.dispose(); void useWorkspace.getState().saveNow(); }, [ctrl]);
  const [typewriter, setTypewriter] = useState(false);
  const exists = useWorkspace((s) => !!getNote(s.ws, id));
  if (!exists) return <div className="ne-missing">This page was deleted.</div>;
  return (
    <EditorContext.Provider value={ctrl}>
      {typewriter ? <Typewriter noteId={id} onClose={() => setTypewriter(false)} />
        : <Editor ctrl={ctrl} hideList={hideList} onToggleList={onToggleList} onTypewriter={() => { ctrl.flush(); setTypewriter(true); }} />}
    </EditorContext.Provider>
  );
}

function Editor({ ctrl, hideList, onToggleList, onTypewriter }: { ctrl: EditorController; hideList?: boolean; onToggleList?: () => void; onTypewriter: () => void }) {
  const id = ctrl.noteId;
  const note = useWorkspace((s) => getNote(s.ws, id))!;
  const ws = useWorkspace((s) => s.ws);
  const saving = useWorkspace((s) => s.saving);
  const saveError = useWorkspace((s) => s.saveError);
  const picked = useUI((s) => s.picked);
  const finding = useUI((s) => s.finding);
  const find = useUI((s) => (s.finding ? s.find : ""));
  const findCurrent = useUI((s) => s.findCurrent);
  const writing = useUI((s) => s.writing);
  const spell = usePrefs((s) => s.noteWritingAssistance);
  const [history, setHistory] = useState(false);
  const [pageMenu, setPageMenu] = useState<{ anchor: Anchor; start?: string } | null>(null);
  const [menu, setMenu] = useState<{ anchor: Anchor; entries: MenuEntry[] } | null>(null);
  const [iconPick, setIconPick] = useState<Anchor | null>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const voice = useDictation(ctrl);
  const say = (s: string) => ctrl.say(s);

  // opening a page puts it first in Recent
  useEffect(() => { useWorkspace.getState().update((w) => { if (w.recent[0] !== id) touchRecent(w as never, id); }); }, [id]);
  // pictures that an earlier build kept inside the page move to the Attachments folder, where the Mac looks for them
  useEffect(() => { void migrateDataImages(id); }, [id]);
  // an empty page starts with the caret in its title
  useEffect(() => { if (note.title === "" && !note.locked) ctrl.focus(id, 0); }, [ctrl]); // eslint-disable-line react-hooks/exhaustive-deps

  const hidden = useMemo(() => hiddenBlocks(note), [note]);
  const numbers = useMemo(() => listNumbers(note.blocks), [note.blocks]);
  const words = useMemo(() => noteWordCount(note), [note]);

  // ---- page actions
  const copyLink = () => copyText(ctrl, `plume://note/${id}`, "Copied link to page");
  const duplicatePage = () => {
    ctrl.flush();
    let copy: Note | undefined;
    useWorkspace.getState().update((w) => { copy = duplicateNote(w as never, id); });
    if (copy) useNav.getState().openNoteById(copy.id);
  };
  const addSubpage = () => {
    ctrl.flush();
    const page = createNote({ parent: id });
    ctrl.change((n) => { n.blocks.push(makeBlock("page", page.title, page.id)); });
    const nav = useNav.getState();
    if (!nav.expanded.includes(id)) nav.toggleExpanded(id);
    nav.openNoteById(page.id);
  };
  const set = (fn: (n: Note) => void) => { ctrl.flush(); commitNote(id, fn as never); };
  const pageActions = (): ActionSection[] => {
    const places = [
      { title: "Top level", checked: !note.parent, run: () => set((n) => { delete n.parent; }) },
      ...ws.notes.filter((o) => o.id !== id && !isInside(ws, o.id, id)).slice(0, 80).map((o) => ({
        title: `${o.icon} ${o.title || "Untitled"}`, checked: note.parent === o.id, run: () => set((n) => { n.parent = o.id; }),
      })),
    ];
    const fonts = (["", "serif", "mono"] as const).map((f) => ({ title: f === "" ? "Default" : f === "serif" ? "Serif" : "Mono", checked: note.font === f, run: () => set((n) => { n.font = f; }) }));
    return [
      { items: [
        { title: "Copy link", icon: <Link2 size={14} />, keys: "Ctrl+L", run: copyLink },
        { title: "Copy page contents", icon: <Clipboard size={14} />, run: () => { ctrl.flush(); copyText(ctrl, noteMarkdown(ctrl.note()!), "Copied the page as Markdown"); } },
        { title: "Duplicate", icon: <CopyPlus size={14} />, keys: "Ctrl+D", run: duplicatePage },
        { title: "Move to", icon: <CornerUpRight size={14} />, keys: "Ctrl+Shift+P", sub: places },
        { title: "Version history", icon: <History size={14} />, run: () => { ctrl.flush(); setHistory(true); } },
      ] },
      { items: [
        { title: "Appearance & layout", icon: <Type size={14} />, sub: [
          ...fonts,
          { title: "Small text", toggle: { value: note.smallText, set: (v) => set((n) => { n.smallText = v; }) } },
          { title: "Full width", toggle: { value: note.fullWidth, set: (v) => set((n) => { n.fullWidth = v; }) } },
        ] },
      ] },
      { items: [
        { title: "Use with AI", icon: <Sparkles size={14} />, run: () => ctrl.ui.setState({ writing: true }) },
        { title: "Typewriter", icon: <Keyboard size={14} />, keys: "Ctrl+Alt+T", run: onTypewriter },
      ] },
      { items: [
        { title: "Lock page", icon: <Lock size={14} />, toggle: { value: note.locked, set: (v) => set((n) => { n.locked = v; }) } },
        { title: "Move to Trash", icon: <Trash2 size={14} />, danger: true, run: () => { ctrl.flush(); deleteNote(id); useNav.getState().patch({ openNote: null }); } },
      ] },
      { items: [
        { title: "More", icon: <MoreHorizontal size={14} />, sub: [
          { title: "Add page inside", icon: <FilePlus2 size={14} />, run: addSubpage },
          { title: "Select all blocks", icon: <ListChecks size={14} />, run: () => ctrl.pick(new Set(note.blocks.map((b) => b.id)), note.blocks[note.blocks.length - 1]?.id ?? null) },
          { title: "Paste image", icon: <ImageIcon size={14} />, run: () => void pasteImage() },
          { title: "Save as template", icon: <LayoutTemplate size={14} />, run: () => {
            ctrl.flush();
            const n = ctrl.note()!;
            useWorkspace.getState().update((w) => { w.templates.push(noteAsTemplate(n)); });
            say(`Saved “${n.title || "Untitled"}” as a template`);
          } },
          { title: "Export as Markdown…", icon: <Download size={14} />, run: () => { ctrl.flush(); void exportMarkdownFile(ctrl.note()!, say); } },
          { title: "Export as PDF…", icon: <FileText size={14} />, run: () => { ctrl.flush(); void exportPdf(ctrl.note()!, say); } },
        ] },
      ] },
    ];
  };
  const pageFooter = [`Last edited ${relative(note.updated)}`, `${words} words, ${notePlainText(note).length} characters`];

  const pasteImage = async () => {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find((t) => t.startsWith("image/"));
        if (type) {
          const ref = await storeImage(await item.getType(type));
          const at = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-bt]")?.dataset.bt ?? note.blocks[note.blocks.length - 1]?.id ?? null;
          placeImage(ctrl, ref, at, at ? ctrl.apis.get(at)?.selection() : null);
          return;
        }
      }
    } catch { /* fall through */ }
    useWorkspace.getState().setNotice("Copy an image before choosing Paste Image.");
  };

  // ---- keys that act on the page or on whole chosen blocks (NoteEditor.swift handle)
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (document.querySelector(".scrim")) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const active = document.activeElement as HTMLElement | null;
      const inBlock = active?.closest<HTMLElement>("[data-bt]");
      const editing = !!active && (active.isContentEditable || active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT");
      if (mod && !e.altKey && !e.shiftKey && key === "f") {
        // Ctrl+F finds in this page, starting from the selected words if there are any
        e.preventDefault();
        const s = window.getSelection()?.toString() ?? "";
        ctrl.ui.setState({ finding: true, ...(inBlock && s && !s.includes("\n") ? { find: s } : {}) });
        return;
      }
      if (mod && e.altKey && key === "t") { e.preventDefault(); onTypewriter(); return; }
      if (mod && e.altKey && key === "l" && onToggleList) { e.preventDefault(); onToggleList(); return; }
      if (mod && e.shiftKey && key === "p") { e.preventDefault(); setPageMenu({ anchor: moreRef.current ? anchorOf(moreRef.current) : { x: window.innerWidth - 320, y: 60 }, start: "Move to" }); return; }
      const picked = ctrl.ui.getState().picked;
      if (mod && !e.shiftKey && !e.altKey && key === "l" && !editing) { e.preventDefault(); copyLink(); return; }
      if (mod && !e.shiftKey && !e.altKey && key === "d" && (!editing || inBlock)) { e.preventDefault(); if (picked.size) duplicatePicked(ctrl); else if (!inBlock) duplicatePage(); return; }
      if (editing) return;
      // Ctrl+Z takes back block changes whenever no text is being edited
      if (mod && !e.altKey && (key === "z" || key === "y")) { e.preventDefault(); if (key === "y" || e.shiftKey) ctrl.redo(); else ctrl.undo(); return; }
      if (picked.size === 0) return;
      const n = ctrl.live(); if (!n) return;
      // a locked page only lets blocks be chosen and copied
      if (n.locked && !(["escape", "arrowup", "arrowdown"].includes(key) || (mod && (key === "c" || key === "a")))) return;
      const visible = visibleIds(n, hiddenBlocks(n));
      const s = ctrl.ui.getState();
      const head = (s.head && picked.has(s.head) ? s.head : null) ?? n.blocks.filter((b) => picked.has(b.id)).pop()?.id ?? visible[0];
      const at = Math.max(0, visible.indexOf(head));
      const ids = [...picked];
      const stop = () => { e.preventDefault(); e.stopPropagation(); };
      if (!mod && !e.altKey) {
        switch (e.key) {
          case "Backspace": case "Delete": stop(); deletePicked(ctrl); return;
          case "Escape": stop(); ctrl.clearPick(); return;
          case "Enter": { stop(); const b = n.blocks.find((x) => x.id === head); if (b && isWriting(b.kind)) ctrl.focus(head, b.text.length); return; }
          case "Tab": stop(); ctrl.change((d) => { indentBlocks(d as never, ids, e.shiftKey ? -1 : 1); }); return;
          case "ArrowUp": case "ArrowDown": {
            stop();
            const next = visible[Math.max(0, Math.min(visible.length - 1, at + (e.key === "ArrowUp" ? -1 : 1)))];
            if (e.shiftKey) {
              const anchor = s.anchor && visible.includes(s.anchor) ? visible.indexOf(s.anchor) : at;
              const to = visible.indexOf(next);
              ctrl.pick(new Set(visible.slice(Math.min(anchor, to), Math.max(anchor, to) + 1)), next);
              ctrl.ui.setState({ anchor: visible[anchor] });
            } else { ctrl.ui.setState({ anchor: next }); ctrl.pick(new Set([next]), next); }
            return;
          }
        }
      }
      if (mod && e.shiftKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { stop(); ctrl.change((d) => { shiftBlocks(d as never, ids, e.key === "ArrowUp" ? -1 : 1); }); return; }
      if (mod && e.altKey && /^Digit[0-8]$/.test(e.code)) { stop(); ctrl.change((d) => { turnBlocks(d as never, ids, DIGIT_KINDS[Number(e.code.slice(5))]); }); return; }
      if (mod && !e.altKey && !e.shiftKey) {
        switch (key) {
          case "a": stop(); ctrl.pick(new Set(n.blocks.map((b) => b.id)), n.blocks[n.blocks.length - 1]?.id ?? null); return;
          case "c": stop(); copyPicked(ctrl); return;
          case "x": stop(); copyPicked(ctrl); deletePicked(ctrl); return;
          case "v": stop(); void pasteAfterPicked(ctrl); return;
        }
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [ctrl, onTypewriter, onToggleList]); // eslint-disable-line react-hooks/exhaustive-deps

  // clicking outside the blocks lets go of chosen blocks
  useEffect(() => {
    const down = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (ctrl.ui.getState().picked.size && !t.closest(".br-grip, .selbar, .popover, .ne-toast")) ctrl.clearPick();
    };
    window.addEventListener("mousedown", down);
    return () => window.removeEventListener("mousedown", down);
  }, [ctrl]);

  // ---- title
  const titleKey = (e: KeyboardEvent, c: KeyCtx): boolean => {
    const n = ctrl.live()!;
    const first = n.blocks.find((b) => isWriting(b.kind));
    if (e.key === "Enter" && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      if (note.locked) return true;
      const suffix = c.text.slice(c.end);
      const title = c.text.slice(0, c.start);
      ctrl.typed(id, title);
      if (suffix === "" && first && first === n.blocks[0] && first.text === "") { ctrl.flush(); ctrl.focus(first.id, 0); return true; }
      const b = makeBlock("text", suffix);
      ctrl.change((d) => { d.blocks.unshift(b); });
      ctrl.focus(b.id, 0);
      return true;
    }
    if ((e.key === "ArrowDown" && c.lastLine) || (e.key === "ArrowRight" && c.start === c.end && c.end === c.text.length) || (e.key === "Tab" && !e.shiftKey)) {
      if (first) { ctrl.focus(first.id, 0); return true; }
    }
    return false;
  };
  const titlePaste = (data: DataTransfer, sel: { start: number; end: number }) => {
    const file = imageFrom(data);
    if (file) { void storeImage(file).then((ref) => { let next: UUID | null = null; ctrl.change((d) => { next = insertImage(d as never, ref, id, null); }); if (next) ctrl.focus(next); }); return true; }
    const html = data.getData("text/html");
    const lines = html && htmlHasStructure(html) ? htmlToMarkdownLines(html) : textLines(data.getData("text/plain"));
    if (lines.length < 2) return false;
    const t = ctrl.apis.get(id)?.text() ?? note.title;
    const suffix = t.slice(sel.end);
    ctrl.typed(id, t.slice(0, sel.start) + lines[0]);
    const added = linesToBlocks(lines.slice(1));
    if (added.length) added[added.length - 1].text += suffix;
    ctrl.change((d) => { d.blocks.unshift(...added); });
    const last = added[added.length - 1];
    if (last) ctrl.focus(last.id, last.text.length - suffix.length);
    return true;
  };

  const append = () => {
    ctrl.flush();
    const last = note.blocks[note.blocks.length - 1];
    if (last && last.kind === "text" && last.text === "") { ctrl.focus(last.id); return; }
    const b = makeBlock("text");
    ctrl.change((d) => { d.blocks.push(b); });
    ctrl.focus(b.id);
  };

  const coverMenu = (e: React.MouseEvent) => setMenu({ anchor: anchorOf(e.currentTarget), entries: [
    ...COVERS.map((c) => ({ label: c[0].toUpperCase() + c.slice(1), checked: note.cover === c, onSelect: () => set((n) => { n.cover = c; }) })),
    { separator: true },
    { label: "Choose Image…", onSelect: () => { void pickCoverImage().then((ref) => { if (ref) set((n) => { n.cover = ref; }); }); } },
    ...(note.cover ? [{ label: "Remove Cover", onSelect: () => set((n) => { n.cover = ""; }) }] : []),
  ] });

  const chain = ancestorsOf(ws, id);
  const loose = childrenOf(ws, id).filter((p) => !note.blocks.some((b) => b.kind === "page" && b.ref === p.id));
  const links = backlinks(ws, id);
  const font = note.font === "serif" ? "serif" : note.font === "mono" ? "mono" : "";
  const titleStyle = note.locked ? "locked" : "";

  return (
    <div className={cx("ne", font && "font-" + font, note.smallText && "small", note.fullWidth && "wide")}>
      {/* ---- toolbar */}
      <div className="ne-bar">
        {onToggleList && (
          <button type="button" className="iconbtn" onClick={onToggleList} title={hideList ? "Show notes list (Ctrl+Alt+L)" : "Hide notes list (Ctrl+Alt+L)"} aria-label={hideList ? "Show notes list" : "Hide notes list"}>
            {hideList ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        )}
        {chain.length > 0 && (
          <div className="ne-crumbs">
            {chain.slice(-3).map((p) => (
              <span key={p.id} className="ne-crumb-wrap">
                <button type="button" className="ne-crumb" onClick={() => useNav.getState().openNoteById(p.id)}>{p.icon} {p.title || "Untitled"}</button>
                <ChevronRight size={11} className="faint" />
              </span>
            ))}
            <span className="ne-crumb current">{note.icon} {note.title || "Untitled"}</span>
          </div>
        )}
        <ShareButton note={note} say={say} />
        <span className="ne-saved" title={`Edited ${new Date(note.updated).toLocaleString()}`}>
          {saveError ? <AlertTriangle size={13} /> : saving ? <RefreshCw size={13} /> : <Check size={13} />}{saveError ? "Unsaved" : saving ? "Saving…" : "Saved"}
        </span>
        <span className="ne-words" title={`About ${Math.max(1, Math.floor(words / 200))} min to read`}>{words} words</span>
        <span className="grow" />
        <button type="button" className={cx("ne-tool", voice.listening && "rec")} title="Start or stop dictation in a new block"
          onClick={() => { if (voice.listening || voice.requesting) voice.stop(); else { const a = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-bt]")?.dataset.bt; void voice.start(a && a !== id ? a : ctrl.ui.getState().head); } }}>
          {voice.listening || voice.requesting ? <StopIcon size={14} /> : <Mic size={14} />}{voice.listening || voice.requesting ? "Stop" : "Dictate"}
        </button>
        <button type="button" className="ne-tool" title="Write on a typewriter, by day or night (Ctrl+Alt+T)" onClick={onTypewriter}><Keyboard size={14} />Typewriter</button>
        <button type="button" className="ne-tool" title="Summarize, draft or edit with AI" onClick={() => ctrl.ui.setState({ writing: true })}><Sparkles size={14} />Write</button>
        {note.locked && <button type="button" className="ne-tool" title="This page is locked. Click to unlock and edit it." onClick={() => set((n) => { n.locked = false; })}><Lock size={14} />Locked</button>}
        <button type="button" className="iconbtn" title={note.favorite ? "Remove from Favorites" : "Add to Favorites"} aria-label={note.favorite ? "Remove from Favorites" : "Add to Favorites"}
          onClick={() => set((n) => { n.favorite = !n.favorite; })}>
          <Star size={15} fill={note.favorite ? "#f5b400" : "none"} color={note.favorite ? "#f5b400" : "currentColor"} />
        </button>
        <button ref={moreRef} type="button" className="iconbtn" title="Page actions" aria-label="Page actions" onClick={(e) => { ctrl.flush(); setPageMenu({ anchor: anchorOf(e.currentTarget) }); }}><MoreHorizontal size={16} /></button>
      </div>

      {/* ---- the page */}
      <div className="ne-scroll" onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }}>
        {finding && <div className="ne-find"><FindBar note={ctrl.live() ?? note} /></div>}
        {note.cover && <Cover cover={note.cover} onMenu={coverMenu} />}
        <div className={cx("ne-doc", titleStyle)}>
          <div className="ne-head">
            <button type="button" className="ne-icon" aria-label="Change note icon" disabled={note.locked} onClick={(e) => setIconPick(anchorOf(e.currentTarget))}>{note.icon || "📝"}</button>
            {!note.cover && !note.locked && <button type="button" className="ne-addcover" onClick={coverMenu}>Add cover</button>}
          </div>
          {voice.error && <div className="ne-error">{voice.error}</div>}
          {voice.requesting && <div className="muted">Waiting for microphone and speech access…</div>}
          <BlockText id={id} text={note.title} kind="heading1" className="ne-title" placeholder="Untitled" editable={!note.locked} spellcheck={spell}
            label="Note title" onKey={titleKey} onPaste={(d, s) => titlePaste(d, s)} />
          <div className="ne-meta">
            <button type="button" className="ne-meta-btn" disabled={note.locked} onClick={(e) => setMenu({ anchor: anchorOf(e.currentTarget), entries: [
              { label: "No Folder", checked: !note.folder, onSelect: () => set((n) => { delete n.folder; }) },
              ...ws.folders.map((f) => ({ label: `${f.icon} ${f.name}`, checked: note.folder === f.id, onSelect: () => set((n) => { n.folder = f.id; }) })),
            ] })}>
              <FolderIcon size={13} />{(() => { const f = getFolder(ws, note.folder); return f ? `${f.icon} ${f.name}` : "No folder"; })()}
            </button>
            {note.tags.map((t) => getTag(ws, t)).filter((t) => !!t).map((t) => (
              <button type="button" key={t!.id} className="ne-tag" title="Remove tag" disabled={note.locked}
                style={{ background: `color-mix(in srgb, ${tagColor(t!.color)} 16%, transparent)`, color: tagColor(t!.color) }}
                onClick={() => set((n) => { n.tags = n.tags.filter((x) => x !== t!.id); })}>#{t!.name}<X size={11} /></button>
            ))}
            <button type="button" className="ne-meta-btn" disabled={note.locked} onClick={(e) => setMenu({ anchor: anchorOf(e.currentTarget), entries: (() => {
              const free = ws.tags.filter((t) => !note.tags.includes(t.id));
              return free.length ? free.map((t) => ({ label: t.name, onSelect: () => set((n) => { n.tags.push(t.id); }) })) : [{ label: "No more tags", disabled: true }];
            })() })}><Hash size={13} />Tag</button>
          </div>
          <hr className="ne-rule" />
          {isBlank(note) && !note.locked && <Templates note={note} ctrl={ctrl} />}
          <div className="ne-blocks">
            {note.blocks.map((b, i) => hidden.has(b.id) ? null : (
              <BlockRow key={b.id} block={b} note={note} number={numbers[i]} picked={picked.has(b.id)} locked={note.locked}
                find={find} findCurrent={findCurrent && findCurrent.block === b.id ? findCurrent.range : null} />
            ))}
          </div>
          <div className="ne-tail" onClick={() => { if (!note.locked) append(); }}
            onDragOver={(e) => { if (e.dataTransfer.types.includes(BLOCK_DRAG) || e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
            onDrop={(e) => {
              const file = imageFrom(e.dataTransfer);
              if (file) { e.preventDefault(); void storeImage(file).then((ref) => placeImage(ctrl, ref, null, null)); return; }
              const source = e.dataTransfer.getData(BLOCK_DRAG);
              if (!source || note.locked) return;
              e.preventDefault();
              const p = ctrl.ui.getState().picked;
              ctrl.change((d) => { if (p.has(source) && p.size > 1) moveBlocks(d as never, p, null); else moveBlock(d as never, source, null); });
            }}>
            {!note.locked && <span className="faint">Click to add a block, or type / for more</span>}
          </div>
          {loose.length > 0 && (
            <div className="ne-section">
              <hr className="ne-rule" />
              <div className="ne-section-title">Pages inside</div>
              {loose.map((p) => <PageLink key={p.id} page={p} onOpen={() => useNav.getState().openNoteById(p.id)} />)}
            </div>
          )}
          {links.length > 0 && (
            <div className="ne-section">
              <hr className="ne-rule" />
              <div className="ne-section-title">Linked from</div>
              {links.map((l) => <button type="button" key={l.id} className="ne-backlink" onClick={() => useNav.getState().openNoteById(l.id)}>{l.icon} {l.title || "Untitled"}</button>)}
            </div>
          )}
        </div>
      </div>

      <div className="ne-bottom"><EditorToast /><SelectionBar /></div>
      <FormatBar />
      {pageMenu && <ActionPanel anchor={pageMenu.anchor} align="end" sections={pageActions()} footer={pageFooter} start={pageMenu.start} onClose={() => setPageMenu(null)} />}
      {menu && <Menu anchor={menu.anchor} entries={menu.entries} onClose={() => setMenu(null)} />}
      {iconPick && <EmojiPicker anchor={iconPick} icons={[...NOTE_ICONS, ...MORE_ICONS]} onClose={() => setIconPick(null)} onPick={(e) => set((n) => { n.icon = e; })} />}
      {history && <HistorySheet note={note} onClose={() => setHistory(false)} />}
      {writing && <WritingAssistant onClose={() => ctrl.ui.setState({ writing: false, askAI: null, draftAI: null, blocksAI: [] })} />}
    </div>
  );
}

function Cover({ cover, onMenu }: { cover: string; onMenu: (e: React.MouseEvent) => void }) {
  const image = coverIsImage(cover);
  const src = useImageSrc(image ? cover : null);
  return (
    <div className="ne-cover" style={{ backgroundImage: image && src ? `url("${src}")` : coverGradient(image ? "mono" : cover) }}>
      <button type="button" className="ne-cover-btn" onClick={onMenu}>Change cover</button>
    </div>
  );
}

/** Ways to start an empty page. */
function Templates({ note, ctrl }: { note: Note; ctrl: EditorController }) {
  const saved = useWorkspace((s) => s.ws.templates);
  const [menu, setMenu] = useState<{ anchor: Anchor; id: UUID } | null>(null);
  const focusFirst = () => { const n = ctrl.note(); const f = n?.blocks.find((b) => isWriting(b.kind)); if (f) ctrl.focus(f.id); };
  return (
    <div className="ne-templates">
      <div className="muted">Start with a template</div>
      <div className="ne-template-grid">
        {NOTE_TEMPLATES.map((t) => (
          <button type="button" key={t} className="ne-template" onClick={() => { ctrl.change((n) => { applyNoteTemplate(t, n as never, new Date()); }); focusFirst(); }}>
            <span className="ne-template-icon">{noteTemplateIcon(t)}</span>{noteTemplateTitle(t)}
          </button>
        ))}
        {saved.map((s) => (
          <button type="button" key={s.id} className="ne-template" onContextMenu={(e) => { e.preventDefault(); setMenu({ anchor: { x: e.clientX, y: e.clientY }, id: s.id }); }}
            onClick={() => { ctrl.flush(); const cur = ctrl.note()!; const next = applyTemplateNote(s, cur); ctrl.change((n) => { Object.assign(n, next); }); focusFirst(); }}>
            <span className="ne-template-icon">{s.icon}</span>{s.title || "Untitled"}
          </button>
        ))}
      </div>
      {menu && <Menu anchor={menu.anchor} onClose={() => setMenu(null)} entries={[{ label: "Delete Template", danger: true, onSelect: () => useWorkspace.getState().update((w) => { w.templates = w.templates.filter((t) => t.id !== menu.id); }) }]} />}
    </div>
  );
}
