// Where the main window is sent from outside: the tray panel / Rust side (`route://go`, strings like "calendar:week:2026-12-16")
// and plume:// deep links (main.swift `application(_:open:)`, BlockRow `openLink`). Pure parsing; applying lives in apply.ts.
import type { SectionKind, SettingsPaneId, ViewMode } from "@/store/nav";

export type RouteAction =
  | { kind: "section"; section: SectionKind }
  | { kind: "calendar"; mode?: ViewMode; day?: Date }
  | { kind: "note"; id: string }
  | { kind: "day"; day: Date }
  | { kind: "settings"; pane?: SettingsPaneId }
  | { kind: "ask" }
  | { kind: "add"; text: string }
  /** an invite link; `url` is handed whole to the people area */
  | { kind: "join"; code: string; url: string }
  | { kind: "event"; id: string }
  | { kind: "library"; meetings: boolean }
  | { kind: "open" };

export const VIEW_MODES: ViewMode[] = ["day", "week", "month", "year", "tasks", "agenda"];
export const SETTINGS_PANES: SettingsPaneId[] = ["profile", "general", "notes", "calendars", "accounts", "meetings", "workspace", "connections", "ask", "license", "feedback", "about"];
const PLAIN_SECTIONS: SectionKind[] = ["home", "today", "upcoming", "calendar", "notes", "tasks", "events", "favorites", "recent", "planner", "trash", "templates", "people"];

/** "2026-12-16" as local midnight, or undefined. */
export function parseDay(s: string | undefined | null): Date | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s ?? "");
  if (!m) return undefined;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return isNaN(d.getTime()) ? undefined : d;
}

/** A route string from `windows.onRoute`: "home", "today", "upcoming", "calendar[:mode[:yyyy-mm-dd]]", "notes[:id]", "settings[:pane]", "ask", "planner", "people"... */
export function parseRoute(route: string): RouteAction | null {
  const [head = "", ...rest] = route.trim().split(":");
  const name = head.toLowerCase();
  switch (name) {
    case "calendar": {
      const mode = VIEW_MODES.find((m) => m === rest[0]);
      const day = parseDay(rest[1] ?? (mode ? undefined : rest[0]));
      return { kind: "calendar", mode, day };
    }
    case "notes": case "note":
      return rest[0] ? { kind: "note", id: rest.join(":") } : { kind: "section", section: "notes" };
    case "settings":
      return { kind: "settings", pane: SETTINGS_PANES.find((p) => p === rest[0]) };
    case "ask": return { kind: "ask" };
    case "add": return { kind: "add", text: rest.join(":") };
    case "event": return rest[0] ? { kind: "event", id: rest.join(":") } : { kind: "section", section: "calendar" };
    case "library": return { kind: "library", meetings: rest[0] === "meetings" };
    case "": case "open": case "main": return { kind: "open" };
    default:
      if ((PLAIN_SECTIONS as string[]).includes(name)) return { kind: "section", section: name as SectionKind };
      return null;
  }
}

/** A plume:// link: open, add?text=…, settings, window?mode=week&date=2026-12-16, ask, join/<code>, note/<id>, date/<yyyy-mm-dd>. */
export function parseDeepLink(url: string): RouteAction | null {
  const m = /^plume:\/\/([^?#]*)(?:\?([^#]*))?/i.exec(url.trim());
  if (!m) return null;
  const parts = m[1]!.split("/").filter(Boolean);
  const host = (parts[0] ?? "").toLowerCase();
  const last = parts.length > 1 ? decodeURIComponent(parts[parts.length - 1]!) : "";
  const query = new URLSearchParams(m[2] ?? "");
  switch (host) {
    case "add": return { kind: "add", text: query.get("text") ?? "" };
    case "settings": return { kind: "settings", pane: SETTINGS_PANES.find((p) => p === (parts[1] ?? query.get("pane"))) };
    case "window": return { kind: "calendar", mode: VIEW_MODES.find((v) => v === query.get("mode")), day: parseDay(query.get("date")) };
    case "ask": return { kind: "ask" };
    case "join": return { kind: "join", code: last, url: url.trim() };
    case "note": return last ? { kind: "note", id: last } : { kind: "open" };
    case "date": { const day = parseDay(last); return day ? { kind: "day", day } : { kind: "open" }; }
    default: return { kind: "open" };
  }
}
