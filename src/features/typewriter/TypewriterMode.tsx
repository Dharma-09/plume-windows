// Typewriter mode: a sheet of paper in a typewriter. The line you type sits just above the machine, the type guide
// travels along it to the caret, and each key strikes with a sound. The note is saved when you pause.
// Port of TypewriterPage in Sources/Plume/TypewriterMode.swift.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as RMouseEvent } from "react";
import { createPortal } from "react-dom";
import type { Draft } from "immer";
import { Check, ChevronLeft, Contrast, Ellipsis, Eye, Files, Moon, Pencil, Scissors, Sun, Volume2, VolumeX, X } from "lucide-react";
import type { Block, Note } from "@/core/types";
import { typewriterApply, typewriterReplace, typewriterSheet, typewriterSheets, typewriterTear, typewriterText, type TypewriterSheet } from "@/core/typewriter";
import { useWorkspace } from "@/store/workspace";
import { usePrefs } from "@/store/prefs";
import { commitNote } from "@/features/notes/state";
import { Button, useMenu, type MenuEntry } from "@/ui";
import { Deck } from "./Deck";
import {
  fontCss as deckFont, FACES, GOALS, goalProgress, inkColor, nextFace, nextGoal, paperColor, readPrefs, sheetPrefix, SHEETS, SHORTCUTS, shortcutFor,
  SIZE_MAX, SIZE_MIN, SIZE_NORMAL, SPRINT_MS, sprintLabel, wordCount, deskColor, type ShortcutAction, type TypewriterPrefs, type TypewriterStyle,
} from "./logic";
import { paperTile } from "./art";
import { typewriterSound } from "./sound";
import "./typewriter.css";

const setPref = <K extends keyof TypewriterPrefs>(key: K, value: TypewriterPrefs[K]) => usePrefs.getState().setExtra("typewriter." + key, value);

/** Whether the app looks dark: its own setting, or Windows' when it follows the system. */
function useAppDark(): boolean {
  const theme = usePrefs((s) => s.theme);
  const query = typeof window !== "undefined" ? window.matchMedia?.("(prefers-color-scheme: dark)") : undefined;
  const [system, setSystem] = useState(() => !!query?.matches);
  useEffect(() => {
    if (!query) return;
    const h = () => setSystem(query.matches);
    query.addEventListener("change", h);
    return () => query.removeEventListener("change", h);
  }, [query]);
  return theme === "dark" || (theme === "system" && system);
}

/**
 * Changes the note's blocks through the notes editor's one door (saved by the store after a pause), so typewriter edits
 * keep page history (every five minutes), set "updated", and put the page first in Recent, as on the Mac.
 */
function changeBlocks(noteId: string, fn: (blocks: Block[]) => Block[]) {
  commitNote(noteId, (n) => {
    const before = n.blocks as Block[];
    const after = fn(before);
    if (after === before) return;
    n.blocks = after as Draft<Block>[];
  });
}

interface Saved { number: number; id: number }

