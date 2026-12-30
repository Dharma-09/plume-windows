// Library (MeetingNotes.swift LibraryView): every page in one place, in tabs, as in Notion's Library.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Building2, CalendarDays, Clock, ClipboardList, FileText, Folder, LayoutGrid, Lock, MapPin, Star, Table2, UserCircle2 } from "lucide-react";
import type { Note } from "@/core/types";
import { notePlainText } from "@/core/workspace";
import { useWorkspace } from "@/store/workspace";
import { useNav } from "@/store/nav";
import { Button, cx, toast } from "@/ui";
import { TemplatesPage } from "../templates";
import { PersonAvatar, SignInForm, teamspaces, useAccount, useTeamspaces } from "../people";
import { shown } from "../people/model";
import { allMeetingNotes, meetingStart } from "./logic";
import { libraryRequest, meetingFolder } from "./notes";
import "./meetings.css";

type Tab = "Recents" | "Favorites" | "Teamspaces" | "Private" | "Meeting notes" | "Databases" | "Templates";
const TABS: { tab: Tab; icon: ReactNode }[] = [
  { tab: "Recents", icon: <Clock size={14} /> }, { tab: "Favorites", icon: <Star size={14} /> }, { tab: "Teamspaces", icon: <Building2 size={14} /> },
  { tab: "Private", icon: <Lock size={14} /> }, { tab: "Meeting notes", icon: <ClipboardList size={14} /> }, { tab: "Databases", icon: <Table2 size={14} /> },
  { tab: "Templates", icon: <LayoutGrid size={14} /> },
];

interface LibRow { id: string; icon: string; title: string; source: string; sourceIcon: ReactNode; edited: Date | null; open: () => void }
interface Me { name: string; email: string; id?: string; color?: string; photo?: string | null }

const rtf = () => new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
/** "yesterday", "3 hours ago", "last week". */
export function relativeTime(d: Date, now: Date = new Date()): string {
  const s = (d.getTime() - now.getTime()) / 1000;
  const a = Math.abs(s);
  if (a < 60) return rtf().format(Math.round(s), "second");
  if (a < 3600) return rtf().format(Math.round(s / 60), "minute");
  if (a < 86400) return rtf().format(Math.round(s / 3600), "hour");
  if (a < 7 * 86400) return rtf().format(Math.round(s / 86400), "day");
  if (a < 30 * 86400) return rtf().format(Math.round(s / (7 * 86400)), "week");
  if (a < 365 * 86400) return rtf().format(Math.round(s / (30 * 86400)), "month");
  return rtf().format(Math.round(s / (365 * 86400)), "year");
}

