// A meeting asked for in plain words, typed or spoken:
// "set up a meeting tomorrow at 3 with Jems for 30 min, briefing about the next launch". (Sources/PlumeCore/MeetingRequest.swift)

import { addSeconds, startOfDay } from "./dates";
import { DateReader, parseQuickAdd } from "./quickAdd";
import { allMatches, capitalizeFirst, regexTest, trimChars, trimSpaces } from "./text";

/** Someone to invite: a name, an address, or both. */
export interface MeetingPerson { name?: string; email?: string }

/** "Jems <jems@example.com>", "jems@example.com" or "Jems". */
export function personLabel(p: MeetingPerson): string {
  if (p.name !== undefined && p.email !== undefined) return `${p.name} <${p.email}>`;
  if (p.email !== undefined) return p.email;
  if (p.name !== undefined) return p.name;
  return "";
}

export interface MeetingRequest {
  title: string;
  start: Date;
  end: Date;
  /** False when no time was said: the caller picks a free one on `start`'s day. */
  hasTime: boolean;
  people: MeetingPerson[];
  /** What it is about, from "about …", "regarding …" or "to discuss …"; empty if not said. */
  topic: string;
  /** Where the call is, if said: "teams", "zoom", "meet" or "jitsi" ("on Teams", "over Zoom", "via Google Meet"). */
  platform?: string;
}

/** People with no address yet. */
export function missingAddresses(r: MeetingRequest): string[] {
  return r.people.filter((p) => p.email === undefined).map((p) => p.name).filter((n): n is string => n !== undefined);
}

// The more specific words first, so "a meeting … briefing about the launch" is a briefing.
const KINDS = ["briefing", "stand-up", "standup", "sync", "check-in", "catch-up", "catch up", "one-on-one", "1:1",
  "review", "interview", "demo", "kickoff", "kick-off", "meeting", "call"];

const EMAIL = String.raw`[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}`;

// Words that end a name after "with".
const STOPS = new Set(["for", "about", "regarding", "re", "to", "at", "on", "in", "from", "by", "tomorrow", "today",
  "tonight", "next", "this", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "mon", "tue", "wed",
  "thu", "fri", "sat", "sun", "briefing", "meeting", "call", "sync", "review", "demo", "interview", "kickoff", "and", "the",
  "a", "an", "so", "please", "who", "whose", "email", "mail", "is", "on", "via", "over", "teams", "zoom", "meet", "jitsi"]);

const VERBS = new Set(["with", "invite", "inviting", "include", "add", "ask", "cc"]);

/** Reads a request to set up a meeting, or null when the text is not one. */
export function parseMeetingRequest(input: string, now: Date = new Date()): MeetingRequest | null {
  const text = " " + input.trim() + " ";
  const lower = text.toLowerCase();
  const kind = KINDS.find((k) => regexTest(String.raw`\b${k}\b`, lower, ""));
  if (kind === undefined) return null;
  const emails = matches(EMAIL, text).map((e) => e.toLowerCase());
  const hasWith = regexTest(String.raw`\bwith\b`, lower, "");
  const asks = regexTest(String.raw`\b(set\s*up|schedule|book|arrange|organi[sz]e|plan|create|add|invite|put|need|have|start|make)\b`, lower, "");
  if (!(hasWith || emails.length > 0) || !(asks || trimSpaces(lower).startsWith(kind))) return null;

  const people = findPeople(text, emails);
  if (people.length === 0) return null;
  const topic = findTopic(text);

  // The date and time, read the way Quick Add reads them; meetings are 30 minutes unless said.
  const reader = new DateReader(now);
  const hasTime = reader.time(text) !== null;
  const draft = parseQuickAdd(text, now, 30);
  let start = draft.start ?? now;
  let end = draft.end ?? addSeconds(start, 1800);
  if (!hasTime) {
    // only a day (or nothing): the caller fits it into free time that day
    start = reader.day(text)?.date ?? startOfDay(now);
    const minutes = durationMinutes(text);
    end = addSeconds(start, minutes !== null ? minutes * 60 : 1800);
  }

  const names = people.map((p) => p.name ?? p.email ?? "").filter((n) => n !== "");
  const noun = kind.replace(/\s+|-/g, "-");
  const title = topic !== ""
    ? capitalizeFirst(topic) + " " + (noun === "meeting" ? "meeting" : noun)
    : capitalizeFirst(noun) + " with " + names.join(", ");
  const request: MeetingRequest = { title, start, end, hasTime, people, topic };
  const said = captures(String.raw`\b(?:on|over|via|using|in)\s+(?:microsoft\s+|ms\s+)?(teams|zoom|google\s+meet|meet|jitsi)\b`, text)[0]?.[0];
  if (said !== undefined) {
    const low = said.toLowerCase();
    request.platform = low.includes("meet") ? "meet" : low;
  }
  return request;
}

