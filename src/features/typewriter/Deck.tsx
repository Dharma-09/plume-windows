// The paper in its machine (TypewriterDeck + TypeTextView + TypewriterText in TypewriterMode.swift). The sheet is laid
// out here, letter by letter, so each strike can be inked a little differently and the type guide knows where the next
// letter lands; a hidden textarea takes the keyboard (typing, IME, undo, paste). The paper scrolls so the line being
// typed sits at the strike point just above the machine, and the type guide travels along the line to the caret.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import typewriterPhoto from "@/assets/Typewriter.png";
import {
  backdropColor, caretColor, caretPoint, Dice, fontFor, foxing, geometry, glyphHeightFor, indexAtPoint, inkColor, isSlim, layoutText, lineBounds, lineHeightFor,
  paperAge, paperColor, paragraphAt, rgba, sheetFull, shouldRing, SLIM_BELOW, strikeVariance, tornEdge, verticalMove, type Layout, type TypewriterStyle,
} from "./logic";
import { driedFlowers, FLOWERS_ASPECT, paperTile } from "./art";
import { Carriage, MachineFront, PhotoMachine, reducedMotion, SlimCarriage, TypeGuide, type Move, type Pressable } from "./machines";
import { typewriterSound } from "./sound";
import type { SoundKind } from "./samples";

/** AppKit's line fragment padding: the text starts this far in from the column's edge. */
const PAD = 5;

export interface DeckProps {
  prefix: string;
  text: string;
  style: TypewriterStyle;
  editable: boolean;
  sound: boolean;
  /** What's on the paper, written into the note after a pause. */
  onChange: (text: string) => void;
  onTyping: () => void;
  /** Puts the page break in the note (the sheet has been pulled out). */
  onTear: () => void;
  onSwitchLamp: () => void;
  /** Bumped to tear the sheet off (the bar's scissors, Ctrl+Enter). */
  tearSignal: number;
  /** Bumped to hand the keyboard back to the paper. */
  focusSignal: number;
  /** Set to a function that writes pending typing into the note at once. */
  flushRef: MutableRefObject<(() => void) | null>;
}

// ---------------------------------------------------------------- measuring

const measurers = new Map<string, (ch: string) => number>();
// widths measured before a face finished loading are wrong: forget them when it arrives
if (typeof document !== "undefined" && document.fonts) {
  document.fonts.addEventListener?.("loadingdone", () => measurers.clear());
  void document.fonts.load('16px "Courier Prime"').catch(() => {});
}
function measurer(font: string): (ch: string) => number {
  const have = measurers.get(font);
  if (have) return have;
  const cache = new Map<string, number>();
  let ctx: CanvasRenderingContext2D | null = null;
  try { ctx = document.createElement("canvas").getContext("2d"); } catch { ctx = null; }
  if (ctx) ctx.font = font;
  const size = parseFloat(font) || 19;
  const m = (ch: string): number => {
    let w = cache.get(ch);
    if (w === undefined) {
      if (ch === "\t") w = m(" ") * 4;
      else { const got = ctx ? ctx.measureText(ch).width : NaN; w = Number.isFinite(got) && got > 0 ? got : size * 0.6; }
      cache.set(ch, w);
    }
    return w;
  };
  measurers.set(font, m);
  return m;
}

// ---------------------------------------------------------------- the sheet of paper

