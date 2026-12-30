import { useEffect, useState } from "react";
import {
  BadgeCheck, Calendar, CalendarPlus, CircleCheck, Cloud, Code, Hash, Mail, MessagesSquare, MousePointer2, Search, Sparkles, Sun, Terminal, Users,
} from "lucide-react";
import { mcp, shell } from "@/platform";
import { useEvents } from "@/store/events";
import { useNav } from "@/store/nav";
import { usePrefs } from "@/store/prefs";
import { Button, PaneHeader, Popover, Select, Spinner, anchorOf, cx, type Anchor } from "@/ui";
import { useProviderConfig } from "./ai";
import {
  CONNECTORS, CONNECTOR_GROUPS, connector, isChat, mcpConfigPlace, mcpConfiguration, postToChat, refreshConnections, removeCommand,
  removeWebhook, saveWebhook, useConnections, validWebhook, type ChatKind, type ConnectorGroup, type ConnectorKind,
} from "./connections";
import "./ai.css";

const MCP_KEY = (k: ConnectorKind) => `ai.connected.${k}`;

function Glyph({ kind, size = 19 }: { kind: ConnectorKind; size?: number }) {
  switch (kind) {
    case "google": return <Calendar size={size} />;
    case "outlook": return <Mail size={size} />;
    case "icloud": return <Cloud size={size} />;
    case "subscribed": return <CalendarPlus size={size} />;
    case "slack": return <Hash size={size} />;
    case "discord": return <MessagesSquare size={size} />;
    case "teams": return <Users size={size} />;
    case "claudeDesktop": return <Sun size={size} />;
    case "cursor": return <MousePointer2 size={size} />;
    case "claudeCode": return <Code size={size} />;
    case "codex": return <Terminal size={size} />;
    case "models": return <Sparkles size={size} />;
  }
}

/** Whether a connection is on: calendar sources in Plume, a webhook saved, Plume added to the app, a model ready. */
function useConnected(): (k: ConnectorKind) => boolean {
  const sources = useEvents((s) => s.sources);
  const webhooks = useConnections((s) => s.webhooks);
  const extra = usePrefs((s) => s.extra);
  const cfg = useProviderConfig();
  return (k) => {
    const named = (...words: string[]) => sources.some((s) => words.some((w) => s.name.toLowerCase().includes(w) || (s.url ?? "").toLowerCase().includes(w)));
    switch (k) {
      case "google": return sources.some((s) => s.kind === "google") || named("google", "gmail");
      case "outlook": return sources.some((s) => s.kind === "outlook") || named("outlook", "hotmail", "live.com", "office", "microsoft", "exchange");
      case "icloud": return named("icloud");
      case "subscribed": return sources.some((s) => s.kind === "ics");
      case "slack": case "discord": case "teams": return !!webhooks[k];
      case "models": return cfg.ready;
      default: return extra[MCP_KEY(k)] === true;
    }
  };
}

