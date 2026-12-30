// A notes page for each meeting (MeetingNotes.swift), as Home, Today and event menus need it: find, list and open.
// Same keys as the Mac ("meeting:<event id>@<start seconds>" in note.events), so pages made on either side are found.
// The meetings area owns the automatic "open notes when a meeting starts"; this is only the on-demand part.
import { formatTime, formatWeekdayMonthDay, makeBlock, touchRecent } from "@/core";
import type { Block, CalEvent, Note, Workspace } from "@/core/types";
import { useWorkspace } from "@/store/workspace";
import { useNav } from "@/store/nav";
import { addNote, folderNamed } from "./actions";

export const MEETING_FOLDER = "Meeting notes";

export const meetingKey = (ev: CalEvent): string => `meeting:${ev.id}@${Math.trunc(new Date(ev.start).getTime() / 1000)}`;

export function existingMeetingNote(ws: Workspace, ev: CalEvent): Note | undefined {
  const key = meetingKey(ev);
  return ws.notes.find((n) => n.events.includes(key));
}

/** When the meeting was, from the page's key (else when the page was made). */
export function meetingStart(note: Note): Date {
  const key = note.events.find((e) => e.startsWith("meeting:"));
  const at = key ? Number(key.split("@").pop()) : NaN;
  return Number.isFinite(at) ? new Date(at * 1000) : new Date(note.created);
}

/** Every meeting's notes, newest meeting first. */
export function allMeetingNotes(ws: Workspace): Note[] {
  return ws.notes.filter((n) => n.events.some((e) => e.startsWith("meeting:"))).sort((a, b) => meetingStart(b).getTime() - meetingStart(a).getTime());
}

/** "Zoom", "Google Meet", "Teams"... or "Call". */
export function serviceName(url: string): string {
  let host = "";
  try { host = new URL(url).host.toLowerCase(); } catch { host = url.toLowerCase(); }
  if (host.includes("zoom")) return "Zoom";
  if (host.includes("meet.google")) return "Google Meet";
  if (host.includes("teams")) return "Teams";
  if (host.includes("webex")) return "Webex";
  if (host.includes("facetime")) return "FaceTime";
  if (host.includes("whereby")) return "Whereby";
  if (host.includes("jit.si")) return "Jitsi";
  if (host.includes("around")) return "Around";
  return "Call";
}

/** The page's blocks: the event, when and where, attendees, agenda, then room for notes, decisions and action items. */
export function meetingBlocks(ev: CalEvent): Block[] {
  const start = new Date(ev.start), end = new Date(ev.end);
  const blocks: Block[] = [makeBlock("event", ev.title, ev.id)];
  let when = `${formatWeekdayMonthDay(start)} · ${formatTime(start)}–${formatTime(end)}`;
  if (ev.callLink) when += ` · ${serviceName(ev.callLink)}: ${ev.callLink}`;
  else if (ev.location) when += ` · ${ev.location}`;
  const callout = makeBlock("callout", when);
  callout.color = "blue_bg";
  blocks.push(callout);
  const people = (ev.attendees ?? []).map((p) => {
    const email = p.email ?? "", name = p.name ?? "";
    if (!name) return email || null;
    return !email || name.includes("@") ? name : `${name} <${email}>`;
  }).filter((s): s is string => !!s);
  // meetings set up by Plume name who was invited on a "With: a, b" line in the notes (local events keep no attendee list)
  const withLine = (ev.notes ?? "").split(/\r?\n/).find((l) => /^\s*With:\s*\S/i.test(l));
  if (withLine && people.length === 0) people.push(...withLine.replace(/^\s*With:\s*/i, "").split(/\s*,\s*/).filter(Boolean));
  blocks.push(makeBlock("heading2", "Attendees"));
  blocks.push(...(people.length ? people.map((p) => makeBlock("bullet", p)) : [makeBlock("bullet", "")]));
  blocks.push(makeBlock("heading2", "Agenda"));
  const agenda = (ev.notes ?? "").split(/\r?\n/).map((l) => l.replace(/^[ •\-*\t]+|[ •\-*\t]+$/g, ""))
    .filter((l) => l !== "" && !/^With:\s/i.test(l) && !l.includes("://") && l.length < 200).slice(0, 12);
  blocks.push(...(agenda.length ? agenda.map((a) => makeBlock("bullet", a)) : [makeBlock("bullet", "")]));
  blocks.push(makeBlock("heading2", "Notes"), makeBlock("bullet", ""), makeBlock("heading2", "Decisions"), makeBlock("bullet", ""),
    makeBlock("heading2", "Action items"), makeBlock("todo", ""));
  return blocks;
}

/** Opens the meeting's page, made now when there is none. */
export function openMeetingNotes(ev: CalEvent): void {
  const ws = useWorkspace.getState();
  let note = existingMeetingNote(ws.ws, ev);
  if (!note) {
    const folder = folderNamed(MEETING_FOLDER, "🗓️");
    const made = addNote(ev.title || "Meeting", { folder, icon: "🗓️", events: [meetingKey(ev)] });
    const blocks = meetingBlocks(ev);
    ws.update((w) => { const n = w.notes.find((x) => x.id === made.id); if (n) n.blocks = blocks; });
    note = made;
  } else {
    const id = note.id;
    ws.update((w) => touchRecent(w, id));
  }
  useNav.getState().openNoteById(note.id);
}
