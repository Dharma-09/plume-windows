// Floating bars of the editor: Ctrl+F find & replace (FindBar.swift), the toolbar over selected text (PageExtras.swift
// FormatBar), the bar for chosen blocks and the "3 blocks deleted · Undo" toast (NoteBlocks.swift).
import { useEffect, useMemo, useRef, useState } from "react";
import { Bold, ChevronDown, ChevronRight, ChevronUp, Code2, Copy, Italic, Link2, Palette, Repeat, Search, Sparkles, Strikethrough, Trash2, X, CopyPlus, RefreshCw } from "lucide-react";
import { findInNote, replaceAllInNote, replaceMatch, hiddenBlocks, setColor, BLOCK_KINDS, blockKindTitle, isWriting, turnBlocks, localizedContains } from "@/core";
import type { Note } from "@/core/types";
import { Menu, cx, anchorOf, type Anchor } from "@/ui";
import { useEditor, useUI } from "./state";
import { getOffsets } from "./BlockText";
import { makeLink, wrapMarker, COLOR_MENU, colorTitle } from "./model";
import { KindIcon, Swatch } from "./Menus";
import { copyPicked, deletePicked, duplicatePicked } from "./actions";

// ---------------------------------------------------------------- find

export function FindBar({ note }: { note: Note }) {
  const ctrl = useEditor();
  const find = useUI((s) => s.find);
  const [replacement, setReplacement] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const matches = useMemo(() => { const hidden = hiddenBlocks(note); return findInNote(note, find).filter((m) => !hidden.has(m.block)); }, [note, find]);
  const close = () => { ctrl.ui.setState({ finding: false, find: "", findCurrent: null }); };

  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  // points the editor at the current match
  useEffect(() => {
    if (matches.length === 0) { ctrl.ui.setState({ findCurrent: null }); return; }
    const i = ((index % matches.length) + matches.length) % matches.length;
    const m = matches[i];
    const cur = ctrl.ui.getState().findCurrent;
    if (!cur || cur.block !== m.block || cur.range.location !== m.range.location || cur.range.length !== m.range.length) ctrl.ui.setState({ findCurrent: m });
    document.querySelector(`[data-block="${m.block}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [matches, index, ctrl]);
  useEffect(() => () => { ctrl.ui.setState({ find: "", findCurrent: null }); }, [ctrl]);

  const step = (by: number) => setIndex((i) => i + by);
  const replaceOne = () => {
    const cur = ctrl.ui.getState().findCurrent ?? matches[0];
    if (!cur || note.locked) return;
    ctrl.change((n) => { replaceMatch(n as never, cur, find, replacement); });
    // stay on the same place: the next match slides into this index, unless the new words hold the term
    if (localizedContains(replacement, find)) setIndex((i) => i + 1);
  };
  const replaceAll = () => {
    if (note.locked) return;
    let count = 0;
    ctrl.change((n) => { count = replaceAllInNote(n as never, find, replacement); });
    ctrl.say(count === 1 ? "Replaced 1 match" : `Replaced ${count} matches`);
  };
  const shown = matches.length === 0 ? (find === "" ? "" : "No results") : `${(((index % matches.length) + matches.length) % matches.length) + 1} of ${matches.length}`;
  return (
    <div className="findbar" onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } }}>
      <div className="findbar-row">
        <button type="button" className="iconbtn" title={replacing ? "Hide Replace" : "Show Replace"} onClick={() => setReplacing(!replacing)}>
          {replacing ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
        <Search size={14} className="faint" />
        <input ref={input} className="findbar-input" placeholder="Find in page" value={find}
          onChange={(e) => { ctrl.ui.setState({ find: e.target.value }); setIndex(0); }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); step(e.shiftKey ? -1 : 1); } }} />
        <span className="findbar-count">{shown}</span>
        <button type="button" className="iconbtn" disabled={!matches.length} title="Previous (Shift+Enter)" onClick={() => step(-1)}><ChevronUp size={14} /></button>
        <button type="button" className="iconbtn" disabled={!matches.length} title="Next (Enter)" onClick={() => step(1)}><ChevronDown size={14} /></button>
        <button type="button" className="iconbtn" title="Done (Esc)" onClick={close}><X size={14} /></button>
      </div>
      {replacing && (
        <div className="findbar-row">
          <span style={{ width: 26 }} />
          <Repeat size={14} className="faint" />
          <input className="findbar-input" placeholder="Replace with" value={replacement} onChange={(e) => setReplacement(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); replaceOne(); } }} />
          <button type="button" className="btn sm" disabled={!matches.length || note.locked} onClick={replaceOne}>Replace</button>
          <button type="button" className="btn sm" disabled={!matches.length || note.locked} onClick={replaceAll}>All</button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the toolbar over selected text

export function FormatBar() {
  const ctrl = useEditor();
  const [at, setAt] = useState<{ x: number; y: number; id: string } | null>(null);
  const [colors, setColors] = useState<Anchor | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const savedSel = useRef<{ start: number; end: number } | null>(null);
  useEffect(() => {
    const update = () => {
      clearTimeout(timer.current);
      const sel = window.getSelection();
      const node = sel && sel.rangeCount ? sel.getRangeAt(0).commonAncestorContainer : null;
      const el = (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>("[data-bt]");
      const kind = el?.className ?? "";
      if (!sel || sel.isCollapsed || !el || el.contentEditable !== "true" || kind.includes("k-code") || !ctrl.apis.has(el.dataset.bt!) || el.dataset.bt === ctrl.noteId) {
        if (!colors) setAt(null);
        return;
      }
      timer.current = setTimeout(() => {
        const s = window.getSelection();
        if (!s || s.isCollapsed || !s.rangeCount) return;
        const r = s.getRangeAt(0).getBoundingClientRect();
        setAt({ x: Math.max(8, r.left + r.width / 2), y: r.top, id: el.dataset.bt! });
      }, 300);
    };
    document.addEventListener("selectionchange", update);
    return () => { document.removeEventListener("selectionchange", update); clearTimeout(timer.current); };
  }, [ctrl, colors]);
  if (!at) return null;
  const api = ctrl.apis.get(at.id);
  if (!api) return null;
  const act = (fn: (text: string, sel: { location: number; length: number }) => { text: string; sel: { location: number; length: number } }, saved?: { start: number; end: number } | null) => {
    const s = saved ?? getOffsets(api.el); if (!s) return;
    const r = fn(api.text(), { location: s.start, length: s.end - s.start });
    api.setText(r.text, r.sel.location, r.sel.location + r.sel.length);
    setAt(null);
  };
  const color = (name: string) => act((t, s) => { const r = setColor(name === "" ? null : name, t, s); return { text: r.text, sel: r.range }; }, savedSel.current);
  const b = (title: string, icon: React.ReactNode, run: () => void) => (
    <button type="button" title={title} aria-label={title} onClick={run}>{icon}</button>
  );
  return (
    <div className="formatbar" style={{ left: at.x, top: at.y }} onMouseDown={(e) => e.preventDefault()}>
      <button type="button" className="formatbar-ai" title="Edit with AI" onClick={() => { setAt(null); ctrl.ui.setState({ askAI: at.id, writing: true }); }}><Sparkles size={14} /> Ask AI</button>
      <span className="formatbar-sep" />
      {b("Bold (Ctrl+B)", <Bold size={15} />, () => act((t, s) => wrapMarker(t, s, "**")))}
      {b("Italic (Ctrl+I)", <Italic size={15} />, () => act((t, s) => wrapMarker(t, s, "*")))}
      {b("Strikethrough (Ctrl+Shift+X)", <Strikethrough size={15} />, () => act((t, s) => wrapMarker(t, s, "~~")))}
      {b("Code (Ctrl+E)", <Code2 size={15} />, () => act((t, s) => wrapMarker(t, s, "`")))}
      {b("Link (Ctrl+K)", <Link2 size={15} />, () => { void navigator.clipboard.readText().catch(() => "").then((clip) => act((t, s) => makeLink(t, s, clip))); })}
      <span className="formatbar-sep" />
      <button type="button" className="formatbar-color" title="Text colour" onClick={(e) => { savedSel.current = getOffsets(api.el); setColors(anchorOf(e.currentTarget)); }}><Palette size={15} /></button>
      {colors && <Menu anchor={colors} onClose={() => { setColors(null); setAt(null); }} entries={[
        ...COLOR_MENU.flatMap((n, i) => [
          ...(i === 1 ? [{ header: "Text" }] : i === 10 ? [{ header: "Background" }] : []),
          { label: colorTitle(n), icon: <Swatch name={n} />, onSelect: () => color(n) },
        ]),
      ]} />}
    </div>
  );
}

// ---------------------------------------------------------------- chosen blocks

export function SelectionBar() {
  const ctrl = useEditor();
  const picked = useUI((s) => s.picked);
  const [turn, setTurn] = useState<Anchor | null>(null);
  const [color, setColorMenu] = useState<Anchor | null>(null);
  if (picked.size === 0) return null;
  const count = picked.size;
  return (
    <div className="selbar" onMouseDown={(e) => e.preventDefault()}>
      <span className="selbar-count">{count === 1 ? "1 block" : `${count} blocks`}</span>
      <span className="formatbar-sep" />
      <button type="button" className="selbar-ai" title="Improve, summarize, translate or turn into to-dos" onClick={() => {
        const n = ctrl.note(); ctrl.ui.setState({ blocksAI: n ? n.blocks.filter((b) => picked.has(b.id)).map((b) => b.id) : [...picked], writing: true });
      }}><Sparkles size={14} /> Ask AI</button>
      <button type="button" onClick={(e) => setTurn(anchorOf(e.currentTarget))}><RefreshCw size={14} /> Turn into</button>
      <button type="button" onClick={(e) => setColorMenu(anchorOf(e.currentTarget))}><Palette size={14} /> Color</button>
      <button type="button" className="iconbtn" title="Duplicate (Ctrl+D)" onClick={() => duplicatePicked(ctrl)}><CopyPlus size={15} /></button>
      <button type="button" className="iconbtn" title="Copy as markdown (Ctrl+C)" onClick={() => copyPicked(ctrl)}><Copy size={15} /></button>
      <button type="button" className="iconbtn danger" title="Delete (Del)" onClick={() => deletePicked(ctrl)}><Trash2 size={15} /></button>
      <span className="formatbar-sep" />
      <button type="button" className="iconbtn" title="Done (Esc)" onClick={() => ctrl.clearPick()}><X size={15} /></button>
      {turn && <Menu anchor={turn} onClose={() => setTurn(null)} entries={BLOCK_KINDS.filter(isWriting).map((k) => ({
        label: blockKindTitle(k), icon: <KindIcon kind={k} />, onSelect: () => ctrl.change((n) => { turnBlocks(n as never, ctrl.ui.getState().picked, k); }),
      }))} />}
      {color && <Menu anchor={color} onClose={() => setColorMenu(null)} entries={COLOR_MENU.flatMap((n, i) => [
        ...(i === 1 ? [{ header: "Text" }] : i === 10 ? [{ header: "Background" }] : []),
        { label: colorTitle(n), icon: <Swatch name={n} />, onSelect: () => ctrl.change((d) => { const p = ctrl.ui.getState().picked; for (const b of d.blocks) if (p.has(b.id)) b.color = n; }) },
      ])} />}
    </div>
  );
}

/** "3 blocks deleted · Undo", for a few seconds. */
export function EditorToast() {
  const ctrl = useEditor();
  const toast = useUI((s) => s.toast);
  if (!toast) return null;
  return (
    <div className="ne-toast">
      <span>{toast}</span>
      <button type="button" className="ne-toast-undo" onClick={() => ctrl.undo()}>Undo</button>
      <button type="button" className={cx("iconbtn")} aria-label="Close" onClick={() => ctrl.ui.setState({ toast: null })}><X size={12} /></button>
    </div>
  );
}
