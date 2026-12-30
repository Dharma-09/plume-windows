import { useEffect, useState } from "react";
import { CircleCheck, ExternalLink, Lock, Pencil } from "lucide-react";
import { mcp, shell } from "@/platform";
import { usePrefs } from "@/store/prefs";
import { Button, Group, PaneHeader, Row, Segmented, Select, Spinner, Switch, cx, useConfirm } from "@/ui";
import {
  COMMANDS, PROVIDERS, cancelCli, complete, modelStatus, refreshCli, removeKey, saveKey, savedModel, savedURL, selectProvider, setSavedModel,
  setSavedURL, useAI, useProviderConfig, type CommandId, type ProviderId,
} from "./ai";
import { MCP_CLIENTS, isCommandClient, mcpConfigPlace, mcpConfiguration, removeCommand, type MCPClient } from "./connections";
import { ProviderIcon } from "./icons";
import { usePlanner } from "./planner";
import "./ai.css";

const hourName = (h: number) => new Intl.DateTimeFormat(undefined, { hour: "numeric" }).format(new Date(2000, 0, 1, h % 24));

/** Settings › Plume AI: the model Plume uses, its key, and workspace access for other apps (MCP). */
export function AskPane() {
  const [external, setExternal] = useState(false);
  const busy = usePlanner((s) => s.busy);
  const cfg = useProviderConfig();
  return (
    <div className="ai-pane">
      <PaneHeader title="AI connections" subtitle="Choose a model for chat, search summaries and writing tools." />
      <Segmented value={external ? "access" : "use"} onChange={(v) => setExternal(v === "access")}
        options={[{ value: "use", label: "Use AI in Plume" }, { value: "access", label: "Workspace access" }]} />
      {external ? (
        <>
          <p className="muted">Give another app access to Plume through the Model Context Protocol. Only share with an app you trust.</p>
          <WorkspaceAccess />
        </>
      ) : (
        <>
          <ProviderGrid selected={cfg.provider} disabled={busy} change={selectProvider} />
          {busy && <p className="muted">Finish the current chat request before switching providers.</p>}
          <ProviderDetails key={cfg.provider} />
        </>
      )}
    </div>
  );
}

function ProviderGrid({ selected, change, disabled }: { selected: ProviderId; change: (p: ProviderId) => void; disabled?: boolean }) {
  return (
    <div className="ai-grid" role="radiogroup" aria-label="AI provider">
      {PROVIDERS.map((p) => {
        const on = p.id === selected;
        return (
          <button key={p.id} type="button" role="radio" aria-checked={on} disabled={disabled} className={cx("ai-provider-card", on && "on")}
            title={p.title} aria-label={`${p.title}, ${p.connectionLabel}`} onClick={() => change(p.id)}>
            <span className="ai-provider-top"><ProviderIcon id={p.id} size={16} /><span className="grow" />{on && <CircleCheck size={15} />}</span>
            <span className="ai-provider-name">{p.id === "openAI" ? "OpenAI" : p.shortName}</span>
            <span className="ai-provider-kind">{p.connectionLabel}</span>
          </button>
        );
      })}
    </div>
  );
}

