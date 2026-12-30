// Public exports of the shell area (see SPEC.md): App, ActionPanel, PageHeader, plus a few helpers other areas may use.
import { lazy } from "react";
// Loaded lazily so areas importing PageHeader/ActionPanel from here don't pull the whole shell into an import cycle.
// (src/main.tsx imports src/App.tsx directly.)
export const App = lazy(() => import("@/App").then((m) => ({ default: m.App })));
export { ActionPanel, ActionPanelPopover, flattenActions, type ActionItem, type ActionSection, type ActionPanelProps } from "./ActionPanel";
export { PageHeader } from "./PageHeader";
export { fuzzyScore, fuzzySnippet } from "./fuzzy";
