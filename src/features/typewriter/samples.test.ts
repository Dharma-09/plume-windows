import { describe, expect, it } from "vitest";
import { backSamples, bellSamples, feedSamples, keySamples, Noise, nextTurn, RATE, returnSamples, spaceSamples, tearSamples } from "./samples";

describe("typewriter sounds", () => {
  it("makes noise from the Mac's LCG", () => {
    const a = new Noise(4242), b = new Noise(4242);
    const xs = Array.from({ length: 100 }, () => a.next());
    expect(xs).toEqual(Array.from({ length: 100 }, () => b.next()));
    for (const x of xs) { expect(x).toBeGreaterThanOrEqual(-1); expect(x).toBeLessThan(1); }
    expect(new Noise(0).next()).toBeCloseTo(Number(1442695040888963407n >> 11n) / 2 ** 53 * 2 - 1, 12);
  });
  it("has the Mac's lengths, all within -1...1", () => {
    const cases: [Float32Array, number][] = [
      [keySamples(0), 0.08], [spaceSamples(), 0.1], [backSamples(), 0.08], [returnSamples(), 0.42],
      [bellSamples(), 1.3], [tearSamples(), 0.75], [feedSamples(), 0.5],
    ];
    for (const [data, seconds] of cases) {
      expect(data.length).toBe(Math.floor(seconds * RATE));
      let peak = 0;
      for (const v of data) peak = Math.max(peak, Math.abs(v));
      expect(peak).toBeLessThanOrEqual(1);
      expect(peak).toBeGreaterThan(0.01);
    }
  });
  it("starts the bell silent and lets it ring on", () => {
    const bell = bellSamples();
    expect(bell[0]).toBe(0);
    let tail = 0;
    for (let i = Math.floor(RATE); i < Math.floor(RATE * 1.05); i++) tail = Math.max(tail, Math.abs(bell[i]));
    expect(tail).toBeGreaterThan(0.001);
    expect(tail).toBeLessThan(0.1);
  });
  it("sounds each key variant a little differently, the same each time", () => {
    expect(Array.from(keySamples(1).slice(0, 50))).toEqual(Array.from(keySamples(1).slice(0, 50)));
    expect(Array.from(keySamples(1).slice(0, 50))).not.toEqual(Array.from(keySamples(2).slice(0, 50)));
  });
  it("never strikes the same variant twice running", () => {
    for (let t = 0; t < 5; t++) for (let r = 0; r <= 2; r++) expect(nextTurn(t, r)).not.toBe(t);
  });
});
