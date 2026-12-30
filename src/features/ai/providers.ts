// Which model answers Plume's questions, and how each one is spoken to (Sources/Plume/AI.swift, AICommand.swift,
// AIConnections.swift). Pure: request builders, reply readers, the streaming (SSE / NDJSON) parser and the CLI
// argument rules. No React, no Tauri: ai.ts does the sending.

import type { HttpRequest } from "@/platform";

export type ProviderId = "codex" | "claudeCode" | "claude" | "openAI" | "gemini" | "grok" | "basic" | "ollama";
export type CommandId = "codex" | "claude";

export interface ProviderInfo {
  id: ProviderId;
  title: string;
  shortName: string;
  defaultModel: string;
  defaultURL: string;
  /** A signed-in command-line assistant. */
  command: CommandId | null;
  /** Whether text stays on this PC. */
  isLocal: boolean;
  needsKey: boolean;
  /** Speaks the OpenAI chat shape (Gemini and Grok both offer it). */
  openAIShaped: boolean;
  /** Can call Plume's tools (agent mode). */
  canUseTools: boolean;
  connectionLabel: string;
  keyURL: string | null;
}

function info(id: ProviderId, title: string, shortName: string, defaultModel: string, defaultURL: string, keyURL: string | null = null): ProviderInfo {
  const command: CommandId | null = id === "codex" ? "codex" : id === "claudeCode" ? "claude" : null;
  const needsKey = id === "claude" || id === "openAI" || id === "gemini" || id === "grok";
  const openAIShaped = id === "openAI" || id === "gemini" || id === "grok";
  return {
    id, title, shortName, defaultModel, defaultURL, command, keyURL,
    isLocal: id === "basic" || id === "ollama", needsKey, openAIShaped, canUseTools: id === "claude" || openAIShaped,
    connectionLabel: command ? "CLI sign-in" : needsKey ? "API key" : id === "basic" ? "On device" : "Local server",
  };
}

// The Mac's "Apple Intelligence (on this Mac)" has no Windows equivalent: "basic" is Plume's own rules, offline (SPEC table).
export const PROVIDERS: ProviderInfo[] = [
  info("codex", "Codex (signed-in CLI)", "Codex", "", ""),
  info("claudeCode", "Claude Code (signed-in CLI)", "Claude Code", "", ""),
  info("claude", "Claude (Anthropic)", "Claude API", "claude-opus-5-5", "", "https://console.anthropic.com/settings/keys"),
  info("openAI", "ChatGPT (OpenAI), or any OpenAI-compatible service", "OpenAI / compatible", "gpt-4o-mini", "https://api.openai.com/v1", "https://platform.openai.com/api-keys"),
  info("gemini", "Gemini (Google)", "Gemini", "gemini-2.5-flash", "https://generativelanguage.googleapis.com/v1beta/openai", "https://aistudio.google.com/apikey"),
  info("grok", "Grok (xAI)", "Grok", "grok-4", "https://api.x.ai/v1", "https://console.x.ai/"),
  info("basic", "Plain answers (on this PC)", "Plain answers", "", ""),
  info("ollama", "Ollama or LM Studio (local model)", "Ollama / LM Studio", "llama3.2", "http://localhost:11434"),
];

export const providerInfo = (id: ProviderId): ProviderInfo => PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[6];
export const isProviderId = (v: unknown): v is ProviderId => typeof v === "string" && PROVIDERS.some((p) => p.id === v);

/** The settings a request is built from. */
export interface ModelConfig { provider: ProviderId; model: string; baseURL: string }

/** The model to use: the one typed in Settings, else the provider's default. */
export function resolveModel(provider: ProviderId, saved: string | null | undefined): string {
  const s = (saved ?? "").trim();
  return s === "" ? providerInfo(provider).defaultModel : s;
}

/** Gemini and Grok always use their own address; the others use the typed one, else the default, without a trailing slash. */
export function resolveBaseURL(provider: ProviderId, saved: string | null | undefined): string {
  const p = providerInfo(provider);
  if (provider === "gemini" || provider === "grok") return p.defaultURL;
  const s = (saved ?? "").trim();
  return (s === "" ? p.defaultURL : s).replace(/^\/+|\/+$/g, "");
}

