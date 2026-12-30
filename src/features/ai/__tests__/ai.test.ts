import { describe, expect, it } from "vitest";
import { makeTask, makeWorkspace, makeNote, makeBlock, toISO, type CalEvent, type Workspace } from "@/core";
import {
  AIError, LineParser, SSEParser, claudeRequest, claudeStreamStep, claudeText, cliArguments, cliFailure, cliInput, displayName, httpError, needsSchedule,
  ollamaRequest, ollamaStreamStep, openAIRequest, openAIStreamStep, openAIText, resolveBaseURL, resolveModel,
} from "../providers";
import { answerByRules, computeFreeSlots, dayIn, minutesIn, roundUp, type RulesCalendar } from "../rules";
import { dateTime, noteMarkdown, plainAccess, quickTask, runTool, text, type ToolCalendar } from "../tools";
import { mcpConfiguration, outlookFeed, validWebhook, webhookBody } from "../connections";
import { blocksPrompt, continuePrompt, editPrompt } from "../writingPrompts";
import { Transcript, speechProblem } from "../dictation";

// ---------------- providers ----------------

describe("provider settings", () => {
  it("uses defaults for empty model and address", () => {
    expect(resolveModel("claude", "  ")).toBe("claude-opus-5-5");
    expect(resolveModel("openAI", "gpt-5")).toBe("gpt-5");
    expect(resolveBaseURL("openAI", "https://x.test/v1/")).toBe("https://x.test/v1");
    expect(resolveBaseURL("ollama", "")).toBe("http://localhost:11434");
    // Gemini and Grok always use their own address
    expect(resolveBaseURL("gemini", "https://evil.test")).toBe("https://generativelanguage.googleapis.com/v1beta/openai");
  });
  it("names the model, or the provider for CLIs", () => {
    expect(displayName({ provider: "claude", model: "claude-opus-5-5", baseURL: "" })).toBe("claude-opus-5-5");
    expect(displayName({ provider: "codex", model: "o3", baseURL: "" })).toBe("Codex");
  });
});

describe("request builders", () => {
  it("builds a Claude request with effort and fallback for new models", () => {
    const r = claudeRequest({ model: "claude-opus-5-5", key: "k", system: "S", messages: [{ role: "user", content: "hi" }] });
    expect(r.url).toBe("https://api.anthropic.com/v1/messages");
    expect(r.headers!["x-api-key"]).toBe("k");
    expect(r.headers!["anthropic-version"]).toBe("2026-10-21");
    expect(r.headers!["anthropic-beta"]).toBe("server-side-fallback-2026-07-01");
    const body = JSON.parse(r.body!);
    expect(body).toMatchObject({ model: "claude-opus-5-5", max_tokens: 4000, system: "S", output_config: { effort: "low" }, fallbacks: "default" });
  });
  it("leaves effort out for older models and adds tools in Claude's shape", () => {
    const r = claudeRequest({ model: "claude-3-haiku", key: "k", system: "S", messages: [], tools: [{ name: "t", description: "d", schema: { type: "object" } }], stream: true });
    const body = JSON.parse(r.body!);
    expect(body.output_config).toBeUndefined();
    expect(r.headers!["anthropic-beta"]).toBeUndefined();
    expect(body.tools).toEqual([{ name: "t", description: "d", input_schema: { type: "object" } }]);
    expect(body.stream).toBe(true);
  });
  it("builds OpenAI-shaped requests with function tools and JSON mode", () => {
    const r = openAIRequest({ baseURL: "https://api.openai.com/v1", model: "m", key: "sk", messages: [], tools: [{ name: "t", description: "d", schema: {} }], json: true });
    expect(r.url).toBe("https://api.openai.com/v1/chat/completions");
    expect(r.headers!.Authorization).toBe("Bearer sk");
    const body = JSON.parse(r.body!);
    expect(body.tools[0]).toEqual({ type: "function", function: { name: "t", description: "d", parameters: {} } });
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(openAIRequest({ baseURL: "http://localhost:1234/v1", model: "m", key: null, messages: [] }).headers!.Authorization).toBeUndefined();
  });
  it("builds Ollama's chat request", () => {
    const body = JSON.parse(ollamaRequest({ baseURL: "http://localhost:11434", model: "llama3.2", system: "S", prompt: "P", json: true }).body!);
    expect(body).toMatchObject({ model: "llama3.2", stream: false, format: "json", options: { temperature: 0.2 } });
    expect(body.messages).toEqual([{ role: "system", content: "S" }, { role: "user", content: "P" }]);
  });
});

