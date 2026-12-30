// The pictures typewriter mode paints once and reuses: the paper's texture tile and the spray of dried flowers.
// Drawn on a canvas with the same seeded dice as the Mac, so they come out the same every time.
import { Dice, paperAge, paperColor, type TypewriterStyle } from "./logic";

const papers = new Map<string, string>();

/** The paper's texture over its colour: soft mottling, wood-pulp fibres, specks, and the faint laid and chain lines
 *  of the mould it was made on. One 420 px tile, drawn once per sheet and look, returned as a data URL. */
export function paperTile(style: Pick<TypewriterStyle, "sheet" | "night">): string {
  const key = `${style.sheet}-${style.night}`;
  const have = papers.get(key);
  if (have !== undefined) return have;
  const url = makePaper(paperColor(style as TypewriterStyle), style.night, paperAge(style.sheet));
  papers.set(key, url);
  return url;
}

const rgb = (r: number, g: number, b: number, a: number) => `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`;

function makePaper(base: string, night: boolean, age: number): string {
  const size = 420;
  const canvas = document.createElement("canvas");
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const d = new Dice(1931);
  ctx.fillStyle = base; ctx.fillRect(0, 0, size, size);
  const warm = (a: number) => rgb(0.55, 0.4, 0.2, a);
  const light = (a: number) => (night ? rgb(1, 1, 1, a) : rgb(1, 0.98, 0.92, a));
  const blot = (cx: number, cy: number, rx: number, ry: number, color: (a: number) => string, alpha: number) => {
    ctx.save();
    ctx.translate(cx, cy); ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, color(alpha)); g.addColorStop(1, color(0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, rx, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  };
  // at night the same patches show as rings on the dark sheet, so they are far fainter and wider there
  const soft = night ? 0.25 : 1;
  // old stains: wide, soft tea-coloured clouds that come with age
  if (age > 1.5) {
    for (let i = 0; i < 10; i++) {
      const r = 80 + d.next() * 120, x = d.next() * size, y = d.next() * size;
      const alpha = (0.05 + d.next() * 0.06) * (night ? 0.4 : 1);
      for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) blot(x + dx, y + dy, r, r * 0.8, (a) => rgb(0.5, 0.32, 0.14, a), alpha);
    }
  }
  // mottling: big soft patches a shade lighter or darker, drawn three times over the edges so it tiles
  for (let i = 0; i < 26; i++) {
    const r = (30 + d.next() * 90) * (night ? 1.6 : 1), x = d.next() * size, y = d.next() * size;
    const isWarm = d.next() > 0.5;
    const alpha = isWarm ? (0.025 + d.next() * 0.03) * soft : (0.04 + d.next() * 0.04) * soft;
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) blot(x + dx, y + dy, r, r, isWarm ? warm : light, alpha);
  }
  // laid lines close together across, chain lines far apart down
  ctx.fillStyle = warm(0.035);
  for (let y = 0; y < size; y += 4.2) ctx.fillRect(0, y, size, 0.6);
  ctx.fillStyle = warm(0.04);
  for (let x = 35; x < size; x += 105) ctx.fillRect(x, 0, 0.8, size);
  // fibres: short, thin, slightly curved hairs of wood pulp
  for (let i = 0; i < 420; i++) {
    const x = d.next() * size, y = d.next() * size, len = 3 + d.next() * 11, a = d.next() * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + Math.cos(a + 0.4) * len * 0.4, y + Math.sin(a + 0.4) * len * 0.4,
      x + Math.cos(a - 0.3) * len * 0.7, y + Math.sin(a - 0.3) * len * 0.7, x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.lineWidth = 0.35 + d.next() * 0.45;
    ctx.strokeStyle = d.next() > 0.3 ? warm((0.06 + d.next() * 0.08) * (night ? 0.6 : 1)) : light(night ? 0.06 : 0.2);
    ctx.stroke();
  }
  // specks: bits of bark and dust pressed into the sheet
  for (let i = 0; i < 160; i++) {
    const first = d.next();
    const r = 0.3 + first * (d.next() > 0.95 ? 1.4 : 0.6);
    ctx.fillStyle = rgb(0.3, 0.22, 0.14, 0.1 + d.next() * 0.25);
    const x = d.next() * size, y = d.next() * size;
    ctx.beginPath(); ctx.ellipse(x + r, y + r * 0.8, r, r * 0.8, 0, 0, Math.PI * 2); ctx.fill();
  }
  try { return canvas.toDataURL("image/png"); } catch { return ""; }
}

/** A spray of dried baby's breath: thin stems fanning up with clusters of small papery flowers. Drawn once. */
export const FLOWERS_ASPECT = 0.42;
let flowers: string | null = null;
export function driedFlowers(): string {
  if (flowers !== null) return flowers;
  const h = 1000, w = h * FLOWERS_ASPECT;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w); canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return (flowers = "");
  const d = new Dice(1887);
  const roll = () => d.next();
  const stem = (a: number) => rgb(0.5, 0.4, 0.27, a);
  const petals = [rgb(0.86, 0.76, 0.6, 1), rgb(0.78, 0.66, 0.5, 1), rgb(0.7, 0.57, 0.42, 1)];
  const dot = (x: number, y: number, r: number, fill: string) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); };
  const cluster = (px: number, py: number, size: number) => {
    const n = 5 + Math.floor(roll() * 6);
    for (let i = 0; i < n; i++) {
      const a = roll() * Math.PI * 2, dd = roll() * size * 2.2, r = size * (0.55 + roll() * 0.6);
      const cx = px + Math.cos(a) * dd, cy = py + Math.sin(a) * dd * 0.8;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(cx, cy); ctx.lineWidth = 0.5; ctx.strokeStyle = stem(0.95 * 0.7); ctx.stroke();
      dot(cx, cy, r, petals[Math.floor(roll() * 3) % 3]);
      dot(cx, cy, r * 0.35, rgb(0.45, 0.33, 0.2, 0.6));
    }
  };
  // a few long stems rising from the bottom, each branching into sprigs that end in flower clusters
  for (let s = 0; s < 4; s++) {
    const bx = w * (0.55 + s * 0.1), by = h;
    const tx = w * (0.15 + roll() * 0.6), ty = h * (0.05 + s * 0.07 + roll() * 0.08);
    const bendX = (bx + tx) / 2 + (roll() - 0.5) * w * 0.4, bendY = (by + ty) / 2;
    const c2x = tx + (roll() - 0.5) * 40, c2y = ty + 120;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.bezierCurveTo(bendX, bendY, c2x, c2y, tx, ty);
    ctx.lineWidth = 1.6; ctx.strokeStyle = stem(0.95); ctx.stroke();
    cluster(tx, ty, 7);
    const twigs = 5 + Math.floor(roll() * 4);
    for (let b = 0; b < twigs; b++) {
      const t = 0.12 + b * 0.09 + roll() * 0.04;
      // a point along the stem, roughly: from the top down towards the bend
      const fx = tx + (bendX - tx) * t * 1.6, fy = ty + (by - ty) * t;
      const side = roll() > 0.5 ? 1 : -1;
      const toX = fx + side * (30 + roll() * 70), toY = fy - 20 - roll() * 60;
      ctx.beginPath(); ctx.moveTo(fx, fy); ctx.bezierCurveTo(fx + side * 10, fy - 30, toX, toY, toX, toY);
      ctx.lineWidth = 0.9; ctx.strokeStyle = stem(0.95); ctx.stroke();
      cluster(toX, toY, 4.5 + roll() * 2.5);
    }
  }
  try { flowers = canvas.toDataURL("image/png"); } catch { flowers = ""; }
  return flowers;
}
