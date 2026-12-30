// Talking to Plume AI (VoiceInput in Dictation.swift): the words fill the box as you speak, and when you stop for a
// moment the request is sent, so "set up a meeting with Jems tomorrow at 3" needs no typing at all.
// Windows speech recognition runs on the Rust side (`speech`); partial and final results arrive as events.

import { useCallback, useEffect, useRef, useState } from "react";
import { speech } from "@/platform";

/** Seconds of quiet after speaking that end the request. */
export const PAUSE_SECONDS = 1.6;
/** Before anything is said, wait this long, then give up quietly. */
export const FIRST_WAIT_SECONDS = 8;

/** Keeps the whole transcript when the recognizer reports phrase by phrase (finals) or all at once. */
export class Transcript {
  private committed = "";
  private partial = "";
  /** Adds a result; returns the whole text heard so far. */
  push(text: string, final: boolean): string {
    const t = text.trim();
    const cumulative = this.committed !== "" && t.toLowerCase().startsWith(this.committed.toLowerCase());
    if (cumulative) { this.committed = ""; }
    if (final) { this.committed = join(this.committed, t); this.partial = ""; }
    else this.partial = t;
    return this.full;
  }
  get full(): string { return join(this.committed, this.partial); }
  reset() { this.committed = ""; this.partial = ""; }
}
const join = (a: string, b: string) => (a === "" ? b : b === "" ? a : `${a} ${b}`);

/** Plain words for a speech failure. */
export function speechProblem(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("privacy") || m.includes("denied") || m.includes("permission") || m.includes("access")) {
    return "Allow the microphone for Plume under Settings › Privacy & security › Microphone, and turn on Online speech recognition under Settings › Privacy & security › Speech.";
  }
  if (m.includes("no microphone") || m.includes("audio device") || m.includes("capture device")) return "Connect a microphone and try again.";
  if (m.includes("language")) return "Speech recognition is unavailable for the current language.";
  return message;
}

// One recognizer for the whole window: a second button starting takes it over.
let owner = 0, seq = 0;

export function useVoiceInput() {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const session = useRef(0);
  const heard = useRef("");
  const transcript = useRef(new Transcript());
  const finish = useRef<((s: string) => void) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const unlisten = useRef<(() => void)[]>([]);

  const stopAll = useCallback(() => {
    const was = session.current;
    session.current = ++seq;
    clearTimeout(timer.current);
    unlisten.current.forEach((u) => u());
    unlisten.current = [];
    if (owner !== 0 && owner === was) { owner = 0; void speech.stop().catch(() => {}); }
    setListening(false);
    heard.current = "";
    transcript.current.reset();
    finish.current = null;
  }, []);

  /** Stops without sending. */
  const cancel = useCallback(() => { stopAll(); }, [stopAll]);

  /** Stops and sends what was heard. */
  const end = useCallback(() => {
    const said = heard.current.trim();
    const done = finish.current;
    stopAll();
    if (said !== "") done?.(said);
  }, [stopAll]);

  const fail = useCallback((message: string) => { stopAll(); setError(speechProblem(message)); }, [stopAll]);

  const waitForQuiet = useCallback((token: number, first: boolean) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (session.current !== token) return;
      if (heard.current === "") cancel(); else end();
    }, (first ? FIRST_WAIT_SECONDS : PAUSE_SECONDS) * 1000);
  }, [cancel, end]);

  const start = useCallback((text: (s: string) => void, done: (s: string) => void) => {
    stopAll();
    setError(null);
    finish.current = done;
    const token = ++seq;
    session.current = token;
    owner = token;
    setListening(true);
    void (async () => {
      const a = await speech.onResult((r) => {
        if (session.current !== token) return;
        const value = transcript.current.push(r.text ?? "", !!r.final);
        if (value !== "" && value !== heard.current) {
          heard.current = value;
          text(value);
        }
        if (value !== "") waitForQuiet(token, false);
      });
      const b = await speech.onError((m) => { if (session.current === token) { if (heard.current === "") fail(m); else end(); } });
      if (session.current !== token) { a(); b(); return; }
      unlisten.current = [a, b];
      try { await speech.start(); }
      catch (e) { if (session.current === token) fail(e instanceof Error ? e.message : String(e)); return; }
      if (session.current === token) waitForQuiet(token, true);
    })();
  }, [stopAll, waitForQuiet, fail, end]);

  const toggle = useCallback((text: (s: string) => void, done: (s: string) => void) => {
    if (listening) end(); else start(text, done);
  }, [listening, end, start]);

  useEffect(() => () => { if (session.current === owner) stopAll(); }, [stopAll]);

  return { listening, error, toggle, start, end, cancel, clearError: () => setError(null) };
}