/** Settings › Connections: the services Plume works with, in one place. */
export function ConnectionsPane() {
  const [tab, setTab] = useState<0 | 1>(0);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<ConnectorGroup | "">("");
  const isOn = useConnected();
  useEffect(() => { void refreshConnections(); void useEvents.getState().refreshSources().catch(() => {}); }, []);
  const connectedCount = CONNECTORS.filter((c) => isOn(c.kind)).length;
  const shown = CONNECTORS.filter((c) => (tab === 0 || isOn(c.kind)) && (group === "" || c.group === group)
    && (query === "" || `${c.name} ${c.blurb}`.toLowerCase().includes(query.toLowerCase())));
  return (
    <div className="ai-pane">
      <PaneHeader title="Connections" subtitle="Calendars, chat apps and AI tools Plume works with." />
      <div className="ai-tabs">
        <button type="button" className={cx("ai-tab", tab === 0 && "on")} onClick={() => setTab(0)}>Browse connections</button>
        <button type="button" className={cx("ai-tab", tab === 1 && "on")} onClick={() => setTab(1)}>Connected <span className="ai-count">{connectedCount}</span></button>
      </div>
      <div className="ai-filter">
        <span className="ai-searchbox"><Search size={14} className="faint" /><input placeholder="Search connections" value={query} onChange={(e) => setQuery(e.target.value)} /></span>
        <Select value={group} onChange={setGroup} options={[{ value: "", label: "All categories" }, ...CONNECTOR_GROUPS.map((g) => ({ value: g, label: g }))]} />
      </div>
      {shown.length === 0 && <div className="ai-empty muted">{tab === 1 ? "Nothing connected yet." : "No connections match."}</div>}
      {CONNECTOR_GROUPS.map((g) => {
        const list = shown.filter((c) => c.group === g);
        if (list.length === 0) return null;
        return (
          <section key={g}>
            <h3 className="ai-group-head">{g}</h3>
            <div className="ai-cards">{list.map((c) => <ConnectorCard key={c.kind} kind={c.kind} on={isOn(c.kind)} />)}</div>
          </section>
        );
      })}
      <hr className="pane-rule" style={{ marginTop: 18 }} />
      <div className="ai-small muted">
        Use Plume in Claude, Cursor and Codex: <button type="button" className="ai-link" onClick={() => useNav.getState().openSettings("ask")}>Plume MCP →</button>
      </div>
    </div>
  );
}

function ConnectorCard({ kind, on }: { kind: ConnectorKind; on: boolean }) {
  const c = connector(kind);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const act = (el: HTMLElement) => {
    if (kind === "models") { useNav.getState().openSettings("ask"); return; }
    if ((kind === "google" || kind === "icloud") && !on) { useNav.getState().openSettings("accounts"); return; }
    setAnchor(anchorOf(el));
  };
  return (
    <div className="ai-conn">
      <span className="ai-conn-icon" style={{ color: c.tint }}>
        <Glyph kind={kind} />
        {on && <CircleCheck size={14} className="ai-conn-check" />}
      </span>
      <div className="ai-conn-body">
        <div className="ai-conn-name">{c.name}<span className="ai-conn-built"><BadgeCheck size={11} />Built by Plume</span></div>
        <div className="ai-conn-blurb">{c.blurb}</div>
      </div>
      <Button size="sm" onClick={(e) => act(e.currentTarget)}>{on ? "Manage" : "Connect"}</Button>
      {anchor && <Popover anchor={anchor} align="end" onClose={() => setAnchor(null)}><ConnectorDetail kind={kind} on={on} close={() => setAnchor(null)} /></Popover>}
    </div>
  );
}

function ConnectorDetail({ kind, on, close }: { kind: ConnectorKind; on: boolean; close: () => void }) {
  const c = connector(kind);
  const [status, setStatus] = useState<string | null>(null);
  return (
    <div className="ai-detail">
      <div className="ai-detail-head" style={{ color: c.tint }}><Glyph kind={kind} size={16} /><b>{c.name}</b></div>
      <p className="ai-small muted">{c.blurb}.</p>
      {isChat(kind) ? <Webhook kind={kind} on={on} close={close} setStatus={setStatus} />
        : kind === "claudeDesktop" || kind === "cursor" || kind === "claudeCode" || kind === "codex" ? <McpApp kind={kind} on={on} setStatus={setStatus} />
        : kind === "outlook" ? <Outlook on={on} setStatus={setStatus} />
        : kind === "subscribed" ? <Subscribe close={close} />
        : <>
          <p className="ai-small muted">Calendar accounts are added once, in Settings › Accounts (or to the Windows calendar), and Plume shows them. Remove one there to disconnect it.</p>
          <Button onClick={() => { close(); useNav.getState().openSettings("accounts"); }}>Open Accounts</Button>
        </>}
      {status && <p className="ai-small muted">{status}</p>}
    </div>
  );
}

