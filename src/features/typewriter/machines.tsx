// The machines drawn around the paper: the slim carriage (a rail with a type head and a lamp), the photographed
// classic portable, and the drawn classic (carriage, bail, margin scale, type guide, body, basket and keys) used
// when the photo can't be loaded. Port of SlimCarriage, PhotoMachine, CarriageView, TypeGuide and MachineFront.
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState, type CSSProperties } from "react";
import { enamelColor, GUIDE_WIDTH, PHOTO, SLIM_BELOW, type TypewriterStyle } from "./logic";

export const reducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** How a move animates: not at all (layout), a quick slide (a key), or the slow run back (a carriage return). */
export type Move = "none" | "key" | "back";

const WARM = "255, 204, 133"; // srgb 1, 0.8, 0.52
const gray = (w: number, a = 1) => `rgba(${Math.round(w * 255)}, ${Math.round(w * 255)}, ${Math.round(w * 255)}, ${a})`;

function transition(move: Move, quick: number, slow: number, props = "transform"): string | undefined {
  if (move === "none" || reducedMotion()) return "none";
  return move === "back" ? `${props} ${slow}ms ease-in-out` : `${props} ${quick}ms ease-out`;
}

export interface Pressable { press(typed: string): void }

// ---------------------------------------------------------------- slim carriage

const RAIL = 9, HEAD_W = 50, HEAD_H = 17, KNOB_W = 22;

/** The slim machine: one thin carriage rail across the window with a small type head riding on it, under the line
 *  being typed. A lamp on the head throws a warm cone of light up onto the line. Holding either end of the rail
 *  switches the lamp: day becomes night and back. */