describe("reading replies", () => {
  it("joins Claude's text blocks and reports refusals", () => {
    expect(claudeText({ content: [{ type: "thinking" }, { type: "text", text: "a" }, { type: "text", text: "b" }] })).toBe("ab");
    expect(() => claudeText({ stop_reason: "refusal", content: [] })).toThrow("Claude declined that request.");
    expect(() => claudeText({ content: [] })).toThrow("Claude sent nothing back.");
  });
  it("reads OpenAI's message", () => {
    expect(openAIText({ choices: [{ message: { content: "hi" } }] })).toBe("hi");
    expect(() => openAIText({})).toThrow(AIError);
  });
  it("words HTTP errors with the hint", () => {
    expect(httpError(401, '{"error":{"message":"invalid x-api-key"}}', "Check your key.").message).toBe("invalid x-api-key. Check your key.");
    expect(httpError(500, "oops", "Hint.").message).toBe("HTTP 500. Hint.");
  });
});

describe("streaming", () => {
  it("parses SSE across chunk boundaries", () => {
    const p = new SSEParser();
    const a = p.push("event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"Hel");
    expect(a).toEqual([]);
    const b = p.push("lo\"}}\n\n: ping\n\nevent: message_stop\r\ndata: {\"type\":\"message_stop\"}\r\n\r\n");
    expect(b.map((e) => claudeStreamStep(e))).toEqual([{ text: "Hello" }, { done: true }]);
  });
  it("joins multi-line data and flushes at the end", () => {
    const p = new SSEParser();
    expect(p.push("data: a\ndata: b")).toEqual([]);
    expect(p.end()).toEqual([{ event: "message", data: "a\nb" }]);
  });
  it("reads OpenAI deltas and [DONE]", () => {
    const p = new SSEParser();
    const steps = p.push('data: {"choices":[{"delta":{"content":"Hi"}}]}\n\ndata: {"choices":[{"delta":{}}]}\n\ndata: [DONE]\n\n').map(openAIStreamStep);
    expect(steps).toEqual([{ text: "Hi" }, {}, { done: true }]);
    expect(openAIStreamStep({ event: "message", data: '{"error":{"message":"bad"}}' })).toEqual({ error: "bad" });
  });
  it("reads Claude errors and refusals", () => {
    expect(claudeStreamStep({ event: "error", data: '{"type":"error","error":{"message":"overloaded"}}' })).toEqual({ error: "overloaded" });
    expect(claudeStreamStep({ event: "message_delta", data: '{"type":"message_delta","delta":{"stop_reason":"refusal"}}' }).error).toBeTruthy();
  });
  it("reads Ollama's lines", () => {
    const p = new LineParser();
    const lines = [...p.push('{"message":{"content":"a"},"done":false}\n{"message":{"content":"b"'), ...p.push('},"done":true}\n')];
    expect(lines.map(ollamaStreamStep)).toEqual([{ text: "a", done: undefined }, { text: "b", done: true }]);
  });
});

describe("command-line assistants", () => {
  it("runs Codex as a read-only filter reading stdin", () => {
    const args = cliArguments("codex", "");
    expect(args[0]).toBe("exec");
    expect(args).toContain("read-only");
    expect(args[args.length - 1]).toBe("-");
  });
  it("adds a checked model to Claude Code", () => {
    expect(cliArguments("claude", "sonnet")).toEqual(["-p", "--output-format", "text", "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--disable-slash-commands", "--model", "sonnet"]);
    expect(() => cliArguments("claude", "a b; rm")).toThrow("Check the model name");
  });
  it("puts the guard and system prompt before the prompt", () => {
    expect(cliInput("SYS", "Q")).toBe("Respond only with the requested text. Do not run tools, access files or take external actions.\nSYS\n\nQ");
  });
  it("classifies failures", () => {
    expect(cliFailure("Codex", "error: unexpected argument '--ephemeral'", false).message).toBe("Update Codex to the latest version and try again.");
    expect(cliFailure("Codex", "Not logged in", false).kind).toBe("notSetUp");
    expect(cliFailure("Codex", "anything", true).kind).toBe("notSetUp");
    expect(cliFailure("Claude Code", "Usage limit reached", false).message).toContain("usage limit");
    expect(cliFailure("Claude Code", "boom", false).message).toBe("Claude Code couldn’t finish. Check your sign-in, model and network.");
  });
  it("knows when a question needs the schedule", () => {
    expect(needsSchedule("what's on my calendar tomorrow")).toBe(true);
    expect(needsSchedule("write a haiku about rain")).toBe(false);
  });
});

// ---------------- rules ----------------

const NOW = new Date(2026, 11, 16, 10, 7); // Wednesday 16 Dec 2026, 10:07
const ev = (id: string, title: string, s: Date, e: Date, more: Partial<CalEvent> = {}): CalEvent =>
  ({ id, calendarId: "local", title, start: toISO(s), end: toISO(e), allDay: false, color: "#007aff", ...more });
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m);

