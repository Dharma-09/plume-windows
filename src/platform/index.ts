// The only door to Windows. Every function here is a thin typed wrapper over a Tauri command (src-tauri/src/*.rs)
// or event. The Rust side implements exactly these names (snake_case command = the function name in snake_case).
// In a plain browser (npm run web) there is no Tauri: each call falls back to a localStorage/browser version so the
// UI can be developed and tested without the shell. Keep the fallbacks small.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

async function call<T>(cmd: string, args?: Record<string, unknown>, fallback?: () => T | Promise<T>): Promise<T> {
  if (!inTauri) {
    if (fallback) return await fallback();
    throw new Error(`${cmd}: not available outside the Plume app`);
  }
  return invoke<T>(cmd, args);
}
export function on<T = unknown>(event: string, handler: (payload: T) => void): Promise<UnlistenFn> {
  if (!inTauri) return Promise.resolve(() => {});
  return listen<T>(event, (e) => handler(e.payload));
}

// ---------------- workspace file (workspace.json) ----------------
// Folder: %APPDATA%\Plume by default, or a OneDrive\Plume folder, or one the person picks (setting "workspaceFolder").
export interface WorkspaceRead { json: string | null; modified: number | null /* ms since epoch */; path: string }
const LS = "plume.workspace";
export const workspaceFile = {
  read: () => call<WorkspaceRead>("workspace_read", undefined, () => ({ json: localStorage.getItem(LS), modified: Number(localStorage.getItem(LS + ".m")) || null, path: "(browser)" })),
  /** Writes atomically. `expected` is the `modified` the caller last saw (null for first save); if the file changed since, rejects with the string "conflict". Returns the new modified. */
  write: (json: string, expected: number | null) => call<number>("workspace_write", { json, expected }, () => { const m = Date.now(); localStorage.setItem(LS, json); localStorage.setItem(LS + ".m", String(m)); return m; }),
  /** Overwrites without the check (used after the person chooses which side wins). */
  writeForce: (json: string) => call<number>("workspace_write_force", { json }, () => { const m = Date.now(); localStorage.setItem(LS, json); localStorage.setItem(LS + ".m", String(m)); return m; }),
  folder: () => call<string>("workspace_folder", undefined, () => "(browser)"),
  setFolder: (path: string | null) => call<void>("workspace_set_folder", { path }, () => {}),
  /** Fires when workspace.json is changed by another process or window (not by our own write). */
  onChanged: (cb: () => void) => on("workspace://changed", cb),
  /** Page history, kept beside the workspace (History/<id>.json). */
  versions: (id: string) => call<string>("history_versions", { id }, () => { try { return localStorage.getItem(LS + ".history." + id) ?? "[]"; } catch { return "[]"; } }),
  keepVersion: (id: string, json: string) => call<void>("history_keep", { id, json }, () => { try { localStorage.setItem(LS + ".history." + id, json); } catch { /* full or blocked: history is a convenience */ } }),
  /** Stores a picture (PNG, base64) as Attachments/<ID>.png beside workspace.json, as the Mac app does. Rejects outside the app. */
  storeImage: (id: string, base64: string) => call<string>("attachment_write", { id, base64 }),
};

// ---------------- secrets: Windows Credential Manager ----------------
export const secrets = {
  get: (key: string) => call<string | null>("secret_get", { key }, () => localStorage.getItem("plume.secret." + key)),
  set: (key: string, value: string) => call<void>("secret_set", { key, value }, () => { localStorage.setItem("plume.secret." + key, value); }),
  remove: (key: string) => call<void>("secret_remove", { key }, () => { localStorage.removeItem("plume.secret." + key); }),
};

// ---------------- network (no CORS, no browser limits) ----------------
export interface HttpRequest { url: string; method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number }
export interface HttpResponse { status: number; headers: Record<string, string>; body: string }
export const http = {
  fetch: (req: HttpRequest) => call<HttpResponse>("http_fetch", { req }, async () => {
    const r = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body });
    return { status: r.status, headers: Object.fromEntries(r.headers.entries()), body: await r.text() };
  }),
  /** Binary request/response (pictures). Body and response bytes are base64. */
  fetchBytes: (req: { url: string; method?: string; headers?: Record<string, string>; bodyBase64?: string; timeoutMs?: number }) => call<{ status: number; headers: Record<string, string>; base64: string }>("http_fetch_bytes", { req }, async () => {
    const body = req.bodyBase64 ? Uint8Array.from(atob(req.bodyBase64), (c) => c.charCodeAt(0)) : undefined;
    const r = await fetch(req.url, { method: req.method, headers: req.headers, body });
    const buf = new Uint8Array(await r.arrayBuffer()); let bin = ""; for (const b of buf) bin += String.fromCharCode(b);
    return { status: r.status, headers: Object.fromEntries(r.headers.entries()), base64: btoa(bin) };
  }),
  /** Streams a response (server-sent events for AI answers): chunks arrive on the event `http://stream/<id>` as {chunk}|{done}|{error}. */
  stream: (id: string, req: HttpRequest) => call<void>("http_stream", { id, req }),
  cancel: (id: string) => call<void>("http_cancel", { id }, () => {}),
};