/** What the composer shows: the model's name, or the provider's for CLIs and an empty model. */
export function displayName(cfg: ModelConfig): string {
  const p = providerInfo(cfg.provider);
  return p.command !== null || cfg.model === "" ? p.shortName : cfg.model;
}

// ---- errors

export class AIError extends Error {
  constructor(readonly kind: "notSetUp" | "failed", message: string) { super(message); this.name = "AIError"; }
}
export const notSetUp = (m: string) => new AIError("notSetUp", m);
export const failed = (m: string) => new AIError("failed", m);

// ---- Claude (Anthropic Messages API)

export const CLAUDE_URL = "https://api.anthropic.com/v1/messages";
export const CLAUDE_HINT = "Check your Anthropic API key and internet connection.";

/** Models that take an effort setting and the server-side fallback. */
export const claudeHasEffort = (model: string): boolean =>
  model.startsWith("claude-opus-5") || model.startsWith("claude-fable") || model.startsWith("claude-sonnet-5-5");

export interface ToolSpec { name: string; description: string; schema: Record<string, unknown> }
export type Json = Record<string, unknown>;

export function claudeRequest(o: {
  model: string; key: string; system: string; messages: Json[]; maxTokens?: number; tools?: ToolSpec[]; effort?: "low" | "medium"; stream?: boolean;
}): HttpRequest {
  const body: Json = { model: o.model, max_tokens: o.maxTokens ?? 4000, system: o.system, messages: o.messages };
  if (o.tools) body.tools = o.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema }));
  if (o.stream) body.stream = true;
  const headers: Record<string, string> = { "content-type": "application/json", "x-api-key": o.key, "anthropic-version": "2026-10-21" };
  if (claudeHasEffort(o.model)) {
    // short calendar answers need little thought; a refused request is retried on a suitable model
    body.output_config = { effort: o.effort ?? "low" };
    body.fallbacks = "default";
    headers["anthropic-beta"] = "server-side-fallback-2026-07-01";
  }
  return { url: CLAUDE_URL, method: "POST", headers, body: JSON.stringify(body), timeoutMs: 60_000 };
}

/** The text of a Messages reply. */
export function claudeText(json: Json): string {
  if (json.stop_reason === "refusal") throw failed("Claude declined that request.");
  const blocks = Array.isArray(json.content) ? (json.content as Json[]) : [];
  const text = blocks.filter((b) => b.type === "text").map((b) => (typeof b.text === "string" ? b.text : "")).join("");
  if (text === "") throw failed("Claude sent nothing back.");
  return text;
}

// ---- OpenAI chat shape (OpenAI, Gemini, Grok, LM Studio)

export const OPENAI_HINT = "Check the address, model name and key in Settings › Plume AI.";

export function openAIRequest(o: {
  baseURL: string; model: string; key: string | null; messages: Json[]; tools?: ToolSpec[]; json?: boolean; stream?: boolean;
}): HttpRequest {
  const body: Json = { model: o.model, messages: o.messages };
  if (o.tools) body.tools = o.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.schema } }));
  if (o.json) body.response_format = { type: "json_object" };
  if (o.stream) body.stream = true;
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (o.key) headers.Authorization = `Bearer ${o.key}`;
  return { url: `${o.baseURL}/chat/completions`, method: "POST", headers, body: JSON.stringify(body), timeoutMs: 60_000 };
}

export function openAIMessage(json: Json): Json {
  const choices = Array.isArray(json.choices) ? (json.choices as Json[]) : [];
  const message = choices[0]?.message;
  if (!message || typeof message !== "object") throw failed("The model sent nothing back.");
  return message as Json;
}

export function openAIText(json: Json): string {
  const text = openAIMessage(json).content;
  if (typeof text !== "string") throw failed("The model sent nothing back.");
  return text;
}

// ---- Ollama (its own chat API; a /v1 address is LM Studio or another OpenAI-shaped server)

export const ollamaHint = (model: string) => `Is Ollama running? Start it, then run: ollama pull ${model}`;
export const usesOpenAIShape = (baseURL: string): boolean => baseURL.endsWith("/v1");