/** Finds addresses in a follow-up such as "jems is jems@example.com" or just "jems@example.com". */
export function emailsIn(text: string): string[] { return matches(EMAIL, text).map((e) => e.toLowerCase()); }

function findPeople(text: string, emails: string[]): MeetingPerson[] {
  const people: MeetingPerson[] = [];
  const paired = new Set<string>();
  // "Jems <jems@x.com>", "Jems (jems@x.com)", "Jems jems@x.com", "Jems at jems@x.com", "Jems: jems@x.com"
  const pair = String.raw`([A-Za-z][A-Za-z'’.-]*(?:\s+[A-Z][A-Za-z'’.-]*)?)\s*(?:[<(]|,|:|-|\s(?:at|is|email|mail)\s)?\s*(` + EMAIL + String.raw`)\s*[>)]?`;
  for (const groups of captures(pair, text)) {
    if (groups.length !== 2) continue;
    const email = groups[1].toLowerCase();
    // "with jems" or "invite sam": keep only the name words
    const all = groups[0].split(" ").filter(Boolean);
    let skip = 0;
    while (skip < all.length && (STOPS.has(all[skip].toLowerCase()) || VERBS.has(all[skip].toLowerCase()))) skip++;
    const words = all.slice(skip);
    if (words.length === 0 || words.some((w) => STOPS.has(w.toLowerCase())) || paired.has(email)) {
      if (!paired.has(email)) { people.push({ email }); paired.add(email); }
      continue;
    }
    people.push({ name: words.map(capitalizeFirst).join(" "), email });
    paired.add(email);
  }
  // names after "with": "with Jems", "with Sam and Priya", "with Sam, Priya and Lee"
  const after = captures(String.raw`\bwith\s+(.+)$`, text)[0]?.[0];
  if (after !== undefined) {
    const names: string[] = [];
    let current: string[] = [];
    for (const raw of after.split(/[ \t   -   　]/).filter(Boolean)) {
      const word = trimChars(raw, `,.;!?<>()"'`);
      const low = word.toLowerCase();
      if (word.includes("@") || low === "and" || raw.endsWith(",")) {
        if (!word.includes("@") && low !== "and" && word !== "") current.push(word);
        if (current.length > 0) names.push(current.join(" "));
        current = [];
        continue;
      }
      if (STOPS.has(low) || /^\p{N}/u.test(word)) break;
      // a channel: "#launch" is one name on its own
      if (word.startsWith("#")) {
        if (current.length > 0) names.push(current.join(" "));
        current = [];
        if (Array.from(word).length > 1) names.push(low);
        continue;
      }
      current.push(word);
      if (current.length === 2) { names.push(current.join(" ")); current = []; }
    }
    if (current.length > 0) names.push(current.join(" "));
    for (const name of names) {
      const display = name.split(" ").filter(Boolean).map(capitalizeFirst).join(" ");
      const first = (display.split(" ")[0] ?? "").toLowerCase();
      // already known from a pair, by full or first name
      const known = people.some((p) => {
        if (p.name === undefined) return false;
        const n = p.name.toLowerCase();
        return n === display.toLowerCase() || n.startsWith(first + " ") || n === first;
      });
      if (known) continue;
      people.push({ name: display });
    }
  }
  for (const email of emails) {
    if (!paired.has(email) && !people.some((p) => p.email === email)) people.push({ email });
  }
  return people;
}

function findTopic(text: string): string {
  const pattern = String.raw`\b(?:about|regarding|re:|to discuss|to talk about|to go over|on the topic of)\s+(?:the\s+)?(.+?)(?=\s+(?:with|at\s+\d|tomorrow|today|tonight|for\s+\d|(?:on|over|via|using|in)\s+(?:microsoft\s+|ms\s+)?(?:teams|zoom|google\s+meet|meet|jitsi)|on\s+(?:mon|tue|wed|thu|fri|sat|sun)|next\s+(?:week|mon|tue|wed|thu|fri|sat|sun))\b|[.,!?;]|\s*$)`;
  const found = captures(pattern, text)[0]?.[0];
  return found === undefined ? "" : found.trim();
}

function durationMinutes(text: string): number | null {
  const g = captures(String.raw`\bfor\s+(\d+(?:\.\d+)?)\s*(m|min|mins|minutes?|h|hr|hrs|hours?)\b`, text)[0];
  if (!g) return null;
  const value = Number(g[0]);
  if (!Number.isFinite(value)) return null;
  return Math.trunc(g[1].toLowerCase().startsWith("h") ? value * 60 : value);
}

function matches(pattern: string, text: string): string[] { return allMatches(pattern, text).map((m) => m.groups[0] as string); }
function captures(pattern: string, text: string): string[][] {
  return allMatches(pattern, text).map((m) => m.groups.slice(1).map((g) => g ?? ""));
}