/** The sheet: its colour and texture, the browned edges and foxing that age brings, the top edge catching the light. */
const PaperSheet = memo(function PaperSheet({ x, y, width, height, style }: { x: number; y: number; width: number; height: number; style: TypewriterStyle }) {
  const tile = paperTile(style);
  const age = paperAge(style.sheet);
  const tan = "153, 107, 46"; // srgb 0.6, 0.42, 0.18
  // the older the paper, the wider and darker its edges have browned
  const reach = 34 * Math.max(1, age * 1.4), burn = Math.min(0.42, (style.night ? 0.12 : 0.16) * age);
  const spots = useMemo(() => foxing(width, height), [width, height]);
  return (
    <div className="tw-sheet" style={{
      left: x, top: y, width, height, backgroundColor: paperColor(style), backgroundImage: tile ? `url(${tile})` : undefined,
      boxShadow: `0 0 14px rgba(0,0,0,${style.night ? 0.6 : 0.3})`,
    }}>
      <div className="tw-fill" style={{ width: reach, background: `linear-gradient(to right, rgba(${tan},${burn}), rgba(${tan},0))` }} />
      <div className="tw-fill" style={{ left: "auto", right: 0, width: reach, background: `linear-gradient(to left, rgba(${tan},${burn}), rgba(${tan},0))` }} />
      <div className="tw-fill" style={{ bottom: "auto", height: reach * 0.9, background: `linear-gradient(to bottom, rgba(${tan},${burn}), rgba(${tan},0))` }} />
      {spots.map((s, i) => (
        <div key={i} style={{ position: "absolute", left: s.x - s.r, top: s.y - s.r, width: s.r * 2, height: s.r * 2, borderRadius: "50%", background: `radial-gradient(closest-side, rgba(${tan},0.22), rgba(${tan},0))` }} />
      ))}
      <div className="tw-fill" style={{ bottom: "auto", height: 1, background: `rgba(255,255,255,${style.night ? 0.06 : 0.5})` }} />
      <div className="tw-fill" style={{ width: 2, background: "rgba(0,0,0,0.06)" }} />
      <div className="tw-fill" style={{ left: "auto", right: 0, width: 2, background: "rgba(0,0,0,0.06)" }} />
    </div>
  );
});

// ---------------------------------------------------------------- the typed lines

/** One line as typed. Each letter is struck a little differently, by its place, so the page looks the same each time;
 *  what was typed before the editable part is faded. */
const TypedLine = memo(function TypedLine({ chars, start, prefixLength, top, ink, px, dim }: {
  chars: string; start: number; prefixLength: number; top: number; ink: string; px: number; dim: boolean;
}) {
  const parts: (JSX.Element | string)[] = [];
  let plain = "";
  const flush = (k: number) => { if (plain) { parts.push(<span key={"p" + k} style={{ color: rgba(ink, 0.45) }}>{plain}</span>); plain = ""; } };
  for (let k = 0; k < chars.length; k++) {
    const i = start + k, ch = chars[k];
    if (i < prefixLength) { plain += ch; continue; }
    flush(k);
    if (ch === " " || ch === "\t") { parts.push(ch); continue; }
    const [a, b, c] = strikeVariance(i, ch.charCodeAt(0));
    parts.push(<span key={k} style={{
      color: rgba(ink, 0.7 + 0.3 * a),
      WebkitTextStroke: `${((0.8 + 2.2 * c) * px / 100).toFixed(2)}px ${rgba(ink, 0.55 + 0.35 * a)}`,
      position: "relative", top: -((b - 0.5) * 0.8),
    }}>{ch}</span>);
  }
  flush(chars.length);
  return <div className="tw-line" style={{ top, opacity: dim ? 0.28 : 1 }}>{parts}</div>;
});

function Typed({ layout, full, prefixLength, style, px, focusRange }: {
  layout: Layout; full: string; prefixLength: number; style: TypewriterStyle; px: number; focusRange: { start: number; end: number } | null;
}) {
  const ink = inkColor(style);
  return (
    <>
      {layout.lines.map((l, n) => {
        const dim = focusRange !== null && !(l.start >= focusRange.start && (l.start < focusRange.end || l.start === focusRange.start));
        return <TypedLine key={n} chars={full.slice(l.start, l.end)} start={l.start} prefixLength={prefixLength} top={n * layout.lineHeight} ink={ink} px={px} dim={dim} />;
      })}
    </>
  );
}

// ---------------------------------------------------------------- the torn-off sheet

interface Torn {
  layout: Layout; full: string; prefixLength: number; style: TypewriterStyle; px: number; font: string;
  textTop: number; left: number; column: number; strikeY: number; height: number; seed: number;
}

