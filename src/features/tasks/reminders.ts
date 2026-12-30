// Task reminders and "@remind" mentions in pages (WorkspaceModel.scheduleReminders). The Mac hands them to the
// notification centre ahead of time; here the main window keeps one timer for the soonest alert, re-planned whenever the
// workspace changes, and shows a Windows notification (platform `notify.show`) when it rings. Plume stays running in
// the tray, so the main window's script is alive while the app is.
import { useWorkspace } from "@/store/workspace";
import { useNav } from "@/store/nav";
import { notify, windows } from "@/platform";
import type { Workspace } from "@/core/types";
import { upcomingRings, type Ring } from "./model";

/** A reminder missed while the PC slept still rings if it is at most this late. */
const GRACE_MS = 10 * 60_000;
/** setTimeout cannot wait longer than ~24 days; wake at least hourly to re-plan (and to notice clock changes). */
const MAX_WAIT_MS = 60 * 60_000;

let started = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let lastCheck = Date.now();
const rung = new Set<string>();
let planned: Ring[] = [];

function ring(r: Ring) {
  if (rung.has(r.key)) return;
  rung.add(r.key);
  void notify.show({ title: r.title, body: r.body, tag: r.key }).catch(() => {});
}

/** Rings what fell due since the last check, then waits for the next one. */
function tick() {
  clearTimeout(timer);
  const now = Date.now();
  const from = Math.max(lastCheck, now - GRACE_MS);
  // what was ahead at the last plan and is now due (computed from the plan: a ticked-off task drops out of it)
  const ws = useWorkspace.getState().ws;
  for (const r of upcomingRings(ws, new Date(from - 1))) {
    if (r.at.getTime() > now) break;
    ring(r);
  }
  lastCheck = now;
  plan(ws);
}

function plan(ws: Workspace) {
  clearTimeout(timer);
  planned = upcomingRings(ws, new Date());
  const next = planned.find((r) => !rung.has(r.key));
  const wait = next ? Math.min(Math.max(0, next.at.getTime() - Date.now()), MAX_WAIT_MS) : MAX_WAIT_MS;
  timer = setTimeout(tick, wait + 50);
}

/** Starts ringing reminders (call once from the main window). Returns a function that stops it. */
export function startReminders(): () => void {
  if (started) return () => {};
  started = true;
  lastCheck = Date.now();
  plan(useWorkspace.getState().ws);
  const unsubscribe = useWorkspace.subscribe((s, prev) => { if (s.ws !== prev.ws) plan(s.ws); });
  // a click on the notification opens what it is about
  const off = notify.onAction((a) => {
    const key = a.tag ?? "";
    const task = /^plume\.task\.([0-9A-Fa-f-]{36})\./.exec(key)?.[1];
    const note = /^plume\.page\.([0-9A-Fa-f-]{36})\./.exec(key)?.[1];
    if (!task && !note) return;
    void windows.showMain().catch(() => {});
    if (task) useNav.getState().patch({ openTask: task, settings: false });
    else if (note) useNav.getState().openNoteById(note);
  });
  // waking from sleep: timers drift, so check at once
  const wake = () => { if (document.visibilityState === "visible") tick(); };
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("focus", wake);
  return () => {
    started = false;
    clearTimeout(timer);
    unsubscribe();
    void off.then((f) => f());
    document.removeEventListener("visibilitychange", wake);
    window.removeEventListener("focus", wake);
  };
}

/** For tests and diagnostics: what is waiting to ring. */
export const plannedReminders = (): readonly Ring[] => planned;
