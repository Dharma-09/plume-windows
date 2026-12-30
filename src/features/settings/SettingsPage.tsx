// Settings.swift's SettingsView: Settings as a page in place of the workspace, as Notion's settings: a sidebar with
// search and small grey section names, the pane on the right, a close button in the corner, Ctrl+[ / Ctrl+] (and
// Alt+Left / Alt+Right) for back and forward.
import { useEffect, useRef } from "react";
import { create } from "zustand";
import {
  type LucideIcon, BadgeCheck, Bug, Calendar, ChevronLeft, ChevronRight, CircleUser, CircleUserRound, FileText, Grid2x2, Info, LayoutGrid, Search, Settings, Sparkles, Video, X,
} from "lucide-react";
import { useNav, type SettingsPaneId } from "@/store/nav";
import { IconButton, cx } from "@/ui";
import { ProfilePane } from "@/features/people";
import { CalendarsPane, AccountsPane } from "@/features/calendar";
import { MeetingsPane } from "@/features/meetings";
import { AskPane, ConnectionsPane } from "@/features/ai";
import { goBack, goForward, goTo, startHistory, visiblePanes, visibleSections, type History } from "./panes";
import { GeneralPane, NotesPane } from "./general";
import { WorkspacePane } from "./workspace";
import { LicensePane } from "./license";
import { FeedbackPane } from "./feedback";
import { AboutPane } from "./about";
import "./settings.css";

const ICONS: Record<SettingsPaneId, LucideIcon> = {
  profile: CircleUser, general: Settings, notes: FileText, calendars: Calendar, accounts: CircleUserRound, meetings: Video,
  workspace: LayoutGrid, connections: Grid2x2, ask: Sparkles, license: BadgeCheck, feedback: Bug, about: Info,
};

/** Which pane shows, the search, and back and forward (SettingsNav). The pane itself is `useNav().settingsPane`. */
interface SettingsNavStore { search: string; history: History; setSearch: (s: string) => void; setHistory: (h: History) => void }
export const useSettingsNav = create<SettingsNavStore>((set) => ({
  search: "", history: startHistory(useNav.getState().settingsPane),
  setSearch: (search) => set({ search }), setHistory: (history) => set({ history }),
}));

/** Shows a pane, remembering where we were for Back. */
export function goToPane(pane: SettingsPaneId) { useNav.getState().patch({ settingsPane: pane }); }
function step(move: (h: History) => History) {
  const { history, setHistory } = useSettingsNav.getState();
  const next = move(history);
  if (next === history) return;
  setHistory(next);
  useNav.getState().patch({ settingsPane: next.pane });
}

function PaneContent({ pane }: { pane: SettingsPaneId }) {
  switch (pane) {
    case "profile": return <ProfilePane />;
    case "general": return <GeneralPane />;
    case "notes": return <NotesPane />;
    case "calendars": return <CalendarsPane />;
    case "accounts": return <AccountsPane />;
    case "meetings": return <MeetingsPane />;
    case "workspace": return <WorkspacePane />;
    case "connections": return <ConnectionsPane />;
    case "ask": return <AskPane />;
    case "license": return <LicensePane />;
    case "feedback": return <FeedbackPane />;
    case "about": return <AboutPane />;
  }
}

export function SettingsPage({ onClose }: { onClose?: () => void } = {}) {
  const pane = useNav((s) => s.settingsPane);
  const { search, setSearch, history } = useSettingsNav();
  const scroller = useRef<HTMLDivElement>(null);
  const close = onClose ?? (() => useNav.getState().patch({ settings: false }));

  // A search left in the box would greet the next visit with a filtered list.
  useEffect(() => () => useSettingsNav.getState().setSearch(""), []);

  // Every change of pane (from the sidebar, a link in a pane, or useNav.openSettings elsewhere) goes into the history.
  useEffect(() => {
    const h = useSettingsNav.getState().history;
    if (h.pane !== pane) useSettingsNav.getState().setHistory(goTo(h, pane));
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [pane]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === "Escape" && !document.querySelector(".scrim, .popover")) {
        const t = e.target as HTMLElement | null;
        if (t?.classList.contains("set-search") && useSettingsNav.getState().search) { e.preventDefault(); setSearch(""); return; }
        e.preventDefault(); close(); return;
      }
      const back = (e.ctrlKey && e.key === "[") || (e.altKey && e.key === "ArrowLeft");
      const fwd = (e.ctrlKey && e.key === "]") || (e.altKey && e.key === "ArrowRight");
      if (back) { e.preventDefault(); step(goBack); }
      if (fwd) { e.preventDefault(); step(goForward); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const sections = visibleSections(search);
  return (
    <div className="set-page">
      <aside className="set-side">
        <div className="set-searchbox">
          <Search size={13} className="faint" />
          <input className="set-search" placeholder="Search settings" value={search} autoFocus
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { const first = visiblePanes(search)[0]; if (first) goToPane(first.id); } }} />
        </div>
        <nav className="set-list">
          {sections.map((s) => (
            <div key={s.name}>
              <div className="set-section">{s.name}</div>
              {s.panes.map((p) => {
                const Icon = ICONS[p.id];
                return (
                  <button key={p.id} type="button" className={cx("set-row", pane === p.id && "on")} aria-current={pane === p.id ? "page" : undefined} onClick={() => goToPane(p.id)}>
                    <span className="set-icon"><Icon size={15} /></span><span>{p.title}</span>
                  </button>
                );
              })}
            </div>
          ))}
          {sections.length === 0 && <div className="set-none">No results</div>}
        </nav>
      </aside>
      <div className="set-main" ref={scroller}>
        <div className="set-top">
          <IconButton title="Back (Ctrl+[)" disabled={history.back.length === 0} onClick={() => step(goBack)}><ChevronLeft size={16} /></IconButton>
          <IconButton title="Forward (Ctrl+])" disabled={history.forward.length === 0} onClick={() => step(goForward)}><ChevronRight size={16} /></IconButton>
          <span style={{ flex: 1 }} />
          <button type="button" className="set-close" title="Close settings (Esc)" aria-label="Close settings" onClick={close}><X size={13} /></button>
        </div>
        <div className="set-content" key={pane}>
          <PaneContent pane={pane} />
        </div>
      </div>
    </div>
  );
}
