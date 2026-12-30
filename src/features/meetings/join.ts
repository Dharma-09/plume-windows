// The Join bar's brain (Join.swift), running in the main window: finds the next call, shows the small always-on-top
// Join window (join.html) from `joinLead` minutes before it until 10 minutes in, alerts a minute before with a Join
// button, and opens the meeting's notes page when it starts. The Join window tells us what was clicked through
// localStorage (both windows share one origin), key JOIN_ACTION_KEY.
import type { CalEvent } from "@/core/types";
import { formatTime } from "@/core/format";
import { useEvents } from "@/store/events";
import { usePrefs } from "@/store/prefs";
import { useNav } from "@/store/nav";
import { appData, notify, shell, windows } from "@/platform";
import { callKey, callsFrom, meetingLinkOf, nextWake, serviceName, upcomingCall } from "./logic";
import { meetingStarting, openMeetingNotes } from "./notes";

import { JOIN_ACTION_KEY, type JoinAction } from "./logic";
export { JOIN_ACTION_KEY, type JoinAction };

let started = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let calls: CalEvent[] = [];
let callsRead = 0;
let current: CalEvent | null = null;
let shownKey: string | null = null;
const alerted = new Set<string>();
const dismissed = new Set<string>();

function enabled() { const p = usePrefs.getState(); return p.joinBar && !p.quietMode; }

async function readCallsIfStale(now: number) {
  // a safety net: read again every 15 minutes even if no change was announced
  if (callsRead && now - callsRead < 900_000) return;
  callsRead = now;
  const p = usePrefs.getState();
  if (p.quietMode || (!p.joinBar && !p.meetingAlert)) { calls = []; return; }
  const from = new Date(now - 3 * 3_600_000), to = new Date(now + 24 * 3_600_000);
  await useEvents.getState().ensureRange(from, to).catch(() => {});
  calls = callsFrom(useEvents.getState().between(from, to), p.joinAll);
}

/** Reads the calls again, then updates the bar. */
export function rereadCalls() { callsRead = 0; void update(); }

async function update() {
  clearTimeout(timer);
  const now = Date.now();
  await readCallsIfStale(now);
  const p = usePrefs.getState();
  const lead = p.joinLead;
  // the alert also comes when the bar itself is turned off
  const next = !p.quietMode ? upcomingCall(calls, now, Math.max(lead, 2), dismissed) : null;
  const barNext = enabled() ? upcomingCall(calls, now, lead, dismissed) : null;
  current = barNext;
  timer = setTimeout(() => void update(), nextWake(calls, now, Math.max(lead, 2), !!next));

  const key = barNext ? callKey(barNext) : null;
  if (key !== shownKey) {
    shownKey = key;
    const link = barNext ? meetingLinkOf(barNext) : null;
    void windows.showJoin(barNext ? { title: barNext.title, url: link ?? "", startsAt: new Date(barNext.start).getTime(), color: barNext.color } : null).catch(() => {});
  }
  if (next) {
    const seconds = (new Date(next.start).getTime() - now) / 1000;
    // the meeting's notes page opens when it starts
    if (seconds <= 0) meetingStarting(next);
    // one notice a minute before the call
    const link = meetingLinkOf(next);
    if (p.meetingAlert && link && seconds <= 70 && seconds > -60 && !alerted.has(callKey(next))) {
      alerted.add(callKey(next));
      void notify.show({ title: next.title, body: `Starts ${formatTime(new Date(next.start))} · ${serviceName(link)}`, actions: [{ id: "join", title: "Join" }], tag: "call:" + link }).catch(() => {});
    }
  }
}

/** What the Join window's buttons do. */
export function joinAction(action: JoinAction) {
  const c = current;
  if (!c) return;
  const link = meetingLinkOf(c);
  switch (action) {
    case "join": if (link) void shell.open(link); meetingStarting(c); break;
    case "notes": openMeetingNotes(c); break;
    case "copy": if (link) void shell.copyText(link).catch(() => {}); break;
    case "show": {
      const day = new Date(c.start);
      useNav.getState().patch({ settings: false, section: { kind: "calendar" }, anchor: new Date(day.getFullYear(), day.getMonth(), day.getDate()), inspected: c });
      useNav.getState().setMode("day");
      void windows.showMain();
      break;
    }
    case "dismiss": dismissed.add(callKey(c)); void update(); break;
    case "settings": useNav.getState().openSettings("meetings"); void windows.showMain(); break;
  }
}

/** Starts the Join bar once (main window). Safe to call more than once. */
export function startJoinBar() {
  if (started || typeof window === "undefined") return;
  started = true;
  // settings, calendar changes, a new day, waking from sleep: read again
  let last = JSON.stringify(pick());
  usePrefs.subscribe(() => { const now = JSON.stringify(pick()); if (now !== last) { last = now; rereadCalls(); } });
  // events added or changed in this window: take them from the cache, no new read
  useEvents.subscribe((s, prev) => {
    if (s.events === prev.events || !callsRead) return;
    const now = Date.now(), p = usePrefs.getState();
    calls = callsFrom(s.between(new Date(now - 3 * 3_600_000), new Date(now + 24 * 3_600_000)), p.joinAll);
    clearTimeout(timer); timer = setTimeout(() => void update(), 50);
  });
  void appData.onChanged((name) => { if (name === "events.json" || name === "calendars.json") rereadCalls(); });
  let day = new Date().toDateString();
  setInterval(() => { const d = new Date().toDateString(); if (d !== day) { day = d; rereadCalls(); } }, 60_000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void update(); });
  window.addEventListener("storage", (e) => {
    if (e.key !== JOIN_ACTION_KEY || !e.newValue) return;
    try {
      const { action } = JSON.parse(e.newValue) as { action: JoinAction };
      // the Join window opened the link itself; here only the notes page follows
      if (action === "join") { if (current) meetingStarting(current); } else joinAction(action);
    } catch { /* ignore */ }
  });
  void notify.onAction((a) => {
    if (a.tag?.startsWith("call:") && (a.action === "join" || a.action === "open")) {
      const url = a.tag.slice(5);
      if (url) void shell.open(url);
      const c = calls.find((x) => meetingLinkOf(x) === url);
      if (c) meetingStarting(c);
    }
  });
  void update();
}
const pick = () => { const p = usePrefs.getState(); return [p.joinBar, p.joinLead, p.joinAll, p.meetingAlert, p.quietMode, p.hiddenCalendars, p.showDeclined]; };
