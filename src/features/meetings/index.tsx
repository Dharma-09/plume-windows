// Meetings: Settings › Meetings, the Library with its Meeting notes tab, meeting notes pages, the Join bar's scheduling,
// and setting up a meeting (call link, event with alert, invitation).
import { startJoinBar } from "./join";

export { MeetingsPane } from "./MeetingsPane";
export { LibraryPage } from "./LibraryPage";
export { setUpMeeting, scheduleMeeting, fillAddresses, writeAgenda, type ScheduleResult, type SetUpOutcome, type ScheduleInput } from "./schedule";
export { libraryRequest, meetingPage, openMeetingNotes, meetingStarting, meetingFolder, existingMeetingNote } from "./notes";
export { joinAction, rereadCalls } from "./join";
export { meetingLinkOf, serviceName, allMeetingNotes, meetingStart, callLink, linkKindTitle, LINK_KINDS, type LinkKind } from "./logic";
export { meetingPrefs } from "./settings";

/** Starts the meeting services (the Join bar, its alerts, notes opening when a meeting starts). Called once by the main window; safe to call again. */
export function startMeetingServices() { startJoinBar(); }