// ---------------- notifications, shortcuts, windows, autostart, shell ----------------
export const notify = {
  show: (o: { title: string; body?: string; /** shown as a button; click comes back on notify://action */ actions?: { id: string; title: string }[]; tag?: string }) => call<void>("notify_show", { o }, () => { if (typeof Notification !== "undefined") new Notification(o.title, { body: o.body }); }),
  onAction: (cb: (a: { tag?: string; action: string }) => void) => on("notify://action", cb),
};
export const hotkey = {
  /** accelerator like "Ctrl+Alt+Space". Fires event `hotkey://quick`. Pass null to unregister. */
  set: (accelerator: string | null) => call<void>("hotkey_set", { accelerator }, () => {}),
  onQuick: (cb: () => void) => on("hotkey://quick", cb),
};
export const windows = {
  showMain: (route?: string) => call<void>("window_show_main", { route }, () => {}),
  /** The tray quick panel (panel.html), positioned above the tray icon (or at the pointer). */
  togglePanel: () => call<void>("window_toggle_panel", undefined, () => {}),
  hidePanel: () => call<void>("window_hide_panel", undefined, () => {}),
  pinPanel: (on: boolean) => call<void>("window_pin_panel", { on }, () => {}),
  /** The Join bar: a small always-on-top pill above the taskbar clock (join.html). */
  showJoin: (o: { title: string; url: string; startsAt: number; color: string } | null) => call<void>("window_join", { o }, () => {}),
  /** Navigate the main window: emits `route://go` {route}. */
  onRoute: (cb: (route: string) => void) => on<string>("route://go", cb),
  setTray: (o: { tooltip: string; /** 1-31 for the date icon, or null */ day?: number | null; /** text next to the icon (nextEvent style), or null */ title?: string | null }) => call<void>("tray_set", { o }, () => {}),
  setBadge: (n: number) => call<void>("tray_badge", { n }, () => {}),
  quit: () => call<void>("app_quit", undefined, () => {}),
  /** The app is about to quit (tray Quit, the panel's Quit): `save` what this window holds; once it is done the app exits. */
  onQuit: (save: () => Promise<void>) => on("app://quit", () => { void save().catch(() => {}).finally(() => call<void>("app_saved", undefined, () => {})); }),
  /** A native pop-up menu at the pointer (the Join bar's right-click menu). Resolves once it is shown; items run their `action` when chosen. */
  popupMenu: async (items: ({ text: string; action?: () => void; disabled?: boolean } | "separator")[]) => {
    if (!inTauri) return;
    const { Menu } = await import("@tauri-apps/api/menu");
    const menu = await Menu.new({ items: items.map((i) => (i === "separator" ? { item: "Separator" as const } : { text: i.text, enabled: !i.disabled, action: i.action })) });
    await menu.popup();
  },
};
export const shell = {
  open: (target: string) => call<void>("shell_open", { target }, () => { window.open(target, "_blank"); }),
  reveal: (path: string) => call<void>("shell_reveal", { path }, () => {}),
  pickFile: (o?: { filters?: { name: string; extensions: string[] }[]; multiple?: boolean }) => call<string[] | null>("pick_file", { o }, () => null),
  pickFolder: () => call<string | null>("pick_folder", undefined, () => null),
  /** Shows a Save As dialog and writes. Returns the path or null if cancelled. `base64` for binary. */
  saveFile: (o: { name: string; content: string; base64?: boolean; filters?: { name: string; extensions: string[] }[] }) => call<string | null>("save_file", { o }, () => null),
  readFileBase64: (path: string) => call<string>("read_file_base64", { path }),
  readFileText: (path: string) => call<string>("read_file_text", { path }),
  copyText: (text: string) => navigator.clipboard.writeText(text),
  autostart: { get: () => call<boolean>("autostart_get", undefined, () => false), set: (on: boolean) => call<void>("autostart_set", { on }, () => {}) },
  /** Prints the current webview (File → Print… / PDF through "Microsoft Print to PDF"). */
  print: () => call<void>("print_page", undefined, () => window.print()),
  /** The current page as a PDF (base64) without a print dialog; its @media print styles apply. Rejects outside the app. */
  printToPdf: () => call<string>("print_to_pdf"),
  appVersion: () => call<string>("app_version", undefined, () => "0.1.0"),
  /** The Windows display language and region, e.g. {language:"en-CA", region:"CA"}. */
  locale: () => call<{ language: string; region: string; timeZone: string; userName?: string }>("system_locale", undefined, () => ({ language: navigator.language, region: navigator.language.split("-")[1] ?? "US", timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })),
  /** Opens a deep link (plume://...) arrives here as an event. */
  onDeepLink: (cb: (url: string) => void) => on<string>("deep-link://url", cb),
};

// ---------------- speech (Windows.Media.SpeechRecognition) ----------------
export const speech = {
  start: () => call<void>("speech_start", undefined, () => { throw new Error("Speech is only available in the Plume app."); }),
  stop: () => call<void>("speech_stop", undefined, () => {}),
  /** partial and final transcripts: {text, final} */
  onResult: (cb: (r: { text: string; final: boolean }) => void) => on("speech://result", cb),
  onError: (cb: (message: string) => void) => on<string>("speech://error", cb),
};

