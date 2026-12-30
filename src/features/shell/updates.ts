// Updates: Plume looks for a newer version on GitHub when it starts and then every few hours, and asks before installing.
import { updates, type UpdateInfo } from "@/platform";
import { toast } from "@/ui";
import { flushWorkspace } from "@/store/workspace";

let offered: string | null = null;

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
  if (quiet && offered === found.version) return found;
  offered = found.version;
  toast(`Plume ${found.version} is ready.`, { action: { label: "Install and restart", run: () => void installUpdate() }, ms: 30_000 });
  return found;
}

let started = false;
export function startUpdateChecks(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  setTimeout(() => void checkForUpdates(true), 15_000);
  setInterval(() => void checkForUpdates(true), 6 * 3_600_000);
}
