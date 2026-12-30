// Plays the typewriter sounds (made in samples.ts) through WebAudio. As on the Mac, the audio runs only while you
// type: the context is suspended after twelve quiet seconds, so it costs nothing when the page is just open.
// Six voices take turns, and a voice's new sound cuts off its old one (AVAudioPlayerNode's `.interrupts`).
import { backSamples, bellSamples, feedSamples, keySamples, nextTurn, RATE, returnSamples, spaceSamples, tearSamples, type SoundKind } from "./samples";

class TypewriterSound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private voices: (AudioBufferSourceNode | null)[] = new Array(6).fill(null);
  private nextVoice = 0;
  private turn = 0;
  private idle: ReturnType<typeof setTimeout> | undefined;
  private made = new Map<string, AudioBuffer>();

  play(kind: SoundKind): void {
    const ctx = this.start();
    if (!ctx || !this.master) return;
    let name: string = kind;
    if (kind === "key") { this.turn = nextTurn(this.turn, Math.floor(Math.random() * 3)); name = "key" + this.turn; }
    const buf = this.buffer(ctx, name);
    const slot = this.nextVoice;
    this.nextVoice = (this.nextVoice + 1) % this.voices.length;
    const old = this.voices[slot];
    if (old) { try { old.stop(); } catch { /* already ended */ } old.disconnect(); }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.master);
    src.onended = () => { if (this.voices[slot] === src) { this.voices[slot] = null; src.disconnect(); } };
    this.voices[slot] = src;
    src.start();
    clearTimeout(this.idle);
    this.idle = setTimeout(() => this.stop(), 12_000);
  }

  /** Stops every voice and suspends the audio until the next key. */
  stop(): void {
    clearTimeout(this.idle); this.idle = undefined;
    this.voices.forEach((v, i) => { if (v) { try { v.stop(); } catch { /* ended */ } v.disconnect(); this.voices[i] = null; } });
    if (this.ctx && this.ctx.state === "running") void this.ctx.suspend().catch(() => {});
  }

  private start(): AudioContext | null {
    try {
      if (!this.ctx) {
        const Ctor: typeof AudioContext | undefined = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
          ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return null;
        try { this.ctx = new Ctor({ sampleRate: RATE, latencyHint: "interactive" }); } catch { this.ctx = new Ctor({ latencyHint: "interactive" }); }
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.5; // the Mac's main mixer output volume
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => {});
      return this.ctx;
    } catch { return null; }
  }

  private buffer(ctx: AudioContext, name: string): AudioBuffer {
    const have = this.made.get(name);
    if (have) return have;
    const data = name.startsWith("key") ? keySamples(Number(name.slice(3)))
      : name === "space" ? spaceSamples() : name === "back" ? backSamples() : name === "ret" ? returnSamples()
      : name === "bell" ? bellSamples() : name === "rip" ? tearSamples() : feedSamples();
    // buffers keep the 44.1 kHz they were made at; the context resamples them if it runs at another rate
    const buf = ctx.createBuffer(1, data.length, RATE);
    buf.copyToChannel(data, 0);
    this.made.set(name, buf);
    return buf;
  }
}

export const typewriterSound = new TypewriterSound();
