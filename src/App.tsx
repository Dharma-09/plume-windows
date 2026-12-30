// The main window's root: the workspace shell, the lock screen (it shows itself only when the licence has run out),
// the toasts, the window's keyboard shortcuts and the theme.
import { useEffect } from "react";
import { useApplyTheme } from "@/ui/theme";
import { Toasts } from "@/ui";
import { LockScreen } from "@/features/settings";
import { WorkspaceShell } from "@/features/shell/Shell";
import { onShortcutKey } from "@/features/shell/apply";

/** `?license-preview` (or `--license-preview` on the command line, which the Rust side turns into the same query) shows the lock screen as if the trial had ended. */
const previewLock = (() => { try { return new URLSearchParams(location.search).has("license-preview"); } catch { return false; } })();

export function App() {
  useApplyTheme();
  useEffect(() => {
    window.addEventListener("keydown", onShortcutKey);
    return () => window.removeEventListener("keydown", onShortcutKey);
  }, []);
  return (
    <>
      <WorkspaceShell />
      <LockScreen preview={previewLock} />
      <Toasts />
    </>
  );
}
