// Ask Plume (Brain in Ask.swift): plain rules answer the common questions about your days, offline; when a model is
// picked in Settings › Plume AI it words the answer from your schedule. A plan ("I have a meeting tomorrow with Jam at 3")
// is added straight away, with Undo.

import { addDays, dayTitle, dueText, formatTime, formatWeekdayDayMonthShort, sortTasks, startOfDay, tryParseDate, whenText } from "@/core";
import { usePrefs } from "@/store/prefs";
import { useWorkspace } from "@/store/workspace";
import { useEvents } from "@/store/events";
import { complete, isReady, understand } from "./ai";
import { addDraft, freeSlots, items, loadDays, rulesCalendar } from "./calendar";
import { answer, answerByRules, type Answer } from "./rules";

export type { Answer } from "./rules";

export async function brainAsk(question: string): Promise<Answer> {
  // a plan is added straight away, with Undo
  // "add lunch with Sam tomorrow at 1": the verb is the command, not part of the title
  const u = await understand(question.replace(/^\s*(please\s+)?(add|schedule|book|create|new event)\s+(?=\S)/i, ""));
  if (u.kind === "add") {
    const r = await addDraft(u.draft);
    if (r.ok) return answer(`Added “${u.draft.title}”, ${whenText(u.draft).toLowerCase()}. ${r.note}.`, { added: true, byModel: isReady() });
    return answer(r.error, { draft: u.draft });
  }
  await loadDays(startOfDay(new Date()), 14);
  const rule = answerByRules(question, rulesCalendar, { defaultMinutes: usePrefs.getState().defaultMinutes });
  if (!isReady() || rule.draft) return rule;
  const now = new Date();
  const system = `You are Plume, a calendar assistant on the user's PC. Answer in one to three short sentences, friendly and exact. Use only the schedule given. Times are local. Now is ${new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "short" }).format(now)}.`;
  const prompt = `Schedule for the next 14 days:\n${schedule()}\n\nOpen to-dos:\n${todos()}\n\nFree time today and tomorrow:\n${freeText()}\n\nQuestion: ${question}`;
  try {
    return { ...rule, text: await complete(system, prompt), byModel: true };
  } catch (e) {
    return { ...rule, text: `${rule.text}\n(${e instanceof Error ? e.message : String(e)})` };
  }
}

function todos(): string {
  const open = sortTasks(useWorkspace.getState().ws.tasks.filter((t) => t.status !== "done")).slice(0, 30);
  const list = open.map((t) => { const due = tryParseDate(t.due); return `- ${t.title}${due ? ` (due ${dueText(due, t.hasTime)})` : ""}`; });
  return list.length === 0 ? "(none)" : list.join("\n");
}

/** The days ahead as plain lines, for the model. */
export function schedule(days = 14): string {
  const start = startOfDay(new Date());
  const list = items(start, addDays(start, days));
  if (list.length === 0) return "(nothing)";
  const sources = useEvents.getState().sources;
  return list.slice(0, 120).map((e) => {
    const s = new Date(e.start);
    const when = e.allDay ? "all day" : `${formatTime(s)}–${formatTime(new Date(e.end))}`;
    const cal = sources.find((x) => x.id === e.calendarId)?.name ?? e.calendarId;
    return `- ${formatWeekdayDayMonthShort(s)} ${when}: ${e.title}${e.location ? ` @ ${e.location}` : ""}${e.callLink ? " (video call)" : ""} [${cal}]`;
  }).join("\n");
}

function freeText(): string {
  const today = startOfDay(new Date());
  return [today, addDays(today, 1)].map((day) => {
    const slots = freeSlots(day);
    return `${dayTitle(day)}: ${slots.length === 0 ? "none" : slots.map(([a, b]) => `${formatTime(a)}–${formatTime(b)}`).join(", ")}`;
  }).join("\n");
}
