// The grey rest-of-the-word and the Tab key for "Suggest words as you type" (see suggest.ts). It listens on the document, so
// the notes editor needs no change: it only offers a word while the caret is at the very end of a note's text line.
import { usePrefs } from "@/store/prefs";
import { useWorkspace } from "@/store/workspace";
import type { Workspace } from "@/core";
import { buildVocabulary, suggest, typedWord, type Vocabulary } from "./suggest";

let ghost: HTMLDivElement | null = null;
let shown: { el: HTMLElement; text: string } | null = null;
let vocab: Vocabulary | null = null;
let vocabFor: Workspace | null = null;
let vocabAt = 0;

/** The person's words, rebuilt (at most every few seconds) when the workspace has changed. */
function vocabulary(): Vocabulary {
  const ws = useWorkspace.getState().ws;
  if (!vocab || (ws !== vocabFor && Date.now() - vocabAt > 5000)) {
    vocab = buildVocabulary((function* () {
      for (const n of ws.notes) { yield n.title; for (const b of n.blocks) yield b.text; }
      for (const t of ws.tasks) yield t.title;
    })());
    vocabFor = ws; vocabAt = Date.now();
  }
  return vocab;
}

let frame = 0;
function hide() {
  shown = null;
  if (ghost) ghost.style.display = "none";
  if (frame) { cancelAnimationFrame(frame); frame = 0; }
}

/** While a word is offered, keeps the grey text beside the caret if the page moves under it (a save redraws the line, a pane opens). */
function follow() {
  if (frame || !shown) return;
  frame = requestAnimationFrame(() => { frame = 0; if (shown) { update(); follow(); } });
}

/** The note text line holding the caret, when it is a plain, editable one. */
function lineWithCaret(): { el: HTMLElement; node: Text; offset: number } | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !active.classList.contains("bt") || active.contentEditable !== "true") return null;
  if (active.closest(".br-line.code")) return null;
  const sel = window.getSelection();
  if (!sel || !sel.isCollapsed || !sel.anchorNode || !active.contains(sel.anchorNode) || sel.anchorNode.nodeType !== 3) return null;
  const node = sel.anchorNode as Text;
  // nothing after the caret in this line, so the grey text covers nothing
  const after = document.createRange();
  after.setStart(node, sel.anchorOffset);
  after.selectNodeContents(active);
  after.setStart(node, sel.anchorOffset);
  if (after.toString() !== "") return null;
  return { el: active, node, offset: sel.anchorOffset };
}

function update() {
  if (!usePrefs.getState().noteSuggestions) return hide();
  const at = lineWithCaret();
  if (!at) return hide();
  const before = document.createRange();
  before.selectNodeContents(at.el);
  before.setEnd(at.node, at.offset);
  const typed = typedWord(before.toString());
  const rest = typed ? suggest(typed.word, vocabulary()) : null;
  if (!rest) return hide();
  const last = document.createRange();
  last.setStart(at.node, at.offset - 1);
  last.setEnd(at.node, at.offset);
  const box = last.getBoundingClientRect();
  if (box.width === 0 && box.height === 0) return hide();
  if (!ghost) {
    ghost = document.createElement("div");
    ghost.setAttribute("aria-hidden", "true");
    ghost.style.cssText = "position:fixed;z-index:9999;pointer-events:none;white-space:pre;opacity:.45;line-height:1;";
    document.body.appendChild(ghost);
  }
  const style = getComputedStyle(at.el);
  ghost.style.font = style.font;
  ghost.style.letterSpacing = style.letterSpacing;
  ghost.style.color = style.color;
  ghost.textContent = rest;
  ghost.style.left = `${box.right}px`;
  ghost.style.display = "block";
  ghost.style.top = `${box.top + box.height / 2 - ghost.offsetHeight / 2}px`;
  shown = { el: at.el, text: rest };
  follow();
}

let started = false;
/** Listens for typing anywhere in the window. Call once. */
export function startSuggestions() {
  if (started || typeof document === "undefined") return;
  started = true;
  document.addEventListener("input", () => requestAnimationFrame(update), true);
  document.addEventListener("selectionchange", () => { if (shown) requestAnimationFrame(update); });
  document.addEventListener("focusout", hide, true);
  document.addEventListener("scroll", hide, true);
  window.addEventListener("resize", hide);
  // Tab takes the word; the notes editor's own Tab (indent) never sees it.
  document.addEventListener("keydown", (e) => {
    if (e.key === "Tab" && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && !e.isComposing && shown && document.activeElement === shown.el) {
      const text = shown.text;
      e.preventDefault(); e.stopImmediatePropagation();
      hide();
      document.execCommand("insertText", false, text);
    } else if (e.key === "Escape" || e.key === "Enter") hide();
  }, true);
}
