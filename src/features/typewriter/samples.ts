// Typewriter sounds, made here from noise and sine waves (no recordings): a key strike, the space bar, backspace,
// the carriage return, the margin bell, the sheet torn out and a fresh one fed in. Pure sample generation, a
// sample-for-sample port of Sources/Plume/TypewriterSound.swift (same seeds, same envelopes, 44.1 kHz mono).

export const RATE = 44_100;
export type SoundKind = "key" | "space" | "back" | "ret" | "bell" | "rip" | "feed";

const MASK = (1n << 64n) - 1n;
const MUL = 6364136223846793005n, ADD = 1442695040888963407n;
const TWO53 = 2 ** 53;

/** White noise in -1...1 from the Mac's 64-bit LCG. */
export class Noise {
  private state: bigint;
  constructor(state: number | bigint) { this.state = BigInt(state) & MASK; }
  next(): number {
    this.state = (this.state * MUL + ADD) & MASK;
    return Number(this.state >> 11n) / TWO53 * 2 - 1;
  }
}

function buffer(seconds: number, sample: (t: number) => number): Float32Array<ArrayBuffer> {
  const count = Math.floor(seconds * RATE);
  const data = new Float32Array(count);
  for (let i = 0; i < count; i++) data[i] = Math.max(-1, Math.min(1, sample(i / RATE)));
  return data;
}

const TAU = 2 * Math.PI;
/** Swift's truncatingRemainder: the remainder with the dividend's sign. */
const rem = (a: number, b: number) => a % b;

/** The type bar hits the ribbon, then the platen a few milliseconds later. */
export function keySamples(variant: number, level = 0.8, base = 1): Float32Array<ArrayBuffer> {
  const noise = new Noise(BigInt(variant + 1) * 7919n);
  let last = 0;
  const pitch = base * (1 + variant * 0.05);
  const gap = 0.008 + (variant % 3) * 0.0015;
  return buffer(0.08, (t) => {
    const white = noise.next(); const crisp = white - last; last = white;
    const strike = crisp * Math.exp(-t / 0.0032) * 0.9;
    const u = t - gap;
    const platen = u > 0 ? crisp * Math.exp(-u / 0.006) * 0.45 + Math.sin(TAU * 170 * pitch * u) * Math.exp(-u / 0.02) * 0.5 : 0;
    const ping = Math.sin(TAU * 2850 * pitch * t) * Math.exp(-t / 0.007) * 0.07;
    return (strike + platen + ping) * level;
  });
}

/** The space bar: a softer, lower knock. */
export function spaceSamples(): Float32Array<ArrayBuffer> {
  const noise = new Noise(4242);
  let last = 0;
  return buffer(0.1, (t) => {
    const white = noise.next(); const crisp = white - last; last = white;
    return crisp * Math.exp(-t / 0.004) * 0.35 + Math.sin(TAU * 105 * t) * Math.exp(-t / 0.03) * 0.6;
  });
}

/** Backspace: a lighter, lower key. */
export const backSamples = () => keySamples(7, 0.55, 0.8);

/** The carriage running back: a ratchet of small clicks, then the knock at the end. */
export function returnSamples(): Float32Array<ArrayBuffer> {
  const noise = new Noise(99);
  let last = 0;
  return buffer(0.42, (t) => {
    const white = noise.next(); const crisp = white - last; last = white;
    let out = 0;
    if (t < 0.26) {
      const step = 0.012 - t * 0.012;
      out += crisp * Math.exp(-rem(t, Math.max(step, 0.006)) / 0.0016) * 0.32;
      out += white * 0.03 * (1 - t / 0.26);
    }
    const u = t - 0.27;
    if (u > 0) out += crisp * Math.exp(-u / 0.004) * 0.7 + Math.sin(TAU * 88 * u) * Math.exp(-u / 0.04) * 0.7;
    return out;
  });
}

/** The bell that warns the line is nearly full. */
export function bellSamples(): Float32Array<ArrayBuffer> {
  return buffer(1.3, (t) => {
    const attack = Math.min(1, t / 0.002);
    return attack * (Math.sin(TAU * 2093 * t) * Math.exp(-t / 0.38) * 0.3
      + Math.sin(TAU * 5235 * t) * Math.exp(-t / 0.12) * 0.1
      + Math.sin(TAU * 3150 * t) * Math.exp(-t / 0.22) * 0.07);
  });
}

/** The sheet pulled out: two tugs on the platen's ratchet, then paper tearing free along the bail. */
export function tearSamples(): Float32Array<ArrayBuffer> {
  const noise = new Noise(2024);
  let last = 0, low = 0;
  return buffer(0.75, (t) => {
    const white = noise.next(); const crisp = white - last; last = white;
    low += (white - low) * 0.18;
    let out = 0;
    for (const tug of [0, 0.09]) {
      const u = t - tug;
      if (u > 0) out += crisp * Math.exp(-u / 0.003) * 0.5 + Math.sin(TAU * 140 * u) * Math.exp(-u / 0.025) * 0.25;
    }
    const u = t - 0.2;
    if (u > 0 && u < 0.5) {
      // a rough, crackling rasp that rises and dies away
      const swell = Math.sin(Math.PI * Math.min(1, u / 0.5));
      const crackle = Math.abs(noise.next()) > 0.93 ? noise.next() * 0.6 : 0;
      out += (low * 0.9 + crisp * 0.25 + crackle) * swell * 0.55;
    }
    return out;
  });
}

/** The platen knob turned to feed a fresh sheet: an even run of fine clicks. */
export function feedSamples(): Float32Array<ArrayBuffer> {
  const noise = new Noise(777);
  let last = 0;
  return buffer(0.5, (t) => {
    const white = noise.next(); const crisp = white - last; last = white;
    const click = crisp * Math.exp(-rem(t, 0.028) / 0.0018) * 0.28;
    return click * (1 - t / 0.5) + white * 0.015;
  });
}

/** The next of the five key variants: one to three along from the last, so no two strikes in a row sound alike. */
export function nextTurn(turn: number, roll: number, count = 5): number {
  return (turn + 1 + roll) % count;
}
