// One block's text: a contenteditable that keeps the block's markdown as its exact text (markers drawn faint, colour and
// page-link markers squeezed away), so caret offsets are plain UTF-16 offsets into Block.text. The DOM is ours: React
// never re-renders it while typing; typed text goes to the editor controller (saved after a pause / on blur) and the
// styling is redrawn in place, keeping the caret. IME-safe: nothing is touched while a composition is open.
// Port of WritingView/BlockText (BlockText.swift).
import { memo, useEffect, useLayoutEffect, useRef } from "react";
import type { BlockKind, UUID } from "@/core/types";
import type { NSRange } from "@/core/text";
import { runsHtml, styleRuns } from "./model";
import { useEditor, type BlockApi } from "./state";

export interface KeyCtx {
  text: string;
  start: number;
  end: number;
  /** the caret is on the first / last visual line */
  firstLine: boolean;
  lastLine: boolean;
  api: BlockApi;
}

export interface BlockTextProps {
  id: UUID;
  text: string;
  kind: BlockKind;
  className?: string;
  placeholder?: string;
  editable: boolean;
  spellcheck?: boolean;
  language?: string;
  find?: string;
  findCurrent?: NSRange | null;
  label?: string;
  onKey?: (e: KeyboardEvent, ctx: KeyCtx) => boolean;
  /** after typing changed the text: for markdown shortcuts, "/" and "@" */
  onTyped?: (text: string, caret: number, api: BlockApi) => void;
  /** a paste: return true when handled */
  onPaste?: (data: DataTransfer, sel: { start: number; end: number }, api: BlockApi) => boolean;
  onLink?: (url: string) => void;
  /** a drag that started here left this block (target id) or came back (null) */
  onDragOut?: (target: UUID | null) => void;
  onFocus?: () => void;
  onBlur?: () => void;
}

// ---------------------------------------------------------------- caret <-> text offsets

function textNodes(root: Node): Text[] {
  const out: Text[] = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) out.push(n as Text);
  return out;
}
function offsetOf(root: HTMLElement, node: Node, offset: number): number {
  if (node === root || node.nodeType !== 3) {
    // an element and a child index: count the text before that child
    const el = node as Element;
    let total = 0;
    const kids = Array.from(el.childNodes).slice(0, offset);
    for (const k of kids) total += (k.textContent ?? "").length;
    if (el === root) return total;
    return offsetOf(root, el, 0) + total;
  }
  let total = 0;
  for (const t of textNodes(root)) { if (t === node) return total + offset; total += t.data.length; }
  return total;
}
export function getOffsets(root: HTMLElement): { start: number; end: number } | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const r = sel.getRangeAt(0);
  if (!root.contains(r.startContainer) || !root.contains(r.endContainer)) return null;
  return { start: offsetOf(root, r.startContainer, r.startOffset), end: offsetOf(root, r.endContainer, r.endOffset) };
}
function pointAt(root: HTMLElement, offset: number): [Node, number] {
  let left = offset;
  const nodes = textNodes(root);
  for (const t of nodes) {
    if (left <= t.data.length) return [t, left];
    left -= t.data.length;
  }
  const last = nodes[nodes.length - 1];
  return last ? [last, last.data.length] : [root, 0];
}
export function setOffsets(root: HTMLElement, start: number, end = start) {
  const sel = window.getSelection();
  if (!sel) return;
  const r = document.createRange();
  const [a, ao] = pointAt(root, start);
  const [b, bo] = pointAt(root, end);
  r.setStart(a, ao);
  r.setEnd(b, bo);
  sel.removeAllRanges();
  sel.addRange(r);
}
const readText = (el: HTMLElement) => (el.textContent ?? "").replace(/ /g, " ");

/** Whether the collapsed caret sits on the element's first / last line. */
function caretLines(el: HTMLElement): { first: boolean; last: boolean } {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || readText(el) === "") return { first: true, last: true };
  const range = sel.getRangeAt(0).cloneRange();
  range.collapse(true);
  let rect: DOMRect | null = range.getClientRects()[0] ?? null;
  if (!rect) {
    // a caret between elements has no rect: measure a one-character range around it
    const off = getOffsets(el)?.start ?? 0;
    const text = readText(el);
    const [n, o] = pointAt(el, Math.min(off, text.length));
    const probe = document.createRange();
    try {
      if (o < (n.textContent ?? "").length) { probe.setStart(n, o); probe.setEnd(n, o + 1); } else if (o > 0) { probe.setStart(n, o - 1); probe.setEnd(n, o); }
      rect = probe.getClientRects()[0] ?? null;
    } catch { rect = null; }
  }
  if (!rect) return { first: true, last: true };
  const box = el.getBoundingClientRect();
  const line = parseFloat(getComputedStyle(el).lineHeight) || 22;
  return { first: rect.top - box.top < line * 0.8, last: box.bottom - rect.bottom < line * 0.8 };
}

