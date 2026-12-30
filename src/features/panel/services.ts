// What main.swift did around the windows, run once by the main window: the tray icon per Settings › Menu bar,
// the global shortcut, the morning briefing, the Join bar and the first-run welcome.
import { hotkey, notify, windows } from "@/platform";
import { useEvents } from "@/store/events";
import { usePrefs } from "@/store/prefs";
import { flushWorkspace, useWorkspace } from "@/store/workspace";
import { addDays, startOfDay } from "@/core/dates";
import { startJoinBar } from "../meetings/join";
import { briefingDue, briefingText, localDate, trayState } from "./logic";

let started = false;
const SENT_KEY = "plume.briefingSentOn";

// ---------------- tray ----------------
let lastTray = "";
export function updateTray() {
  const p = usePrefs.getState();
  const now = new Date();
  const next = p.menuBar === "nextEvent" ? useEvents.getState().next(now, 12) : null;
  const state = trayState(p.menuBar, now, next);
  const key = JSON.stringify(state);
  if (key === lastTray) return;
  lastTray = key;
  void windows.setTray(state).catch(() => { lastTray = ""; });
}

// ---------------- the morning briefing ----------------
/** Sends the briefing now ("Send a Briefing" in Settings). */
export async function sendBriefing(now: Date = new Date()) {
  const from = startOfDay(now), to = addDays(from, 1);
  await useEvents.getState().ensureRange(from, to).catch(() => {});
  const [title, body] = briefingText(useEvents.getState().between(from, to), useWorkspace.getState().ws.tasks, now);
  await notify.show({ title, body, tag: "briefing" }).catch(() => {});
}
function checkBriefing(now: Date = new Date()) {
  const p = usePrefs.getState();
  if (p.quietMode || !p.briefing) return;
  let sent: string | null = null;
  try { sent = localStorage.getItem(SENT_KEY); } catch { /* ignore */ }
  if (!briefingDue(now, p.briefingTime, sent)) return;
  try { localStorage.setItem(SENT_KEY, localDate(now)); } catch { /* ignore */ }
  void sendBriefing(now);
}

// ---------------- the shortcut ----------------
let lastHotkey: string | null | undefined;
function setHotkey() {
  const p = usePrefs.getState();
  const want = p.hotKey ? p.hotKeyChoice : null;
  if (want === lastHotkey) return;
  lastHotkey = want;
  // the Rust side toggles the panel itself on the shortcut; `hotkey://quick` is only information
  void hotkey.set(want).catch(() => { lastHotkey = undefined; });
}

/** Starts the app's background services. Called once by the main window. */
export function startAppServices() {
  if (started || typeof window === "undefined") return;
  started = true;

  setHotkey();
  updateTray();
  usePrefs.subscribe(() => { setHotkey(); updateTray(); });
  useEvents.subscribe((s, prev) => { if (s.events !== prev.events) updateTray(); });
  // the next day's events and the date page, each minute
  const tick = () => {
    const now = new Date();
    if (usePrefs.getState().menuBar === "nextEvent") void useEvents.getState().ensureRange(new Date(now.getTime() - 6 * 3_600_000), new Date(now.getTime() + 36 * 3_600_000)).catch(() => {});
    updateTray();
    checkBriefing(now);
  };
  tick();
  setInterval(tick, 30_000);

  startJoinBar();

  // Quit Plume (tray, panel): what is waiting to be saved goes to disk first
  void windows.onQuit(flushWorkspace);

  // routes (`route://go`) and plume:// deep links are applied by the shell (src/main.tsx)
  void notify.onAction((a) => { if (a.tag === "briefing") void windows.showMain("today"); });

  // first run: show the window once (later launches by hand are shown by the Rust side; at sign-in Plume stays in the tray)
  const p = usePrefs.getState();
  if (!p.quietMode && !p.welcomed) {
    p.set({ welcomed: true });
    setTimeout(() => void windows.showMain().catch(() => {}), 600);
  }
}