function fakeCalendar(events: CalEvent[]): RulesCalendar {
  const over = (a: Date, b: Date) => events.filter((e) => new Date(e.start) < b && new Date(e.end) > a).sort((x, y) => x.start.localeCompare(y.start));
  return {
    items: over,
    freeSlots: (day, minutes) => computeFreeSlots(events, day, minutes, 9, 17, NOW),
    search: (t) => events.filter((e) => e.title.toLowerCase().includes(t.trim().toLowerCase())),
    conflicts: (a, b) => over(a, b).filter((e) => !e.allDay),
  };
}

describe("free time", () => {
  it("rounds now up to the quarter hour", () => {
    expect(roundUp(new Date(2026, 0, 1, 10, 7, 33)).getMinutes()).toBe(15);
    expect(roundUp(new Date(2026, 0, 1, 10, 45, 0)).getMinutes()).toBe(45);
  });
  it("finds stretches between events inside working hours, never before now", () => {
    const events = [ev("1", "Standup", at(16, 11), at(16, 11, 30)), ev("2", "Lunch", at(16, 12, 30), at(16, 13, 30))];
    const slots = computeFreeSlots(events, at(16, 0), 30, 9, 17, NOW);
    expect(slots.map(([a, b]) => [a.getHours() * 60 + a.getMinutes(), b.getHours() * 60 + b.getMinutes()])).toEqual([[615, 660], [690, 750], [810, 1020]]);
  });
  it("skips stretches shorter than asked", () => {
    const events = [ev("1", "A", at(17, 9, 20), at(17, 16, 50))];
    expect(computeFreeSlots(events, at(17, 0), 30, 9, 17, NOW)).toEqual([]);
  });
});

