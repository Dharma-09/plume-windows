// Port of Sources/Plume/SidebarFooter.swift: the sidebar's bottom bar, as in Notion: you and your workspaces on the left;
// help, more places and the inbox on the right.
import { useEffect, useState } from "react";
import { BookOpen, ChevronDown, CircleHelp, CircleUser, ClipboardList, Inbox, Keyboard, Library, LayoutGrid, ListChecks, Mail, MessageSquare, Plus, Settings, SlidersHorizontal, Trash2, Users, UserPlus } from "lucide-react";
import { useNav } from "@/store/nav";
import { usePrefs, type Theme } from "@/store/prefs";
import { useWorkspace } from "@/store/workspace";
import { shell } from "@/platform";
import { cx, Menu, anchorOf, type Anchor, type MenuEntry } from "@/ui";
import { useAccount, account as accountActions, PersonAvatar, shown, line } from "@/features/people";
import { libraryRequest } from "@/features/meetings";
import { THEME_META } from "./places";
import { useFirstName } from "./userName";

const icon = (I: typeof Mail) => <I size={15} style={{ color: "var(--text-2)" }} />;

export function SidebarFooter({ onCustomize }: { onCustomize: () => void }) {
  const account = useAccount();
  const showInbox = useNav((s) => s.showInbox);
  const theme = usePrefs((s) => s.theme);
  const trash = useWorkspace((s) => s.ws.trash.filter((t) => !t.with).length);
  const [menu, setMenu] = useState<{ anchor: Anchor; entries: MenuEntry[] } | null>(null);
  const [version, setVersion] = useState("–");
  useEffect(() => { shell.appVersion().then(setVersion).catch(() => {}); }, []);
  const nav = useNav.getState;
  const me = account.signedIn ? account.me?.profile ?? null : null;
  // not signed in: the Windows account's first name (the Mac shows NSFullUserName's), with a steady Plume avatar
  const osFirst = useFirstName();
  const name = (me && shown(me)) || osFirst || "Plume";
  const meLine = me ? line(me) : "";
  const open = (e: React.MouseEvent, entries: MenuEntry[]) => setMenu({ anchor: anchorOf(e.currentTarget), entries });

  const appearance: MenuEntry[] = [{ header: "Appearance" }, ...(["system", "light", "dark"] as Theme[]).map((t) => {
    const I = THEME_META[t].icon;
    return { label: THEME_META[t].title, icon: icon(I), checked: theme === t, onSelect: () => usePrefs.getState().set({ theme: t }) };
  })];

  const accountEntries = (): MenuEntry[] => me ? [
    { header: `${name}${meLine ? ` · ${meLine}` : ""}` },
    { label: "Profile", icon: icon(CircleUser), onSelect: () => nav().openSettings("profile") },
    { label: "Settings", icon: icon(Settings), onSelect: () => nav().openSettings() },
    { label: "Invite members", icon: icon(Mail), onSelect: () => nav().go({ kind: "people" }) },
    ...(me.email ? [{ header: me.email }] : []),
    ...(account.me?.spaces ?? []).map((s) => ({ label: `${s.icon ?? ""}  ${s.name}`.trim(), onSelect: () => accountActions.openSpace(s.id) })),
    { label: "New workspace", icon: icon(Plus), onSelect: () => nav().go({ kind: "people" }) },
    { separator: true }, ...appearance,
    { separator: true }, { label: "Log out", onSelect: () => { void accountActions.signOut(); } },
  ] : [
    { label: "Sign in…", icon: icon(UserPlus), onSelect: () => nav().openSettings("profile") },
    { label: "Settings", icon: icon(Settings), onSelect: () => nav().openSettings() },
    { separator: true }, ...appearance,
  ];

  const helpEntries = (): MenuEntry[] => [
    { label: "Plume on the web", icon: icon(BookOpen), onSelect: () => { void shell.open("https://getstudionine.com/plume"); } },
    { label: "Report a bug or ask for a feature", icon: icon(MessageSquare), onSelect: () => nav().openSettings("feedback") },
    { label: "Keyboard shortcuts", icon: icon(Keyboard), hint: "Ctrl+/", onSelect: () => nav().patch({ shortcuts: true }) },
    { separator: true },
    { label: `Plume ${version}`, onSelect: () => nav().openSettings("about") },
  ];

  const placesEntries = (): MenuEntry[] => [
    { label: "Library", icon: icon(Library), onSelect: () => nav().go({ kind: "library" }) },
    { label: "Meeting notes", icon: icon(ClipboardList), onSelect: () => { libraryRequest.meetings = true; nav().go({ kind: "library" }); } },
    { label: "My Tasks", icon: icon(ListChecks), onSelect: () => nav().go({ kind: "tasks" }) },
    { label: "Templates", icon: icon(LayoutGrid), onSelect: () => nav().go({ kind: "templates" }) },
    { label: "People", icon: icon(Users), onSelect: () => nav().go({ kind: "people" }) },
    { separator: true },
    { label: "Customize sidebar", icon: icon(SlidersHorizontal), onSelect: onCustomize },
    { label: trash > 0 ? `Trash (${trash})` : "Trash", icon: icon(Trash2), onSelect: () => nav().go({ kind: "trash" }) },
  ];

  return (
    <div className="sb-foot">
      <button type="button" className="sb-me" title="Your account, settings and workspaces" onClick={(e) => open(e, accountEntries())}>
        <PersonAvatar person={me} seed="plume" size={22} />
        <span className="nm">{name}</span>
        <ChevronDown size={11} strokeWidth={2.6} style={{ color: "var(--text-2)", flex: "none" }} />
      </button>
      <span className="spacer" />
      <button type="button" className="sb-fbtn" title="Help" aria-label="Help" onClick={(e) => open(e, helpEntries())}><CircleHelp size={16} /></button>
      <button type="button" className="sb-fbtn" title="More" aria-label="More" onClick={(e) => open(e, placesEntries())}><LayoutGrid size={16} /></button>
      <button type="button" className={cx("sb-fbtn", showInbox && "on")} title={showInbox ? "Hide the inbox" : "Show the inbox"} aria-label={showInbox ? "Hide the inbox" : "Show the inbox"}
        onClick={() => nav().patch({ showInbox: !showInbox })}><Inbox size={16} /></button>
      {menu && <Menu anchor={menu.anchor} entries={menu.entries} onClose={() => setMenu(null)} />}
    </div>
  );
}