export function LibraryPage() {
  const ws = useWorkspace((s) => s.ws);
  const nav = useNav();
  const account = useAccount();
  const me = account.me?.profile ?? null;
  const shared = useTeamspaces((s) => s.shared);
  const teamPages = useTeamspaces((s) => s.pages);
  const spaceName = (id: string | undefined) => (id ? account.me?.spaces.find((x) => x.id === id)?.name : undefined);
  const [tab, setTab] = useState<Tab>(() => (libraryRequest.meetings ? "Meeting notes" : "Recents"));
  const [search, setSearch] = useState("");
  useEffect(() => { libraryRequest.meetings = false; }, []);

  const matches = (text: string) => !search || text.toLocaleLowerCase().includes(search.toLocaleLowerCase());
  const meetings = useMemo(() => allMeetingNotes(ws), [ws]);
  const meetingIds = useMemo(() => new Set(meetings.map((n) => n.id)), [meetings]);

  const noteRow = (note: Note): LibRow => {
    let source = "Private", sourceIcon: ReactNode = <Lock size={13} />;
    const space = spaceName(shared[note.id]);
    if (space) {
      source = space; sourceIcon = <Building2 size={13} />;
    } else if (tab === "Meeting notes" && meetingIds.has(note.id)) {
      source = meetingStart(note).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }); sourceIcon = <CalendarDays size={13} />;
    } else if (note.parent) {
      const p = ws.notes.find((n) => n.id === note.parent);
      if (p) { source = p.title || "Untitled"; sourceIcon = <FileText size={13} />; }
    } else if (note.folder) {
      const f = ws.folders.find((x) => x.id === note.folder);
      if (f) { source = f.name; sourceIcon = <Folder size={13} />; }
    }
    return { id: note.id, icon: note.icon || "📝", title: note.title || "Untitled", source, sourceIcon, edited: new Date(note.updated), open: () => nav.openNoteById(note.id) };
  };

  const byUpdated = (a: Note, b: Note) => b.updated.localeCompare(a.updated);
  const notesFor = (): Note[] => {
    let list: Note[];
    switch (tab) {
      case "Recents": {
        const order = ws.recent;
        const rank = (id: string) => { const i = order.indexOf(id); return i < 0 ? Infinity : i; };
        list = [...ws.notes].sort((a, b) => rank(a.id) - rank(b.id) || byUpdated(a, b));
        break;
      }
      case "Favorites": list = ws.notes.filter((n) => n.favorite).sort(byUpdated); break;
      // pages that are not shared in a workspace (Mac: teams.space(of:) == nil)
      case "Private": list = ws.notes.filter((n) => !shared[n.id]).sort(byUpdated); break;
      case "Meeting notes": list = meetings; break;
      default: list = [];
    }
    return list.filter((n) => matches(n.title) || matches(notePlainText(n)));
  };

  const empty = (): string => {
    if (search) return `Nothing matches “${search}”.`;
    switch (tab) {
      case "Favorites": return "No favorites yet. Right-click a page and choose Add to Favorites.";
      case "Meeting notes": return "No meeting notes yet. When a meeting starts, Plume opens a notes page for it, and it shows here.";
      case "Private": return "No private pages.";
      default: return search ? `Nothing matches “${search}”.` : "No pages yet.";
    }
  };

  const newPage = () => {
    try { if (tab === "Meeting notes") nav.newNote({ folder: meetingFolder() }); else nav.newNote(); }
    catch { toast("Pages can’t be made yet."); }
  };

  let content: ReactNode;
  if (tab === "Templates") content = <div className="lib-embed"><TemplatesPage /></div>;
  else if (tab === "Databases") {
    const rows = ws.databases.filter((d) => matches(d.name)).map<LibRow>((d) => ({
      id: d.id, icon: "▦", title: d.name || "Untitled", source: `${d.records.length} records`, sourceIcon: <Table2 size={13} />, edited: null,
      open: () => nav.go({ kind: "database", id: d.id }),
    }));
    content = <LibTable rows={rows} me={me} empty="No databases yet. Make one from the + next to Databases in the sidebar." />;
  } else if (tab === "Teamspaces") {
    if (!account.signedIn) {
      content = (
        <div className="lib-empty">
          <span className="muted">Sign in to share pages with your team.</span>
          <div style={{ width: 460, maxWidth: "100%" }}><SignInForm /></div>
        </div>
      );
    } else {
      const spaces = account.me?.spaces ?? [];
      const rows = spaces.flatMap((space) => (teamPages[space.id] ?? []).filter((p) => matches(p.title)).map<LibRow>((p) => ({
        id: p.id, icon: p.icon || "📝", title: p.title || "Untitled", source: space.name, sourceIcon: <Building2 size={13} />,
        edited: new Date(p.updatedAt), open: () => void teamspaces.open(p, space.id),
      })));
      content = <LibTable rows={rows} me={me} empty={spaces.length === 0 ? "You're not in a workspace yet. Make one under People." : "No shared pages yet. Drag a page onto a workspace in the sidebar to share it."} />;
    }
  } else content = <LibTable rows={notesFor().map(noteRow)} me={me} empty={empty()} />;

  return (
    <div className="lib">
      <div className="lib-head">
        <h1>Library</h1>
        <span className="grow" />
        <input className="input" style={{ width: 200 }} placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Button variant="primary" onClick={newPage}>New page</Button>
      </div>
      <div className="lib-tabs">
        {TABS.map(({ tab: t, icon }) => (
          <button key={t} className={cx("lib-tab", tab === t && "on")} onClick={() => setTab(t)}>{icon}{t}</button>
        ))}
      </div>
      <div className="lib-rule" />
      {content}
    </div>
  );
}

function LibTable({ rows, empty, me }: { rows: LibRow[]; empty: string; me: Me | null }) {
  return (
    <div className="lib-table">
      <div className="lib-cols muted">
        <span className="c-name"><FileText size={13} /> Page name</span>
        <span className="c-by"><UserCircle2 size={13} /> Created by</span>
        <span className="c-src"><MapPin size={13} /> Source</span>
        <span className="c-ed"><Clock size={13} /> Last edited</span>
      </div>
      <div className="lib-rule inset" />
      {rows.length === 0 ? <div className="lib-empty muted">{empty}</div> : (
        <div className="lib-rows">
          {rows.map((r) => (
            <div key={r.id} className="lib-row" onClick={r.open}>
              <span className="c-name"><span className="lib-icon">{r.icon}</span><b>{r.title}</b></span>
              <span className="c-by muted">{me ? <><PersonAvatar person={me} size={20} /><span className="ell">{shown(me)}</span></> : "You"}</span>
              <span className="c-src muted">{r.sourceIcon}<span className="ell">{r.source}</span></span>
              <span className="c-ed muted">{r.edited ? relativeTime(r.edited) : ""}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