describe("answers by rules", () => {
  const events = [
    ev("1", "Dentist", at(18, 9), at(18, 10)),
    ev("2", "Team sync", at(16, 14), at(16, 15), { callLink: "https://meet.jit.si/x" }),
    ev("3", "Lunch with Sam", at(16, 12), at(16, 13)),
  ];
  const cal = fakeCalendar(events);

  it("reads the day a question names", () => {
    expect(dayIn("what's on today", NOW)?.getDate()).toBe(16);
    expect(dayIn("what's on tomorrow", NOW)?.getDate()).toBe(17);
    expect(dayIn("how busy am i", NOW)).toBeNull();
    expect(minutesIn("free for an hour")).toBe(60);
    expect(minutesIn("90 min slot")).toBe(90);
  });
  it("answers what's on a day", () => {
    const a = answerByRules("What's on today?", cal, { now: NOW });
    expect(a.text).toMatch(/^Today: 2 events\. First is Lunch with Sam at /);
    expect(a.items.map((e) => e.id)).toEqual(["3", "2"]);
    expect(answerByRules("what's on tomorrow", cal, { now: NOW }).text).toBe("Nothing on tomorrow. Enjoy it.");
  });
  it("finds the next call", () => {
    const a = answerByRules("Next call", cal, { now: NOW });
    expect(a.text).toMatch(/^Next: Team sync, Today at .*\. It has a call link\.$/);
  });
  it("finds an event by name", () => {
    const a = answerByRules("When is my dentist?", cal, { now: NOW });
    expect(a.text).toMatch(/^Dentist: Friday, December 18 at /);
    expect(answerByRules("when is the moon landing", cal, { now: NOW }).text).toBe("No event matches “the moon landing”.");
  });
  it("lists free time with slots to book", () => {
    const a = answerByRules("When am I free today?", cal, { now: NOW });
    expect(a.slots.length).toBe(3);
    expect(a.text).toMatch(/^Today you have 3 free stretches, [\d.]+ h in all\. Click one to book it\.$/);
  });
  it("offers to add with 'add …' and warns of overlaps", () => {
    const a = answerByRules("add lunch with Priya today at 12", cal, { now: NOW });
    expect(a.draft?.title).toBe("Lunch with Priya");
    expect(a.text).toContain("It overlaps Lunch with Sam.");
  });
  it("sums up how busy a day is", () => {
    expect(answerByRules("how busy is today", cal, { now: NOW }).text).toBe("Today has 2 events, 2.0 h in all, 1 with a call link.");
  });
});

// ---------------- tools ----------------

function workspace(): Workspace {
  const ws = makeWorkspace();
  const t = makeTask("Write report", new Date(2026, 11, 16));
  t.id = "AAAA-1";
  const late = makeTask("Pay rent", new Date(2026, 11, 10));
  late.id = "BBBB-2";
  ws.tasks = [t, late];
  const n = makeNote("Launch plan");
  n.id = "NOTE-1";
  n.blocks = [makeBlock("heading2", "Goals"), makeBlock("todo", "Ship it"), makeBlock("bullet", "Tell people")];
  ws.notes = [n];
  return ws;
}
const noCal: ToolCalendar | null = null;
const parse = (s: string) => JSON.parse(s) as Record<string, any>;

