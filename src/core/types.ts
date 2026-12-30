// Plume's data, exactly as the Mac app saves it in workspace.json (see Sources/PlumeCore/Workspace.swift and Database.swift),
// so a workspace file made on a Mac opens here and the other way round.
//   - ids: UUID strings, UPPERCASE (Swift's UUID().uuidString). Compare ids with ===; always create with newId().
//   - dates: ISO-8601 strings with fractional seconds, e.g. "2026-12-16T14:30:00.000Z" (use core/dates.ts to read/write).
//   - enums: the Swift raw values ("todo", "heading1", ...), except Priority which is the integer 0...4.
export type UUID = string;
export type ISODate = string;

export interface Tag { id: UUID; name: string; /** red orange yellow green mint teal blue indigo purple pink brown gray */ color: string }
export interface Folder { id: UUID; name: string; icon: string; parent?: UUID | null }

export type Priority = 0 | 1 | 2 | 3 | 4; // none low medium high urgent
export type TaskStatus = "backlog" | "todo" | "doing" | "done";
export type TaskRepeat = "never" | "daily" | "weekdays" | "weekly" | "monthly" | "yearly";

export interface Subtask { id: UUID; title: string; done: boolean }
export interface PersonLink { id: string; name: string }

export interface TaskItem {
  id: UUID; title: string; notes: string; status: TaskStatus; priority: Priority;
  due?: ISODate | null; hasTime: boolean; remind?: ISODate | null; repeats: TaskRepeat;
  habit: boolean; streak: number; subtasks: Subtask[]; tags: UUID[]; folder?: UUID | null;
  /** Calendar event ids this task belongs to. */
  events: string[]; linkedNotes: UUID[]; people: PersonLink[];
  created: ISODate; completed?: ISODate | null; order: number;
}

export type BlockKind =
  | "text" | "heading1" | "heading2" | "heading3" | "bullet" | "numbered" | "todo" | "quote" | "code" | "callout"
  | "divider" | "task" | "event" | "note" | "image" | "database" | "page" | "toc" | "toggle" | "table" | "bookmark";

export type DatabaseViewKind = "table" | "board" | "calendar" | "timeline" | "chart" | "dashboard";

export interface Block {
  id: UUID; kind: BlockKind; text: string; checked: boolean;
  /** task/note: the linked id. event: the event id. database: the database id. page: the child note id. bookmark: the URL. image: a data URL or file path. */
  ref?: string | null;
  databaseView?: DatabaseViewKind | null;
  indent: number;
  /** "red" for text, "red_bg" for background, "" for none. */
  color: string;
}

export interface Note {
  id: UUID; title: string; icon: string; cover: string; blocks: Block[]; folder?: UUID | null; parent?: UUID | null;
  fullWidth: boolean; locked: boolean; font: "" | "serif" | "mono"; smallText: boolean; tags: UUID[]; favorite: boolean;
  published: boolean; events: string[]; people: PersonLink[]; created: ISODate; updated: ISODate;
}

export interface Field { id: UUID; name: string; kind: "text" | "number" | "checkbox" | "date" }
export interface DbRecord {
  id: UUID; title: string; status: TaskStatus; start?: ISODate | null; end?: ISODate | null;
  note?: UUID | null; task?: UUID | null; values: Record<string, string>;
}
export type QueryOp = "contains" | "notContains" | "equals" | "notEquals" | "isEmpty" | "notEmpty" | "greater" | "less";
export interface RecordQueryFilter { id: UUID; property: string; op: QueryOp; value: string }
export interface RecordQuery {
  filters: RecordQueryFilter[]; matchAll: boolean; search: string; sort?: string | null; descending: boolean; group?: string | null;
}
export interface Database {
  id: UUID; name: string; fields: Field[]; records: DbRecord[]; view: DatabaseViewKind; notify: boolean; query?: RecordQuery | null;
}

export interface TrashedNote { note: Note; deleted: ISODate; with?: UUID | null }

export interface Workspace {
  version: number; tasks: TaskItem[]; notes: Note[]; folders: Folder[]; tags: Tag[];
  /** Ids of notes and tasks opened lately, newest first. */
  recent: UUID[]; databases: Database[]; trash: TrashedNote[]; templates: Note[];
}

export interface NoteVersion { note: Note; saved: ISODate }

// ---- calendar events (EventKit on the Mac; here: local events + ICS feeds + Windows calendar). Not part of workspace.json.
export interface CalEvent {
  id: string; calendarId: string; title: string; start: ISODate; end: ISODate; allDay: boolean;
  location?: string; notes?: string; url?: string; /** call link found in location/notes/url */ callLink?: string;
  color: string; /** hex */ attendees?: { name: string; email?: string; status?: string }[]; repeat?: string; alerts?: number[]; declined?: boolean; /** shown on the calendar but does not make the person busy (ICS TRANSP:TRANSPARENT, Windows "Free") */ free?: boolean;
}
export interface CalSource { id: string; name: string; color: string; kind: "local" | "ics" | "windows" | "holidays" | "google" | "outlook"; url?: string; hidden?: boolean; /** the account a Windows calendar belongs to ("Outlook", "Gmail"…) */ account?: string }
