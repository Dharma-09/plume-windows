// The panes of Settings (Settings.swift SettingsPane + SettingsNav), as plain data and pure helpers: the sidebar
// sections, each pane's title, subtitle, tint and search words, the search, and back / forward history.
import type { SettingsPaneId } from "@/store/nav";

export interface PaneInfo { id: SettingsPaneId; title: string; subtitle: string; /** a tag colour name, as SettingsPane.tint */ tint: string; keywords: string }

/** In sidebar order. Mac words replaced per SPEC (menu bar -> tray, Mac -> PC, iCloud -> OneDrive, Finder -> File Explorer). */
export const PANES: PaneInfo[] = [
  { id: "profile", title: "Profile", tint: "blue", subtitle: "Sign in, your picture, name and title, for workspaces and meetings.",
    keywords: "profile account sign in sign out email code name title position job company picture photo avatar pronouns workspace people team invite" },
  { id: "general", title: "General", tint: "gray", subtitle: "How Plume looks in the tray, opens and starts.",
    keywords: "tray menu bar taskbar icon date next event shortcut hot key hotkey quiet mode login startup start windows days ahead week theme light dark appearance notifications weather city units travel home address time zones weekends week numbers" },
  { id: "notes", title: "Notes & pages", tint: "orange", subtitle: "How new pages start, and how typewriter mode looks and sounds.",
    keywords: "notes pages new page font serif mono small text full width icon emoji typewriter sound night day goal words focus writing grammar spelling suggestions" },
  { id: "calendars", title: "Calendars", tint: "red", subtitle: "Which calendars show, and where new events and reminders go.",
    keywords: "calendar reminders list default hide show declined permission access holidays country agenda" },
  { id: "accounts", title: "Accounts", tint: "blue", subtitle: "Google, Outlook, Exchange, iCloud and subscribed calendars.",
    keywords: "google gmail outlook microsoft exchange icloud yahoo caldav subscribe webcal ics account integration" },
  { id: "meetings", title: "Meetings", tint: "green", subtitle: "A Join button above the taskbar before each call.",
    keywords: "join zoom meet teams webex call video meeting minutes before countdown notification briefing morning notes" },
  { id: "workspace", title: "Workspace", tint: "teal", subtitle: "Where your tasks and notes are kept, and Plume for other AI apps (MCP).",
    keywords: "tasks notes onedrive sync drive folder this pc appdata file explorer mcp claude desktop server model context protocol backup export import mac workspace.json folders tags colour color rename delete trash" },
  { id: "connections", title: "Connections", tint: "indigo", subtitle: "Bring your calendars, reminders, chat and AI tools into Plume.",
    keywords: "connectors integrations google calendar outlook icloud exchange reminders slack discord github webhook claude desktop cursor mcp connect" },
  { id: "ask", title: "Plume AI", tint: "purple", subtitle: "Choose a model for chat, search summaries and writing tools.",
    keywords: "ai assistant codex claude code mcp cursor claude anthropic ollama lm studio openai local model key free time busy smart working hours alert reminder" },
  { id: "license", title: "Licence", tint: "green", subtitle: "Your free trial, your plan and your studio nine key.",
    keywords: "licence license price trial key buy activate deactivate email studio nine" },
  { id: "feedback", title: "Report a Bug", tint: "orange", subtitle: "Tell us what went wrong, or what you would like.",
    keywords: "bug report problem crash idea feature request feedback support" },
  { id: "about", title: "About", tint: "blue", subtitle: "Plume keeps your days a click away.",
    keywords: "version privacy" },
];

/** The sidebar's sections, as Notion groups its settings. */
export const SECTIONS: [string, SettingsPaneId[]][] = [
  ["You", ["profile"]],
  ["Preferences", ["general", "notes"]],
  ["Calendar", ["calendars", "accounts", "meetings"]],
  ["Workspace", ["workspace", "connections", "ask"]],
  ["Plume", ["license", "feedback", "about"]],
];

export const paneInfo = (id: SettingsPaneId): PaneInfo => PANES.find((p) => p.id === id) ?? PANES[1]!;

/** SettingsPane.matches: the query anywhere in the title, subtitle or keywords, ignoring case and accents. */
export function paneMatches(pane: PaneInfo, query: string): boolean {
  const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();
  return fold(`${pane.title} ${pane.subtitle} ${pane.keywords}`).includes(fold(query));
}

/** SettingsNav.visiblePanes: every pane for an empty search, else the ones that match. */
export function visiblePanes(query: string): PaneInfo[] {
  const q = query.trim();
  return q ? PANES.filter((p) => paneMatches(p, q)) : PANES;
}

/** The sidebar for a search: sections with the panes that match, empty sections left out. */
export function visibleSections(query: string): { name: string; panes: PaneInfo[] }[] {
  const shown = new Set(visiblePanes(query).map((p) => p.id));
  return SECTIONS.map(([name, ids]) => ({ name, panes: ids.filter((id) => shown.has(id)).map(paneInfo) })).filter((s) => s.panes.length > 0);
}

/** Back and forward through the panes (SettingsNav). */
export interface History { pane: SettingsPaneId; back: SettingsPaneId[]; forward: SettingsPaneId[] }
export const startHistory = (pane: SettingsPaneId): History => ({ pane, back: [], forward: [] });
export function goTo(h: History, pane: SettingsPaneId): History {
  return pane === h.pane ? h : { pane, back: [...h.back, h.pane], forward: [] };
}
export function goBack(h: History): History {
  const previous = h.back[h.back.length - 1];
  return previous === undefined ? h : { pane: previous, back: h.back.slice(0, -1), forward: [...h.forward, h.pane] };
}
export function goForward(h: History): History {
  const next = h.forward[h.forward.length - 1];
  return next === undefined ? h : { pane: next, back: [...h.back, h.pane], forward: h.forward.slice(0, -1) };
}

