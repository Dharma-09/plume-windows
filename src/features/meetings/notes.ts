// Meeting notes pages (Sources/Plume/MeetingNotes.swift): one page per meeting occurrence, made from the event, kept
// in the "Meeting notes" folder, opened by itself when a meeting starts or when you click Join.
import type { Draft } from "immer";
import type { CalEvent, UUID, Workspace } from "@/core/types";
import { makeFolder, makeNote, touchRecent } from "@/core/workspace";
import { useWorkspace } from "@/store/workspace";
import { useNav } from "@/store/nav";
import { windows } from "@/platform";
import { MEETING_FOLDER, meetingKey, meetingNoteBlocks } from "./logic";
import { meetingPrefs } from "./settings";

/** The "Meeting notes" folder's id, made (with its 🗓️ icon) if there isn't one. Call inside `update`. */
export function meetingFolderIn(w: Draft<Workspace>): UUID {
  const found = w.folders.find((f) => f.name === MEETING_FOLDER);
  if (found) return found.id;
  const folder = makeFolder(MEETING_FOLDER, "🗓️");
  w.folders.push(folder);
  return folder.id;
}

/** The folder's id, made now if needed. */
export function meetingFolder(): UUID {
  const found = useWorkspace.getState().ws.folders.find((f) => f.name === MEETING_FOLDER);
  if (found) return found.id;
  let id = "";
  useWorkspace.getState().update((w) => { id = meetingFolderIn(w); });
  return id;
}

/** The meeting's page id, if it has one. */
export function existingMeetingNote(e: CalEvent): UUID | null {
  const key = meetingKey(e);
  return useWorkspace.getState().ws.notes.find((n) => n.events.includes(key))?.id ?? null;
}

/** The meeting's page, made now if there isn't one. Returns its id. */
export function meetingPage(e: CalEvent): UUID {
  const found = existingMeetingNote(e);
  if (found) return found;
  const note = makeNote(e.title.trim() ? e.title : "Meeting", "🗓️");
  note.events = [meetingKey(e)];
  note.blocks = meetingNoteBlocks(e);
  useWorkspace.getState().update((w) => {
    note.folder = meetingFolderIn(w);
    w.notes.push(note);
    touchRecent(w, note.id);
  });
  return note.id;
}

/** Opens the meeting's page in Plume's window, on top, ready to type. */
export function openMeetingNotes(e: CalEvent): UUID {
  const id = meetingPage(e);
  useNav.getState().openNoteById(id);
  void windows.showMain();
  return id;
}

/** Set to open the Library on its Meeting notes tab next time it shows (MeetingNotesTab.request). */
export const libraryRequest = { meetings: false };

const opened = new Set<string>();
/** Called by the Join bar: opens the notes once per meeting, when it starts or when you join. */
export function meetingStarting(e: CalEvent): void {
  if (!meetingPrefs.notesAuto() || e.allDay) return;
  const key = meetingKey(e);
  if (opened.has(key)) return;
  opened.add(key);
  openMeetingNotes(e);
}
