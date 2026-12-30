# Plume for Windows: build spec

Windows port of the Mac app at https://github.com/Dharma-09/plume (a local clone is in the session scratchpad: `C:\Users\Dharmik\AppData\Local\Temp\claude\s\009131086719\scratchpad\plume-src`, read-only reference. Never modify it).
Stack: **Tauri 2** (Rust backend) + **React 18 + TypeScript + Vite**, `zustand` for state, `lucide-react` for icons (stand-in for SF Symbols). Sister project for reference patterns (tray, hotkey, licence, calendar, voice, weather, holidays, ai): `D:\Code\twodots\src-tauri\src\*.rs`. Read only; never edit it.

## Rules for everyone
- Port behaviour faithfully: same features, same wording of UI strings, same defaults, same shortcuts (Mac `⌘` becomes `Ctrl`, `⌥` becomes `Alt`, `⌃` becomes `Ctrl`/`Win` as sensible). "Mac"/"macOS"/"iCloud"/"Keychain"/"Finder" in UI text becomes "PC"/"Windows"/"OneDrive"/"Credential Manager"/"File Explorer". Features that have no Windows equivalent (Apple Mail, EventKit, Contacts, AirDrop, Core Location, on-device Apple model, Hush menu bar) get the nearest honest Windows equivalent described in the table at the bottom; never stub a feature as a dead button.
- Data model is `src/core/types.ts`: identical to the Mac JSON. Do not change existing field names. You may ADD optional fields only by telling the lead.
- Pure logic lives in `src/core/` (no React, no Tauri imports) and has vitest tests (`npm test`). UI lives in `src/features/<area>/`. Windows/OS access goes only through `src/platform/` (typed wrappers over `invoke`).
- Own only your folders. If you need something from another area, import its public file; if it doesn't exist yet, write against the contract in this spec and note it in your final report.
- No new npm dependency without strong reason (react, zustand, lucide-react, tauri api/plugins are there). No CDN assets, no network at build.
- Style: tokens in `src/ui/tokens.css` (CSS variables, light + dark via `data-theme`), shared components in `src/ui/`. Use them; follow Notion-like look of the Mac app (read the Swift views for sizes, spacing, wording).
- Before finishing: `npm run typecheck` and `npm test` must pass for your files. Report: files created, what is ported, what is deliberately different, any gaps.
- Local-first. Never git commit or push. Never touch D:\Code\twodots.

## Layout
```
src/core/        pure TS port of Sources/PlumeCore (+ tests)
src/platform/    tauri bridge: index.ts (invoke wrappers), events
src/store/       workspace.ts (zustand store over the workspace file), prefs.ts (settings), events.ts (calendar events)
src/ui/          design tokens + shared components (Button, Sheet, Popover, Menu, Toast, Icon, Avatar, Chip, ...)
src/features/<area>/   one folder per area (see table)
src/App.tsx, src/routes.ts   shell: sidebar + page routing (lead owns)
src-tauri/       Rust: commands in src-tauri/src/<module>.rs
index.html -> main window; panel.html -> tray quick panel; join.html -> join bar
```

## Shared stores and contracts (already written by the lead; read them)
- `src/core/types.ts` data model; `src/core/API.md` index of the ported PlumeCore functions (mutating ones mutate in place, designed to run on an immer draft).
- `src/store/workspace.ts` `useWorkspace`: `ws`, `update(draft => ...)`, `complete(id)`, `undoDone()`, `trashed`/`setTrashed`, `saveError`... Read with `useWorkspace(s => s.ws)`; write ONLY through `update`.
- `src/store/prefs.ts` `usePrefs` (every setting of Prefs.swift) + `extra` namespaced keys `"<area>.<key>"` for anything else (never add fields to PrefsState without telling the lead).
- `src/store/nav.ts` `useNav` (WorkNav + WindowModel merged): section, day, openTask, openNote, mode/anchor (calendar), palette, settings/settingsPane, `go`, `openNoteById`, `newNote`, `ask`, `notify`.
- `src/store/events.ts` `useEvents` calendar events (local + Windows + ICS + holidays): contract at top of file; implemented/completed by the calendar agent.
- `src/platform/index.ts` the only Windows door. `src/ui/` shared components + `tokens.css`.
- Secrets (API keys, webhooks, tokens) go to `platform.secrets`, never to prefs/localStorage.

## Feature areas, owners and the exports the shell imports
Each owner writes `src/features/<area>/index.ts(x)` exporting EXACTLY these names (placeholders exist now; replace them, keep the names and prop shapes; extra exports are fine). Components read state from the stores (no big prop drilling). Wiring that touches another area goes through these exports only.

