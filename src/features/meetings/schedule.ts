// Setting up a meeting (Meetings.swift `schedule` + the meeting flow of Planner.swift): a call link, the event with an
// alert before it, and an invitation people can accept. On Windows the invitation is an email opened in the default
// mail app (mailto:) plus an .ics file to save and attach; there is no Mail to script, so nothing is sent unseen.
import type { MeetingPerson, MeetingRequest } from "@/core/meetingRequest";
import { missingAddresses, personLabel } from "@/core/meetingRequest";
import { formatTime } from "@/core/format";
import { capitalizeFirst } from "@/core/text";
import { useEvents } from "@/store/events";
import { usePrefs } from "@/store/prefs";
import { useWorkspace } from "@/store/workspace";
import { shell } from "@/platform";
import {
  type LinkKind, calendarFile, callLink, freeSlotsIn, invitationMail, linkKindFrom, linkKindTitle, mailtoLink, resolveAttendees, addressFor,
} from "./logic";
import { meetingPrefs } from "./settings";
import { expandAttendeeLabels, expandChannels, workspaceAddress } from "@/features/people";

export interface ScheduleResult {
  summary: string;
  invited: string[];
  link: string | null;
  /** Names with no address found, so not invited. */
  missing: string[];
  eventId?: string;
  failed?: boolean;
  /** The invitation, ready to send again or save. */
  ics?: string;
  /** Opens the invitation email in the default mail app. */
  openMail?: () => Promise<void>;
  /** Saves the .ics invitation (Save As). Resolves to the path, or null if cancelled. */
  saveInvite?: () => Promise<string | null>;
}

export interface ScheduleInput {
  title: string; start: Date; end?: Date | null; attendees: string[]; agenda: string;
  kind?: LinkKind | null; sendInvite?: boolean;
}

/**
 * Adds the meeting to the calendar with an alert, then opens the invitation email (with the .ics to save) for everyone
 * with an address. Names are looked up among people met with before.
 */
export async function scheduleMeeting(o: ScheduleInput): Promise<ScheduleResult> {
  const end = o.end ?? new Date(o.start.getTime() + 1_800_000);
  const wanted = o.kind ?? meetingPrefs.kind();
  const link = callLink(wanted, o.title, meetingPrefs.room());
  // people and channels of your workspaces ("Jems", "#launch") become addresses first, as on the Mac
  const { emails, missing, learned } = resolveAttendees(expandAttendeeLabels(o.attendees), meetingPrefs.people());
  meetingPrefs.remember(learned);
  const lead = meetingPrefs.lead();
  let notes = o.agenda.trim();
  if (link) notes = `Join: ${link}\n\n` + notes;
  if (emails.length) notes += "\n\nWith: " + emails.join(", ");

  const calendarId = usePrefs.getState().defaultCalendar ?? undefined;
  const added = await useEvents.getState().add({ title: o.title, start: o.start, end, allDay: false, location: link ?? undefined, url: link ?? undefined, notes, alerts: [lead], calendarId });
  if (!added.ok) return { summary: `Failed: ${added.error}`, invited: [], link, missing, failed: true };
  const source = useEvents.getState().sources.find((s) => s.id === (calendarId ?? "local"));
  let summary = `Added to ${source?.name ?? "Plume"}`;
  if (!link && wanted !== "none" && wanted !== "jitsi") summary += `. No ${linkKindTitle(wanted)} link: save your personal room in Settings › Meetings`;
  if (missing.length) summary += `. No email address for ${missing.join(", ")}: not invited`;

  const result: ScheduleResult = { summary, invited: emails, link, missing, eventId: added.id };
  if (emails.length) {
    const invitation = { title: o.title, start: o.start, end, emails, agenda: o.agenda.trim(), link, lead };
    const ics = calendarFile(invitation);
    const mail = invitationMail(invitation);
    result.ics = ics;
    result.openMail = () => shell.open(mailtoLink(emails, mail.subject, mail.body));
    result.saveInvite = () => shell.saveFile({ name: `invite-${o.title.replace(/[^\p{L}\p{N} -]/gu, "").trim().slice(0, 40) || "meeting"}.ics`, content: ics, filters: [{ name: "Calendar invitation", extensions: ["ics"] }] });
    if (o.sendInvite !== false && meetingPrefs.autoSend()) {
      try { await result.openMail(); summary += `. The invitation to ${emails.join(", ")} is open in your mail app to send; save the .ics invitation to attach it`; }
      catch { summary += `. Couldn’t open your mail app: copy the invitation from the event instead`; }
    } else {
      summary += `. An invitation to ${emails.join(", ")} is ready to send`;
    }
    result.summary = summary;
  }
  return result;
}

