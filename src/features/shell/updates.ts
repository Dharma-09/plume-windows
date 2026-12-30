// Updates: Plume looks for a newer version on GitHub when it starts and then every few hours, and asks before installing.
import { updates, type UpdateInfo } from "@/platform";
import { toast } from "@/ui";
import { flushWorkspace } from "@/store/workspace";

const isApp = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const ASKED_KEY = "plume.update.askedOn";
const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
/** Whether the person was already asked today (kept across launches, so an update is offered once a day at most). */
function askedToday(): boolean { try { return localStorage.getItem(ASKED_KEY) === today(); } catch { return false; } }
function markAsked(): void { try { localStorage.setItem(ASKED_KEY, today()); } catch { /* ask again next time */ } }

/** Saves, then installs the update; Plume restarts by itself. */
export async function installUpdate(): Promise<void> {
  toast("Installing the update. Plume will restart.", { ms: 8000 });
  try { await flushWorkspace(); await updates.install(); }
  catch (e) { toast(`The update could not be installed. ${e instanceof Error ? e.message : String(e)}`, { ms: 8000 }); }
}

/** Looks for an update. `quiet`: say nothing when there is none or it can't be checked. Returns what was found. */
export async function checkForUpdates(quiet = true): Promise<UpdateInfo | null> {
  let found: UpdateInfo | null = null;
  try { found = await updates.check(); }
  catch (e) { if (!quiet) toast("Couldn't check for updates. Try again when you're online."); return null; }
  if (!found) { if (!quiet) toast("Plume is up to date."); return null; }
  // automatic checks ask once a day until the update is installed; the button in Settings always asks
  if (quiet && askedToday()) return found;
  markAsked();
  const version = found.version;
  // a message box, so it is seen even when Plume sits in the tray; the toast is the fallback (browser build, or the box failed)
  let yes: boolean | null = null;
  try { yes = await updates.ask(version, found.notes); } catch { yes = null; }
  if (yes) void installUpdate();
  else if (yes === null || !isApp()) toast(`Plume ${version} is ready.`, { action: { label: "Install and restart", run: () => void installUpdate() }, ms: 30_000 });
  return found;
}

let started = false;
export function startUpdateChecks(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  setTimeout(() => void checkForUpdates(true), 15_000);
  setInterval(() => void checkForUpdates(true), 6 * 3_600_000);
}