describe("workspace tools", () => {
  it("reads dates the model writes", () => {
    expect(dateTime("2026-12-16")).toEqual([new Date(2026, 11, 16), false]);
    expect(dateTime("2026-12-16T14:30")).toEqual([new Date(2026, 11, 16, 14, 30), true]);
    expect(dateTime("2026-12-16T14:30:00Z")?.[1]).toBe(true);
    expect(dateTime("next week")).toBeNull();
  });
  it("writes JSON with sorted keys", () => {
    expect(text({ b: 1, a: { d: 1, c: 2 } })).toBe('{"a":{"c":2,"d":1},"b":1}');
  });
  it("gets the day with overdue tasks and no calendar", async () => {
    const out = parse(await runTool("get_day", {}, plainAccess(workspace()), noCal, NOW));
    expect(out.date).toBe("2026-12-16");
    expect(out.tasks.map((t: any) => t.title)).toEqual(["Write report"]);
    expect(out.overdue.map((t: any) => t.title)).toEqual(["Pay rent"]);
    expect(out.events).toBe("Calendar not available");
  });
  it("creates a task with tags, priority and subtasks", async () => {
    const ws = workspace();
    const out = parse(await runTool("create_task", { title: "Call Sam", due: "2026-12-17T15:00", priority: 9, tags: ["Work", "work"], subtasks: ["Find number"] }, plainAccess(ws), noCal, NOW));
    expect(out.created).toMatchObject({ title: "Call Sam", due: "2026-12-17T15:00", priority: 4, tags: ["Work", "Work"], subtasks: [{ title: "Find number", done: false }] });
    expect(ws.tags.length).toBe(1);
    expect(ws.recent[0]).toBe(out.created.id);
    expect(parse(await runTool("create_task", { title: " " }, plainAccess(ws), noCal)).error).toBe("title is needed");
  });
  it("updates and completes tasks by id, any case", async () => {
    const ws = workspace();
    const u = parse(await runTool("update_task", { id: "aaaa-1", status: "doing", due: "" }, plainAccess(ws), noCal, NOW));
    expect(u.updated.status).toBe("doing");
    expect(u.updated.due).toBeUndefined();
    const c = parse(await runTool("complete_task", { id: "BBBB-2" }, plainAccess(ws), noCal, NOW));
    expect(c.completed.done).toBe(true);
    expect(parse(await runTool("complete_task", { id: "BBBB-2" }, plainAccess(ws), noCal, NOW)).already_done).toBe(true);
    expect(parse(await runTool("update_task", { id: "nope" }, plainAccess(ws), noCal)).error).toBe("no task with that id");
  });
  it("lists tasks by filter and tag", async () => {
    const ws = workspace();
    expect(parse(await runTool("list_tasks", { filter: "overdue" }, plainAccess(ws), noCal, NOW)).tasks.map((t: any) => t.title)).toEqual(["Pay rent"]);
    expect(parse(await runTool("list_tasks", { tag: "Missing" }, plainAccess(ws), noCal, NOW)).tasks).toEqual([]);
  });
  it("creates and reads notes as markdown", async () => {
    const ws = workspace();
    const made = parse(await runTool("create_note", { title: "Ideas", text: "# Big\n- one\n[] two\n- [ ] three\nplain" }, plainAccess(ws), noCal));
    const note = ws.notes[0];
    expect(note.id).toBe(made.created.id);
    expect(note.blocks.map((b) => [b.kind, b.text])).toEqual([["heading1", "Big"], ["bullet", "one"], ["todo", "two"], ["bullet", "[ ] three"], ["text", "plain"]]);
    const read = parse(await runTool("read_note", { id: "NOTE-1" }, plainAccess(ws), noCal));
    expect(read.text).toBe("# Launch plan\n\n## Goals\n- [ ] Ship it\n- Tell people");
    expect(noteMarkdown(ws.notes[1])).toContain("## Goals");
  });
  it("searches tasks and notes", async () => {
    const out = parse(await runTool("search", { query: "ship" }, plainAccess(workspace()), noCal));
    expect(out.notes[0].title).toBe("Launch plan");
    expect(out.tasks).toEqual([]);
  });
  it("uses the calendar for events, free time and meetings", async () => {
    const calls: string[] = [];
    const cal: ToolCalendar = {
      events: async () => [{ title: "X" }],
      create: async (t, s, e) => { calls.push(`${t} ${s.getHours()} ${e === null}`); return "Added to Plume"; },
      free: async (_d, m) => [{ from: "9:00", to: `${m}` }],
      schedule: async (t, _s, _e, people) => `${t} with ${people.join("+")}`,
    };
    const ws = workspace();
    expect(parse(await runTool("create_event", { title: "Gym", start: "2026-12-17T18:00" }, plainAccess(ws), cal)).result).toBe("Added to Plume");
    expect(calls).toEqual(["Gym 18 true"]);
    expect(parse(await runTool("find_free_time", { date: "2026-12-17", minutes: "45" }, plainAccess(ws), cal)).free).toEqual([{ from: "9:00", to: "45" }]);
    expect(parse(await runTool("schedule_meeting", { title: "Sync", start: "2026-12-17T15:00", attendees: "Sam, Lee" }, plainAccess(ws), cal)).result).toBe("Sync with Sam+ Lee");
    expect(parse(await runTool("create_event", { title: "Gym" }, plainAccess(ws), cal)).error).toBe("title and start are needed");
    expect(parse(await runTool("schedule_meeting", { title: "S", start: "2026-12-17T15:00" }, plainAccess(ws), noCal)).error).toContain("Plume app");
    expect(parse(await runTool("dance", {}, plainAccess(ws), cal)).error).toBe("unknown tool dance");
  });
  it("adds a typed task with its date, priority and tags", () => {
    const ws = makeWorkspace();
    const t = quickTask(ws, "Call mom tomorrow 6pm #Health !!", NOW)!;
    expect(t.title).toBe("Call mom");
    expect(t.priority).toBe(3);
    expect(t.hasTime).toBe(true);
    expect(new Date(t.due!).getDate()).toBe(17);
    expect(t.remind).toBe(t.due);
    expect(ws.tags.map((x) => x.name)).toEqual(["Health"]);
    expect(quickTask(ws, "  ")).toBeNull();
  });
});