export const SlimCarriage = forwardRef<Pressable, { width: number; railY: number; x: number; night: boolean; move: Move; onSwitchLamp: () => void }>(
  function SlimCarriage({ width, railY, x, night, move, onSwitchLamp }, ref) {
    const nod = useRef<HTMLDivElement>(null);
    const cone = useRef<HTMLDivElement>(null);
    const [held, setHeld] = useState(false);
    const hold = useRef<ReturnType<typeof setTimeout>>();
    useImperativeHandle(ref, () => ({
      press(typed: string) {
        if (reducedMotion()) return;
        const space = typed === " ";
        nod.current?.animate(space ? [{ transform: "translateY(0)" }, { transform: "translateY(1px)" }, { transform: "translateY(0)" }]
          : [{ transform: "translateY(0)" }, { transform: "translateY(2.5px)" }, { transform: "translateY(-0.5px)" }, { transform: "translateY(0)" }],
          { duration: space ? 80 : 110 });
        if (night) cone.current?.animate([{ opacity: 1 }, { opacity: 0.86 }, { opacity: 1 }], { duration: 90 });
      },
    }), [night]);
    useEffect(() => () => clearTimeout(hold.current), []);

    const strength = night ? 1 : 0.4;
    const top = railY - HEAD_H + RAIL - 1;
    const slide = transition(move, 60, 340);
    const down = () => { clearTimeout(hold.current); setHeld(true); hold.current = setTimeout(() => { hold.current = undefined; onSwitchLamp(); }, 450); };
    const up = () => { clearTimeout(hold.current); hold.current = undefined; setHeld(false); };
    const end = (side: "left" | "right"): CSSProperties => ({
      position: "absolute", top: railY - 8, height: RAIL + 16, width: KNOB_W + 18, [side]: 0, cursor: "pointer", pointerEvents: "auto",
    });
    return (
      <div className="tw-layer" aria-hidden="true">
        {/* the light, kept above the rail: a cone up from the head and a pool where it lands on the line */}
        <div className="tw-layer" style={{ height: railY, overflow: "hidden" }}>
          <div ref={cone} className="tw-light" style={{
            width: 760, height: 560, left: -380, top: top - 280, transform: `translateX(${x}px)`, transition: slide,
            background: `radial-gradient(farthest-side, rgba(${WARM}, ${0.42 * strength}) 0%, rgba(${WARM}, ${0.12 * strength}) 32%, rgba(${WARM}, 0) 100%)`,
          }} />
          <div className="tw-light" style={{
            width: 430, height: 120, left: -215, top: railY - SLIM_BELOW - 4 - 60, transform: `translateX(${x}px)`, transition: slide,
            background: `radial-gradient(farthest-side, rgba(${WARM}, ${0.2 * strength}) 0%, rgba(${WARM}, 0) 100%)`,
          }} />
        </div>
        <div style={{ position: "absolute", left: 0, top: railY, width, height: RAIL, background: `linear-gradient(${gray(0.2)}, ${gray(0.07)})`, boxShadow: "0 4px 16px rgba(0,0,0,0.55)" }}>
          <div style={{ height: 1, background: "rgba(255,255,255,0.16)" }} />
        </div>
        {[6, width - 6 - KNOB_W].map((kx, i) => (
          <div key={i} style={{
            position: "absolute", left: kx, top: railY - 3, width: KNOB_W, height: RAIL + 6, borderRadius: 4,
            background: `linear-gradient(${gray(0.32)}, ${gray(0.1)})`, border: "0.5px solid rgba(255,255,255,0.14)", boxSizing: "border-box",
            transform: held ? "scale(0.9, 0.85)" : "none", transition: "transform 120ms",
          }} />
        ))}
        {/* the head rides to where the next letter lands */}
        <div style={{ position: "absolute", left: 0, top: 0, transform: `translateX(${x}px)`, transition: slide }}>
          <div ref={nod}>
            <svg style={{ position: "absolute", left: -4, top: top - 5, overflow: "visible" }} width={8} height={5}><path d="M0 5 L8 5 L4 0 Z" fill={gray(0.85)} /></svg>
            <div style={{
              position: "absolute", left: -HEAD_W / 2, top, width: HEAD_W, height: HEAD_H, borderRadius: 5, boxSizing: "border-box",
              background: `linear-gradient(${gray(0.26)}, ${gray(0.09)})`, border: "0.5px solid rgba(255,255,255,0.18)", boxShadow: "0 2px 10px rgba(0,0,0,0.6)",
            }}>
              {/* the ribbon across the head's top: black over red, as on a two-colour ribbon */}
              <div style={{ position: "absolute", left: 8, top: 3, width: HEAD_W - 16, height: 4, borderRadius: 1, background: "linear-gradient(rgb(10,10,10) 0 50%, rgb(153,26,23) 50% 100%)" }} />
              <div style={{
                position: "absolute", left: HEAD_W - 9, top: HEAD_H - 7, width: 4, height: 4, borderRadius: 2,
                background: night ? `rgb(${WARM})` : gray(0.45), boxShadow: night ? `0 0 8px rgb(${WARM})` : "none",
              }} />
            </div>
          </div>
        </div>
        {/* only the two ends of the rail take the mouse; everything else goes to the paper */}
        {(["left", "right"] as const).map((side) => (
          <div key={side} style={end(side)} title="Hold to switch the lamp" onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); down(); }} onMouseUp={up} onMouseLeave={up} />
        ))}
      </div>
    );
  });

// ---------------------------------------------------------------- the photographed machine

/** Where each key's top sits in the photo, as fractions of its width and height. */
const PHOTO_KEYS: Record<string, [number, number]> = (() => {
  const map: Record<string, [number, number]> = {};
  const rows: [string, [number, number][]][] = [
    ["1234567890", [[180, 285], [235, 285], [320, 285], [390, 285], [455, 285], [525, 285], [592, 285], [663, 285], [730, 285], [795, 285]]],
    ["QWERTYUIOP", [[132, 347], [207, 347], [277, 347], [350, 347], [420, 347], [490, 347], [560, 347], [628, 347], [703, 347], [775, 390]]],
    ["ASDFGHJKL;", [[145, 410], [217, 410], [290, 460], [370, 455], [435, 452], [508, 410], [578, 410], [655, 410], [728, 410], [800, 410]]],
    ["ZXCVBNM,.", [[175, 470], [247, 470], [322, 470], [398, 470], [472, 470], [545, 470], [625, 470], [695, 470], [845, 470]]],
  ];
  for (const [letters, spots] of rows) [...letters].forEach((c, i) => { map[c] = [spots[i][0] / 1000, spots[i][1] / 670]; });
  return map;
})();

/** The machine itself, from a photograph of a black portable. The key you press lights up on it and a type bar
 *  flicks from the basket to the line. At night it is the same photo darker, so only the lamp lights it. */
