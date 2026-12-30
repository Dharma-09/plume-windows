// Tasks area: the workspace pages (Today, Upcoming, Tasks, Inbox, Recent, folder/tag collections), task rows and the
// task sheet, the to-do list, the "Done · Undo" toast and reminders. See SPEC.md (row "tasks").
import "./tasks.css";

export { TodayPage, UpcomingPage, DayTabs, TasksPage, InboxPanel, RecentPage, CollectionPage, PageTitle, Pill } from "./pages";
export { TaskDetail } from "./detail";
export { DoneToast } from "./DoneToast";
export { startReminders } from "./reminders";
// extras other areas may use (the shell's search results, the calendar's Tasks mode, Home)
export { TaskRow, NoteLine, NoteCard, EventLine, NewTaskField, SectionTitle, PriorityRing, TagChip, taskMenu, eventMenu, priorityColor, coverStyle } from "./rows";
export { TodoView, planDay, scheduleTask } from "./todo";
export { addTask, changeTask, openTask, setStatus, removeTask, useEventsBetween, useDayEvents, useNow } from "./actions";
export { openMeetingNotes, existingMeetingNote, allMeetingNotes, meetingStart, serviceName, MEETING_FOLDER } from "./meetingNotes";
