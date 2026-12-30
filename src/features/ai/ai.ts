// One way in to whichever model is picked in Settings › Plume AI (Sources/Plume/AI.swift, AICommand.swift).
// Other areas import from here: `askModel` (notes writing assistant, meetings agenda, home summary), `providerConfig`,
// `isReady`, `rewrite` / `continueWriting` / `summarize`, and `understand` (Smart.swift: is this a plan or a question?).
//
// Settings live in prefs `extra` ("ai.provider", "ai.model", "ai.url", and per provider "ai.model.<id>" / "ai.url.<id>"),
// API keys in Windows Credential Manager (`secrets`, account = the provider id), never in prefs.

import { create } from "zustand";
import { cli, http, inTauri, on, secrets, type HttpRequest } from "@/platform";
import { usePrefs } from "@/store/prefs";
import { extractJsonObject, looksLikeQuestion, smartDraftFromModel, smartExtractPrompt, smartRules, type Draft } from "@/core";
import {
  AIError, CLAUDE_HINT, COMMANDS, LineParser, OPENAI_HINT, PROVIDERS, SSEParser, claudeRequest, claudeStreamStep, claudeText, cliArguments,
  cliFailure, cliInput, displayName as nameOf, failed, httpError, isOk, isProviderId, notSetUp, ollamaHint, ollamaRequest, ollamaStreamStep,
  ollamaText, openAIMessage, openAIRequest, openAIStreamStep, openAIText, parseJson, providerInfo, resolveBaseURL, resolveModel, usesOpenAIShape,
  type CommandId, type Json, type ModelConfig, type ProviderId, type ProviderInfo, type StreamStep, type ToolSpec,
} from "./providers";
import { WRITING_SYSTEM, blocksPrompt, continuePrompt, editPrompt, summarizePrompt, type RewriteHow } from "./writingPrompts";

export * from "./providers";
export * from "./writingPrompts";

const K_PROVIDER = "ai.provider", K_MODEL = "ai.model", K_URL = "ai.url";

// ---------------- state: keys saved, the CLI sign-in ----------------

export type CliState = "idle" | "checking" | "missing" | "signedOut" | "signingIn" | "connected" | "failed";

interface AIStore {
  /** Which providers have a key saved (read from Credential Manager once, then kept up to date here). */
  keys: Partial<Record<ProviderId, boolean>>;
  keysLoaded: boolean;
  cli: { command: CommandId | null; state: CliState; message?: string; path?: string | null };
}

export const useAI = create<AIStore>(() => ({ keys: {}, keysLoaded: false, cli: { command: null, state: "idle" } }));

let keysLoading: Promise<void> | null = null;
/** Reads which providers have a key. Called on first use; safe to call again. */
export function loadKeys(force = false): Promise<void> {
  if (keysLoading && !force) return keysLoading;
  keysLoading = (async () => {
    const keys: Partial<Record<ProviderId, boolean>> = {};
    for (const p of PROVIDERS.filter((x) => x.needsKey)) {
      try { keys[p.id] = !!(await secrets.get(p.id))?.trim(); } catch { keys[p.id] = false; }
    }
    useAI.setState({ keys, keysLoaded: true });
  })();
  return keysLoading;
}

const providerListeners = new Set<() => void>();
/** Hear when the provider, model, address or key changes (the planner starts a fresh conversation). */
export function onConnectionChange(cb: () => void): () => void { providerListeners.add(cb); return () => providerListeners.delete(cb); }
const changed = () => providerListeners.forEach((cb) => cb());

// ---------------- settings ----------------

const extraString = (key: string): string => { const v = usePrefs.getState().extra[key]; return typeof v === "string" ? v : ""; };

export function currentProvider(): ProviderId {
  const v = usePrefs.getState().extra[K_PROVIDER];
  return isProviderId(v) ? v : "basic";
}

