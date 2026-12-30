// People area: People.swift, Account.swift, Teamspaces.swift.
export { PeoplePage, JoinSheet } from "./PeoplePage";
export { ProfilePane } from "./ProfilePane";
export { PersonAvatar, ProblemLine, SignInForm, useWork, avatarURL, AVATARS } from "./pieces";
export { useAccount, usePendingJoin, account, apiBase, useAccountStore, type AccountState } from "./account";
export { teamspaces, useTeamspaces, spaceOf, useSpaceOf, roots as teamRoots, children as teamChildren } from "./teamspaces";
export {
  TeamspacesGroup, SidebarGroupHeader, SidebarCustomizer, useSidebarLayout, useVisibleSlots, visibleSlots, SLOT_ICONS, PAGE_DRAG_TYPE,
} from "./sidebar";
export {
  SIDEBAR_SLOTS, SLOT_TITLES, SLOT_SECTIONS, WORK_SECTIONS, avatarNumber, shown, initials, line, joinCode, Problem,
  type Person, type Space, type SpaceSummary, type Channel, type Me, type TeamPage, type SidebarSlot, type InviteLink, type JoinPreview,
} from "./model";
export { workspaceAddress, expandChannels, expandAttendeeLabels } from "./meetings";