export function ollamaRequest(o: { baseURL: string; model: string; system: string; prompt: string; json?: boolean; stream?: boolean }): HttpRequest {
  const body: Json = {
    model: o.model, stream: !!o.stream,
    messages: [{ role: "system", content: o.system }, { role: "user", content: o.prompt }],
    options: { temperature: 0.2 },
  };
  if (o.json) body.format = "json";
  return { url: `${o.baseURL}/api/chat`, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), timeoutMs: 120_000 };
}

export function ollamaText(json: Json): string {
  const message = json.message as Json | undefined;
  if (!message || typeof message.content !== "string") throw failed("The local model sent nothing back.");
  return message.content;
}

// ---- HTTP replies

/** Reads a JSON body (an empty object when it is not JSON). */
export function parseJson(body: string): Json {
  try { const v: unknown = JSON.parse(body); return v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {}; } catch { return {}; }
}

/** The error a provider sent, with the hint: "{message}. {hint}". */
export function httpError(status: number, body: string, hint: string): AIError {
  const json = parseJson(body);
  const err = json.error;
  const message = err && typeof err === "object" && typeof (err as Json).message === "string" ? (err as Json).message as string
    : typeof err === "string" ? err : `HTTP ${status}`;
  return failed(`${message}. ${hint}`);
}

export const isOk = (status: number) => status >= 200 && status < 300;

// ---- streaming: server-sent events, and Ollama's lines of JSON

export interface SSEEvent { event: string; data: string }

/** Splits a stream of text into server-sent events (fields `event:` and `data:`; a blank line ends an event). */
export class SSEParser {
  private buffer = "";
  private event = "";
  private data: string[] = [];

  push(chunk: string): SSEEvent[] {
    this.buffer += chunk;
    const out: SSEEvent[] = [];
    let nl: number;
    while ((nl = this.buffer.search(/\r\n|\n|\r/)) >= 0) {
      const line = this.buffer.slice(0, nl);
      const sep = this.buffer.startsWith("\r\n", nl) ? 2 : 1;
      // a lone \r at the very end may be half of \r\n: wait for more
      if (sep === 1 && this.buffer[nl] === "\r" && nl === this.buffer.length - 1) break;
      this.buffer = this.buffer.slice(nl + sep);
      this.line(line, out);
    }
    return out;
  }

  /** The last event when the stream ends without a blank line. */
  end(): SSEEvent[] {
    const out: SSEEvent[] = [];
    if (this.buffer !== "") { this.line(this.buffer, out); this.buffer = ""; }
    this.line("", out);
    return out;
  }

  private line(line: string, out: SSEEvent[]) {
    if (line === "") {
      if (this.data.length > 0) out.push({ event: this.event || "message", data: this.data.join("\n") });
      this.event = ""; this.data = [];
      return;
    }
    if (line.startsWith(":")) return;
    const colon = line.indexOf(":");
    const field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") this.event = value;
    else if (field === "data") this.data.push(value);
  }
}

/** Splits a stream into whole lines (for Ollama's one-JSON-object-per-line stream). */
export class LineParser {
  private buffer = "";
  push(chunk: string): string[] {
    this.buffer += chunk;
    const parts = this.buffer.split(/\r?\n/);
    this.buffer = parts.pop() ?? "";
    return parts.filter((l) => l.trim() !== "");
  }
  end(): string[] { const rest = this.buffer.trim(); this.buffer = ""; return rest ? [rest] : []; }
}

/** What one streamed piece adds: text, the end, or an error. */
export type StreamStep = { text?: string; done?: boolean; error?: string };

/** Reads one Claude SSE event. */
export function claudeStreamStep(e: SSEEvent): StreamStep {
  const json = parseJson(e.data);
  const type = (json.type as string) ?? e.event;
  if (type === "content_block_delta") {
    const delta = json.delta as Json | undefined;
    if (delta?.type === "text_delta" && typeof delta.text === "string") return { text: delta.text };
    return {};
  }
  if (type === "message_delta") {
    const delta = json.delta as Json | undefined;
    if (delta?.stop_reason === "refusal") return { error: "Claude declined that request." };
    return {};
  }
  if (type === "message_stop") return { done: true };
  if (type === "error") {
    const err = json.error as Json | undefined;
    return { error: typeof err?.message === "string" ? err.message : "Claude stopped with an error." };
  }
  return {};
}