/** The model settings in force, with the provider's details and whether it can be asked now. */
export function providerConfig(): ModelConfig & { info: ProviderInfo; ready: boolean; displayName: string; title: string; name: string } {
  const provider = currentProvider();
  const cfg: ModelConfig = { provider, model: resolveModel(provider, extraString(K_MODEL)), baseURL: resolveBaseURL(provider, extraString(K_URL)) };
  const info = providerInfo(provider);
  return { ...cfg, info, ready: isReady(), displayName: nameOf(cfg), title: info.title, name: info.shortName };
}

/** The raw text typed into Settings (empty means the default). */
export const savedModel = () => extraString(K_MODEL);
export const savedURL = () => extraString(K_URL);
export function setSavedModel(v: string) { usePrefs.getState().setExtra(K_MODEL, v); changed(); }
export function setSavedURL(v: string) { usePrefs.getState().setExtra(K_URL, v); changed(); }

/** Switches provider, keeping each provider's own model and address. */
export function selectProvider(next: ProviderId): void {
  const previous = currentProvider();
  if (previous === next) return;
  const p = usePrefs.getState();
  const extra = { ...p.extra };
  for (const key of [K_MODEL, K_URL]) {
    extra[`${key}.${previous}`] = extra[key] ?? "";
    extra[key] = extra[`${key}.${next}`] ?? "";
  }
  extra[K_PROVIDER] = next;
  p.set({ extra });
  changed();
  refreshCli(providerInfo(next).command);
}

/** Whether the picked model can be asked at all (a key saved, the CLI signed in…). */
export function isReady(): boolean {
  const provider = currentProvider();
  const s = useAI.getState();
  switch (provider) {
    case "codex": return s.cli.command === "codex" && s.cli.state === "connected";
    case "claudeCode": return s.cli.command === "claude" && s.cli.state === "connected";
    case "basic": return false;
    case "ollama": return true;
    default: return !!s.keys[provider];
  }
}

/** React: re-renders when anything that changes readiness or the provider changes. */
export function useProviderConfig() {
  usePrefs((s) => s.extra[K_PROVIDER]);
  usePrefs((s) => s.extra[K_MODEL]);
  usePrefs((s) => s.extra[K_URL]);
  useAI((s) => s.keys);
  useAI((s) => s.cli);
  return providerConfig();
}

/** One line under Ask Plume and the Plume AI settings saying what answers and where text goes. */
export function modelStatus(): string {
  const c = providerConfig();
  switch (c.provider) {
    case "codex": case "claudeCode": return `Plume uses your ${c.info.shortName} sign-in. Prompts and relevant text go to that service. Account usage limits apply.`;
    case "ollama": return `Using ${c.model} through ${c.baseURL}.`;
    case "claude": return c.ready ? `Using Claude (${c.model}). Questions and your schedule are sent to Anthropic.` : "Add an Anthropic API key in Settings › Plume AI.";
    case "openAI": return c.ready ? `Using ${c.model} at ${c.baseURL}.` : "Add an API key in Settings › Plume AI.";
    case "gemini": return c.ready ? `Using Gemini (${c.model}). Questions and your schedule are sent to Google.` : "Add a Gemini API key from aistudio.google.com.";
    case "grok": return c.ready ? `Using Grok (${c.model}). Questions and your schedule are sent to xAI.` : "Add an xAI API key from console.x.ai.";
    case "basic": return "Plain answers work on this PC, offline. Choose a model in Settings › Plume AI for written answers.";
  }
}

// ---------------- keys ----------------

export async function saveKey(provider: ProviderId, key: string): Promise<boolean> {
  const value = key.trim();
  if (!value) return false;
  try { await secrets.set(provider, value); } catch { return false; }
  useAI.setState({ keys: { ...useAI.getState().keys, [provider]: true } });
  changed();
  return true;
}

export async function removeKey(provider: ProviderId): Promise<boolean> {
  try { await secrets.remove(provider); } catch { return false; }
  useAI.setState({ keys: { ...useAI.getState().keys, [provider]: false } });
  changed();
  return true;
}

async function keyFor(provider: ProviderId): Promise<string | null> {
  try { const k = (await secrets.get(provider))?.trim(); return k ? k : null; } catch { return null; }
}

// ---------------- sending ----------------