// ---------------- calendars from Windows and the web ----------------
export const calendars = {
  /** Events of the Windows calendar app (Outlook, Google, iCloud accounts added to Windows) between two instants. */
  windowsEvents: (from: string, to: string) => call<import("@/core/types").CalEvent[]>("calendar_windows_events", { from, to }, () => []),
  windowsCalendars: () => call<import("@/core/types").CalSource[]>("calendar_windows_calendars", undefined, () => []),
  /** Downloads and parses an ICS feed (private Google/Outlook address, subscribed calendar), expanding repeats between two instants. */
  icsEvents: (source: { id: string; url: string; color: string }, from: string, to: string) => call<import("@/core/types").CalEvent[]>("calendar_ics_events", { source, from, to }, () => []),
};

// ---------------- licence (studio nine) ----------------
export type LicenseState = { state: "unlicensed" | "trial" | "licensed" | "expired"; daysLeft?: number; message?: string; key?: string; free?: boolean; menuTitle: string };
export const license = {
  get: () => call<LicenseState>("license_state", undefined, () => ({ state: "licensed", menuTitle: "Licensed", free: true })),
  activate: (key: string, email?: string) => call<LicenseState>("license_activate", { key, email }),
  deactivate: () => call<LicenseState>("license_deactivate"),
  buy: () => call<void>("license_buy", undefined, () => {}),
  onChanged: (cb: (s: LicenseState) => void) => on<LicenseState>("license://changed", cb),
};

// ---------------- MCP ----------------
export const mcp = {
  /** The JSON to paste into Claude Desktop / Claude Code config: {command, args}. */
  config: () => call<{ command: string; args: string[] }>("mcp_config", undefined, () => ({ command: "plume.exe", args: ["--mcp"] })),
  /** Registers Plume with Claude Desktop's claude_desktop_config.json (adds the "plume" server). Returns the file path. */
  installClaudeDesktop: () => call<string>("mcp_install_claude_desktop"),
  /** Runs `claude mcp add plume -- <exe> --mcp`. */
  installClaudeCode: () => call<string>("mcp_install_claude_code"),
};

// ---------------- AI command line connections (claude, codex, gemini, ...) ----------------
export const cli = {
  /** Which of the given executables are on PATH and signed in. */
  detect: (names: string[]) => call<{ name: string; path: string | null; version?: string }[]>("cli_detect", { names }, () => names.map((name) => ({ name, path: null }))),
  /** Runs a command with stdin text and returns stdout (a signed-in assistant as a text filter). Timeout in ms. */
  run: (o: { command: string; args: string[]; stdin?: string; timeoutMs?: number }) => call<{ code: number; stdout: string; stderr: string }>("cli_run", { o }),
};

// ---------------- small app-data files beside workspace.json (events.json, calendars.json, ...) ----------------
export const appData = {
  read: (name: string) => call<string | null>("appdata_read", { name }, () => localStorage.getItem("plume.appdata." + name)),
  write: (name: string, json: string) => call<void>("appdata_write", { name, json }, () => { localStorage.setItem("plume.appdata." + name, json); }),
  onChanged: (cb: (name: string) => void) => on<{ name: string }>("appdata://changed", (p) => cb(p.name)),
};

// ---------------- what Settings asks of Windows (src-tauri/src/settings.rs) ----------------
export interface OneDriveFolder { path: string; /** "Personal" or the organisation's name */ label: string; email: string | null }
export const pc = {
  /** The OneDrive folders on this PC, read from the registry and the environment (Personal first). Empty when there is none. */
  oneDrive: () => call<OneDriveFolder[]>("onedrive_folders", undefined, () => []),
  /** "Windows 11 25H2 (build 26200), x64": short, non-identifying details for a bug report. */
  details: () => call<string | null>("pc_details", undefined, () => null),
  /** Whether Windows lets Plume show notifications: "enabled", "disabledForUser", "disabledForApplication", "disabledByGroupPolicy", "disabledByManifest" or "unknown". */
  notifyStatus: () => call<string>("notify_status", undefined, () => "unknown"),
  /** Quiet mode, kept where the app can read it before any page loads (a launch by hand then stays in the tray). */
  setQuietStart: (on: boolean) => call<void>("settings_quiet_start", { on }, () => {}),
};

// ---------------- updates (src-tauri/src/updates.rs) ----------------
export interface UpdateInfo { version: string; notes: string | null; date: string | null }
export const updates = {
  /** The newer signed version on GitHub, or null when this one is the latest. Rejects when it can't be checked. */
  check: () => call<UpdateInfo | null>("update_check", undefined, () => null),
  /** A Windows message box: "Plume X is ready" with Install and restart / Later. True to install. */
  ask: (version: string, notes: string | null) => call<boolean>("update_ask", { version, notes }, async () => false),
  /** Downloads and installs it; Plume restarts. Save work first. */
  install: () => call<void>("update_install", undefined, () => {}),
};