/** The agenda: written by the person's AI provider from the workspace when there is one, else the topic as a line. */
export async function writeAgenda(request: Pick<MeetingRequest, "title" | "topic">): Promise<string> {
  const plain = request.topic ? "• " + capitalizeFirst(request.topic) : "";
  if (!request.topic) return plain;
  try {
    const loaders = import.meta.glob("../ai/ai.ts");
    const load = loaders["../ai/ai.ts"];
    if (!load) return plain;
    const mod = (await load()) as { askModel?: (prompt: string, o?: { system?: string }) => Promise<unknown> };
    if (typeof mod.askModel !== "function") return plain;
    const ws = useWorkspace.getState().ws;
    const words = request.topic.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
    const related = ws.notes.filter((n) => words.some((w) => (n.title + " " + n.blocks.map((b) => b.text).join(" ")).toLowerCase().includes(w))).slice(0, 4)
      .map((n) => `# ${n.title}\n${n.blocks.map((b) => b.text).filter(Boolean).join("\n").slice(0, 1200)}`).join("\n\n");
    const tasks = ws.tasks.filter((t) => t.status !== "done" && words.some((w) => t.title.toLowerCase().includes(w))).slice(0, 8).map((t) => "- " + t.title).join("\n");
    const system = "You write short meeting agendas. Reply with 3 to 6 plain lines, each starting with \"• \", no title, no prose.";
    const prompt = `Meeting: ${request.title}\nTopic: ${request.topic}\n\nFrom the workspace:\n${related || "(no related pages)"}\n${tasks ? "\nOpen tasks:\n" + tasks : ""}`;
    const reply = await Promise.race([mod.askModel(prompt, { system }), new Promise<null>((r) => setTimeout(() => r(null), 20_000))]);
    const text = typeof reply === "string" ? reply : reply && typeof reply === "object" && "text" in reply ? String((reply as { text: unknown }).text) : "";
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => (l.startsWith("•") ? l : "• " + l.replace(/^[-*\d.)\s]+/, ""))).slice(0, 8);
    return lines.length ? lines.join("\n").slice(0, 1500) : plain;
  } catch { return plain; }
}

export type SetUpOutcome =
  | { kind: "needAddresses"; names: string[]; reply: string; request: MeetingRequest }
  | { kind: "failed"; reply: string }
  | { kind: "done"; reply: string; result: ScheduleResult; request: MeetingRequest };

/**
 * Sets up a meeting asked for in plain words (core `parseMeetingRequest`): looks up addresses, picks a free time when only
 * a day was said, writes the agenda, adds the event with the call link and alert, and opens the invitation.
 * When an address is missing it asks for it (`needAddresses`); answer with `fillAddresses(request, text)` and call again.
 */
export async function setUpMeeting(request: MeetingRequest): Promise<SetUpOutcome> {
  const r: MeetingRequest = { ...request, people: request.people.map((p) => ({ ...p })) };
  // a channel ("with #launch") means everyone in it
  const expanded = expandChannels(r.people);
  if (expanded.unknown.length) return { kind: "failed", reply: `I can't find the channel ${expanded.unknown.join(", ")}. ${expanded.hint}` };
  r.people = expanded.guests.map((p) => ({ ...p }));
  const known = meetingPrefs.people();
  const learned: Record<string, string> = {};
  for (const p of r.people) {
    if (p.email && p.name) learned[p.name.toLowerCase()] = p.email;
    // someone in your workspaces first, then people met with before
    else if (!p.email && p.name) { const e = workspaceAddress(p.name) ?? addressFor(p.name, known); if (e) p.email = e; }
  }
  meetingPrefs.remember(learned);
  const missing = missingAddresses(r);
  if (missing.length) {
    return { kind: "needAddresses", names: missing, request: r, reply: `What’s the email address for ${missing.join(" and ")}? Type it and I’ll send the invitation.` };
  }
  const minutes = Math.max(5, Math.round((r.end.getTime() - r.start.getTime()) / 60_000));
  if (!r.hasTime) {
    const day = new Date(r.start); day.setHours(0, 0, 0, 0);
    const next = new Date(day); next.setDate(next.getDate() + 1);
    await useEvents.getState().ensureRange(day, next).catch(() => {});
    const p = usePrefs.getState();
    const own = useEvents.getState().freeSlots(day, minutes);
    const slots = own.length ? own : freeSlotsIn(useEvents.getState().between(day, next), day, minutes, p.workStart, p.workEnd);
    const slot = slots.find(([s, e]) => s.getTime() > Date.now() && e.getTime() - s.getTime() >= minutes * 60_000);
    if (!slot) return { kind: "failed", reply: `No free ${minutes} minutes in working hours that day. Say a time, like “at 3”.` };
    r.start = slot[0];
    r.end = new Date(slot[0].getTime() + minutes * 60_000);
  }
  const kind = linkKindFrom(r.platform) ?? undefined;
  const agenda = await writeAgenda(r);
  const people = r.people.map(personLabel);
  const result = await scheduleMeeting({ title: r.title, start: r.start, end: r.end, attendees: people, agenda, kind });
  if (result.failed) return { kind: "failed", reply: result.summary };
  const when = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "short" }).format(r.start) + ", " + formatTime(r.start) + "–" + formatTime(r.end);
  let reply = `Set up “${r.title}” on ${when} with ${people.join(", ")}.`;
  if (result.link) reply += `\nCall: ${result.link}`;
  const wanted = kind ?? meetingPrefs.kind();
  if (!result.link && wanted !== "none" && wanted !== "jitsi") reply += `\nNo ${linkKindTitle(wanted)} link yet: paste your meeting room link in Settings › Meetings.`;
  reply += `\nAlert ${meetingPrefs.lead()} minutes before.`;
  if (result.invited.length) reply += meetingPrefs.autoSend() ? "\nThe invitation is open in your mail app to send." : "\nThe invitation is ready to send.";
  if (result.missing.length) reply += `\nNo email address for ${result.missing.join(", ")}: not invited.`;
  return { kind: "done", reply, result, request: r };
}

/** The answer to "What's Jems's email?": fills the missing addresses in order, extra addresses become more people. */
export function fillAddresses(request: MeetingRequest, emails: string[]): MeetingRequest {
  const found = [...emails];
  const people: MeetingPerson[] = request.people.map((p) => (!p.email && found.length ? { ...p, email: found.shift()! } : { ...p }));
  return { ...request, people: [...people, ...found.map((email) => ({ email }))] };
}