function abortError(): Error { const e = new Error("Cancelled."); e.name = "AbortError"; return e; }

function abortable<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return p;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(abortError());
    signal.addEventListener("abort", stop, { once: true });
    p.then((v) => { signal.removeEventListener("abort", stop); resolve(v); }, (e) => { signal.removeEventListener("abort", stop); reject(e); });
  });
}

async function postJson(req: HttpRequest, hint: string, signal?: AbortSignal): Promise<Json> {
  let res;
  try { res = await abortable(http.fetch(req), signal); }
  catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    throw failed(`${hint} (${e instanceof Error ? e.message : String(e)})`);
  }
  if (!isOk(res.status)) throw httpError(res.status, res.body, hint);
  return parseJson(res.body);
}

let streamSeq = 0;
/**
 * Streams a reply through the Rust side (events `http://stream/<id>`: {chunk} | {done} | {error}), calling `onDelta`
 * with each new piece of text. Returns the whole text. Only inside the Plume app.
 */
async function streamText(req: HttpRequest, format: "claude" | "openai" | "ollama", hint: string, onDelta: (piece: string, all: string) => void, signal?: AbortSignal): Promise<string> {
  const id = `ai-${Date.now().toString(36)}-${(streamSeq++).toString(36)}`;
  const sse = new SSEParser(), lines = new LineParser();
  let text = "", raw = "";
  return new Promise<string>((resolve, reject) => {
    let finished = false;
    let unlisten: (() => void) | null = null;
    const finish = (err: Error | null) => {
      if (finished) return;
      finished = true;
      unlisten?.();
      signal?.removeEventListener("abort", onAbort);
      if (err) reject(err); else resolve(text);
    };
    const onAbort = () => { void http.cancel(id).catch(() => {}); finish(abortError()); };
    const apply = (s: StreamStep) => {
      if (s.error) { finish(failed(`${s.error}. ${hint}`)); return; }
      if (s.text) { text += s.text; onDelta(s.text, text); }
      if (s.done) finish(text === "" ? failed("The model sent nothing back.") : null);
    };
    const feed = (chunk: string) => {
      raw += chunk;
      if (raw.length > 200_000) raw = raw.slice(-200_000);
      if (format === "ollama") lines.push(chunk).forEach((l) => apply(ollamaStreamStep(l)));
      else sse.push(chunk).forEach((e) => apply(format === "claude" ? claudeStreamStep(e) : openAIStreamStep(e)));
    };
    const end = () => {
      if (format === "ollama") lines.end().forEach((l) => apply(ollamaStreamStep(l)));
      else sse.end().forEach((e) => apply(format === "claude" ? claudeStreamStep(e) : openAIStreamStep(e)));
      if (finished) return;
      if (text !== "") { finish(null); return; }
      // a whole error body (HTTP 4xx/5xx) instead of events
      const json = parseJson(raw);
      finish(json.error ? httpError(400, raw, hint) : failed("The model sent nothing back."));
    };
    if (signal?.aborted) { finish(abortError()); return; }
    signal?.addEventListener("abort", onAbort, { once: true });
    on<{ chunk?: string; done?: boolean; error?: string }>(`http://stream/${id}`, (p) => {
      if (finished) return;
      if (typeof p.chunk === "string") feed(p.chunk);
      if (p.error) finish(failed(`${hint} (${p.error})`));
      else if (p.done) end();
    }).then((u) => {
      unlisten = u;
      if (finished) { u(); return; }
      http.stream(id, req).catch((e) => finish(failed(`${hint} (${e instanceof Error ? e.message : String(e)})`)));
    }, (e) => finish(failed(String(e))));
  });
}

export interface AskOptions {
  /** The system prompt. */
  system?: string;
  /** Ask for a JSON object (the reply may still need `extractJsonObject`). */
  json?: boolean;
  signal?: AbortSignal;
  /** Stream: called with each new piece of text where the provider streams (Claude, OpenAI-shaped, Ollama). */
  onDelta?: (piece: string, all: string) => void;
}

const DEFAULT_SYSTEM = "You are Plume, a writing and planning assistant. Answer briefly and exactly.";

