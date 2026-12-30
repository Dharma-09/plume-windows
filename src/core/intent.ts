// What a line typed (or said) to Plume AI asks for, read by rules so it works without a model:
// a task ("add task for tomorrow 12 pm drink water", "remind me to call mom at 6"),
// or something on the calendar ("I have an interview on Dec 23 at 3 pm", "dentist friday 10am").
// Meetings with people are read by `parseMeetingRequest` first. (Sources/PlumeCore/Intent.swift)

import { parseQuickAdd } from "./quickAdd";
import { rx, regexTest } from "./text";

/** `task`: the text as Quick Add should read it, title with its date and time. `event`: the event as Quick Add should read it. */
export interface Intent { kind: "task" | "event"; text: string }

const TASK_LEADS = [
  String.raw`^(please\s+)?(can you\s+)?(add|create|make|new|put)\s+(a\s+|an\s+|new\s+)?(task|to-?do|todo)s?(\s+(for|to|on)\b|\s*:)?\s*`,
  String.raw`^(task|to-?do|todo)\s*[:\-]?\s*`,
  String.raw`^(please\s+)?remind\s+me\s+(to\s+)?`,
  String.raw`^(please\s+)?(add|put)\s+`, // "add drink water to my tasks" (only with the "to my tasks" ending, below)
];
const TASK_TAIL = String.raw`\s+to\s+(my\s+)?(tasks?|to-?do(\s+list)?|list)$`;

const EVENT_LEADS = [
  String.raw`^(please\s+)?(add|create|make|put|schedule|book|mark|block)\s+(an?\s+)?(event|appointment)?\s*(for|on|:)?\s*`,
  String.raw`^(i\s+have|i've\s+got|i\s+got|there\s+is|there's|i'm\s+having|we\s+have)\s+(an?\s+|my\s+|the\s+)?`,
];
const THINGS = String.raw`\b(interview|appointment|dentist|doctor|doctor's|meeting|call|flight|exam|test|class|lecture|dinner|lunch|breakfast|party|wedding|birthday|concert|game|match|gym|workout|haircut|visit|trip|event|presentation|demo|standup|session|webinar|conference|deadline)\b`;

/** The original text after a lead that matches the lowercased text. */
function strip(low: string, original: string, pattern: string): string | null {
  const m = rx(pattern, "").exec(low);
  if (!m) return null;
  return original.slice(m.index + m[0].length).replace(/^[ \t]+|[ \t]+$/g, "");
}

/** Reads what the line asks for, or null when it is neither a task nor something on the calendar. */
export function classifyIntent(text: string, now: Date = new Date()): Intent | null {
  const clean = text.replace(/^[\s.!?]+|[\s.!?]+$/g, "");
  const low = clean.toLowerCase();
  if (!low) return null;

  // tasks: said outright
  const rest = strip(low, clean, TASK_LEADS[0]) ?? strip(low, clean, TASK_LEADS[1]) ?? strip(low, clean, TASK_LEADS[2]);
  if (rest !== null && rest !== "") return { kind: "task", text: rest };
  if (regexTest(TASK_TAIL, low, "")) {
    const lead = strip(low, clean, TASK_LEADS[3]);
    if (lead !== null) {
      const title = lead.replace(new RegExp(TASK_TAIL, "i"), "");
      if (title) return { kind: "task", text: title };
    }
  }

  // the calendar: something happening at a time
  const onCalendar = regexTest(String.raw`\b(on|to|in)\s+(my\s+)?calendar\b`, low, "");
  let body: string | null = null;
  const said = strip(low, clean, EVENT_LEADS[1]);
  if (said !== null) body = said;
  else {
    const added = strip(low, clean, EVENT_LEADS[0]);
    if (added !== null && (onCalendar || regexTest(THINGS, low, ""))) body = added;
    else if (regexTest(THINGS, low, "")) body = clean;
  }
  if (body !== null) {
    body = body
      .replace(/\s*\b(on|to|in)\s+(my\s+)?calendar\b/gi, "")
      .replace(/\s*,?\s*(set|add|with)\s+(a\s+)?(notification|reminder|alert)s?\b.*$/gi, "")
      .replace(/^[ \t]+|[ \t]+$/g, "");
    // only when it says when
    const draft = parseQuickAdd(body, now);
    if (draft.whenSaid && draft.title) return { kind: "event", text: body };
  }
  return null;
}
