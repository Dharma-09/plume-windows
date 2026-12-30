// Pure helpers for meetings: call links, invitations (.ics + email), the Join bar's timing, meeting notes pages.
// Ports of Sources/Plume/Meetings.swift, Join.swift and MeetingNotes.swift (the parts with no UI and no OS calls).
import type { Block, CalEvent, Note, Workspace } from "@/core/types";
import { formatTime, formatWeekdayMonthDay } from "@/core/format";
import { makeBlock } from "@/core/workspace";

// ---------------- where calls happen ----------------

export type LinkKind = "meet" | "teams" | "zoom" | "webex" | "jitsi" | "none";
export const LINK_KINDS: LinkKind[] = ["meet", "teams", "zoom", "webex", "jitsi", "none"];

export function linkKindTitle(kind: LinkKind): string {
  switch (kind) {
    case "meet": return "Google Meet";
    case "teams": return "Microsoft Teams";
    case "zoom": return "Zoom";
    case "webex": return "Webex";
    case "jitsi": return "Jitsi Meet (a new room each time)";
    case "none": return "No call link";
  }
}

/** What a personal room link of this kind starts with (null: no personal room). */
export function linkKindPrefix(kind: LinkKind): string | null {
  switch (kind) {
    case "meet": return "https://meet.google.com/";
    case "teams": return "https://teams.microsoft.com/";
    case "zoom": return "https://";
    case "webex": return "https://";
    default: return null;
  }
}

/** "teams", "zoom", "meet", "jitsi" as said in a request ("on Teams") to a kind. */
export function linkKindFrom(said: string | undefined | null): LinkKind | null {
  return said && (LINK_KINDS as string[]).includes(said) ? (said as LinkKind) : null;
}

/**
 * The call link for a new meeting. Google Meet, Teams, Zoom and Webex links are made by their own services, so Plume
 * uses the personal room saved in Settings; Jitsi rooms are made here, one per meeting. Null when there is none.
 */
export function callLink(kind: LinkKind, title: string, room: string, uuid: string = crypto.randomUUID()): string | null {
  switch (kind) {
    case "none": return null;
    case "jitsi": {
      const slug = [...title.toLowerCase()].filter((c) => /[\p{L}\p{N}]/u.test(c)).slice(0, 24).join("");
      const code = uuid.replace(/-/g, "").slice(0, 10).toLowerCase();
      return `https://meet.jit.si/plume-${slug || "meeting"}-${code}`;
    }
    default: {
      const r = room.trim();
      try { return r && new URL(r).protocol === "https:" ? r : null; } catch { return null; }
    }
  }
}

const CALL_PATTERN = /https?:\/\/[^\s<>"]*(?:zoom\.us\/(?:j|my|w)\/|meet\.google\.com\/|teams\.microsoft\.com\/l\/meetup-join|teams\.live\.com\/meet|webex\.com\/|facetime\.apple\.com\/join|whereby\.com\/|meet\.jit\.si\/|around\.co\/)[^\s<>"]*/i;

/** A video call link in the event, if any: Zoom, Meet, Teams, Webex, FaceTime and the like (Store.meetingLink). */
export function meetingLinkOf(event: Pick<CalEvent, "callLink" | "url" | "location" | "notes">): string | null {
  if (event.callLink) return event.callLink;
  for (const text of [event.url, event.location, event.notes]) {
    if (!text) continue;
    const m = CALL_PATTERN.exec(text);
    if (m) return m[0].replace(/^[.,);]+|[.,);]+$/g, "");
  }
  return null;
}

/** "Zoom", "Google Meet", "Teams"... from a call link (Integrations.serviceName). */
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

// ---------------- people and addresses ----------------

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

/** The address in "Name <a@b.c>" or "a@b.c", if there is one. */
export function emailIn(text: string): string | null {
  const m = EMAIL.exec(text);
  return m ? m[0].toLowerCase() : null;
}

/** The address for a name among people met with before: exact, or by first name either way round. */
export function addressFor(name: string, known: Record<string, string>): string | null {
  const key = name.trim().toLowerCase();
  if (!key) return null;
  if (known[key]) return known[key];
  const match = Object.entries(known).find(([k]) => k.startsWith(key + " ") || key.startsWith(k + " "));
  return match ? match[1] : null;
}

/**
 * Addresses for "Name <a@b.c>", "a@b.c" or a bare name; the names with no address found; and the name → address pairs
 * learned on the way (to remember, so next time the name alone is enough).
 */
export function resolveAttendees(attendees: string[], known: Record<string, string>): { emails: string[]; missing: string[]; learned: Record<string, string> } {
  const emails: string[] = [], missing: string[] = [];
  const learned: Record<string, string> = {};
  for (const raw of attendees) {
    const text = raw.trim();
    if (!text) continue;
    const email = emailIn(text);
    if (email) {
      const name = text.replace(new RegExp(email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), "").replace(/^[\s<>()",:]+|[\s<>()",:]+$/g, "");
      if (name && !name.includes("@")) learned[name.toLowerCase()] = email;
      if (!emails.includes(email)) emails.push(email);
    } else {
      const found = addressFor(text, { ...known, ...learned });
      if (found) { if (!emails.includes(found)) emails.push(found); } else missing.push(text);
    }
  }
  return { emails, missing, learned };
}

