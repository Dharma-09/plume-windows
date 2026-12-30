// Port of WorkspaceViews.swift `WorkspaceShell` and CalendarWindow.swift `MainView`: sidebar | the open section | the
// inbox beside it when it fits, with the toasts, the save error bar, the palette, and the sheets on top.
import { TriangleAlert } from "lucide-react";
import { encodeWorkspace } from "@/core";
import { useWorkspace } from "@/store/workspace";
import { useNav } from "@/store/nav";
import { shell } from "@/platform";
import { Button, Sheet } from "@/ui";
import { HomeView } from "@/features/home";
import { TodayPage, UpcomingPage, DayTabs, TasksPage, InboxPanel, CollectionPage, RecentPage, TaskDetail, DoneToast } from "@/features/tasks";
import { NotesPage, ShortcutsSheet, TrashPage, TrashToast } from "@/features/notes";
import { CalendarPage, EventsPage, NewEventSheet, EventInspector } from "@/features/calendar";
import { PlannerPage, AskSheet } from "@/features/ai";
import { LibraryPage } from "@/features/meetings";
import { DatabasePage } from "@/features/databases";
import { TemplatesPage } from "@/features/templates";
import { PeoplePage, JoinSheet } from "@/features/people";
import { SettingsPage } from "@/features/settings";
import { WorkSidebar, IconRail, useRenameCleanup } from "./Sidebar";
import { Palette } from "./Palette";
import { WorkSearch } from "./WorkSearch";
import "./shell.css";

function Content() {
  const section = useNav((s) => s.section);
  const searching = useNav((s) => s.searching);
  if (searching) return <WorkSearch />;
  switch (section.kind) {
    case "today": case "upcoming":
      return <><DayTabs />{section.kind === "today" ? <TodayPage /> : <UpcomingPage />}</>;
    case "calendar": return <CalendarPage />;
    case "events": return <EventsPage />;
    case "notes": return <NotesPage />;
    case "favorites": return <RecentPage />;
    case "tasks": return <TasksPage />;
    case "recent": return <RecentPage />;
    case "folder": return <CollectionPage key={section.id} folder={section.id} />;
    case "tag": return <CollectionPage key={section.id} tag={section.id} />;
    case "database": return <DatabasePage key={section.id} id={section.id} />;
    case "planner": return <PlannerPage />;
    case "trash": return <TrashPage />;
    case "templates": return <TemplatesPage />;
    case "people": return <PeoplePage />;
    case "library": return <LibraryPage />;
    case "home": return <HomeView />;
  }
}

function SaveErrorBar() {
  const error = useWorkspace((s) => s.saveError);
  if (!error) return null;
  const retry = async () => {
    const st = useWorkspace.getState();
    if (error.startsWith("Couldn’t open") || error.startsWith("Couldn’t read")) { await st.reload(); return; }
    useWorkspace.setState({ saveError: null });
    await st.saveNow();
  };
  const saveCopy = async () => {
    const path = await shell.saveFile({ name: "Plume workspace copy.json", content: encodeWorkspace(useWorkspace.getState().ws), filters: [{ name: "JSON", extensions: ["json"] }] }).catch(() => null);
    if (path) { useWorkspace.setState({ saveError: null }); await useWorkspace.getState().reload(); }
  };
  return (
    <div className="save-banner" role="alert">
      <span className="msg"><TriangleAlert size={15} style={{ flex: "none" }} /><span>{error}</span></span>
      <Button onClick={saveCopy}>Save a Copy and Reload…</Button>
      <Button onClick={() => { void retry(); }}>Retry</Button>
    </div>
  );
}

function NoticeAlert() {
  const notice = useWorkspace((s) => s.notice);
  if (!notice) return null;
  const close = () => useWorkspace.getState().setNotice(null);
  return <Sheet title="Plume" width={380} onClose={close} footer={<Button variant="primary" onClick={close} autoFocus>OK</Button>}><p style={{ margin: "6px 0 4px" }}>{notice}</p></Sheet>;
}

function SettingsOverlay() {
  const open = useNav((s) => s.settings);
  // Esc is handled by SettingsPage itself (it clears the search box first, then closes).
  if (!open) return null;
  const close = () => useNav.getState().patch({ settings: false });
  // Settings float over the workspace, as Notion's do: the page stays behind, dimmed.
  return (
    <div className="settings-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="settings-box" role="dialog" aria-label="Settings"><SettingsPage onClose={close} /></div>
    </div>
  );
}

function Sheets() {
  const openTask = useNav((s) => s.openTask);
  const shortcuts = useNav((s) => s.shortcuts);
  const showAsk = useNav((s) => s.showAsk);
  const palette = useNav((s) => s.palette);
  const patch = useNav.getState().patch;
  return (
    <>
      {palette && <Palette />}
      {shortcuts && <ShortcutsSheet onClose={() => patch({ shortcuts: false })} />}
      {openTask && <TaskDetail key={openTask} id={openTask} onClose={() => patch({ openTask: null })} />}
      {showAsk && <AskSheet onClose={() => patch({ showAsk: false })} />}
      {/* both read nav.showAdd / nav.inspected themselves */}
      <NewEventSheet />
      <EventInspector />
      {/* the invite sheet for a pending plume://join link (shows itself only when PeoplePage isn't already showing it) */}
      <JoinSheet />
    </>
  );
}

export function WorkspaceShell() {
  const hideSidebar = useNav((s) => s.hideSidebar);
  const inboxFits = useNav((s) => {
    if (s.searching || s.settings) return false;
    switch (s.section.kind) {
      case "tasks": return s.showInbox && s.tasksLayout === "list";
      case "today": case "upcoming": case "recent": case "folder": case "tag": return s.showInbox;
      default: return false;
    }
  });
  useRenameCleanup();
  return (
    <div className="shell">
      {hideSidebar ? <IconRail /> : <WorkSidebar />}
      <main className="shell-content">
        <div className="shell-page"><Content /></div>
        <SaveErrorBar />
        <div className="shell-bottom"><DoneToast /><TrashToast /></div>
      </main>
      {inboxFits && <aside className="shell-inbox" aria-label="Inbox"><InboxPanel /></aside>}
      <Sheets />
      <SettingsOverlay />
      <NoticeAlert />
    </div>
  );
}
