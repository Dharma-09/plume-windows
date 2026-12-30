// Entry of the tray quick panel window (panel.html): its own root with its own workspace, events and theme.
import { createRoot } from "react-dom/client";
import { useEffect } from "react";
import "./ui/ui.css";
import { useApplyTheme } from "./ui/theme";
import { flushWorkspace, useWorkspace } from "./store/workspace";
import { useEvents } from "./store/events";
import { Panel } from "./features/panel/Panel";
import { windows } from "./platform";

function Root() {
  useApplyTheme();
  useEffect(() => {
    void useWorkspace.getState().init();
    void useEvents.getState().refreshSources().catch(() => {});
    // Quit Plume: what the panel has not saved yet goes to disk first
    void windows.onQuit(flushWorkspace);
  }, []);
  return <Panel />;
}

createRoot(document.getElementById("root")!).render(<Root />);
