// Entry of the main window (index.html): reads the workspace, starts the app-wide services once, listens for routes from
// the tray / Rust side and plume:// deep links, then shows the shell.
import { createRoot } from "react-dom/client";
import "./ui/ui.css";
import { useWorkspace } from "@/store/workspace";
import { shell, windows } from "@/platform";
import { startAppServices } from "@/features/panel";
import { startCalendarServices } from "@/features/calendar";
import { startMeetingServices } from "@/features/meetings";
import { startReminders } from "@/features/tasks";
import { autoConnect } from "@/features/ai/ai";
import { startUpdateChecks } from "@/features/shell/updates";
import { App } from "./App";
import { applyRoute } from "@/features/shell/apply";
import { parseDeepLink, parseRoute } from "@/features/shell/routes";

function safely(name: string, fn: () => unknown) {
  try { const r = fn(); if (r instanceof Promise) r.catch((e) => console.error(name, e)); } catch (e) { console.error(name, e); }
}

async function start() {
  await useWorkspace.getState().init();
  safely("startAppServices", startAppServices);
  safely("startCalendarServices", startCalendarServices);
  safely("startMeetingServices", startMeetingServices);
  safely("startReminders", startReminders);
  safely("autoConnectAI", autoConnect);
  safely("startUpdateChecks", startUpdateChecks);
  void windows.onRoute((route) => applyRoute(parseRoute(route)));
  // plume://join/<code> and the rest: Rust shows the window; the link itself arrives here
  void shell.onDeepLink((url) => applyRoute(parseDeepLink(url)));
  createRoot(document.getElementById("root")!).render(<App />);
}
void start();