/**
 * Sends one request to the model picked in Settings and returns the reply's text. Throws AIError with words to show.
 * Also takes one object, `askModel({ prompt, system, signal })`.
 */
export function askModel(prompt: string | (AskOptions & { prompt: string }), o: AskOptions = {}): Promise<string> {
  if (typeof prompt !== "string") { const { prompt: p, ...rest } = prompt; return complete(rest.system ?? DEFAULT_SYSTEM, p, rest); }
  return complete(o.system ?? DEFAULT_SYSTEM, prompt, o);
}

/** Whether a model is set up and can be asked now (same as `isReady`). */
export const aiReady = (): boolean => isReady();

/** AI.complete: the system prompt and the prompt, to whichever provider is picked. */
export async function complete(system: string, prompt: string, o: Omit<AskOptions, "system"> = {}): Promise<string> {
  const c = providerConfig();
  const sys = o.json && !c.info.openAIShaped && c.provider !== "ollama" ? `${system}\nReply with JSON only.` : system;
  switch (c.provider) {
    case "codex": case "claudeCode": return completeCli(c.info.command!, sys, prompt, c.model, o.signal);
    case "basic": throw notSetUp("Choose a model in Settings › Plume AI for written answers.");
    case "ollama":
      if (usesOpenAIShape(c.baseURL)) return completeOpenAI(c, null, sys, prompt, o, OPENAI_HINT);
      return completeOllama(c, sys, prompt, o);
    case "claude": {
      const key = await keyFor("claude");
      if (!key) throw notSetUp("Add your Anthropic API key in Settings › Plume AI.");
      const messages = [{ role: "user", content: prompt }];
      if (o.onDelta && inTauri) return streamText(claudeRequest({ model: c.model, key, system: sys, messages, stream: true }), "claude", CLAUDE_HINT, o.onDelta, o.signal);
      return claudeText(await postJson(claudeRequest({ model: c.model, key, system: sys, messages }), CLAUDE_HINT, o.signal));
    }
    default: {
      const key = await keyFor(c.provider);
      if (!key) throw notSetUp("Save an API key in Plume AI settings.");
      return completeOpenAI(c, key, sys, prompt, o, OPENAI_HINT);
    }
  }
}

async function completeOpenAI(c: ModelConfig, key: string | null, system: string, prompt: string, o: Omit<AskOptions, "system">, hint: string): Promise<string> {
  const messages = [{ role: "system", content: system }, { role: "user", content: prompt }];
  const json = !!o.json && c.provider !== "ollama";
  if (o.onDelta && inTauri) return streamText(openAIRequest({ baseURL: c.baseURL, model: c.model, key, messages, json, stream: true }), "openai", hint, o.onDelta, o.signal);
  return openAIText(await postJson(openAIRequest({ baseURL: c.baseURL, model: c.model, key, messages, json }), hint, o.signal));
}

async function completeOllama(c: ModelConfig, system: string, prompt: string, o: Omit<AskOptions, "system">): Promise<string> {
  const hint = ollamaHint(c.model);
  if (o.onDelta && inTauri) return streamText(ollamaRequest({ baseURL: c.baseURL, model: c.model, system, prompt, json: o.json, stream: true }), "ollama", hint, o.onDelta, o.signal);
  return ollamaText(await postJson(ollamaRequest({ baseURL: c.baseURL, model: c.model, system, prompt, json: o.json }), hint, o.signal));
}

// ---------------- the command-line assistants ----------------

async function runCli(command: CommandId, args: string[], input: string, timeoutMs: number, kind: "status" | "login" | "run", signal?: AbortSignal): Promise<string> {
  const info = COMMANDS[command];
  let r;
  try { r = await abortable(cli.run({ command, args, stdin: input, timeoutMs }), signal); }
  catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    const m = String(e instanceof Error ? e.message : e).toLowerCase();
    if (m.includes("timed out") || m.includes("timeout")) throw failed(`${info.name} timed out. Check your connection and try again.`);
    if (m.includes("not available outside")) throw notSetUp(`${info.name} can only be used from the Plume app.`);
    throw failed(`Couldn’t launch ${info.name}. Check its installation.`);
  }
  if (r.code !== 0) throw cliFailure(info.name, `${r.stderr}\n${r.stdout}`, kind === "status");
  return kind === "run" ? r.stdout.trim() : "";
}