function Webhook({ kind, on, close, setStatus }: { kind: ChatKind; on: boolean; close: () => void; setStatus: (s: string | null) => void }) {
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const name = connector(kind).name;
  if (on) {
    return (
      <>
        <div className="ai-row-actions">
          <Button disabled={busy} onClick={() => {
            setBusy(true);
            postToChat(kind, "Plume is connected ✓").then(() => setStatus("Sent. Check the channel."), (e) => setStatus(e instanceof Error ? e.message : String(e))).finally(() => setBusy(false));
          }}>Send a test message</Button>
          {busy && <Spinner />}
          <span className="grow" />
          <Button variant="danger" onClick={() => { void removeWebhook(kind); close(); }}>Disconnect</Button>
        </div>
        <p className="ai-small muted">Send a page from its Share menu.</p>
      </>
    );
  }
  const help = kind === "slack" ? "In Slack, add the Incoming Webhooks app to a channel and paste its webhook link here."
    : kind === "discord" ? "In Discord, open Channel Settings › Integrations › Webhooks, make one and paste its link here."
    : "In Teams, open the channel’s ••• menu › Workflows › “Post to a channel when a webhook request is received” (or Connectors › Incoming Webhook), and paste its link here.";
  const placeholder = kind === "slack" ? "https://hooks.slack.com/services/…" : kind === "discord" ? "https://discord.com/api/webhooks/…" : "https://….webhook.office.com/… or https://….logic.azure.com/…";
  return (
    <>
      <p className="ai-small muted">{help}</p>
      <input className="input ai-wide" placeholder={placeholder} value={link} onChange={(e) => setLink(e.target.value)} />
      <div className="ai-row-actions">
        <span className="grow" />
        <Button variant="primary" disabled={!link} onClick={() => {
          const url = validWebhook(kind, link);
          if (!url) { setStatus(`That isn’t a ${name} webhook link.`); return; }
          void saveWebhook(kind, url).then((ok) => setStatus(ok ? "Connected." : "Couldn’t save it in Credential Manager."));
        }}>Connect</Button>
      </div>
    </>
  );
}