// ---------------- connections, writing, dictation ----------------

describe("connections", () => {
  it("accepts only each app's webhook links", () => {
    expect(validWebhook("slack", "https://hooks.slack.com/services/T/B/x")).toBeTruthy();
    expect(validWebhook("slack", "http://hooks.slack.com/services/T")).toBeNull();
    expect(validWebhook("discord", "https://discord.com/api/webhooks/1/abc")).toBeTruthy();
    expect(validWebhook("discord", "https://discord.com/channels/1")).toBeNull();
    expect(validWebhook("teams", "https://contoso.webhook.office.com/webhookb2/x")).toBeTruthy();
    expect(validWebhook("teams", "https://prod-1.westus.logic.azure.com:443/workflows/x")).toBeTruthy();
    expect(validWebhook("teams", "https://evil.test/webhook.office.com")).toBeNull();
  });
  it("shapes the body for each app", () => {
    expect(JSON.parse(webhookBody("discord", "x".repeat(3000))).content.length).toBe(1990);
    expect(JSON.parse(webhookBody("discord", "hi")).allowed_mentions).toEqual({ parse: [] });
    expect(JSON.parse(webhookBody("slack", "hi"))).toEqual({ text: "hi" });
    expect(JSON.parse(webhookBody("teams", "hi")).attachments[0].content.body[0].text).toBe("hi");
  });
  it("writes MCP configuration and commands", () => {
    expect(mcpConfiguration("Codex", "C:\\Plume\\plume.exe", true)).toBe('codex mcp add plume -- "C:\\Plume\\plume.exe" --mcp');
    expect(mcpConfiguration("Claude Code", "p.exe", false)).toBe('claude mcp add --scope user --transport stdio plume -- "p.exe" --mcp --read-only');
    expect(JSON.parse(mcpConfiguration("Claude Desktop", "p.exe", false))).toEqual({ mcpServers: { plume: { command: "p.exe", args: ["--mcp", "--read-only"] } } });
  });
  it("recognises Outlook calendar links", () => {
    expect(outlookFeed("webcal://outlook.office365.com/owa/calendar/a/b/calendar.ics")).toBe("https://outlook.office365.com/owa/calendar/a/b/calendar.ics");
    expect(outlookFeed("https://example.com/calendar.ics")).toBeNull();
  });
});

describe("writing prompts", () => {
  it("builds the block prompts", () => {
    expect(blocksPrompt("shorter", "- a")).toBe("Make this shorter, keeping what matters. Keep any markdown. Return one line per paragraph or list item.\n- a");
    expect(blocksPrompt({ translate: "French" }, "x")).toBe("Translate this into French. Keep any markdown. Return one line per paragraph or list item.\nx");
    expect(blocksPrompt({ custom: "Rhyme it." }, "x").startsWith("Rhyme it. Return")).toBe(true);
    expect(editPrompt("", "t")).toBe("Make this clearer and more concise.\nt");
    expect(continuePrompt("", "Write a list")).toBe("Write a list");
    expect(continuePrompt("Once", undefined)).toContain("Text so far:\nOnce");
  });
});

describe("dictation", () => {
  it("keeps phrases reported one by one", () => {
    const t = new Transcript();
    expect(t.push("set up a", false)).toBe("set up a");
    expect(t.push("set up a meeting", true)).toBe("set up a meeting");
    expect(t.push("with", false)).toBe("set up a meeting with");
    expect(t.push("with Sam", true)).toBe("set up a meeting with Sam");
  });
  it("takes a cumulative transcript as it is", () => {
    const t = new Transcript();
    t.push("hello", true);
    expect(t.push("hello there", false)).toBe("hello there");
  });
  it("words permission problems", () => {
    expect(speechProblem("Access is denied.")).toContain("Privacy & security");
  });
});