// ---------------------------------------------------------------- the component

export const BlockText = memo(function BlockText(p: BlockTextProps) {
  const ctrl = useEditor();
  const ref = useRef<HTMLDivElement>(null);
  const props = useRef(p);
  props.current = p;
  const composing = useRef(false);
  const lastHtml = useRef<string | null>(null);

  const htmlFor = (text: string) => {
    const q = props.current;
    return runsHtml(styleRuns(text, { kind: q.kind, language: q.language, find: q.find, findCurrent: q.findCurrent }), text);
  };
  /** Redraws the styling for `text`, keeping the caret, when the look changed. */
  const draw = (text: string, force = false) => {
    const el = ref.current;
    if (!el || composing.current) return;
    const html = htmlFor(text);
    if (!force && html === lastHtml.current && el.innerHTML === html) return;
    const focused = document.activeElement === el;
    const sel = focused ? getOffsets(el) : null;
    if (el.innerHTML !== html) el.innerHTML = html;
    lastHtml.current = html;
    if (focused && sel) setOffsets(el, Math.min(sel.start, text.length), Math.min(sel.end, text.length));
  };

  const api = useRef<BlockApi | null>(null);
  if (!api.current) {
    api.current = {
      get el() { return ref.current!; },
      text: () => (ref.current ? readText(ref.current) : ""),
      selection: () => (ref.current ? getOffsets(ref.current) : null),
      select: (start, end = start) => { if (ref.current) setOffsets(ref.current, start, end); },
      redraw: (text) => { composing.current = false; draw(text, true); },
      setText: (text, start, end = start) => {
        const el = ref.current; if (!el) return;
        ctrl.checkpoint();
        composing.current = false;
        draw(text, true);
        if (document.activeElement !== el) el.focus({ preventScroll: true });
        setOffsets(el, Math.min(start, text.length), Math.min(end, text.length));
        ctrl.typed(props.current.id, text);
      },
    } as BlockApi;
  }

  // the text from the store (or what's being typed) drawn into the DOM
  useLayoutEffect(() => {
    const want = ctrl.pending.get(p.id) ?? p.text;
    const el = ref.current;
    if (!el || composing.current) return;
    if (readText(el) !== want) draw(want, true); else draw(want);
  });

  useEffect(() => {
    ctrl.apis.set(p.id, api.current!);
    if (ctrl.wants(p.id)) ctrl.applyFocus();
    return () => { if (ctrl.apis.get(p.id) === api.current) ctrl.apis.delete(p.id); };
  }, [ctrl, p.id]);

  // native listeners: beforeinput (undo, formatting, line breaks) and paste/copy need the real events
  useEffect(() => {
    const el = ref.current!;
    const before = (e: InputEvent) => {
      const q = props.current;
      switch (e.inputType) {
        case "historyUndo": e.preventDefault(); ctrl.undo(); return;
        case "historyRedo": e.preventDefault(); ctrl.redo(); return;
        case "formatBold": case "formatItalic": case "formatUnderline": case "formatStrikeThrough": case "formatFontColor": case "formatBackColor":
          e.preventDefault(); return;
        case "insertParagraph": case "insertLineBreak":
          e.preventDefault();
          if (q.kind === "code") insertPlain("\n");
          return;
        case "insertFromPaste": case "insertFromPasteAsQuotation":
          return; // handled by the paste listener
        case "insertCompositionText": return;
        default:
          if (!q.editable) { e.preventDefault(); return; }
          ctrl.checkpoint(q.id);
      }
    };
    const insertPlain = (s: string) => {
      const sel = getOffsets(el); if (!sel) return;
      const t = readText(el);
      const next = t.slice(0, sel.start) + s + t.slice(sel.end);
      ctrl.checkpoint(props.current.id);
      draw(next, true);
      setOffsets(el, sel.start + s.length);
      ctrl.typed(props.current.id, next);
      props.current.onTyped?.(next, sel.start + s.length, api.current!);
    };
    const paste = (e: ClipboardEvent) => {
      e.preventDefault();
      const q = props.current;
      if (!q.editable || !e.clipboardData) return;
      const sel = getOffsets(el) ?? { start: readText(el).length, end: readText(el).length };
      if (q.onPaste?.(e.clipboardData, sel, api.current!)) return;
      const plain = (e.clipboardData.getData("text/plain") ?? "").replace(/\r\n?/g, q.kind === "code" ? "\n" : " ").replace(/\n/g, q.kind === "code" ? "\n" : " ");
      if (plain !== "") insertPlain(plain);
    };
    const copy = (e: ClipboardEvent, cut: boolean) => {
      const sel = getOffsets(el);
      if (!sel || sel.start === sel.end || !e.clipboardData) return;
      e.preventDefault();
      const t = readText(el);
      e.clipboardData.setData("text/plain", t.slice(sel.start, sel.end));
      if (cut && props.current.editable) {
        const next = t.slice(0, sel.start) + t.slice(sel.end);
        ctrl.checkpoint();
        draw(next, true);
        setOffsets(el, sel.start);
        ctrl.typed(props.current.id, next);
      }
    };
    const onCopy = (e: ClipboardEvent) => copy(e, false);
    const onCut = (e: ClipboardEvent) => copy(e, true);
    const start = () => { composing.current = true; ctrl.checkpoint(props.current.id); };
    const end = () => { composing.current = false; onInput(); };
    el.addEventListener("beforeinput", before);
    el.addEventListener("paste", paste);
    el.addEventListener("copy", onCopy);
    el.addEventListener("cut", onCut);
    el.addEventListener("compositionstart", start);
    el.addEventListener("compositionend", end);
    return () => {
      el.removeEventListener("beforeinput", before); el.removeEventListener("paste", paste); el.removeEventListener("copy", onCopy);
      el.removeEventListener("cut", onCut); el.removeEventListener("compositionstart", start); el.removeEventListener("compositionend", end);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctrl]);

  const onInput = () => {
    const el = ref.current;
    if (!el || composing.current) return;
    const text = readText(el);
    draw(text);
    const caret = getOffsets(el)?.start ?? text.length;
    ctrl.typed(props.current.id, text);
    props.current.onTyped?.(text, caret, api.current!);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const native = e.nativeEvent;
    if (native.isComposing || native.keyCode === 229) return;
    const el = ref.current!;
    const q = props.current;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "z" || e.key === "Z" || e.key === "y" || e.key === "Y")) {
      e.preventDefault(); e.stopPropagation();
      if (e.key.toLowerCase() === "y" || e.shiftKey) ctrl.redo(); else ctrl.undo();
      return;
    }
    if (!q.onKey) return;
    const sel = getOffsets(el) ?? { start: 0, end: 0 };
    const vertical = e.key === "ArrowUp" || e.key === "ArrowDown";
    const lines = vertical ? caretLines(el) : { first: false, last: false };
    const ctx: KeyCtx = { text: readText(el), start: sel.start, end: sel.end, firstLine: lines.first, lastLine: lines.last, api: api.current! };
    if (q.onKey(native, ctx)) { e.preventDefault(); e.stopPropagation(); }
  };

  // links: a page/day/reminder mention opens on click; a web link on Ctrl+click
  const onClick = (e: React.MouseEvent) => {
    const span = (e.target as HTMLElement).closest<HTMLElement>("[data-href]");
    if (!span) return;
    const url = span.dataset.href!;
    if (url.startsWith("plume://") || e.ctrlKey || e.metaKey || !props.current.editable) {
      e.preventDefault();
      props.current.onLink?.(url);
    }
  };

  // dragging out of the block chooses whole blocks, as Notion does
  const onMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || !props.current.onDragOut) return;
    const el = ref.current!;
    let out: UUID | null | undefined;
    const move = (m: MouseEvent) => {
      const box = el.getBoundingClientRect();
      let target: UUID | null = null;
      if (m.clientY < box.top - 4 || m.clientY > box.bottom + 4) {
        const rows = Array.from(el.closest(".ne-doc")?.querySelectorAll<HTMLElement>("[data-block]") ?? []);
        let best: [UUID, number] | null = null;
        for (const r of rows) {
          const b = r.getBoundingClientRect();
          const d = m.clientY > b.bottom ? m.clientY - b.bottom : m.clientY < b.top ? b.top - m.clientY : 0;
          if (!best || d < best[1]) best = [r.dataset.block!, d];
        }
        target = best && best[0] !== props.current.id ? best[0] : null;
      }
      if (target !== out && (target !== null || out)) {
        out = target;
        props.current.onDragOut?.(target);
        if (target === null) { el.focus({ preventScroll: true }); }
      }
      if (target) window.getSelection()?.removeAllRanges();
    };
    const up = () => { window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up); };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  return (
    <div
      ref={ref}
      className={"bt " + (p.className ?? "")}
      data-bt={p.id}
      data-placeholder={p.placeholder ?? ""}
      contentEditable={p.editable ? "true" : "false"}
      suppressContentEditableWarning
      spellCheck={p.spellcheck ?? true}
      role="textbox"
      aria-multiline={p.kind === "code"}
      aria-label={p.label}
      tabIndex={p.editable ? undefined : 0}
      onInput={onInput}
      onKeyDown={onKeyDown}
      onClick={onClick}
      onMouseDown={onMouseDown}
      onFocus={p.onFocus}
      onBlur={() => { ctrl.flush(); p.onBlur?.(); }}
    />
  );
});