// ---------- small pure helpers used by the panes ----------

/** Quick-add shortcut choices (HotKeyChoice), as Windows accelerators. */
export const HOTKEYS: { value: string; label: string }[] = [
  { value: "Ctrl+Alt+Space", label: "Ctrl+Alt+Space" },
  { value: "Alt+Space", label: "Alt+Space" },
  { value: "Ctrl+Alt+P", label: "Ctrl+Alt+P" },
  { value: "Win+Shift+Space", label: "Win+Shift+Space" },
];

/** Common time zones offered under General › Time zones (Zones.common). */
export const COMMON_ZONES = ["America/Los_Angeles", "America/Denver", "America/Chicago", "America/New_York", "America/Toronto", "America/Sao_Paulo",
  "Europe/London", "Europe/Paris", "Europe/Berlin", "Africa/Lagos", "Asia/Dubai", "Asia/Kolkata", "Asia/Singapore",
  "Asia/Shanghai", "Asia/Tokyo", "Australia/Sydney", "Pacific/Auckland", "UTC"];

/** "6 days" / "5 h" / "12 min" (StudioNineTrial.describe). */
export function describeLeft(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  if (days >= 1) return days === 1 ? "1 day" : `${days} days`;
  const hours = Math.floor(seconds / 3600);
  return hours >= 1 ? `${hours} h` : `${Math.max(1, Math.floor(seconds / 60))} min`;
}

/** The licence price as checkout charges it: USD for the USA, CAD everywhere else (LicenseGate.price). */
export const priceFor = (region: string) => (region.toUpperCase() === "US" ? "$2.99" : "CA$3.99");

/** The feedback form is ready to send (StudioNineFeedbackView.ready). */
export function feedbackReady(finding: string, desired: string, email: string): boolean {
  return finding.trim().length >= 5 && desired.trim().length >= 5 && (email === "" || email.includes("@"));
}

/** The licence form is ready (LicenseText.ready). */
export const licenseReady = (key: string, email: string) => key.trim() !== "" && email.includes("@");

/** "Windows NT 10.0, x64" from a user agent: short, non-identifying PC details for a bug report. */
export function pcDetails(userAgent: string): string {
  const nt = /Windows NT ([\d.]+)/.exec(userAgent)?.[1];
  const arch = /ARM64|aarch64/i.test(userAgent) ? "ARM64" : /Win64|x64|WOW64/i.test(userAgent) ? "x64" : /x86|i686/i.test(userAgent) ? "x86" : null;
  return [nt ? `Windows NT ${nt}` : "Windows", arch].filter(Boolean).join(", ");
}

/** The OneDrive\Plume folder beside a path inside the person's profile (C:\Users\<name>\...), or null. */
export function oneDriveFolderFrom(path: string): string | null {
  const m = /^([A-Za-z]:\\Users\\[^\\]+)(\\|$)/i.exec(path);
  return m ? `${m[1]}\\OneDrive\\Plume` : null;
}

/** Which place a workspace folder is: the default %APPDATA%\Plume, a OneDrive folder, or one the person picked. */
export function folderKind(path: string): "pc" | "onedrive" | "custom" {
  if (/\\AppData\\Roaming\\Plume\\?$/i.test(path) || path === "(browser)") return "pc";
  if (/\\OneDrive[^\\]*\\/i.test(path + "\\")) return "onedrive";
  return "custom";
}

/** A dated file name for a backup: "Plume workspace 2026-12-23.json". */
export function backupName(now: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `Plume workspace ${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.json`;
}

/** "h:mm a"-style short time in a zone (Zones.time), or "" for an unknown zone. */
export function timeIn(zone: string, date: Date, locale?: string): string {
  try { return new Intl.DateTimeFormat(locale, { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(date); } catch { return ""; }
}

// ---------- where the workspace is kept (Settings > Workspace > Sync) ----------

/** A OneDrive found on this PC (platform `pc.oneDrive`). */
export interface DriveInfo { path: string; label: string; email?: string | null }

/** The Plume folder inside a OneDrive root. */
export const plumeIn = (root: string) => root.replace(/[\\/]+$/, "") + "\\Plume";

const sameFolder = (a: string, b: string) => a.replace(/[\\/]+$/, "").toLowerCase() === b.replace(/[\\/]+$/, "").toLowerCase();

/** What the "Keep in" picker offers: This PC, each OneDrive found (named by account when there are several), a folder to choose. */
export function placeOptions(drives: DriveInfo[]): { value: string; label: string }[] {
  const drive = drives.length > 1
    ? drives.map((d) => ({ value: `onedrive:${d.path}`, label: `OneDrive – ${d.label}` }))
    : [{ value: drives[0] ? `onedrive:${drives[0].path}` : "onedrive", label: "OneDrive" }];
  return [{ value: "pc", label: "This PC" }, ...drive, { value: "custom", label: "A folder you choose…" }];
}

/** Which option of `placeOptions` a workspace folder is. */
export function placeOf(folder: string, drives: DriveInfo[]): string {
  const kind = folderKind(folder);
  if (kind !== "onedrive") return kind;
  const inside = drives.find((d) => sameFolder(folder, plumeIn(d.path)) || folder.toLowerCase().startsWith(d.path.replace(/[\\/]+$/, "").toLowerCase() + "\\"));
  if (inside) return `onedrive:${inside.path}`;
  return drives.length === 1 ? `onedrive:${drives[0]!.path}` : "onedrive";
}