async function completeCli(command: CommandId, system: string, prompt: string, model: string, signal?: AbortSignal): Promise<string> {
  const reply = await runCli(command, cliArguments(command, model), cliInput(system, prompt), 120_000, "run", signal);
  if (reply === "") throw failed(`${COMMANDS[command].name} returned an empty response.`);
  return reply;
}

let cliJob = 0;
/** CommandConnection.refresh: finds the CLI, signs in if asked, then checks the sign-in. */
export function refreshCli(command: CommandId | null, login = false): void {
  const s = useAI.getState().cli;
  if (command === s.command && (s.state === "checking" || s.state === "signingIn") && !login) return;
  const job = ++cliJob;
  if (!command) { useAI.setState({ cli: { command: null, state: "idle" } }); return; }
  useAI.setState({ cli: { command, state: login ? "signingIn" : "checking", path: s.command === command ? s.path : null } });
  void (async () => {
    const set = (patch: Partial<AIStore["cli"]>) => { if (job === cliJob) useAI.setState({ cli: { ...useAI.getState().cli, ...patch } }); };
    try {
      const found = (await cli.detect([command])).find((x) => x.name === command);
      if (job !== cliJob) return;
      if (!found?.path) { set({ state: "missing", path: null }); return; }
      set({ path: found.path });
      if (login) await runCli(command, COMMANDS[command].login, "", 180_000, "login");
      await runCli(command, COMMANDS[command].status, "", 12_000, "status");
      set({ state: "connected", message: undefined });
      changed();
    } catch (e) {
      if (e instanceof AIError && e.kind === "notSetUp") set({ state: "signedOut", message: undefined });
      else set({ state: "failed", message: e instanceof Error ? e.message : String(e) });
    }
  })();
}

/**
 * Works with no setup, as Plume on a Mac does with Apple Intelligence: when nothing usable is chosen (no model picked yet,
 * Ollama picked but not running, a key or CLI missing), use the first signed-in assistant already on this PC (Claude Code,
 * then Codex). A model the person set up and that answers is never changed. Returns the provider now in use.
 */
export async function autoConnect(): Promise<ProviderId> {
  const now = currentProvider();
  if (now === "claudeCode" || now === "codex") {
    // a chosen CLI is kept; refresh its state so it is ready when asked
    refreshCli(providerInfo(now).command);
    return now;
  }
  if (now === "claude" || now === "openAI" || now === "gemini" || now === "grok") {
    await loadKeys();
    if (useAI.getState().keys[now]) return now;
  }
  if (now === "ollama") {
    const url = resolveBaseURL("ollama", extraString(K_URL));
    try { const r = await http.fetch({ url: `${url}/api/tags`, timeoutMs: 2500 }); if (isOk(r.status)) return now; } catch { /* not running */ }
  }
  let found: { name: string; path?: string | null }[] = [];
  try { found = await cli.detect(["claude", "codex"]); } catch { return now; }
  for (const [command, provider] of [["claude", "claudeCode"], ["codex", "codex"]] as const) {
    const path = found.find((x) => x.name === command)?.path;
    if (!path) continue;
    try { await runCli(command, COMMANDS[command].status, "", 12_000, "status"); }
    catch { continue; }
    selectProvider(provider);
    return provider;
  }
  return now;
}

/** Stops a sign-in in progress. */
export function cancelCli(): void { cliJob++; useAI.setState({ cli: { ...useAI.getState().cli, state: "signedOut" } }); }

/** Whether `command` is the connection being shown and is signed in. */
export const cliReady = (command: CommandId) => { const s = useAI.getState().cli; return s.command === command && s.state === "connected"; };

// ---------------- agent mode: a conversation with tools ----------------