/** The sheet being pulled out: tugged twice against the platen, ripped free with a ragged bottom edge, pulled up and away. */
function TornSheet({ t }: { t: Torn }) {
  const outer = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null);
  const sheetX = t.left - 70, sheetTop = t.textTop - 90, sheetW = t.column + 140;
  const top = Math.max(0, sheetTop), bottom = t.strikeY + 18, h = Math.max(0, bottom - top);
  useEffect(() => {
    const rise = h + t.strikeY;
    const tr = (x: number, y: number, r: number) => ({ transform: `translate(${x}px, ${y}px) rotate(${r}rad)` });
    outer.current?.animate([
      { ...tr(0, 0, 0), offset: 0 }, { ...tr(0, -10, 0.004), offset: 0.08 }, { ...tr(0, -3, 0), offset: 0.14 },
      { ...tr(0, -16, -0.01), offset: 0.24 }, { ...tr(70, -rise, -0.13), offset: 1 },
    ], { duration: 950, easing: "ease-in", fill: "forwards" });
    inner.current?.animate([{ opacity: 1, offset: 0 }, { opacity: 1, offset: 0.7 }, { opacity: 0, offset: 1 }], { duration: 950, easing: "ease-in", fill: "forwards" });
  }, [h, t.strikeY]);
  if (h < 20 || sheetW < 20) return null;
  return (
    <div ref={outer} className="tw-torn" style={{ left: sheetX, top, width: sheetW, height: h }}>
      <div ref={inner} style={{ position: "absolute", inset: 0, overflow: "hidden", clipPath: tornEdge(sheetW, h, t.seed) }}>
        <div style={{ position: "absolute", left: -sheetX, top: t.textTop - top }}>
          <PaperSheet x={sheetX} y={-90} width={sheetW} height={90 + t.layout.lines.length * t.layout.lineHeight + t.height} style={t.style} />
          <div className="tw-text" style={{ left: t.left + PAD, top: t.layout.lineHeight - glyphHeightFor(t.px), font: t.font, lineHeight: `${glyphHeightFor(t.px)}px` }}>
            <Typed layout={t.layout} full={t.full} prefixLength={t.prefixLength} style={t.style} px={t.px} focusRange={null} />
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the deck

export function Deck(p: DeckProps) {
  const { style, editable } = p;
  const host = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const fx = useRef<HTMLDivElement>(null);
  const machine = useRef<Pressable>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [value, setValue] = useState(p.text);
  const [prefix, setPrefix] = useState(p.prefix);
  const [sel, setSel] = useState({ start: p.text.length, end: p.text.length, caret: p.text.length });
  const [focused, setFocused] = useState(false);
  const [photoOk, setPhotoOk] = useState(true);
  const [hidden, setHidden] = useState(false);
  const [feed, setFeed] = useState({ y: 0, animate: false });
  const [torn, setTorn] = useState<Torn | null>(null);
  const move = useRef<Move>("none");
  const pending = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>();
  const bellLine = useRef(-1);
  const tearing = useRef(false);
  const goalX = useRef<number | null>(null);
  const valueRef = useRef(p.text);
  const props = useRef(p);
  props.current = p;

  // ---- geometry and layout
  useLayoutEffect(() => {
    const el = host.current; if (!el) return;
    const read = () => { move.current = "none"; setSize({ w: el.clientWidth, h: el.clientHeight }); };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const font = fontFor(style.face, style.size);
  const fontCss = `${font.px}px ${font.family}`;
  const lh = lineHeightFor(font.px);
  const measure = useMemo(() => measurer(fontCss), [fontCss]);
  const g = geometry(size.w, size.h, style, photoOk);
  const slim = isSlim(style);
  const usesPhoto = style.machine && !slim && photoOk;
  const full = prefix + value;
  const layout = useMemo(() => layoutText(full, Math.max(20, g.column - 2 * PAD), measure, lh), [full, g.column, measure, lh]);
  const caretFull = prefix.length + sel.caret;
  const cp = caretPoint(layout, caretFull);
  const textTop = g.strikeY - cp.y;
  const caretX = g.left + PAD + cp.x;
  const latest = useRef({ layout, prefix, value, g, textTop, caretX, fontCss, px: font.px, h: size.h });
  latest.current = { layout, prefix, value, g, textTop, caretX, fontCss, px: font.px, h: size.h };

  // ---- the note in and out
  const sync = useCallback(() => {
    const ta = area.current; if (!ta) return;
    const caret = ta.selectionDirection === "backward" ? ta.selectionStart : ta.selectionEnd;
    setSel((s) => (s.start === ta.selectionStart && s.end === ta.selectionEnd && s.caret === caret ? s : { start: ta.selectionStart, end: ta.selectionEnd, caret }));
  }, []);

  /** Writes what's on the paper into the note. */
  const flush = useCallback(() => {
    clearTimeout(saveTimer.current); saveTimer.current = undefined;
    if (!pending.current) return;
    pending.current = false;
    props.current.onChange(valueRef.current);
  }, []);
  p.flushRef.current = flush;
  useEffect(() => () => flush(), [flush]);

  // while typing, the paper is ahead of the note until the pause saves it: never load over it
  useEffect(() => {
    if (pending.current) return;
    const ta = area.current; if (!ta) return;
    if (p.prefix === prefix && p.text === ta.value) return;
    const caret = ta.selectionEnd;
    ta.value = p.text; valueRef.current = p.text;
    move.current = "none";
    setValue(p.text); setPrefix(p.prefix);
    const c = Math.min(p.text.length, Math.max(0, caret));
    ta.setSelectionRange(c, c);
    sync();
  }, [p.prefix, p.text, prefix, sync]);

  // ---- focus
  useEffect(() => {
    const ta = area.current; if (!ta) return;
    ta.setSelectionRange(ta.value.length, ta.value.length);
    sync();
    const t = setTimeout(() => ta.focus({ preventScroll: true }), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (p.focusSignal) area.current?.focus({ preventScroll: true }); }, [p.focusSignal]);
  useEffect(() => {
    const h = () => { if (document.activeElement === area.current) sync(); };
    document.addEventListener("selectionchange", h);
    return () => document.removeEventListener("selectionchange", h);
  }, [sync]);
  useEffect(() => { if (move.current === "none") { const r = requestAnimationFrame(() => { move.current = "key"; }); return () => cancelAnimationFrame(r); } });

  // ---- sounds and strikes
  const key = useCallback((kind: SoundKind) => {
    if (props.current.sound) typewriterSound.play(kind);
    props.current.onTyping();
  }, []);
  useEffect(() => () => typewriterSound.stop(), []);

  const press = (typed: string) => { if (props.current.style.machine) machine.current?.press(typed); };

  /** The type bar hits: the letter lands a touch large and dark, then settles into the paper; fresh ink blooms round it. */
  const strike = (index: number) => {
    const L = latest.current;
    if (reducedMotion() || index < L.prefix.length || !fx.current) return;
    const full = L.prefix + L.value;
    const letter = full[index];
    if (!letter || letter.trim() === "") return;
    const at = caretPoint(L.layout, index), line = L.layout.lines[at.line];
    const k = index - line.start;
    const w = (line.xs[k + 1] ?? line.xs[k]) - line.xs[k];
    const glyphH = glyphHeightFor(L.px);
    const rect = { x: line.xs[k], y: at.line * L.layout.lineHeight, w: Math.max(w, 1), h: glyphH };
    const host = fx.current;
    const ink = inkColor(props.current.style);
    const stamp = document.createElement("span");
    stamp.textContent = letter;
    Object.assign(stamp.style, {
      position: "absolute", left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px`, lineHeight: `${rect.h}px`,
      textAlign: "center", font: L.fontCss, color: ink, opacity: "0", pointerEvents: "none", whiteSpace: "pre",
    } satisfies Partial<CSSStyleDeclaration>);
    host.appendChild(stamp);
    stamp.animate([{ transform: "scale(1.35)" }, { transform: "scale(1)" }], { duration: 70 });
    stamp.animate([{ opacity: 1, offset: 0 }, { opacity: 1, offset: 1 / 3 }, { opacity: 0, offset: 1 }], { duration: 180 });
    setTimeout(() => stamp.remove(), 220);
    wetInk(host, rect, index, ink, props.current.style.night);
  };

  const afterKey = (isReturn: boolean, before: number) => {
    const L = latest.current;
    const typed = L.value.length > before;
    const ta = area.current; if (!ta) return;
    const at = caretPoint(L.layout, L.prefix.length + ta.selectionEnd);
    // rings once per line when the caret gets near the right margin, like a real machine
    if (props.current.editable && shouldRing(PAD + at.x, L.g.column, at.y, bellLine.current)) { bellLine.current = at.y; key("bell"); }
    if (typed && !isReturn) strike(L.prefix.length + ta.selectionEnd - 1);
    // a full sheet comes out by itself at the end of its last line
    if (typed && isReturn && sheetFull(L.layout, L.prefix + L.value)) setTimeout(() => tear(), 350);
  };

  // ---- the keyboard
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.key === "Process" || e.key === "Escape") return;
    const ta = e.currentTarget;
    const ctrl = e.ctrlKey || e.metaKey;
    const isReturn = e.key === "Enter";
    const vertical = e.key === "ArrowUp" || e.key === "ArrowDown";
    if (!vertical) goalX.current = null;
    if (!ctrl && !e.altKey && (vertical || e.key === "Home" || e.key === "End")) {
      // the caret moves by the lines on the paper, not the textarea's own
      e.preventDefault();
      const L = latest.current, pl = L.prefix.length;
      const backward = ta.selectionDirection === "backward";
      const active = (backward ? ta.selectionStart : ta.selectionEnd) + pl;
      const anchor = (backward ? ta.selectionEnd : ta.selectionStart) + pl;
      let next: number;
      if (vertical) {
        if (goalX.current === null) goalX.current = caretPoint(L.layout, active).x;
        next = verticalMove(L.layout, active, e.key === "ArrowUp" ? -1 : 1, goalX.current);
      } else {
        const b = lineBounds(L.layout, active);
        next = e.key === "Home" ? b.start : b.end;
      }
      next = Math.max(pl, next) - pl;
      move.current = "key";
      if (e.shiftKey) { const a = anchor - pl; ta.setSelectionRange(Math.min(a, next), Math.max(a, next), next < a ? "backward" : "forward"); }
      else ta.setSelectionRange(next, next);
      sync();
      return;
    }
    if (ctrl) return;
    if (e.key === "Tab" && !e.altKey) {
      // a tab goes onto the paper, as on the Mac, rather than moving the keyboard elsewhere
      e.preventDefault();
      if (editable && !document.execCommand("insertText", false, "\t")) ta.setRangeText("\t", ta.selectionStart, ta.selectionEnd, "end");
      return;
    }
    const printable = e.key.length === 1 || [...e.key].length === 1;
    if (editable && printable && !isReturn) press(e.key);
    if (editable) {
      switch (e.key) {
        case "Enter": key("ret"); bellLine.current = -1; break;
        case "Backspace": case "Delete": key("back"); break;
        case " ": key("space"); break;
        default: if (printable) key("key");
      }
    }
    move.current = isReturn ? "back" : "key";
    const before = ta.value.length;
    setTimeout(() => afterKey(isReturn, before), 0);
  };

  const onInput = (e: React.FormEvent<HTMLTextAreaElement>) => {
    const v = e.currentTarget.value;
    valueRef.current = v;
    setValue(v);
    sync();
    pending.current = true;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flush, 600);
  };

  // ---- the mouse: click on the paper to put the caret there; drag to select
  const indexAt = (clientX: number, clientY: number) => {
    const el = host.current!, r = el.getBoundingClientRect(), L = latest.current;
    const i = indexAtPoint(L.layout, clientX - r.left - (L.g.left + PAD), clientY - r.top - L.textTop);
    return i < L.prefix.length ? -1 : i - L.prefix.length;
  };
  const onMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const ta = area.current; if (!ta) return;
    e.preventDefault();
    ta.focus({ preventScroll: true });
    const first = indexAt(e.clientX, e.clientY);
    const anchor = first < 0 ? ta.value.length : first;
    move.current = "key";
    ta.setSelectionRange(anchor, anchor); sync();
    const drag = (m: MouseEvent) => {
      const i = indexAt(m.clientX, m.clientY);
      const to = i < 0 ? 0 : i;
      ta.setSelectionRange(Math.min(anchor, to), Math.max(anchor, to), to < anchor ? "backward" : "forward"); sync();
    };
    const up = () => { window.removeEventListener("mousemove", drag); window.removeEventListener("mouseup", up); };
    window.addEventListener("mousemove", drag); window.addEventListener("mouseup", up);
  };

  // ---- tearing the sheet off
  const tear = () => {
    if (tearing.current) return;
    tearing.current = true;
    flush();
    const motion = !reducedMotion();
    const L = latest.current;
    if (motion && L.h > 0) {
      setTorn({
        layout: L.layout, full: L.prefix + L.value, prefixLength: L.prefix.length, style: props.current.style, px: L.px, font: L.fontCss,
        textTop: L.textTop, left: L.g.left, column: L.g.column, strikeY: L.g.strikeY, height: L.h, seed: Math.floor(Date.now() / 1000),
      });
    }
    setHidden(true);
    key("rip");
    props.current.onTear();
    // a fresh sheet rolls up from behind the platen
    setTimeout(() => {
      move.current = "none";
      setHidden(false);
      if (!motion) return;
      key("feed");
      setFeed({ y: 150, animate: false });
      requestAnimationFrame(() => requestAnimationFrame(() => setFeed({ y: 0, animate: true })));
    }, motion ? 350 : 0);
    setTimeout(() => { setTorn(null); tearing.current = false; }, 1000);
  };
  const tearRef = useRef(tear);
  tearRef.current = tear;
  const lastTear = useRef(p.tearSignal);
  useEffect(() => { if (p.tearSignal !== lastTear.current) { lastTear.current = p.tearSignal; tearRef.current(); } }, [p.tearSignal]);

  // ---- drawing
  const anim = (quick: number, slow: number, prop = "transform") => {
    const m = move.current;
    if (m === "none" || reducedMotion()) return "none";
    return m === "back" ? `${prop} ${slow}ms ease-in-out` : `${prop} ${quick}ms ease-out`;
  };
  const focusRange = style.focus ? paragraphAt(full, caretFull) : null;
  const contentHeight = layout.lines.length * lh;
  const sheet = { x: g.left - 70, y: -90, width: g.column + 140, height: 90 + contentHeight + size.h };
  const caretH = glyphHeightFor(font.px);
  const S = prefix.length + sel.start, E = prefix.length + sel.end;
  const selRects = S === E ? [] : layout.lines.flatMap((l, n) => {
    const s = Math.max(l.start, S), e = Math.min(l.end, E);
    // a selection that runs on past a line break shows a little past the line's end
    const runs = l.last && E > l.end && S <= l.end;
    if (s > e || (s === e && !runs)) return [];
    const x1 = l.xs[s - l.start], x2 = l.xs[e - l.start] + (runs ? 6 : 0);
    return [{ x: x1, y: n * lh, w: Math.max(2, x2 - x1) }];
  });
  const night = style.night;
  const spot = { x: caretX, y: g.strikeY - 30 };
  const flowerH = Math.min(560, Math.max(200, g.strikeY - 30));
  const ready = size.w > 0 && size.h > 0;

  return (
    <div ref={host} className="tw-deck" style={{ background: backdropColor(style) }} onMouseDown={onMouseDown}>
      {ready && (
        <>
          <div className="tw-clip" style={{
            height: Math.min(size.h, g.paperEnd), transform: `translateY(${feed.y}px)`, visibility: hidden ? "hidden" : "visible",
            transition: feed.animate && !reducedMotion() ? "transform 500ms ease-out" : "none",
          }}>
            <div className="tw-scroll" style={{ transform: `translateY(${textTop}px)`, transition: anim(50, 320) }}>
              <PaperSheet {...sheet} style={style} />
              <div className="tw-text" style={{ left: g.left + PAD, top: lh - caretH, font: fontCss, lineHeight: `${caretH}px` }}>
                {selRects.map((r, i) => <div key={i} className="tw-selection" style={{ left: r.x, top: r.y, width: r.w, height: caretH, background: rgba(caretColor(style), 0.18) }} />)}
                <Typed layout={layout} full={full} prefixLength={prefix.length} style={style} px={font.px} focusRange={focusRange} />
                {focused && sel.start === sel.end && (
                  <div key={caretFull} className="tw-caret" style={{ left: cp.x - 1, top: cp.line * lh, height: caretH, background: caretColor(style) }} />
                )}
                <div ref={fx} className="tw-fx" />
              </div>
            </div>
          </div>
          {torn && <TornSheet t={torn} />}
          {style.machine && !slim && <Carriage width={size.w} strikeY={g.strikeY} left={g.left} column={g.column} pad={PAD} step={Math.max(6, measure("M"))} photo={usesPhoto} style={style} />}
          {style.machine && !slim && !usesPhoto && <MachineFront ref={machine} width={size.w} top={g.strikeY + 15} height={Math.max(0, size.h - g.strikeY - 15)} target={caretX} style={style} />}
          {usesPhoto && g.photo && <PhotoMachine ref={machine} src={typewriterPhoto} frame={g.photo} target={caretX} night={night} onError={() => setPhotoOk(false)} />}
          {style.machine && !slim && <TypeGuide x={caretX} y={g.strikeY + (usesPhoto ? 13 : 15)} photo={usesPhoto} move={move.current} />}
          {slim && <SlimCarriage ref={machine} width={size.w} railY={g.strikeY + SLIM_BELOW} x={caretX} night={night} move={move.current} onSwitchLamp={p.onSwitchLamp} />}
          {style.sheet === "flowers" && (
            <img className="tw-flowers" src={driedFlowers()} alt="" draggable={false} style={{
              left: g.left + g.column - 24, top: Math.max(20, g.strikeY - flowerH + 20), height: flowerH, width: flowerH * FLOWERS_ASPECT, opacity: night ? 0.55 : 1,
            }} />
          )}
          {night ? (
            <>
              {/* the dark room with an oval of light where you type */}
              <div className="tw-light tw-shade" style={{ transform: `translate(${spot.x}px, ${spot.y}px)`, transition: anim(180, 400) }} />
              {!slim && <div className="tw-light tw-glow" style={{ transform: `translate(${spot.x}px, ${spot.y}px)`, transition: anim(180, 400) }} />}
            </>
          ) : (
            // soft daylight from the window side, with darker corners
            <div className="tw-daylight" />
          )}
        </>
      )}
      <textarea
        ref={area} className="tw-input" aria-label="Typewriter page" spellCheck={false} wrap="off" readOnly={!editable} defaultValue={p.text} onSelect={sync}
        autoCapitalize="off" autoCorrect="off" autoComplete="off"
        style={{ left: caretX, top: g.strikeY - lh / 2, height: lh, font: fontCss }}
        onKeyDown={onKeyDown} onInput={onInput} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        onMouseDown={(e) => e.stopPropagation()}
      />
    </div>
  );
}

/** Fresh ink: a faint bloom soaks out round the letter into the paper and dries away, and now and then the type bar
 *  leaves a fleck or two beside it. Drawn over the page for a moment only; the text and the note never change. */
function wetInk(host: HTMLElement, rect: { x: number; y: number; w: number; h: number }, index: number, ink: string, night: boolean) {
  const d = new Dice((BigInt(index) * 2654435761n + BigInt(Date.now())) & ((1n << 64n) - 1n));
  const roll = () => d.next();
  const side = Math.max(rect.w, rect.h) * 1.5;
  const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
  const bloom = document.createElement("div");
  Object.assign(bloom.style, {
    position: "absolute", left: `${cx - side / 2}px`, top: `${cy - side / 2}px`, width: `${side}px`, height: `${side}px`, borderRadius: "50%",
    background: `radial-gradient(closest-side, ${rgba(ink, night ? 0.16 : 0.2)}, ${rgba(ink, 0)})`, opacity: "0", pointerEvents: "none",
  } satisfies Partial<CSSStyleDeclaration>);
  host.appendChild(bloom);
  bloom.animate([{ transform: "scale(0.55)" }, { transform: "scale(1.15)" }], { duration: 700, easing: "ease-out" });
  bloom.animate([{ opacity: 0, offset: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 0, offset: 1 }], { duration: 700 });
  const gone: HTMLElement[] = [bloom];
  // about one strike in eight throws a fleck or two, which takes longer to dry
  if (roll() < 0.125) {
    const n = roll() < 0.5 ? 1 : 2;
    for (let i = 0; i < n; i++) {
      const r = 0.5 + roll() * 0.8;
      const fleck = document.createElement("div");
      const fx = cx + (roll() - 0.5) * rect.w * 2.4 - r, fy = cy + (roll() - 0.5) * rect.h * 1.4 - r;
      Object.assign(fleck.style, {
        position: "absolute", left: `${fx}px`, top: `${fy}px`, width: `${r * 2}px`, height: `${r * 2}px`, borderRadius: "50%",
        background: rgba(ink, 0.5), opacity: "0", pointerEvents: "none",
      } satisfies Partial<CSSStyleDeclaration>);
      host.appendChild(fleck);
      fleck.animate([{ opacity: 0, offset: 0 }, { opacity: 1, offset: 0.05 }, { opacity: 1, offset: 0.55 }, { opacity: 0, offset: 1 }], { duration: 1800 });
      gone.push(fleck);
    }
  }
  setTimeout(() => gone.forEach((el) => el.remove()), 1900);
}