// ---------------- the invitation ----------------

const pad = (n: number) => String(n).padStart(2, "0");
/** yyyyMMdd'T'HHmmss'Z' in UTC. */
export function icsDate(d: Date): string {
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}
const icsEscape = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

export interface Invitation { title: string; start: Date; end: Date; emails: string[]; agenda: string; link: string | null; lead: number }

/** An .ics invitation: Outlook, Gmail, Apple Calendar all show Accept and Decline for it. */
export function calendarFile(o: Invitation, uid: string = crypto.randomUUID().toUpperCase(), now: Date = new Date()): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//studio nine//Plume//EN", "METHOD:REQUEST", "BEGIN:VEVENT",
    `UID:${uid}@plume`, `DTSTAMP:${icsDate(now)}`, `DTSTART:${icsDate(o.start)}`, `DTEND:${icsDate(o.end)}`, `SUMMARY:${icsEscape(o.title)}`];
  let description = o.agenda;
  if (o.link) {
    lines.push(`LOCATION:${icsEscape(o.link)}`, `URL:${o.link}`);
    description = `Join: ${o.link}\n\n` + description;
  }
  if (description) lines.push(`DESCRIPTION:${icsEscape(description)}`);
  for (const email of o.emails) lines.push(`ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:${email}`);
  lines.push("BEGIN:VALARM", `TRIGGER:-PT${o.lead}M`, "ACTION:DISPLAY", `DESCRIPTION:${icsEscape(o.title)}`, "END:VALARM", "END:VEVENT", "END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

/** The invitation email's subject and body. */
export function invitationMail(o: Invitation, locale?: string): { subject: string; body: string } {
  const when = new Intl.DateTimeFormat(locale, { dateStyle: "full", timeStyle: "short" }).format(o.start);
  let body = `You're invited: ${o.title}\n${when}\n`;
  if (o.link) body += `\nJoin: ${o.link}\n`;
  if (o.agenda) body += `\nAgenda\n${o.agenda}\n`;
  const subject = `Invitation: ${o.title} — ${new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(o.start)}`;
  return { subject, body };
}

/** A mailto: address that opens the invitation in the default mail app (Outlook, Mail, Thunderbird...). */
export function mailtoLink(emails: string[], subject: string, body: string): string {
  return `mailto:${emails.map(encodeURIComponent).join(",")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// ---------------- free time ----------------

/** Free stretches of at least `minutes` inside working hours on `day`, after `now`. */
export function freeSlotsIn(events: Pick<CalEvent, "start" | "end" | "allDay">[], day: Date, minutes: number, workStart: number, workEnd: number, now: Date = new Date()): [Date, Date][] {
  const from = new Date(day); from.setHours(workStart, 0, 0, 0);
  const to = new Date(day); to.setHours(workEnd, 0, 0, 0);
  let cursor = new Date(Math.max(from.getTime(), now.getTime()));
  // start on a quarter hour
  const q = 15 * 60_000;
  cursor = new Date(Math.ceil(cursor.getTime() / q) * q);
  const busy = events.filter((e) => !e.allDay).map((e) => [new Date(e.start).getTime(), new Date(e.end).getTime()] as const)
    .filter(([s, e]) => e > cursor.getTime() && s < to.getTime()).sort((a, b) => a[0] - b[0]);
  const slots: [Date, Date][] = [];
  let at = cursor.getTime();
  for (const [s, e] of busy) {
    if (s - at >= minutes * 60_000) slots.push([new Date(at), new Date(s)]);
    at = Math.max(at, e);
  }
  if (to.getTime() - at >= minutes * 60_000) slots.push([new Date(at), to]);
  return slots;
}

// ---------------- the Join bar ----------------

/** The Join window tells the main window what was clicked through this localStorage key. */
export const JOIN_ACTION_KEY = "plume.join.action";
export type JoinAction = "join" | "notes" | "copy" | "show" | "dismiss" | "settings";

/** When the bar shows a call: from `lead` minutes before it until 10 minutes in, or its end if sooner. */
export function joinWindow(call: Pick<CalEvent, "start" | "end">, lead: number): [number, number] {
  const start = new Date(call.start).getTime();
  return [start - lead * 60_000, Math.min(new Date(call.end).getTime(), start + 600_000)];
}

/** The calls the bar can show: timed events with a link, or any timed event when `all`. */
export function callsFrom(events: CalEvent[], all: boolean): CalEvent[] {
  return events.filter((e) => !e.allDay && (all || meetingLinkOf(e) !== null));
}

/** The call to show now: the soonest one whose window is open and that was not hidden. */
export function upcomingCall(calls: CalEvent[], now: number, lead: number, dismissed: Set<string>): CalEvent | null {
  let best: CalEvent | null = null;
  for (const c of calls) {
    if (dismissed.has(callKey(c))) continue;
    const [from, to] = joinWindow(c, lead);
    if (from <= now && now < to && (!best || new Date(c.start) < new Date(best.start))) best = c;
  }
  return best;
}

/** Ms until the bar can change: 10 s while a call shows, else until the next window opens, at most 15 minutes. */
export function nextWake(calls: CalEvent[], now: number, lead: number, showing: boolean): number {
  if (showing) return 10_000;
  let wait = 900_000;
  for (const c of calls) { const from = joinWindow(c, lead)[0]; if (from > now) wait = Math.min(wait, from - now + 500); }
  return Math.max(1000, wait);
}

/** "now", "<1m", "5m". */
export function countdown(secondsLeft: number): string {
  if (secondsLeft <= 0) return "now";
  if (secondsLeft < 60) return "<1m";
  return `${Math.ceil(secondsLeft / 60)}m`;
}

/** One occurrence of an event: a repeating meeting gets its own Join, alert and notes page per day. */
export const callKey = (e: Pick<CalEvent, "id" | "start">): string => `${e.id}@${Math.trunc(new Date(e.start).getTime() / 1000)}`;

// ---------------- meeting notes ----------------

export const MEETING_FOLDER = "Meeting notes";

/** The key a meeting's page keeps in `note.events`: "meeting:<event id>@<start, seconds>". */
export const meetingKey = (e: Pick<CalEvent, "id" | "start">): string => `meeting:${callKey(e)}`;

/** Every meeting's notes, newest meeting first. */
export function allMeetingNotes(ws: Pick<Workspace, "notes">): Note[] {
  return ws.notes.filter((n) => n.events.some((k) => k.startsWith("meeting:"))).sort((a, b) => meetingStart(b).getTime() - meetingStart(a).getTime());
}

/** When the meeting was, from the page's key (else when the page was made). */
export function meetingStart(note: Pick<Note, "events" | "created">): Date {
  const key = note.events.find((k) => k.startsWith("meeting:"));
  const at = key?.split("@").pop();
  const seconds = at !== undefined ? Number(at) : NaN;
  return Number.isFinite(seconds) && key?.includes("@") ? new Date(seconds * 1000) : new Date(note.created);
}

/** The page's blocks: the event, when and where, who's coming, the agenda, then notes, decisions and action items. */
export function meetingNoteBlocks(e: CalEvent): Block[] {
  const blocks: Block[] = [];
  const start = new Date(e.start), end = new Date(e.end);
  blocks.push(makeBlock("event", e.title, e.id));
  let when = `${formatWeekdayMonthDay(start)} · ${formatTime(start)}–${formatTime(end)}`;
  const link = meetingLinkOf(e);
  if (link) when += ` · ${serviceName(link)}: ${link}`;
  else if (e.location) when += ` · ${e.location}`;
  const callout = makeBlock("callout", when);
  callout.color = "blue_bg";
  blocks.push(callout);

  const people = (e.attendees ?? []).map((p) => {
    const email = (p.email ?? "").replace(/^mailto:/i, "");
    const name = p.name ?? "";
    if (!name) return email || null;
    return !email || name.includes("@") ? name : `${name} <${email}>`;
  }).filter((s): s is string => !!s);
  // meetings set up by Plume name who was invited on a "With: a, b" line in the notes (local events keep no attendee list)
  const withLine = (e.notes ?? "").split(/\r?\n/).find((l) => /^\s*With:\s*\S/i.test(l));
  if (withLine && people.length === 0) people.push(...withLine.replace(/^\s*With:\s*/i, "").split(/\s*,\s*/).filter(Boolean));
  blocks.push(makeBlock("heading2", "Attendees"));
  if (people.length) blocks.push(...people.map((p) => makeBlock("bullet", p))); else blocks.push(makeBlock("bullet", ""));

  blocks.push(makeBlock("heading2", "Agenda"));
  const agenda = (e.notes ?? "").split(/\r?\n/).map((l) => l.replace(/^[\s•\-*\t]+|[\s•\-*\t]+$/g, ""))
    .filter((l) => l && !/^With:\s/i.test(l) && !l.includes("://") && [...l].length < 200).slice(0, 12);
  if (agenda.length) blocks.push(...agenda.map((a) => makeBlock("bullet", a))); else blocks.push(makeBlock("bullet", ""));

  blocks.push(makeBlock("heading2", "Notes"), makeBlock("bullet", ""));
  blocks.push(makeBlock("heading2", "Decisions"), makeBlock("bullet", ""));
  blocks.push(makeBlock("heading2", "Action items"), makeBlock("todo", ""));
  return blocks;
}