export function TypewriterMode({ noteId, onClose }: { noteId: string; onClose: () => void }) {
  const note = useWorkspace((s) => s.ws.notes.find((n) => n.id === noteId));
  const extra = usePrefs((s) => s.extra);
  const prefs = useMemo(() => readPrefs(extra), [extra]);
  const dark = useAppDark();
  const night = prefs.theme === "night" || (prefs.theme === "auto" && dark);
  const style: TypewriterStyle = useMemo(() => ({
    night, face: prefs.face, size: prefs.size, focus: prefs.focus, machine: prefs.machine, look: prefs.look, sheet: prefs.paper,
  }), [night, prefs.face, prefs.size, prefs.focus, prefs.machine, prefs.look, prefs.paper]);

  const [chrome, setChrome] = useState(true);
  const [keys, setKeys] = useState(false);
  const [startWords, setStartWords] = useState(-1);
  const [sprintEnd, setSprintEnd] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [saved, setSaved] = useState<Saved | null>(null);
  const [editing, setEditing] = useState<{ sheet: TypewriterSheet; draft: string } | null>(null);
  const [tearSignal, setTearSignal] = useState(0);
  const [focusSignal, setFocusSignal] = useState(0);
  const flushRef = useRef<(() => void) | null>(null);
  const refocus = useCallback(() => setFocusSignal((n) => n + 1), []);

  // the note went away (deleted elsewhere): back to the editor
  useEffect(() => { if (!note) onClose(); }, [note, onClose]);
  useEffect(() => { if (note && startWords < 0) setStartWords(wordCount(note)); }, [note, startWords]);
  useEffect(() => () => typewriterSound.stop(), []);
  useEffect(() => {
    if (sprintEnd === null) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [sprintEnd]);

  const close = useCallback(() => { flushRef.current?.(); onClose(); }, [onClose]);
  const words = note ? wordCount(note) : 0;

  const toggleNight = () => setPref("theme", night ? "day" : "night");
  const toggleSprint = () => { setSprintEnd((e) => (e === null ? Date.now() + SPRINT_MS : null)); setNow(Date.now()); };
  const setGoal = (g: number) => { setPref("goal", g); setStartWords(words); };

  const run = (a: ShortcutAction) => {
    switch (a) {
      case "night": toggleNight(); break;
      case "sound": setPref("sound", !prefs.sound); break;
      case "face": setPref("face", nextFace(prefs.face)); break;
      case "larger": setPref("size", Math.min(SIZE_MAX, prefs.size + 1)); break;
      case "smaller": setPref("size", Math.max(SIZE_MIN, prefs.size - 1)); break;
      case "normal": setPref("size", SIZE_NORMAL); break;
      case "focus": setPref("focus", !prefs.focus); break;
      case "machine": setPref("machine", !prefs.machine); break;
      case "goal": setGoal(nextGoal(prefs.goal)); break;
      case "sprint": toggleSprint(); break;
      case "keys": setKeys((k) => !k); break;
      case "pages": setPref("pages", !prefs.pages); break;
      case "tear": setTearSignal((n) => n + 1); break;
    }
  };

  // ---- finished pages
  const openSheet = (sheet: TypewriterSheet) => setEditing({ sheet, draft: sheet.text });
  const closeEditor = (save: boolean) => {
    const e = editing;
    if (save && e && e.sheet.editable && e.draft !== e.sheet.text) changeBlocks(noteId, (b) => typewriterReplace(e.sheet, e.draft, b));
    setEditing(null);
    // the keyboard goes back to the paper in the machine
    refocus();
  };

  /** The sheet comes out of the machine: a page break goes into the note and a fresh sheet starts. */
  const tear = () => {
    const current = useWorkspace.getState().ws.notes.find((n) => n.id === noteId);
    if (!current) return;
    const number = typewriterSheet(current.blocks).number;
    changeBlocks(noteId, (b) => typewriterTear(b));
    const done = { number, id: Date.now() + Math.random() };
    setSaved(done);
    setPref("pages", true);
    setTimeout(() => setSaved((s) => (s === done ? null : s)), 2400);
  };

  // ---- the keyboard shortcuts, which work while the paper has the keyboard
  const live = useRef({ run, close, closeEditor, editing, keys });
  live.current = { run, close, closeEditor, editing, keys };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (document.querySelector(".popover")) return; // an open menu takes its own keys
      const L = live.current;
      const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
      if (L.editing) {
        if (e.key === "Escape") { stop(); L.closeEditor(false); }
        else if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && L.editing.sheet.editable) { stop(); L.closeEditor(true); }
        return;
      }
      if (e.key === "Escape") { stop(); if (L.keys) setKeys(false); else L.close(); return; }
      const action = shortcutFor(e);
      if (!action) return;
      stop();
      L.run(action);
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, []);

  // ---- menus on the bar
  const [faceMenu, openFaceMenu] = useMenu(() => FACES.map(([key, name]): MenuEntry => ({ label: name, checked: prefs.face === key, onSelect: () => { setPref("face", key); refocus(); } })));
  const [moreMenu, openMoreMenu] = useMenu((): MenuEntry[] => [
    { header: "Type" },
    { label: "Larger", hint: "Ctrl++", onSelect: () => { run("larger"); refocus(); } },
    { label: "Smaller", hint: "Ctrl+−", onSelect: () => { run("smaller"); refocus(); } },
    { label: "Normal size", hint: "Ctrl+0", onSelect: () => { run("normal"); refocus(); } },
    { separator: true },
    { header: "Writing" },
    { header: "Word goal" },
    ...GOALS.map((g): MenuEntry => ({ label: g === 0 ? "No goal" : `${g} words`, checked: prefs.goal === g, onSelect: () => { setGoal(g); refocus(); } })),
    { label: sprintEnd === null ? "Start a 15 minute sprint" : "Stop the sprint", hint: "Ctrl+Shift+R", onSelect: () => { toggleSprint(); refocus(); } },
    { label: "Focus on this line", hint: "Ctrl+Shift+D", checked: prefs.focus, onSelect: () => { setPref("focus", !prefs.focus); refocus(); } },
    { label: "Show the machine", hint: "Ctrl+Shift+M", checked: prefs.machine, onSelect: () => { setPref("machine", !prefs.machine); refocus(); } },
    { header: "Paper" },
    ...SHEETS.map(([key, name]): MenuEntry => ({ label: name, checked: prefs.paper === key, onSelect: () => { setPref("paper", key); refocus(); } })),
    { header: "Machine" },
    { label: "Slim carriage", checked: prefs.look === "slim", onSelect: () => { setPref("look", "slim"); refocus(); } },
    { label: "Classic portable", checked: prefs.look === "classic", onSelect: () => { setPref("look", "classic"); refocus(); } },
    { separator: true },
    { label: "Keyboard shortcuts", hint: "Ctrl+/", onSelect: () => setKeys(true) },
  ]);

  if (!note) return null;
  const sheets = typewriterSheets(note.blocks);
  const sheetNumber = typewriterSheet(note.blocks).number;
  const ink = inkColor(style);
  const tile = paperTile(style);
  const paperBg: CSSProperties = { backgroundColor: paperColor(style), backgroundImage: tile ? `url(${tile})` : undefined, color: ink };
  const keepFocus = (e: RMouseEvent) => e.preventDefault(); // the bar's buttons leave the keyboard with the paper

  const themeButton = (key: TypewriterPrefs["theme"], icon: JSX.Element, help: string) => (
    <button type="button" aria-pressed={prefs.theme === key} title={help} aria-label={help} onClick={() => setPref("theme", key)}>{icon}</button>
  );

  return createPortal(
    <div className="tw-root" style={{ background: deskColor(night) }}
      onMouseMove={() => { if (!chrome) setChrome(true); }}>
      {/* the machine is the size of a note, not the screen: on a wide window it sits on the desk */}
      <div className="tw-machine" style={{ boxShadow: `0 6px 36px rgba(0,0,0,${night ? 0.5 : 0.18})` }}>
        <Deck
          prefix={sheetPrefix(note)} text={typewriterText(note.blocks)} style={style} editable={!note.locked} sound={prefs.sound}
          onChange={(text) => changeBlocks(noteId, (b) => (typewriterText(b) === text ? b : typewriterApply(text, b)))}
          onTyping={() => setChrome((c) => (c ? false : c))}
          onTear={tear}
          onSwitchLamp={() => { setPref("theme", night ? "day" : "night"); if (prefs.sound) typewriterSound.play("feed"); }}
          tearSignal={tearSignal} focusSignal={focusSignal} flushRef={flushRef}
        />
        {/* the count sits in the top corner, clear of the machine and its keys */}
        <Footer note={note} style={style} sheet={sheetNumber} words={words} goal={prefs.goal} startWords={startWords} sprintEnd={sprintEnd} now={now} />
        {keys && (
          <div className="tw-keys tw-material" role="dialog" aria-label="Typewriter shortcuts">
            <h3>Typewriter shortcuts</h3>
            {SHORTCUTS.map(([k, what]) => <div key={k} className="tw-key-row"><span>{what}</span><span>{k}</span></div>)}
            <div className="tw-key-foot">Press Ctrl+/ or Esc to close</div>
          </div>
        )}
      </div>

      {/* the bar sits under the machine, out of the way of the page */}
      <div className="tw-bar tw-material" style={{ opacity: chrome ? 1 : 0, pointerEvents: chrome ? "auto" : "none" }} onMouseDown={keepFocus}>
        <button type="button" onClick={close} title="Back to the editor (Esc)"><ChevronLeft size={15} />Done</button>
        <span className="tw-sep" />
        <span className="tw-themes">
          {themeButton("auto", <Contrast size={14} />, "Match Windows' appearance")}
          {themeButton("day", <Sun size={14} />, "Day: cream paper")}
          {themeButton("night", <Moon size={14} />, "Night: dark paper under a lamp")}
        </span>
        <button type="button" title="Typeface" onClick={openFaceMenu} style={{ fontWeight: 600 }}>Aa</button>
        <button type="button" onClick={() => setPref("sound", !prefs.sound)}
          title={prefs.sound ? "Turn key sounds off (Ctrl+Shift+S)" : "Turn key sounds on (Ctrl+Shift+S)"} aria-label={prefs.sound ? "Key sounds on" : "Key sounds off"}>
          {prefs.sound ? <Volume2 size={15} /> : <VolumeX size={15} />}
        </button>
        <button type="button" onClick={() => setTearSignal((n) => n + 1)} title="Tear off this page and start a fresh sheet (Ctrl+Enter)" aria-label="Tear off page"><Scissors size={15} /></button>
        <button type="button" onClick={() => setPref("pages", !prefs.pages)} title="Finished pages (Ctrl+Shift+E)" aria-label="Finished pages" aria-pressed={prefs.pages}>
          <Files size={15} strokeWidth={prefs.pages ? 2.4 : 1.8} />
        </button>
        <button type="button" onClick={() => setPref("focus", !prefs.focus)} title="Focus: fade all but the line you're typing (Ctrl+Shift+D)" aria-label={prefs.focus ? "Focus on" : "Focus off"} aria-pressed={prefs.focus}
          style={prefs.focus ? { background: "rgba(127,127,127,0.22)" } : undefined}>
          <Eye size={15} />
        </button>
        <button type="button" onClick={openMoreMenu} title="More options" aria-label="More options"><Ellipsis size={15} /></button>
      </div>
      {faceMenu}{moreMenu}

      {prefs.pages && sheets.length > 0 && (
        <div className="tw-pages tw-material" onMouseDown={keepFocus}>
          <div className="tw-pages-head">
            <span>Finished pages</span>
            <button type="button" title="Hide (Ctrl+Shift+E)" aria-label="Hide finished pages" onClick={() => setPref("pages", false)}><X size={11} strokeWidth={3} /></button>
          </div>
          <div className="tw-pages-list">
            {[...sheets].reverse().map((s) => (
              <button key={s.number} type="button" className="tw-card" style={{ ...paperBg, transform: `rotate(${s.number % 2 === 0 ? 1.2 : -1.2}deg)` }}
                title={s.editable ? `Read and change page ${s.number}` : `Read page ${s.number}`} onClick={() => openSheet(s)}>
                <div className="tw-card-num" style={{ font: deckFont(style.face, 9), color: withAlpha(ink, 0.5) }}>- {s.number} -</div>
                <div className="tw-card-text" style={{ font: deckFont(style.face, 8.5), color: withAlpha(ink, 0.85) }}>{s.text === "" ? " " : s.text}</div>
                <div style={{ fontSize: 9, color: withAlpha(ink, 0.45) }}>{s.words} words</div>
                <span className="tw-card-hint tw-material">{s.editable ? <Pencil size={10} strokeWidth={2.6} /> : <Eye size={10} strokeWidth={2.6} />}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {saved && (
        <div className="tw-badge tw-material" role="status">
          <div className="tw-badge-stack">
            {Array.from({ length: Math.min(3, saved.number) }, (_, i) => <div key={i} style={{ transform: `rotate(${i * 6 - 6}deg)` }} />)}
            <Check size={12} strokeWidth={3.2} color="#34c759" style={{ position: "relative" }} />
          </div>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Page {saved.number} saved</div>
            <div style={{ fontSize: 11, color: "var(--text-2)" }}>in “{note.title === "" ? "Untitled" : note.title}”</div>
          </div>
        </div>
      )}

      {editing && (
        // a finished page lifted out onto the desk, full size, to read and to change
        <div className="tw-editor-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) closeEditor(true); }}>
          <div className="tw-editor" style={paperBg}>
            <div className="tw-editor-head">
              <span style={{ font: deckFont(style.face, 14), color: withAlpha(ink, 0.6) }}>- {editing.sheet.number} -</span>
              <span className="grow" />
              {editing.sheet.editable ? (
                <>
                  <Button onClick={() => closeEditor(false)}>Cancel</Button>
                  <Button variant="primary" onClick={() => closeEditor(true)} title="Ctrl+Enter">Done</Button>
                </>
              ) : <Button onClick={() => closeEditor(false)}>Close</Button>}
            </div>
            {editing.sheet.editable ? (
              <textarea autoFocus value={editing.draft} onChange={(e) => setEditing({ ...editing, draft: e.target.value })} style={{ font: deckFont(style.face, 16), color: ink }} aria-label={`Page ${editing.sheet.number}`} />
            ) : (
              <>
                <div className="tw-readonly" style={{ font: deckFont(style.face, 16), color: ink }}>{editing.sheet.text}</div>
                <div className="tw-editor-note">This page has headings or lists. Change it in the page editor.</div>
              </>
            )}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

function withAlpha(hexColor: string, a: number) {
  const n = parseInt(hexColor.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

function Footer({ note, style, sheet, words, goal, startWords, sprintEnd, now }: {
  note: Note; style: TypewriterStyle; sheet: number; words: number; goal: number; startWords: number; sprintEnd: number | null; now: number;
}) {
  const color = style.night ? "rgba(255,255,255,0.55)" : withAlpha(inkColor(style), 0.55);
  const f: CSSProperties = { font: deckFont(style.face, 12), color };
  if (note.locked) return <div className="tw-footer" style={f}>This page is locked. Unlock it in the editor to type.</div>;
  const g = goalProgress(words, startWords, goal);
  return (
    <div className="tw-footer" style={f}>
      <div style={{ whiteSpace: "pre" }}>{`page ${sheet}  ·  ${words} words`}</div>
      {goal > 0 && (
        <div className="tw-goal">
          <div className="tw-goalbar"><div style={{ width: 70 * g.fraction, background: g.met ? "rgba(52,199,89,0.8)" : "rgba(255,255,255,0.6)" }} /></div>
          <span>{g.label}</span>
        </div>
      )}
      {sprintEnd !== null && <div>{sprintLabel(sprintEnd, now)}</div>}
    </div>
  );
}