/** One conversation with tools, kept between turns. Each provider keeps its own message shape. */
export class Conversation {
  messages: Json[] = [];
  history: string[] = [];
  readonly provider: ProviderId;
  readonly model: string;
  readonly endpoint: string;
  constructor() { const c = providerConfig(); this.provider = c.provider; this.model = c.model; this.endpoint = c.baseURL; }
  get isCurrent(): boolean { const c = providerConfig(); return this.provider === c.provider && this.model === c.model && this.endpoint === c.baseURL; }
}

export type ToolRunner = (name: string, args: Json) => Promise<string>;

/** Sends `text`, lets the model call tools (each run by `run`) until it answers, and returns the answer. `step` hears each tool's name. */
export async function agent(convo: Conversation, system: string, text: string, tools: ToolSpec[], run: ToolRunner, step: (name: string, args: Json) => void, signal?: AbortSignal): Promise<string> {
  if (!convo.isCurrent) throw failed("The AI connection changed. Send your request again.");
  const info = providerInfo(convo.provider);
  if (convo.provider === "claude") return claudeAgent(convo, system, text, tools, run, step, signal);
  if (info.openAIShaped) return openAIAgent(convo, system, text, tools, run, step, signal);
  // Stateless CLIs and local models get a short history from this chat only.
  const preceding = convo.history.slice(-3).join("\n");
  const instructions = "You are Plume, a writing and planning assistant. When a schedule is supplied use it as data. Never invent workspace facts. You cannot change records or use tools.";
  const response = await complete(instructions, preceding === "" ? text : `${preceding}\n${text}`, { signal });
  const parts = text.split("\nQuestion: ");
  const question = parts[parts.length - 1];
  convo.history = [...convo.history.slice(-2), `User: ${question.slice(0, 500)}\nAssistant: ${response.slice(0, 1000)}`];
  return response;
}

async function claudeAgent(convo: Conversation, system: string, text: string, tools: ToolSpec[], run: ToolRunner, step: (n: string, a: Json) => void, signal?: AbortSignal): Promise<string> {
  const key = await keyFor("claude");
  if (!key) throw notSetUp("Add your Anthropic API key in Settings › Plume AI.");
  convo.messages.push({ role: "user", content: text });
  for (let i = 0; i < 10; i++) {
    if (!convo.isCurrent) throw failed("The AI connection changed. Start a new chat.");
    const req = claudeRequest({ model: convo.model, key, system, messages: convo.messages, tools, maxTokens: 8000, effort: "medium" });
    const json = await postJson(req, CLAUDE_HINT, signal);
    const content = Array.isArray(json.content) ? (json.content as Json[]) : [];
    const stop = json.stop_reason;
    if (stop === "refusal") throw failed("Claude declined that request.");
    // the reply goes back exactly as it came, thinking included
    convo.messages.push({ role: "assistant", content });
    const calls = content.filter((b) => b.type === "tool_use");
    if (stop !== "tool_use" || calls.length === 0) {
      return content.filter((b) => b.type === "text").map((b) => (typeof b.text === "string" ? b.text : "")).join("");
    }
    const results: Json[] = [];
    for (const call of calls) {
      if (!convo.isCurrent) throw failed("The AI connection changed. Start a new chat.");
      const name = typeof call.name === "string" ? call.name : "";
      const args = call.input && typeof call.input === "object" ? (call.input as Json) : {};
      step(name, args);
      const output = await run(name, args);
      results.push({ type: "tool_result", tool_use_id: typeof call.id === "string" ? call.id : "", content: output });
    }
    convo.messages.push({ role: "user", content: results });
  }
  throw failed("The planner took too many steps. Try a smaller request.");
}