| area (folder) | owner covers (Swift files in Sources/Plume unless noted) | exports |
|---|---|---|
| shell | main window frame; WorkspaceSidebar, SidebarFooter, ActionPanel, Palette, WorkspaceViews (shell, PageHeader, DayTabs layout, search results `WorkSearch`, errors banner), IconRail, sidebar customize, global shortcuts, Teamspaces' sidebar group wiring; `src/main.tsx`, `src/App.tsx` | `App`, `ActionPanel`, `PageHeader` |
| home | HomeView.swift | `HomeView` |
| tasks | WorkspacePages (Today/Upcoming/Tasks/Inbox/Recent/Collection), WorkspaceTaskRows, TaskDetail, Tasks.swift, Trash.swift's DoneToast, reminders scheduling of WorkspaceModel (`@remind` too) | `TodayPage`, `UpcomingPage`, `DayTabs`, `TasksPage`, `InboxPanel`, `CollectionPage({folder?,tag?})`, `RecentPage`, `TaskDetail({id,onClose})`, `DoneToast`, `startReminders()` |
| notes | NotesView, NoteEditor, BlockRow, BlockText, NoteBlocks, FindBar, PageExtras (tables, bookmarks, selection toolbar, fonts, PDF export, history, `ShortcutsSheet`), Share, Trash page + TrashToast, covers/icons, tabs, WritingAssistant UI hooks | `NotesPage`, `NoteEditor({id})`, `ShortcutsSheet({onClose})`, `TrashPage`, `TrashToast`, `exportMarkdown(note)`, `registerNewNote` call at import |
| typewriter | TypewriterMode.swift, TypewriterSound.swift (WebAudio synthesis), Typewriter core | `TypewriterMode({noteId,onClose})`, `TypewriterSettings` (section used inside Settings > Notes & pages) |
| calendar | CalendarWindow, CalendarGrid, CalendarPieces, CalendarSidebar, Editor (new/edit event), Extras (sets, event templates, weather), Holidays, Integrations (Accounts pane), Store.swift events logic, `src/store/events.ts` | `CalendarPage`, `EventsPage`, `NewEventSheet`, `EventInspector`, `CalendarSidebarSection`, `CalendarsPane`, `AccountsPane`, `startCalendarServices()` |
| ai | AI, AIConnections, AICommand (TS side), Ask, Planner, PlannerView, Dictation, Smart UI, Connections, MCP settings UI, WritingAssistant (AI calls) | `PlannerPage`, `AskSheet`, `AskPane` (Settings > Plume AI), `ConnectionsPane`, `DictationButton`, module `features/ai/ai.ts` (`askModel`, `providerConfig`...) |
| meetings | Meetings, MeetingNotes (notes for meetings, Library), Join | `MeetingsPane`, `LibraryPage`, `startMeetingServices()` |
| panel | Panel.swift (tray quick panel: `src/panel.tsx`), the Join bar window (`src/join.tsx`), menu bar/tray logic of main.swift (icon styles, deep links, briefing `Briefing`, hotkey, reopen), MenuBarIcon | `startAppServices()` (called by the main window once), panel + join entries |
| databases | DatabaseViews (table, board, calendar, timeline, chart, dashboard, filters/sorts), linked database blocks | `DatabasePage({id})`, `DatabaseBlock({id,view})` |
| templates | TemplateGallery + PlumeCore Gallery (curated templates, categories, preview, server fetch with offline cache) | `TemplatesPage` |
| people | People.swift (People page, avatars, Profile pane), Account.swift (studio nine account: email + 6 digit code sign in, workspaces, invites), Teamspaces.swift (shared pages sync, sidebar group, customize) | `PeoplePage`, `ProfilePane`, `PersonAvatar`, `useAccount`, `TeamspacesGroup`, `JoinSheet` |
| settings | Settings.swift (all panes not exported by others), SettingsFrame, StudioNineLicense UI (Licence pane + lock screen), StudioNineFeedback (Report a bug), About, Prefs UI | `SettingsPage`, `LockScreen` |

Deliberate Windows substitutions (do these, don't invent others):
| Mac | Windows |
|---|---|
| menu bar item + drop panel | tray icon + quick panel window (`windows.togglePanel`); `Ctrl+Alt+Space` default hotkey (Hotkey choices: Ctrl+Alt+Space, Alt+Space, Ctrl+Alt+P, Win+Shift+Space... accelerators) |
| EventKit calendars/reminders | `useEvents` (local Plume calendar + Windows calendar + ICS + holidays); reminders = Plume tasks |
| Contacts | no system contacts: People link by name/email typed or from the Plume account; keep PersonLink model |
| Apple Mail suggestions | optional: IMAP not required; port only if trivial, else a note in the report |
| iCloud Drive | `%APPDATA%\Plume` or `OneDrive\Plume` via `workspaceFile.setFolder` |
| Keychain | `secrets` |
| Apple on-device model (Ask) | rules-only Ask plus the user's chosen provider |
| NSTextView editing | contenteditable blocks (features/notes owns the editor engine) |
| Cmd shortcuts | Ctrl shortcuts |
| Share menu / AirDrop | save/copy/export + `mailto:` |
| Hush menu bar group (StudioNineMenuBar) | not applicable; omit |
