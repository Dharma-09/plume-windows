// Acting on routes and deep links (see routes.ts), and the window's keyboard shortcuts (CalendarWindow.swift MainView's
// hidden buttons, the sidebar toggle, and the palette's hints). Mac Cmd becomes Ctrl.
import { useNav } from "@/store/nav";
import { useEvents } from "@/store/events";
import { getNote, parseDate, startOfDay } from "@/core";
import { useWorkspace } from "@/store/workspace";
import { account } from "@/features/people";
import { libraryRequest } from "@/features/meetings";
import { VIEW_MODES, type RouteAction } from "./routes";

/** Opens the calendar on an event's day with the event's inspector (route "event:<id>", e.g. from a notification). */
async function openEvent(id: string) {
  const find = () => useEvents.getState().events.find((e) => e.id === id);
  let ev = find();
  if (!ev) {
    const from = new Date(); from.setDate(from.getDate() - 31);
    const to = new Date(); to.setDate(to.getDate() + 366);
    await useEvents.getState().ensureRange(from, to).catch(() => {});
    ev = find();
  }
  const n = useNav.getState();
  if (!ev) { n.go({ kind: "calendar" }); n.notify("That event is no longer in your calendars."); return; }
  const day = startOfDay(parseDate(ev.start));
  n.patch({ anchor: day, day, month: new Date(day.getFullYear(), day.getMonth(), 1) });
  n.go({ kind: "calendar" });
  n.patch({ inspected: ev });
}

export function applyRoute(a: RouteAction | null) {
  if (!a) return;
  const n = useNav.getState();
  switch (a.kind) {
    case "section": n.go({ kind: a.section } as never); break;
    case "calendar":
      if (a.mode) n.setMode(a.mode);
      if (a.day) n.patch({ anchor: a.day, day: a.day, month: new Date(a.day.getFullYear(), a.day.getMonth(), 1) });
      n.go({ kind: "calendar" });
      break;
    case "note":
      if (getNote(useWorkspace.getState().ws, a.id)) n.openNoteById(a.id);
      else if (useWorkspace.getState().ws.trash.some((t) => t.note.id === a.id)) useWorkspace.getState().setNotice("That page is in the Trash. Restore it from Trash to open it.");
      else useWorkspace.getState().setNotice("That page was deleted.");
      break;
    case "day": n.patch({ day: a.day }); n.go({ kind: "today" }); break;
    case "settings": n.openSettings(a.pane); break;
    case "ask": n.patch({ showAsk: true, settings: false }); break;
    case "add": n.patch({ showAdd: true, addSeed: a.text ? { text: a.text } : null, settings: false }); break;
    case "join": n.patch({ settings: false }); account.openJoinLink(a.url); break;
    case "event": void openEvent(a.id); break;
    case "library": libraryRequest.meetings = a.meetings; n.go({ kind: "library" }); break;
    case "open": break;
  }
}

const isEditable = (el: Element | null) =>
  !!el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el as HTMLElement).isContentEditable);

/** The window-wide shortcuts. Keys an editor or a page already handled (defaultPrevented) are left alone. */
export function handleShortcut(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || !(e.ctrlKey || e.metaKey)) return false;
  if (document.querySelector(".lock-scrim")) return false;   // a locked copy: nothing behind the lock screen
  const n = useNav.getState();
  const k = e.key.toLowerCase();
  const code = e.code;
  const inCal = n.section.kind === "calendar" && !n.settings && !n.searching;
  const digit = /^Digit([1-9])$/.exec(code)?.[1];
  if (e.altKey) {
    if (k === "n" || code === "KeyN") { n.newNote(); return true; }   // the Mac's Alt+Cmd+N
    return false;
  }
  if (e.shiftKey) return false;
  if (digit) {
    const d = Number(digit);
    if (inCal && d <= VIEW_MODES.length) { n.setMode(VIEW_MODES[d - 1]!); return true; }
    const sections = ["today", "upcoming", "calendar", "notes", "tasks"] as const;
    if (d <= sections.length) { n.go({ kind: sections[d - 1]! }); return true; }
    return false;
  }
  switch (code === "Slash" ? "/" : code === "Backslash" ? "\\" : code === "Comma" ? "," : k) {
    case "r": n.go({ kind: n.section.kind === "tasks" ? "today" : "tasks" }); return true;
    case "z": {
      if (isEditable(document.activeElement)) return false;
      if (document.querySelector(".ne")) return false;   // an open page undoes its own block changes (notes editor)
      void useEvents.getState().undo().then((what) => n.notify(what ? `Undone: ${what}` : "Nothing to undo"));
      return true;
    }
    case "f":
      if (n.section.kind === "calendar" || n.section.kind === "events") return false;   // the calendar's own search
      if (document.querySelector(".ne")) return false;   // an open page finds in itself (notes editor), as the Mac does
      n.patch({ searching: true, settings: false }); return true;
    case "j": n.go({ kind: "planner" }); return true;
    case "k": n.patch({ showAsk: true }); return true;
    case "p": n.patch({ palette: !n.palette }); return true;
    case "/": n.patch({ shortcuts: true }); return true;
    case "n":
      if (inCal) n.patch({ showAdd: true, addSeed: null }); else n.newNote();
      return true;
    case ",": n.openSettings(); return true;
    case "\\": n.patch({ hideSidebar: !n.hideSidebar }); return true;
    default: return false;
  }
}

export function onShortcutKey(e: KeyboardEvent) {
  if (handleShortcut(e)) e.preventDefault();
}