function ProviderDetails() {
  const cfg = useProviderConfig();
  const p = cfg.info;
  const busy = usePlanner((s) => s.busy);
  const prefs = usePrefs();
  const [model, setModel] = useState(savedModel());
  const [url, setURL] = useState(savedURL());
  return (
    <div className={cx(busy && "ai-disabled")}>
      <Group title="Connection details">
        <p className="ai-group-caption">{modelStatus()}</p>
        {p.command && <CommandStatusRow command={p.command} />}
        {p.id !== "basic" && (
          <Row label="Model" desc={p.command ? "Leave blank to use the CLI default." : undefined}>
            <input className="input" style={{ width: 220 }} placeholder={p.command ? "Automatic" : p.defaultModel} value={model}
              onChange={(e) => setModel(e.target.value)} onBlur={() => setSavedModel(model.trim())} onKeyDown={(e) => { if (e.key === "Enter") setSavedModel(model.trim()); }} />
          </Row>
        )}
        {(p.id === "ollama" || p.id === "openAI") && (
          <Row label="Address" desc={p.id === "ollama" ? "LM Studio uses http://localhost:1234/v1" : "OpenAI or a compatible API endpoint."}>
            <input className="input" style={{ width: 260 }} placeholder={p.defaultURL} value={url}
              onChange={(e) => setURL(e.target.value)} onBlur={() => setSavedURL(url.trim())} onKeyDown={(e) => { if (e.key === "Enter") setSavedURL(url.trim()); }} />
          </Row>
        )}
        {p.needsKey && (
          <Row label="API key" desc="Stored in Windows Credential Manager.">
            {p.keyURL && <button type="button" className="ai-link" onClick={() => void shell.open(p.keyURL!)}>Get key <ExternalLink size={11} /></button>}
            <KeyField provider={p.id} />
          </Row>
        )}
        {p.id === "basic"
          ? <Row label="Plain answers" desc="Ask Plume answers common questions about your days with Plume's own rules, on this PC. Choose a model above for written answers, planning and writing tools." />
          : <Row label="Test connection" desc="Sends a short test prompt without workspace data."><TestButton key={cfg.provider + cfg.model + cfg.baseURL} disabled={!cfg.ready} /></Row>}
      </Group>

      <Group title="Calendar defaults">
        <p className="ai-group-caption">Applies to events added from Ask Plume and the tray panel.</p>
        <Row label="Alert before events">
          <Select value={prefs.defaultAlert} onChange={(v) => prefs.set({ defaultAlert: v })}
            options={[[-1, "None"], [0, "At start"], [5, "5 min"], [10, "10 min"], [15, "15 min"], [30, "30 min"], [60, "1 hour"]].map(([value, label]) => ({ value: value as number, label: label as string }))} />
        </Row>
        <Row label="Also add a task in Plume" desc="A task at the same time, so the event shows in your task list too.">
          <Switch checked={prefs.alsoReminder} onChange={(v) => prefs.set({ alsoReminder: v })} label="Also add a task in Plume" />
        </Row>
      </Group>

      <Group title="Working hours">
        <p className="ai-group-caption">Free time and “move to when you're free” look inside these hours.</p>
        <Row label="From">
          <Select value={prefs.workStart} onChange={(v) => prefs.set({ workStart: v })} options={Array.from({ length: 8 }, (_, i) => ({ value: i + 5, label: hourName(i + 5) }))} />
        </Row>
        <Row label="Until">
          <Select value={prefs.workEnd} onChange={(v) => prefs.set({ workEnd: v })} options={Array.from({ length: 11 }, (_, i) => ({ value: i + 13, label: hourName(i + 13) }))} />
        </Row>
      </Group>

      <Group title="Shortcuts">
        <Row label="Open Plume AI"><span className="muted">Ctrl+J</span></Row>
        <Row label="Ask about your calendar"><span className="muted">Ctrl+K</span></Row>
      </Group>
    </div>
  );
}

/** A password field that saves to Credential Manager. */
function KeyField({ provider }: { provider: ProviderId }) {
  const connected = useAI((s) => !!s.keys[provider]);
  const [text, setText] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [confirm, ask] = useConfirm();
  useEffect(() => { if (!message) return; const t = setTimeout(() => setMessage(null), 2500); return () => clearTimeout(t); }, [message]);
  const save = async () => {
    if (!text.trim()) return;
    if (await saveKey(provider, text)) { setText(""); setMessage("Saved"); } else setMessage("Couldn’t save key");
  };
  return (
    <>
      <input className="input" type="password" style={{ width: 200 }} placeholder={connected ? "Saved ••••••••" : "Paste key"} value={text}
        onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void save(); }} aria-label="API key" />
      {connected && !text
        ? <Button onClick={() => ask("Disconnect from Plume? This removes Plume’s saved key. Other apps keep their own credentials.", "Disconnect", () => {
          void removeKey(provider).then((ok) => { if (!ok) setMessage("Credential Manager error"); });
        })}>Disconnect</Button>
        : <Button disabled={!text.trim()} onClick={() => void save()}>Save</Button>}
      {message && <span className={cx("ai-small", message === "Saved" ? "ai-green" : "ai-red")}>{message}</span>}
      {confirm}
    </>
  );
}

function TestButton({ disabled }: { disabled: boolean }) {
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      {result && <span className="ai-small muted ai-test-result">{result}</span>}
      {busy && <Spinner />}
      <Button disabled={disabled || busy} onClick={() => {
        setBusy(true);
        complete("Reply with one short friendly sentence.", "Say hello from Plume.")
          .then((r) => setResult("✓ " + r.slice(0, 80)), (e) => setResult(e instanceof Error ? e.message : String(e)))
          .finally(() => setBusy(false));
      }}>Test</Button>
    </>
  );
}

