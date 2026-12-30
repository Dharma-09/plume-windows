// The calendar area (SPEC.md row "calendar"). Exports the names the shell imports, plus a few helpers other areas may use.
import "./calendar.css";

export { CalendarPage } from "./CalendarPage";
export { EventsPage, EventLine } from "./EventsPage";
export { NewEventSheet, EventInspector } from "./Editor";
export { CalendarSidebarSection, CalendarSidebarMini, CalendarsList, MiniMonth, UpNext, SetPicker, ThemeButton } from "./Sidebar";
export { CalendarsPane, AccountsPane } from "./Settings";
export { startCalendarServices } from "./services";
export { WeatherBadge, useWeather } from "./weather";
export { useEventMenu, eventMenuEntries, joinLabel } from "./pieces";
export { Templates, CalendarSets, openMeetingNotes, existingMeetingNote, meetingKey } from "./extras";
export { meetingLink, serviceName, countdown, availabilityText } from "./logic";