function McpApp({ kind, on, setStatus }: { kind: "claudeDesktop" | "cursor" | "claudeCode" | "codex"; on: boolean; setStatus: (s: string | null) => void }) {
  const [path, setPath] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void mcp.config().then((c) => setPath(c.command), () => setPath("plume.exe")); }, []);
  const client = kind === "claudeDesktop" ? "Claude Desktop" : kind === "cursor" ? "Cursor" : kind === "claudeCode" ? "Claude Code" : "Codex";
  const name = connector(kind).name;
  const mark = (v: boolean) => usePrefs.getState().setExtra(MCP_KEY(kind), v);
  const snippet = path ? (on && (kind === "codex" || kind === "claudeCode") ? removeCommand(client) : mcpConfiguration(client, path, true)) : "";
  const copy = () => void shell.copyText(snippet).then(() => setStatus("Copied."));
  const run = async (fn: () => Promise<string>, done: (r: string) => string) => {
    setBusy(true);
    try { setStatus(done(await fn())); mark(true); } catch (e) { setStatus(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  const place = mcpConfigPlace(client);
  return (
    <>
      {kind === "claudeDesktop" && (on
        ? <p className="ai-small muted">Plume is in {name}’s MCP settings. Restart {name} after changes. To disconnect, remove the plume entry from {place}.</p>
        : <p className="ai-small muted">Plume adds itself to {name}’s MCP settings, keeping your other servers. Restart {name} afterwards.</p>)}
      {kind === "cursor" && <p className="ai-small muted">{on ? "To disconnect, remove the plume entry from" : "Add this to"} {place}, then restart Cursor.</p>}
      {(kind === "claudeCode" || kind === "codex") && <p className="ai-small muted">{on ? "To disconnect, run this in Terminal:" : "Run this once in Terminal:"}</p>}
      {kind !== "claudeDesktop" && <pre className="ai-snippet small selectable">{snippet || "…"}</pre>}
      <div className="ai-row-actions">
        {busy && <Spinner />}
        <span className="grow" />
        {kind !== "claudeDesktop" && <Button onClick={copy}>Copy</Button>}
        {kind === "claudeDesktop" && !on && <Button variant="primary" disabled={busy} onClick={() => void run(mcp.installClaudeDesktop, (p) => `Done. Restart Claude to pick it up. (${p})`)}>Connect</Button>}
        {kind === "claudeCode" && !on && <Button variant="primary" disabled={busy} onClick={() => void run(mcp.installClaudeCode, () => "Done. Plume is in Claude Code.")}>Add for me</Button>}
        {kind === "cursor" && !on && <Button variant="primary" onClick={() => { copy(); mark(true); }}>Copy and mark connected</Button>}
        {kind === "codex" && !on && <Button variant="primary" onClick={() => { copy(); mark(true); }}>Copy and mark connected</Button>}
        {on && <Button variant="danger" onClick={() => { mark(false); setStatus(kind === "claudeDesktop" || kind === "cursor" ? `Marked as disconnected. Remove plume from ${place} too.` : "Marked as disconnected."); }}>Disconnect</Button>}
      </div>
    </>
  );
}

function Outlook({ on, setStatus }: { on: boolean; setStatus: (s: string | null) => void }) {
  const [link, setLink] = useState("");
  if (on) {
    return (
      <>
        <p className="ai-small muted">Plume shows your Outlook calendars. To disconnect, remove the account in Settings › Accounts.</p>
        <Button onClick={() => useNav.getState().openSettings("accounts")}>Open Accounts</Button>
      </>
    );
  }
  return (
    <>
      <ol className="ai-steps">
        <li>Open Settings › Accounts and add your Microsoft account. It's the one for Outlook.com, Hotmail and Microsoft 365.</li>
        <li>Sign in with Microsoft.</li>
        <li>Turn on its calendars. Plume shows Connected as soon as they sync.</li>
      </ol>
      <Button variant="primary" onClick={() => useNav.getState().openSettings("accounts")}>Open Accounts</Button>
      <hr className="divider" />
      <p className="ai-small muted">Work account won’t sign in, or your calendar is only in the Outlook app? Publish it instead: in Outlook on the web, open Settings › Calendar › Shared calendars › Publish a calendar, choose Can view all details, and paste the ICS link in Settings › Accounts. Plume shows it read-only.</p>
      <input className="input ai-wide" placeholder="https://outlook.office365.com/owa/calendar/…/calendar.ics" value={link} onChange={(e) => setLink(e.target.value)} />
      <div className="ai-row-actions">
        <span className="grow" />
        <Button disabled={!link} onClick={() => {
          const ok = /^(https|webcal):\/\/outlook\.(office365|live|office)\.com\/.*\.ics(\?.*)?$/i.test(link.trim());
          if (!ok) { setStatus("That isn't an Outlook calendar link. Copy the ICS link (it ends in .ics) from Publish a calendar."); return; }
          void shell.copyText(link.trim()).then(() => { setStatus("Link copied. Paste it under Subscribe to a calendar in Settings › Accounts."); useNav.getState().openSettings("accounts"); });
        }}>Add Calendar</Button>
      </div>
    </>
  );
}

function Subscribe({ close }: { close: () => void }) {
  return (
    <>
      <p className="ai-small muted">Calendar links (webcal:// or https:// to an .ics file) are added in Settings › Accounts under Subscribe to a calendar.</p>
      <div className="ai-row-actions"><span className="grow" /><Button variant="primary" onClick={() => { close(); useNav.getState().openSettings("accounts"); }}>Open Accounts</Button></div>
    </>
  );
}