async function openAIAgent(convo: Conversation, system: string, text: string, tools: ToolSpec[], run: ToolRunner, step: (n: string, a: Json) => void, signal?: AbortSignal): Promise<string> {
  const key = await keyFor(convo.provider);
  if (!key) throw notSetUp(`Add your ${providerInfo(convo.provider).title} API key in Settings › Plume AI.`);
  if (convo.messages.length === 0) convo.messages.push({ role: "system", content: system });
  convo.messages.push({ role: "user", content: text });
  for (let i = 0; i < 10; i++) {
    if (!convo.isCurrent) throw failed("The AI connection changed. Start a new chat.");
    const json = await postJson(openAIRequest({ baseURL: convo.endpoint, model: convo.model, key, messages: convo.messages, tools }), "Check the model name and key in Settings › Plume AI.", signal);
    const message = openAIMessage(json);
    convo.messages.push({ ...message, role: "assistant" });
    const calls = Array.isArray(message.tool_calls) ? (message.tool_calls as Json[]) : [];
    if (calls.length === 0) return typeof message.content === "string" ? message.content : "";
    for (const call of calls) {
      if (!convo.isCurrent) throw failed("The AI connection changed. Start a new chat.");
      const fn = (call.function ?? {}) as Json;
      const name = typeof fn.name === "string" ? fn.name : "";
      let args: Json = {};
      if (typeof fn.arguments === "string") args = parseJson(fn.arguments);
      step(name, args);
      const output = await run(name, args);
      convo.messages.push({ role: "tool", tool_call_id: typeof call.id === "string" ? call.id : "", content: output });
    }
  }
  throw failed("The planner took too many steps. Try a smaller request.");
}

// ---------------- writing (WritingAssistant.swift's model calls, for the notes editor) ----------------

/** Rewrites text: an action ("improve", "shorter", "tasks"…), { custom: "make it friendlier" } or { translate: "French" }. */
export async function rewrite(text: string, how: RewriteHow, signal?: AbortSignal): Promise<string> {
  const out = (await complete(WRITING_SYSTEM, blocksPrompt(how, text), { signal })).trim();
  if (out === "") throw failed("The model returned an empty response.");
  return out;
}

/** Edits one block with instructions ("Edit block"). */
export async function editText(text: string, instructions: string, signal?: AbortSignal): Promise<string> {
  const out = (await complete(WRITING_SYSTEM, editPrompt(instructions, text), { signal })).trim();
  if (out === "") throw failed("The model returned an empty response.");
  return out;
}

/** Writes on from the text so far, or what `instructions` asks for ("Draft"). Streams when `onDelta` is given. */
export async function continueWriting(textSoFar: string, instructions?: string, o: { signal?: AbortSignal; onDelta?: (piece: string, all: string) => void } = {}): Promise<string> {
  const out = (await complete(WRITING_SYSTEM, continuePrompt(textSoFar, instructions), o)).trim();
  if (out === "") throw failed("The model returned an empty response.");
  return out;
}

/** Summarizes a note's text in a few sentences ("Summarize note"). */
export async function summarize(plainText: string, signal?: AbortSignal): Promise<string> {
  const out = (await complete(WRITING_SYSTEM, summarizePrompt(plainText), { signal })).trim();
  if (out === "") throw failed("The model returned an empty response.");
  return out;
}

// ---------------- Smart.swift: a plan to add, or a question? ----------------

/** Reads a sentence ("I have a meeting tomorrow with Jam at 3"): something to add, or a question. Uses the model when one is ready. */
export async function understand(text: string): Promise<{ kind: "question" } | { kind: "add"; draft: Draft }> {
  if (looksLikeQuestion(text)) return { kind: "question" };
  const minutes = usePrefs.getState().defaultMinutes;
  if (isReady()) {
    try {
      const reply = await complete(smartExtractPrompt(new Date()), text, { json: true });
      const draft = smartDraftFromModel(reply, text, minutes, new Date());
      if (draft) return { kind: "add", draft };
    } catch { /* the rules below still read it */ }
  }
  const draft = smartRules(text, minutes, new Date());
  return draft ? { kind: "add", draft } : { kind: "question" };
}

/** The first {...} in a reply, for models that wrap JSON in prose or code fences. */
export const jsonObject = extractJsonObject;

// start-up: which keys are saved, and the CLI sign-in when a CLI is the picked provider
if (typeof window !== "undefined" && !import.meta.env?.VITEST) {
  void loadKeys();
  const command = providerInfo(currentProvider()).command;
  if (command) refreshCli(command);
}
