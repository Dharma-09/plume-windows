// Plume's settings (the Mac's UserDefaults / Prefs.swift). One zustand store, kept in localStorage so the main window and the
// tray panel (two webviews on one origin) share it; the `storage` event keeps them in step.
import { create } from "zustand";

export type Theme = "system" | "light" | "dark";
export type MenuBarStyle = "dateIcon" | "icon" | "date" | "nextEvent";

export interface PrefsState {
  // Prefs.swift
  noteWritingAssistance: boolean; noteSuggestions: boolean; quietMode: boolean;
  menuBar: MenuBarStyle; hotKey: boolean; hotKeyChoice: string /* Windows accelerator, default "Ctrl+Alt+Space" */;
  defaultMinutes: number; defaultCalendar: string | null; defaultList: string | null; hiddenCalendars: string[];
  daysAhead: number; showReminders: boolean; showDeclined: boolean; weekNumbers: boolean; hideWeekends: boolean;
  welcomed: boolean; joinBar: boolean; joinLead: number; joinAll: boolean; meetingAlert: boolean;
  workStart: number; workEnd: number; defaultAlert: number /* minutes, -1 none */; alsoReminder: boolean;
  theme: Theme; briefing: boolean; briefingTime: number /* minutes after midnight */;
  // everything else a feature needs lives in `extra` (key -> JSON value) via setExtra/getExtra, namespaced "area.key".
  extra: Record<string, unknown>;
}

const DEFAULTS: PrefsState = {
  noteWritingAssistance: true, noteSuggestions: true, quietMode: false, menuBar: "dateIcon", hotKey: true, hotKeyChoice: "Ctrl+Alt+Space",
  defaultMinutes: 60, defaultCalendar: null, defaultList: null, hiddenCalendars: [], daysAhead: 14, showReminders: true, showDeclined: false,
  weekNumbers: false, hideWeekends: false, welcomed: false, joinBar: true, joinLead: 30, joinAll: false, meetingAlert: true,
  workStart: 9, workEnd: 18, defaultAlert: 15, alsoReminder: true, theme: "system", briefing: false, briefingTime: 8 * 60, extra: {},
};
const KEY = "plume.prefs";

const clamp = (n: unknown, lo: number, hi: number, fallback: number) => (typeof n === "number" && Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback);
/** Keeps every setting inside the range the Mac's Prefs accessors allow (Prefs.swift: daysAhead 1...60, joinLead 1...60, defaultMinutes 5...480 ...). */
export function cleanPrefs<T extends Partial<PrefsState>>(p: T): T {
  const out: Partial<PrefsState> = { ...p };
  if ("defaultMinutes" in p) out.defaultMinutes = clamp(p.defaultMinutes, 5, 480, DEFAULTS.defaultMinutes);
  if ("daysAhead" in p) out.daysAhead = clamp(p.daysAhead, 1, 60, DEFAULTS.daysAhead);
  if ("joinLead" in p) out.joinLead = clamp(p.joinLead, 1, 60, DEFAULTS.joinLead);
  if ("briefingTime" in p) out.briefingTime = clamp(p.briefingTime, 0, 1439, DEFAULTS.briefingTime);
  if ("defaultAlert" in p) out.defaultAlert = clamp(p.defaultAlert, -1, 10080, DEFAULTS.defaultAlert);
  if ("workStart" in p) out.workStart = clamp(p.workStart, 0, 23, DEFAULTS.workStart);
  if ("workEnd" in p || "workStart" in p) out.workEnd = clamp(p.workEnd, (out.workStart ?? DEFAULTS.workStart) + 1, 24, DEFAULTS.workEnd);
  if (out.menuBar !== undefined && !["dateIcon", "icon", "date", "nextEvent"].includes(out.menuBar)) out.menuBar = DEFAULTS.menuBar;
  if (out.theme !== undefined && !["system", "light", "dark"].includes(out.theme)) out.theme = DEFAULTS.theme;
  if (typeof out.hotKeyChoice !== "string" || !out.hotKeyChoice.trim()) out.hotKeyChoice = DEFAULTS.hotKeyChoice;
  return out as T;
}

function load(): PrefsState {
  try { return cleanPrefs({ ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }); } catch { return { ...DEFAULTS }; }
}
interface PrefsStore extends PrefsState { set: (patch: Partial<PrefsState>) => void; setExtra: (key: string, value: unknown) => void }

export const usePrefs = create<PrefsStore>((set, get) => ({
  ...load(),
  set: (patch) => {
    const now = get(), hours = "workStart" in patch || "workEnd" in patch;
    set(cleanPrefs(hours ? { ...patch, workStart: patch.workStart ?? now.workStart, workEnd: patch.workEnd ?? now.workEnd } : patch));
    persist(get());
  },
  setExtra: (key, value) => { set({ extra: { ...get().extra, [key]: value } }); persist(get()); },
}));
function persist(s: PrefsStore) {
  const { set: _s, setExtra: _e, ...data } = s;
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* storage may be blocked */ }
  // The MCP process (plume.exe --mcp) can't read localStorage: it reads work hours from prefs.json beside the workspace.
  const forMcp = JSON.stringify({ workStart: data.workStart, workEnd: data.workEnd });
  if (forMcp !== lastMcp) { lastMcp = forMcp; void import("@/platform").then((p) => p.appData.write("prefs.json", forMcp)).catch(() => {}); }
  // Quiet mode starts Plume in the tray: the app reads it before any page has loaded (native.json, written by Rust).
  if (data.quietMode !== lastQuiet) { lastQuiet = data.quietMode; void import("@/platform").then((p) => p.pc.setQuietStart(data.quietMode)).catch(() => {}); }
}
let lastMcp = "";
let lastQuiet: boolean | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => { if (e.key === KEY) usePrefs.setState(load()); });
}
/** Reads an `extra` setting with a default. */
export function extra<T>(key: string, fallback: T): T { const v = usePrefs.getState().extra[key]; return (v === undefined ? fallback : v) as T; }
export const prefs = () => usePrefs.getState();
