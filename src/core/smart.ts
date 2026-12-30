// Reads a sentence such as "I have a meeting tomorrow with Jam at 3" and decides what it is: something to add (an event
// or a to-do) or a question about your days (Sources/Plume/Smart.swift). Only the rules and the model-reply handling
// live here; calling a model is the app's business (see `smartExtractPrompt` and `smartDraftFromModel`).

import { addSeconds, makeDate, tryParseDate } from "./dates";
import { formatWeekdayWide } from "./format";
import { makeDraft, parseQuickAdd, type Draft } from "./quickAdd";
import { regexTest, trimSpaces } from "./text";

/** Words that start a question rather than a plan. */
export const QUESTION_LEADS = ["what", "when", "where", "who", "how", "is ", "am i", "do i", "does", "are ", "next", "find", "search", "show", "any ", "list"];

/** True when the text reads as a question about your days rather than something to add. */
export function looksLikeQuestion(text: string): boolean {
  const q = trimSpaces(text.toLowerCase());
  return QUESTION_LEADS.some((lead) => q.startsWith(lead)) || q.endsWith("?");
}

/** Plain rules: a sentence that names a day or a time, or says "remind me", is a plan. Null when it is not. */
export function smartRules(text: string, defaultMinutes = 60, now: Date = new Date()): Draft | null {
  const q = text.toLowerCase();
  const draft = parseQuickAdd(text, now, defaultMinutes);
  const saysWhen = regexTest(String.raw`\b(today|tonight|tomorrow|mon|tue|wed|thu|fri|sat|sun|next|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|noon|midnight|morning|afternoon|evening|\d{1,2}(:\d{2})?\s*(am|pm)|at \d{1,2}|o'?clock|in \d+ (min|hour|day))`, q, "");
  if (draft.title === "" || !(saysWhen || draft.isReminder)) return null;
  return draft;
}

/** What a sentence is: "question", or "add" with the draft (rules only; see `smartDraftFromModel` for the model's reading). */
export function smartUnderstand(text: string, defaultMinutes = 60, now: Date = new Date()): { kind: "question" } | { kind: "add"; draft: Draft } {
  if (looksLikeQuestion(text)) return { kind: "question" };
  const draft = smartRules(text, defaultMinutes, now);
  return draft ? { kind: "add", draft } : { kind: "question" };
}

const pad = (n: number): string => String(n).padStart(2, "0");
/** ISO-8601 in local time with its offset, without fractions: "2026-12-16T10:20:00+05:30". */
export function localISO(d: Date): string {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
}

/** The system prompt that asks a model to turn one sentence into a calendar entry (reply: JSON only). */
export function smartExtractPrompt(now: Date = new Date()): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return `You turn one sentence into a calendar entry. Reply with JSON only, no prose:
{"kind":"event"|"reminder"|"none","title":string,"start":ISO-8601 local time or null,"end":ISO-8601 or null,
 "allDay":bool,"location":string or null,"alertMinutes":int or null}
Title: short, capitalised, keep names ("Meeting with Jam"). A bare hour like "at 3" means the next sensible daytime hour (3 PM). "remind me", "todo", "don't forget" mean kind reminder. A question or chit-chat is kind none.
Now is ${localISO(now)} (${formatWeekdayWide(now)}), time zone ${zone}.`;
}

/** The first JSON object in a model's reply (from the first "{" to the last "}"), or null. */
export function extractJsonObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end < 0 || start >= end) return null;
  try {
    const v: unknown = JSON.parse(text.slice(start, end + 1));
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch { return null; }
}

/** A model's date: ISO with a zone, or local "yyyy-MM-dd'T'HH:mm[:ss]" / "yyyy-MM-dd". */
function parseModelDate(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const withZone = tryParseDate(value);
  if (withZone) return withZone;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(value);
  if (!m) return null;
  return makeDate(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0));
}

/**
 * Turns a model's JSON reply into a Draft; Quick Add's own reading of the sentence fills what the model left out and
 * corrects a date the model put in the past. Null when the model says it is not an entry.
 */
export function smartDraftFromModel(reply: string, text: string, defaultMinutes = 60, now: Date = new Date()): Draft | null {
  const json = extractJsonObject(reply);
  const kind = json?.kind;
  if (!json || typeof kind !== "string" || kind === "none") return null;
  const fallback = parseQuickAdd(text, now, defaultMinutes);
  const title = typeof json.title === "string" && json.title !== "" ? json.title : fallback.title;
  const draft = makeDraft(title);
  draft.isReminder = kind === "reminder";
  draft.allDay = typeof json.allDay === "boolean" ? json.allDay : false;
  draft.start = parseModelDate(json.start) ?? fallback.start;
  const end = parseModelDate(json.end);
  if (end) draft.end = end;
  else if (!(draft.isReminder || draft.allDay) && draft.start) draft.end = addSeconds(draft.start, defaultMinutes * 60);
  const location = typeof json.location === "string" && json.location !== "" ? json.location : fallback.location;
  if (location !== undefined) draft.location = location;
  const alert = typeof json.alertMinutes === "number" && Number.isInteger(json.alertMinutes) ? json.alertMinutes : fallback.alertMinutes;
  if (alert !== undefined) draft.alertMinutes = alert;
  if (fallback.calendarHint !== undefined) draft.calendarHint = fallback.calendarHint;
  if (fallback.repeats !== undefined) draft.repeats = fallback.repeats;
  if (fallback.url !== undefined) draft.url = fallback.url;
  // a model that slips a day into the past is corrected to the parser's reading
  if (draft.start && draft.start.getTime() < now.getTime() - 3_600_000 && fallback.start && fallback.start.getTime() > now.getTime()) {
    draft.start = fallback.start;
    draft.end = fallback.end;
  }
  return draft;
}