/** Reads one OpenAI-shaped SSE event ("data: {...}" or "data: [DONE]"). */
export function openAIStreamStep(e: SSEEvent): StreamStep {
  if (e.data.trim() === "[DONE]") return { done: true };
  const json = parseJson(e.data);
  if (json.error) {
    const err = json.error as Json;
    return { error: typeof err.message === "string" ? err.message : "The model stopped with an error." };
  }
  const choices = Array.isArray(json.choices) ? (json.choices as Json[]) : [];
  const delta = choices[0]?.delta as Json | undefined;
  return typeof delta?.content === "string" && delta.content !== "" ? { text: delta.content } : {};
}

/** Reads one line of Ollama's stream. */
export function ollamaStreamStep(line: string): StreamStep {
  const json = parseJson(line);
  if (typeof json.error === "string") return { error: json.error };
  const message = json.message as Json | undefined;
  const text = typeof message?.content === "string" && message.content !== "" ? message.content : undefined;
  return { text, done: json.done === true ? true : undefined };
}

// ---- signed-in command-line assistants

export interface CommandInfo { id: CommandId; name: string; installURL: string; login: string[]; status: string[] }
export const COMMANDS: Record<CommandId, CommandInfo> = {
  codex: { id: "codex", name: "Codex", installURL: "https://developers.openai.com/codex/cli/", login: ["login"], status: ["login", "status"] },
  claude: { id: "claude", name: "Claude Code", installURL: "https://code.claude.com/docs/en/quickstart", login: ["auth", "login"], status: ["auth", "status"] },
};

/** The arguments that run the CLI as a plain text filter: no tools, no files, no session kept. */
export function cliArguments(command: CommandId, model: string): string[] {
  let args: string[] = command === "codex"
    ? ["exec", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config", "--sandbox", "read-only", "--color", "never",
      "--disable", "shell_tool", "--disable", "apps", "--disable", "plugins", "--disable", "hooks", "--disable", "multi_agent_v2",
      "-c", 'web_search="disabled"']
    : ["-p", "--output-format", "text", "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--disable-slash-commands"];
  if (model !== "") {
    if (!/^[A-Za-z0-9][A-Za-z0-9._:/+-]*$/.test(model)) throw notSetUp("Check the model name or leave it empty to use the default.");
    args = [...args, "--model", model];
  }
  if (command === "codex") args.push("-");
  return args;
}

/** What goes to the CLI on standard input. */
export function cliInput(system: string, prompt: string): string {
  return `Respond only with the requested text. Do not run tools, access files or take external actions.\n${system}\n\n${prompt}`;
}

/** Turns a failed run into the words Plume shows. `isStatus`: the run was the sign-in check. */
export function cliFailure(name: string, diagnostic: string, isStatus: boolean): AIError {
  const d = diagnostic.toLowerCase();
  if (d.includes("unexpected argument") || d.includes("unknown option")) return failed(`Update ${name} to the latest version and try again.`);
  if (isStatus || d.includes("not logged in") || d.includes("unauthorized")) return notSetUp(`Sign in to ${name} and check the connection again.`);
  if (d.includes("quota") || d.includes("rate limit") || d.includes("usage limit")) return failed(`${name} reached a usage limit. Check your account and try later.`);
  if (d.includes("timed out") || d.includes("timeout")) return failed(`${name} timed out. Check your connection and try again.`);
  return failed(`${name} couldn’t finish. Check your sign-in, model and network.`);
}

/** Whether the planner may run tools with this provider (else it gets a schedule pasted into the prompt). */
export const needsScheduleRE = /\b(today|tomorrow|overdue|calendar|schedules?|scheduled|tasks?|events?|meetings?|free time|available|my day|my week|am i free|deadlines?|agenda|to-dos?)\b/i;
export const needsSchedule = (q: string): boolean => needsScheduleRE.test(q);