export const PhotoMachine = forwardRef<Pressable, { src: string; frame: { x: number; y: number; width: number; height: number }; target: number; night: boolean; onError: () => void }>(
  function PhotoMachine({ src, frame, target, night, onError }, ref) {
    const box = useRef<HTMLDivElement>(null);
    const latest = useRef({ frame, target, night });
    latest.current = { frame, target, night };
    useImperativeHandle(ref, () => ({
      press(typed: string) {
        const el = box.current; const first = typed[0];
        if (reducedMotion() || !el || !first) return;
        const { frame: f, target: tx, night: n } = latest.current;
        const w = f.width, h = f.height;
        const glow = document.createElement("div");
        let r: { x: number; y: number; w: number; h: number; radius: number };
        if (typed === " ") r = { x: w * 0.21, y: h * 0.795, w: w * 0.62, h: h * 0.04, radius: 4 };
        else {
          const spot = PHOTO_KEYS[first.toUpperCase()];
          if (!spot) return;
          const kw = w * 0.05, kh = h * 0.042;
          r = { x: w * spot[0] - kw / 2, y: h * spot[1] - kh / 2, w: kw, h: kh, radius: kh / 2 };
        }
        Object.assign(glow.style, {
          position: "absolute", left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px`, borderRadius: `${r.radius}px`,
          background: `rgba(255, 230, 179, ${n ? 0.55 : 0.45})`, boxShadow: "0 0 12px rgb(255, 217, 153)", mixBlendMode: "screen", opacity: "0", pointerEvents: "none",
        } satisfies Partial<CSSStyleDeclaration>);
        el.appendChild(glow);
        glow.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220 });
        glow.animate([{ transform: "translateY(2.5px)" }, { transform: "translateY(0)" }], { duration: 120 });
        setTimeout(() => glow.remove(), 250);
        // the type bar swings up out of the basket to where the letter lands
        if (typed === " ") return;
        const a = Math.PI * (0.08 + 0.84 * (first.codePointAt(0)! % 29) / 28);
        const px = w * 0.493 + Math.cos(a) * w * 0.24, py = h * 0.2 + Math.sin(a) * h * 0.17;
        swingBar(el, px, py, tx - f.x, h * PHOTO.carriageTop - PHOTO.gap + 8, gray(0.78), 2.5, 0.6);
      },
    }), []);
    return (
      <div ref={box} className="tw-photo" aria-hidden="true" style={{ left: frame.x, top: frame.y, width: frame.width, height: frame.height }}>
        <img src={src} alt="" draggable={false} onError={onError}
          style={{ width: "100%", height: "100%", display: "block", filter: `${night ? "brightness(0.379) " : ""}drop-shadow(0 8px 18px rgba(0,0,0,0.5))` }} />
      </div>
    );
  });

/** A type bar: a line from its pivot to the strike point that swings out and back in 80 ms. */
function swingBar(host: HTMLElement, x1: number, y1: number, x2: number, y2: number, color: string, width: number, shadow: number) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("style", `position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;pointer-events:none;filter:drop-shadow(0 0 2px rgba(0,0,0,${shadow}))`);
  const line = document.createElementNS(ns, "line");
  line.setAttribute("x1", String(x1)); line.setAttribute("y1", String(y1)); line.setAttribute("x2", String(x2)); line.setAttribute("y2", String(y2));
  line.setAttribute("stroke", color); line.setAttribute("stroke-width", String(width)); line.setAttribute("stroke-linecap", "round");
  line.setAttribute("pathLength", "1"); line.setAttribute("stroke-dasharray", "1 1"); line.setAttribute("stroke-dashoffset", "1");
  svg.appendChild(line);
  host.appendChild(svg);
  line.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }, { strokeDashoffset: 1 }], { duration: 80 });
  setTimeout(() => svg.remove(), 100);
}

// ---------------------------------------------------------------- the type guide

/** The type guide and ribbon, where each letter lands. It travels along the line to the caret. On the photographed
 *  machine only the ribbon moves, as a small marker riding along the line. */
export function TypeGuide({ x, y, photo, move }: { x: number; y: number; photo: boolean; move: Move }) {
  const mid = GUIDE_WIDTH / 2;
  return (
    <svg className="tw-guide" aria-hidden="true" width={GUIDE_WIDTH} height={62}
      style={{ top: y, transform: `translateX(${x - mid}px)`, transition: transition(move, 50, 320) }}>
      {photo ? (
        <>
          <rect x={mid - 19} y={0} width={38} height={2} fill={gray(0.75)} />
          <rect x={mid - 17} y={2} width={34} height={4.5} fill={gray(0.06)} />
          <rect x={mid - 17} y={6.5} width={34} height={4.5} fill="rgb(158,26,23)" />
          <rect x={mid - 1} y={0} width={2} height={13} fill={gray(0.85)} />
        </>
      ) : (
        <>
          {/* the ribbon, red under black, between the guide's fingers */}
          <rect x={mid - 24} y={2} width={48} height={6} fill={gray(0.06)} />
          <rect x={mid - 24} y={8} width={48} height={6} fill="rgb(158,26,23)" />
          {/* two black fingers whose tips point at where the next letter lands */}
          {[-1, 1].map((s) => (
            <path key={s} d={`M${mid + s * 3} 2 L${mid + s * 10} 0 L${mid + s * 34} 56 L${mid + s * 20} 58 Z`} fill={gray(0.05)} stroke="rgba(255,255,255,0.22)" strokeWidth={0.7} />
          ))}
        </>
      )}
    </svg>
  );
}

// ---------------------------------------------------------------- the carriage

const mix = (hexColor: string, toward: number, level: number) => {
  const n = parseInt(hexColor.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (toward - v) * level));
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
};

/** What rides on the carriage with the paper: the black rubber platen with its chrome knobs and return lever, the
 *  paper bail with its rollers, and the margin scale numbered every ten letters. With the photographed machine
 *  only the bail is drawn: the photo has its own platen and knobs. */
export function Carriage({ width, strikeY, left, column, pad, step, photo, style }: {
  width: number; strikeY: number; left: number; column: number; pad: number; step: number; photo: boolean; style: TypewriterStyle;
}) {
  const y0 = strikeY - 34;
  const enamel = enamelColor(style);
  const platen = { x: left - 112, w: column + 224 };
  const rod = { x: left - 96, w: column + 192 };
  const scale = { x: left - 72, w: column + 144, y: 100 };
  const origin = left + pad;
  const ticks = useMemo(() => {
    if (photo || step <= 0) return [];
    const first = Math.ceil((scale.x - origin) / step), last = Math.floor((scale.x + scale.w - origin) / step);
    const out: { x: number; h: number; n: number | null }[] = [];
    for (let i = first; i <= last; i++) out.push({ x: Math.round(origin + i * step) + 0.5, h: i % 10 === 0 ? 8 : i % 5 === 0 ? 6 : 3.5, n: i % 10 === 0 && i > 0 ? i : null });
    return out;
  }, [photo, step, origin, scale.x, scale.w]);
  return (
    <svg className="tw-layer" aria-hidden="true" width={width} height={y0 + 132} style={{ overflow: "visible" }}>
      <defs>
        <linearGradient id="tw-chrome" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={gray(0.4)} /><stop offset="0.35" stopColor={gray(0.97)} /><stop offset="0.7" stopColor={gray(0.62)} /><stop offset="1" stopColor={gray(0.26)} />
        </linearGradient>
        <linearGradient id="tw-rail" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={mix(enamel, 0, 0.35)} /><stop offset="1" stopColor={mix(enamel, 0, 0.6)} /></linearGradient>
        <linearGradient id="tw-platen" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={gray(0.3)} /><stop offset="0.25" stopColor={gray(0.13)} /><stop offset="0.7" stopColor={gray(0.04)} /><stop offset="1" stopColor={gray(0.1)} />
        </linearGradient>
        <linearGradient id="tw-roller" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={gray(0.26)} /><stop offset="0.55" stopColor={gray(0.07)} /><stop offset="1" stopColor={gray(0.15)} /></linearGradient>
        <linearGradient id="tw-scale" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="rgb(230,222,201)" /><stop offset="1" stopColor="rgb(199,189,166)" /></linearGradient>
      </defs>
      <g transform={`translate(0 ${y0})`}>
        {!photo && (
          <>
            {/* the carriage rail under the platen, in the machine's enamel */}
            <rect x={0} y={92} width={width} height={40} fill="url(#tw-rail)" />
            {/* the platen: a black rubber roller the paper wraps around, just under the line being typed */}
            <rect x={platen.x} y={50} width={platen.w} height={44} fill="url(#tw-platen)" />
            <rect x={platen.x} y={56} width={platen.w} height={1.5} fill="rgba(255,255,255,0.1)" />
            {[platen.x - 6, platen.x + platen.w].map((x) => <rect key={x} x={x} y={52} width={6} height={40} fill="url(#tw-chrome)" />)}
            {/* the knobs at each end, knurled */}
            {[platen.x - 48, platen.x + platen.w + 6].map((x) => (
              <g key={x}>
                <rect x={x} y={43} width={42} height={58} rx={9} fill="url(#tw-chrome)" />
                {Array.from({ length: Math.ceil((42 - 9) / 3.5) }, (_, i) => x + 5 + i * 3.5).filter((kx) => kx < x + 42 - 4).map((kx) => (
                  <rect key={kx} x={kx} y={47} width={1} height={50} fill="rgba(0,0,0,0.22)" />
                ))}
              </g>
            ))}
            {/* the carriage return lever, reaching up from the left knob */}
            <path d={`M${platen.x - 30} 46 Q${platen.x - 60} 8 ${platen.x - 112} 4`} fill="none" stroke={gray(0.25)} strokeWidth={8} strokeLinecap="round" />
            <path d={`M${platen.x - 30} 46 Q${platen.x - 60} 8 ${platen.x - 112} 4`} fill="none" stroke={gray(0.85)} strokeWidth={4.5} strokeLinecap="round" />
            <path d={`M${platen.x - 128} 2 L${platen.x - 100} 6`} stroke={gray(0.12)} strokeWidth={12} strokeLinecap="round" />
          </>
        )}
        {/* the paper bail: a chrome rod with rubber rollers, just above the line being typed */}
        <rect x={rod.x} y={19} width={rod.w} height={7} rx={3.5} fill="url(#tw-chrome)" />
        {[left + column * 0.22, left + column * 0.78].map((x) => <rect key={x} x={x - 26} y={11} width={52} height={24} rx={6} fill="url(#tw-roller)" />)}
        {[rod.x, rod.x + rod.w].map((x) => <circle key={x} cx={x} cy={22.5} r={7} fill="url(#tw-chrome)" />)}
        {!photo && (
          <>
            {/* the margin scale on the paper table, numbered every ten letters from the left margin */}
            <rect x={scale.x} y={scale.y} width={scale.w} height={24} rx={3} fill="url(#tw-scale)" />
            {ticks.map((t) => (
              <g key={t.x}>
                <rect x={t.x} y={scale.y + 1} width={0.8} height={t.h} fill="rgba(31,31,31,0.85)" />
                {t.n !== null && <text x={t.x} y={scale.y + 20} textAnchor="middle" fontSize={10} fontWeight={600} fill="rgba(31,31,31,0.85)" style={{ fontFamily: "var(--font)" }}>{t.n}</text>}
              </g>
            ))}
            {/* a red mark where the right margin is */}
            <rect x={origin + column - 2 * pad - 1} y={scale.y} width={2} height={24} fill="rgb(179,38,31)" />
          </>
        )}
      </g>
    </svg>
  );
}

// ---------------------------------------------------------------- the drawn front of the machine

const ROWS = ["1234567890", "QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM,."];
const FRONT_TOP = 82;

/** The front of the machine that stays put: the body, the basket of type bars and the keyboard. The key you press
 *  dips and its type bar swings up to the paper. */
export const MachineFront = forwardRef<Pressable, { width: number; top: number; height: number; target: number; style: TypewriterStyle }>(
  function MachineFront({ width, top, height, target, style }, ref) {
    const box = useRef<HTMLDivElement>(null);
    const keys = useRef(new Map<string, HTMLDivElement>());
    const mid = width / 2, r = Math.min(180, Math.max(110, width * 0.19));
    const pivots = useMemo(() => Array.from({ length: 44 }, (_, i) => {
      const a = Math.PI * (0.06 + 0.88 * i / 43);
      return { x: mid + Math.cos(a) * r * 0.9, y: FRONT_TOP + Math.sin(a) * 40 };
    }), [mid, r]);
    const latest = useRef({ target, pivots });
    latest.current = { target, pivots };
    useImperativeHandle(ref, () => ({
      press(typed: string) {
        const first = typed[0];
        if (reducedMotion() || !first || !box.current) return;
        const key = keys.current.get(typed === " " ? " " : first.toUpperCase());
        key?.animate([{ transform: "translate(-50%, -50%) scale(1)" }, { transform: "translate(-50%, -50%) scale(0.86)" }, { transform: "translate(-50%, -50%) scale(1)" }], { duration: 90 });
        if (typed === " ") return;
        const { pivots: p, target: tx } = latest.current;
        const from = p[first.codePointAt(0)! % p.length];
        swingBar(box.current, from.x, from.y, tx, 6, gray(0.82), 3, 0.5);
      },
    }), []);
    const enamel = enamelColor(style);
    const hub = { x: mid, y: FRONT_TOP + 3 };
    const t = FRONT_TOP;
    const keyFace = style.night ? gray(0.06) : gray(0.1);
    const keyInk = style.night ? "rgb(237,212,153)" : gray(0.96);
    const makeKey = (name: string, label: string, x: number, y: number, w: number, h: number) => (
      <div key={name} ref={(el) => { if (el) keys.current.set(name, el); else keys.current.delete(name); }} style={{
        position: "absolute", left: x, top: y, width: w, height: h, borderRadius: h / 2, transform: "translate(-50%, -50%)",
        background: gray(0.8), border: `0.6px solid ${gray(0.35)}`, boxShadow: "0 2px 5px rgba(0,0,0,0.45)", boxSizing: "border-box", padding: 2.6,
      }}>
        <div style={{ width: "100%", height: "100%", borderRadius: (h - 5.2) / 2, background: keyFace, color: keyInk, font: "bold 10px var(--font)", display: "flex", alignItems: "center", justifyContent: "center" }}>{label}</div>
      </div>
    );
    return (
      <div ref={box} className="tw-layer" aria-hidden="true" style={{ top, height, overflow: "hidden" }}>
        <svg width={width} height={height} style={{ position: "absolute", left: 0, top: 0 }}>
          <defs>
            <linearGradient id="tw-body" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={mix(enamel, 255, 0.35)} /><stop offset="0.18" stopColor={enamel} /><stop offset="1" stopColor={mix(enamel, 0, 0.45)} />
            </linearGradient>
            <linearGradient id="tw-bowl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={gray(0.02)} /><stop offset="1" stopColor={gray(0.13)} /></linearGradient>
            <linearGradient id="tw-plate" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={gray(0.92)} /><stop offset="1" stopColor={gray(0.6)} /></linearGradient>
          </defs>
          {/* the body: enamel with rounded shoulders and a glossy top edge */}
          <path d={`M0 ${t + 36} Q0 ${t} 40 ${t} L${width - 40} ${t} Q${width} ${t} ${width} ${t + 36} L${width} ${height} L0 ${height} Z`}
            fill="url(#tw-body)" stroke={`rgba(255,255,255,${style.night ? 0.12 : 0.3})`} strokeWidth={1} />
          {/* the basket: a half-round opening where the type bars rest in a fan */}
          <path d={`M${mid - r} ${t} C${mid - r} ${t + 62} ${mid + r} ${t + 62} ${mid + r} ${t} Z`} fill="url(#tw-bowl)" />
          {pivots.map((p, i) => (
            <line key={i} x1={p.x} y1={p.y} x2={p.x + (hub.x - p.x) * 0.55} y2={p.y + (hub.y - p.y) * 0.55} stroke={gray(0.62)} strokeWidth={1.6} strokeLinecap="round" />
          ))}
          <path d={`M${mid - r} ${t} C${mid - r} ${t + 62} ${mid + r} ${t + 62} ${mid + r} ${t} Z`} fill="none" stroke="rgba(217,217,217,0.6)" strokeWidth={1.4} />
          {/* a name plate on the body's shoulder */}
          <rect x={54} y={t + 18} width={92} height={22} rx={4} fill="url(#tw-plate)" />
          <text x={100} y={t + 33} textAnchor="middle" fontSize={11} fontWeight={700} fill={gray(0.18)} style={{ fontFamily: `Didot, "Bodoni MT", Georgia, serif` }}>P L U M E</text>
        </svg>
        {ROWS.flatMap((row, ri) => {
          const y = t + 66 + ri * 28;
          const x0 = mid - (row.length - 1) / 2 * 38 + ri * 7 - 12;
          return [...row].map((ch, i) => makeKey(ch, ch, x0 + i * 38, y, 29, 24));
        })}
        {makeKey(" ", "", mid + 6, t + 66 + 4 * 28 - 4, 300, 15)}
      </div>
    );
  });