function CommandStatusRow({ command }: { command: CommandId }) {
  const cli = useAI((s) => s.cli);
  const info = COMMANDS[command];
  useEffect(() => {
    const s = useAI.getState().cli;
    if (!(s.command === command && (s.state === "connected" || s.state === "checking" || s.state === "signingIn"))) refreshCli(command);
  }, [command]);
  const mine = cli.command === command;
  const state = mine ? cli.state : "checking";
  const login = info.login.join(" ");
  const detail = state === "checking" || state === "idle" ? "Checking sign-in…"
    : state === "missing" ? "Install the command-line tool on this PC, then check again."
    : state === "signingIn" ? "Finish signing in with your browser."
    : state === "connected" ? "Uses the CLI account on this PC. Disconnect switches Plume back to plain answers."
    : state === "signedOut" ? `Sign in here or run ${command} ${login} in Terminal.`
    : `${cli.message ?? "Something went wrong."} Try ${command} ${login} in Terminal.`;
  return (
    <Row label={info.name} desc={detail}>
      {(state === "checking" || state === "idle") && <Spinner />}
      {state === "signingIn" && <><Spinner /><Button onClick={cancelCli}>Cancel</Button></>}
      {state === "connected" && <>
        <span className="ai-ok"><CircleCheck size={14} />Signed in</span>
        <Button title="Switch to plain answers. Your CLI stays signed in." onClick={() => selectProvider("basic")}>Disconnect</Button>
      </>}
      {state === "missing" && <>
        <button type="button" className="ai-link" onClick={() => void shell.open(info.installURL)}>Install {info.name} <ExternalLink size={11} /></button>
        <Button onClick={() => refreshCli(command)}>Check Again</Button>
      </>}
      {(state === "signedOut" || state === "failed") && <>
        <Button onClick={() => refreshCli(command)}>Check Again</Button>
        <Button variant="primary" onClick={() => refreshCli(command, true)}>Sign In</Button>
      </>}
    </Row>
  );
}

/** Connect an external assistant (Claude Desktop, Claude Code, Codex, Cursor…) to Plume's MCP server. */
function WorkspaceAccess() {
  const [client, setClient] = useState<MCPClient>("Claude Desktop");
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [path, setPath] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  useEffect(() => { void mcp.config().then((c) => setPath(c.command), () => setPath("plume.exe")); }, []);
  const snippet = path ? mcpConfiguration(client, path, editing) : "";
  useEffect(() => { setCopied(false); setStatus(null); }, [snippet]);
  const command = isCommandClient(client);
  const place = mcpConfigPlace(client);
  const install = async (fn: () => Promise<string>, done: (r: string) => string) => {
    setInstalling(true);
    try { setStatus(done(await fn())); } catch (e) { setStatus(e instanceof Error ? e.message : String(e)); }
    setInstalling(false);
  };
  return (
    <>
      <Group title="Connect an external assistant">
        <p className="ai-group-caption">Keep Plume installed where it is. Restart the client after changing its configuration.</p>
        <Row label="Assistant">
          <Select value={client} onChange={setClient} options={MCP_CLIENTS.map((c) => ({ value: c, label: c }))} />
        </Row>
        <Row label="Allow changes" desc={editing ? "This connection can also create notes and events, and change tasks." : "Read-only access to notes, tasks, records and calendar availability."}>
          <Switch checked={editing} onChange={setEditing} label="Allow changes" />
        </Row>
      </Group>
      <Group title={command ? "Run in Terminal" : "Add to your client’s MCP settings"}>
        <p className="ai-group-caption">
          {command ? `To disconnect, run ${removeCommand(client)}.` : `To disconnect, remove the plume entry from the client’s configuration.${place ? ` It is kept in ${place}.` : ""}`}
        </p>
        <pre className="ai-snippet selectable">{snippet || "…"}</pre>
        <div className="ai-row-actions">
          <Button disabled={!snippet} onClick={() => void shell.copyText(snippet).then(() => setCopied(true))}>{copied ? "Copied" : command ? "Copy Command" : "Copy Configuration"}</Button>
          {client === "Claude Desktop" && editing && <Button variant="primary" disabled={installing} onClick={() => void install(mcp.installClaudeDesktop, (p) => `Added Plume to ${p}. Restart Claude to pick it up.`)}>Add to Claude Desktop</Button>}
          {client === "Claude Code" && editing && <Button variant="primary" disabled={installing} onClick={() => void install(mcp.installClaudeCode, () => "Added Plume to Claude Code.")}>Add to Claude Code</Button>}
          {installing && <Spinner />}
          <span className="grow" />
          <span className={cx("ai-small", editing ? "ai-orange" : "muted")}>{editing ? <><Pencil size={12} /> Read and write</> : <><Lock size={12} /> Read only</>}</span>
        </div>
        {status && <p className="ai-small muted">{status}</p>}
      </Group>
    </>
  );
}
