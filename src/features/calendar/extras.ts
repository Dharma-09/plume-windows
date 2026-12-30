// Calendar sets, event templates and meeting-notes pages (Extras.swift, MeetingNotes.swift's page making).
import type { CalEvent, Note } from "@/core/types";
import { addHours, startOfDay } from "@/core/dates";
import { dayTitle, formatTime } from "@/core/format";
import { makeBlock, makeFolder, makeNote } from "@/core/workspace";
import { newId } from "@/core/ids";
import { usePrefs, extra } from "@/store/prefs";
import { useEvents } from "@/store/events";
import { useWorkspace } from "@/store/workspace";
import { useNav } from "@/store/nav";
import { serviceName } from "./logic";

// ---------------------------------------------------------------- calendar sets

const SETS = "calendar.sets";
const CURRENT = "calendar.set";

/** Named groups of calendars ("Work", "Family"…). Picking one shows only its calendars; Alt+1 shows all, Alt+2… the sets. */
export const CalendarSets = {
  /** Set name to the calendar ids it hides. */
  all: () => extra<Record<string, string[]>>(SETS, {}),
  names: () => Object.keys(CalendarSets.all()).sort((a, b) => a.localeCompare(b)),
  current: () => extra<string | null>(CURRENT, null),
  /** Saves the calendars shown right now as a set. */
  saveCurrent(name: string) {
    const n = name.trim(); if (!n) return;
    const p = usePrefs.getState();
    p.setExtra(SETS, { ...CalendarSets.all(), [n]: [...p.hiddenCalendars] });
    p.setExtra(CURRENT, n);
  },
  use(name: string | null) {
    const p = usePrefs.getState();
    p.setExtra(CURRENT, name);
    p.set({ hiddenCalendars: name ? [...(CalendarSets.all()[name] ?? [])] : [] });
  },
  delete(name: string) {
    const p = usePrefs.getState();
    const all = { ...CalendarSets.all() }; delete all[name];
    p.setExtra(SETS, all);
    if (CalendarSets.current() === name) p.setExtra(CURRENT, null);
  },
};

// ---------------------------------------------------------------- templates

/** An event kept to reuse: right-click one and choose Save as Template, then pick it under New Event. */
export interface EventTemplate { id: string; title: string; minutes: number; location?: string; notes?: string; calendarID?: string; url?: string }
const TEMPLATES = "calendar.templates";

export const Templates = {
  all: () => extra<EventTemplate[]>(TEMPLATES, []),
  save(e: CalEvent) {
    const minutes = Math.max(5, Math.round((new Date(e.end).getTime() - new Date(e.start).getTime()) / 60_000));
    const t: EventTemplate = { id: newId(), title: e.title, minutes: e.allDay ? 60 : minutes, location: e.location, notes: e.notes, calendarID: e.calendarId, url: e.callLink ?? e.url };
    usePrefs.getState().setExtra(TEMPLATES, [...Templates.all().filter((x) => x.title !== t.title), t]);
  },
  delete(t: EventTemplate) { usePrefs.getState().setExtra(TEMPLATES, Templates.all().filter((x) => x.id !== t.id)); },
  /** Adds the template as a new event starting at `start` (the next whole hour when not given). Returns what to say. */
  async use(t: EventTemplate, start?: Date): Promise<string> {
    const now = new Date();
    const begin = start ?? (() => { const d = addHours(now, 1); d.setMinutes(0, 0, 0); return d; })();
    const store = useEvents.getState();
    const calendarId = t.calendarID && store.writable(t.calendarID) ? t.calendarID : store.calendarFor(null).id;
    const r = await store.add({ title: t.title, start: begin, end: new Date(begin.getTime() + t.minutes * 60_000), allDay: false, location: t.location, notes: t.notes, url: t.url, calendarId });
    return r.ok ? `Added ${t.title}, ${dayTitle(startOfDay(begin))} at ${formatTime(begin)}` : r.error;
  },
};

// ---------------------------------------------------------------- meeting notes

const FOLDER = "Meeting notes";
/** One occurrence of an event: a repeating meeting gets a page per day (MeetingNotes.key). */
export const meetingKey = (e: CalEvent) => {
  const id = e.id.includes("@") ? e.id.slice(0, e.id.lastIndexOf("@")) : e.id;
  return `meeting:${id}@${Math.floor(new Date(e.start).getTime() / 1000)}`;
};
export function existingMeetingNote(e: CalEvent): Note | undefined {
  const k = meetingKey(e);
  return useWorkspace.getState().ws.notes.find((n) => n.events.includes(k));
}
function meetingBlocks(e: CalEvent) {
  const blocks = [makeBlock("event", e.title, e.id)];
  const s = new Date(e.start);
  let when = `${new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long" }).format(s)} · ${formatTime(s)}–${formatTime(new Date(e.end))}`;
  if (e.callLink) when += ` · ${serviceName(e.callLink)}: ${e.callLink}`;
  else if (e.location) when += ` · ${e.location}`;
  const callout = makeBlock("callout", when); callout.color = "blue_bg"; blocks.push(callout);
  const people = (e.attendees ?? []).map((p) => (p.name ? (p.email && !p.name.includes("@") ? `${p.name} <${p.email}>` : p.name) : p.email ?? "")).filter(Boolean);
  // meetings set up by Plume name who was invited on a "With: a, b" line in the notes (local events keep no attendee list)
  const withLine = (e.notes ?? "").split(/\r?\n/).find((l) => /^\s*With:\s*\S/i.test(l));
  if (withLine && people.length === 0) people.push(...withLine.replace(/^\s*With:\s*/i, "").split(/\s*,\s*/).filter(Boolean));
  blocks.push(makeBlock("heading2", "Attendees"));
  if (people.length) for (const p of people) blocks.push(makeBlock("bullet", p)); else blocks.push(makeBlock("bullet", ""));
  blocks.push(makeBlock("heading2", "Agenda"));
  const agenda = (e.notes ?? "").split(/\r?\n/).map((l) => l.replace(/^[\s•\-*\t]+|[\s•\-*\t]+$/g, "")).filter((l) => l && !/^With:\s/i.test(l) && !l.includes("://") && l.length < 200).slice(0, 12);
  if (agenda.length) for (const a of agenda) blocks.push(makeBlock("bullet", a)); else blocks.push(makeBlock("bullet", ""));
  for (const h of ["Notes", "Decisions"]) { blocks.push(makeBlock("heading2", h)); blocks.push(makeBlock("bullet", "")); }
  blocks.push(makeBlock("heading2", "Action items"));
  blocks.push(makeBlock("todo", ""));
  return blocks;
}
/** Opens the meeting's page, made now (in the "Meeting notes" folder) if there isn't one. */
export function openMeetingNotes(e: CalEvent) {
  let note = existingMeetingNote(e);
  if (!note) {
    const ws = useWorkspace.getState();
    let folder = ws.ws.folders.find((f) => f.name === FOLDER)?.id;
    const made = makeNote(e.title || "Meeting", "🗓️");
    made.events = [meetingKey(e)];
    made.blocks = meetingBlocks(e);
    ws.update((w) => {
      if (!folder) { const f = makeFolder(FOLDER, "🗓️"); w.folders.push(f); folder = f.id; }
      made.folder = folder;
      w.notes.push(made);
    });
    note = made;
  }
  useNav.getState().openNoteById(note.id);
}
