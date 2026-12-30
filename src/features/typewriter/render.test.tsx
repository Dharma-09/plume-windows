// Smoke test: typewriter mode renders over a page, writes what's typed into the note's blocks, tears off a sheet,
// takes its shortcuts, and its Settings section renders.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useWorkspace } from "@/store/workspace";
import { usePrefs } from "@/store/prefs";
import { makeBlock, makeNote, starterWorkspace } from "@/core";
import { TypewriterMode, TypewriterSettings } from "./index";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const saved: Record<string, PropertyDescriptor | undefined> = {};
beforeAll(() => {
  // jsdom has no layout, observers, canvas or animations: give the deck a size and quiet stand-ins
  for (const k of ["clientWidth", "clientHeight"] as const) {
    saved[k] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, k);
    Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get: () => (k === "clientWidth" ? 1000 : 800) });
  }
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  Element.prototype.animate = (() => ({ cancel() {}, finished: Promise.resolve() })) as unknown as typeof Element.prototype.animate;
});
afterAll(() => { for (const k of Object.keys(saved)) if (saved[k]) Object.defineProperty(HTMLElement.prototype, k, saved[k]!); });

let host: HTMLDivElement, root: Root, noteId: string;
beforeEach(() => {
  vi.useFakeTimers();
  const ws = starterWorkspace(new Date());
  const note = makeNote("Letters");
  note.blocks = [makeBlock("heading1", "Dear you"), makeBlock("text", "Hello")];
  ws.notes.unshift(note);
  noteId = note.id;
  useWorkspace.setState({ ws });
  usePrefs.setState({ extra: { "typewriter.sound": false } });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

const blocks = () => useWorkspace.getState().ws.notes.find((n) => n.id === noteId)!.blocks;
const textarea = () => document.querySelector<HTMLTextAreaElement>(".tw-input")!;
const key = (k: string, o: KeyboardEventInit = {}) => act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...o })); });

describe("typewriter mode", () => {
  it("shows the title and what's already on the page, and the counts", () => {
    act(() => root.render(<TypewriterMode noteId={noteId} onClose={() => {}} />));
    const text = document.body.textContent ?? "";
    expect(text).toContain("LETTERS");
    expect(text).toContain("DEAR YOU");
    expect(text).toContain("Hello");
    expect(text).toContain("page 1  ·  3 words");
    expect(textarea().value).toBe("Hello");
  });

  it("writes typing into the note after a pause", () => {
    act(() => root.render(<TypewriterMode noteId={noteId} onClose={() => {}} />));
    const ta = textarea();
    act(() => { ta.value = "Hello\nworld"; ta.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(blocks().map((b) => b.text)).toEqual(["Dear you", "Hello"]);
    act(() => { vi.advanceTimersByTime(700); });
    expect(blocks().map((b) => [b.kind, b.text])).toEqual([["heading1", "Dear you"], ["text", "Hello"], ["text", "world"]]);
  });

  it("keeps a page-history version of what was there before, and moves the page to the top of Recent", async () => {
    vi.useRealTimers();
    localStorage.clear();
    act(() => root.render(<TypewriterMode noteId={noteId} onClose={() => {}} />));
    const ta = textarea();
    act(() => { ta.value = "Hello\nworld"; ta.dispatchEvent(new Event("input", { bubbles: true })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 800)); });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    const stored = localStorage.getItem("plume.workspace.history." + noteId);
    expect(stored).not.toBeNull();
    expect(JSON.parse(stored!)).toHaveLength(1);
    expect(useWorkspace.getState().ws.recent[0]).toBe(noteId);
  });

  it("tears off the sheet with Ctrl+Enter and starts a fresh one", () => {
    act(() => root.render(<TypewriterMode noteId={noteId} onClose={() => {}} />));
    key("Enter", { ctrlKey: true });
    act(() => { vi.advanceTimersByTime(1200); });
    expect(blocks().map((b) => b.kind)).toEqual(["heading1", "text", "divider", "text"]);
    expect(document.body.textContent).toContain("Finished pages");
    expect(document.body.textContent).toContain("- 2 -");
    expect(textarea().value).toBe("");
  });

  it("takes its shortcuts and closes with Esc", () => {
    const close = vi.fn();
    act(() => root.render(<TypewriterMode noteId={noteId} onClose={close} />));
    key("S", { ctrlKey: true, shiftKey: true, code: "KeyS" });
    expect(usePrefs.getState().extra["typewriter.sound"]).toBe(true);
    key("=", { ctrlKey: true });
    expect(usePrefs.getState().extra["typewriter.size"]).toBe(20);
    key("/", { ctrlKey: true });
    expect(document.body.textContent).toContain("Typewriter shortcuts");
    key("Escape");
    expect(document.body.textContent).not.toContain("Typewriter shortcuts");
    expect(close).not.toHaveBeenCalled();
    key("Escape");
    expect(close).toHaveBeenCalled();
  });

  it("draws the classic machine and the bare paper too", () => {
    for (const extra of [{ "typewriter.look": "classic" }, { "typewriter.machine": false }, { "typewriter.paper": "flowers", "typewriter.theme": "night" }]) {
      act(() => usePrefs.setState({ extra }));
      act(() => root.render(<TypewriterMode noteId={noteId} onClose={() => {}} />));
      expect(document.body.textContent).toContain("Hello");
    }
  });

  it("has its section in Settings", () => {
    act(() => root.render(<TypewriterSettings />));
    expect(host.textContent).toContain("Typewriter mode");
    expect(host.textContent).toContain("Show the machine");
  });
});
