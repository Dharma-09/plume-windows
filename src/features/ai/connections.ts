// Connections: the services Plume works with, in one place (Connections.swift). Calendar accounts are added in
// Settings › Accounts; chat apps through an incoming webhook (kept in Credential Manager); AI apps through Plume's MCP server.
// The notes Share menu sends a page with `postToChat`.

import { create } from "zustand";
import { http, secrets } from "@/platform";

export type ConnectorKind =
  | "google" | "outlook" | "icloud" | "subscribed"
  | "slack" | "discord" | "teams"
  | "claudeDesktop" | "cursor" | "claudeCode" | "codex" | "models";
export type ChatKind = "slack" | "discord" | "teams";
export type ConnectorGroup = "Calendars & reminders" | "Communication" | "AI tools";

export const CONNECTOR_GROUPS: ConnectorGroup[] = ["Calendars & reminders", "Communication", "AI tools"];

export interface Connector { kind: ConnectorKind; group: ConnectorGroup; name: string; blurb: string; tint: string }

export const CONNECTORS: Connector[] = [
  { kind: "google", group: "Calendars & reminders", name: "Google Calendar", blurb: "See and plan your Google calendar events in Plume", tint: "#4285f5" },
  { kind: "outlook", group: "Calendars & reminders", name: "Outlook", blurb: "Your Outlook and Microsoft 365 calendars, beside your notes", tint: "#0073c7" },
  { kind: "icloud", group: "Calendars & reminders", name: "iCloud", blurb: "Bring iCloud calendars into Plume through the Windows calendar", tint: "#4099f2" },
  { kind: "subscribed", group: "Calendars & reminders", name: "Subscribed calendar", blurb: "Holidays, sports or school terms from a calendar link", tint: "#ff3b30" },
  { kind: "slack", group: "Communication", name: "Slack", blurb: "Send a page to a Slack channel in one click", tint: "#4a154b" },
  { kind: "discord", group: "Communication", name: "Discord", blurb: "Post a page to a Discord channel", tint: "#5966f2" },
  { kind: "teams", group: "Communication", name: "Microsoft Teams", blurb: "Post a page or a summary to a Teams channel", tint: "#5059c9" },
  { kind: "claudeDesktop", group: "AI tools", name: "Claude", blurb: "Ask Claude about your notes, tasks and calendar", tint: "#d97857" },
  { kind: "cursor", group: "AI tools", name: "Cursor", blurb: "Read and update Plume from Cursor", tint: "#262626" },
  { kind: "claudeCode", group: "AI tools", name: "Claude Code", blurb: "Use your Plume workspace from Claude Code", tint: "#d97857" },
  { kind: "codex", group: "AI tools", name: "Codex", blurb: "Use your Plume workspace from Codex", tint: "#404040" },
  { kind: "models", group: "AI tools", name: "AI models", blurb: "Claude, ChatGPT, Gemini, Grok, Ollama or a signed-in CLI", tint: "#af52de" },
];

export const connector = (kind: ConnectorKind) => CONNECTORS.find((c) => c.kind === kind)!;

/** Chat apps are reached by an incoming webhook kept in Credential Manager under this name. */
export const webhookAccount = (kind: ChatKind) => `connection.${kind}.webhook`;
export const isChat = (k: ConnectorKind): k is ChatKind => k === "slack" || k === "discord" || k === "teams";

/** The link if it is a webhook of that app (https only, on the app's own host), else null. */
export function validWebhook(kind: ChatKind, text: string): string | null {
  let url: URL;
  try { url = new URL(text.trim()); } catch { return null; }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  switch (kind) {
    case "slack": return host === "hooks.slack.com" ? url.toString() : null;
    case "discord": return (host === "discord.com" || host === "discordapp.com") && url.pathname.startsWith("/api/webhooks/") ? url.toString() : null;
    case "teams":
      // Teams Incoming Webhook (…webhook.office.com) or a Workflows "post to a channel" link (…logic.azure.com, …powerplatform.com)
      return host.endsWith(".webhook.office.com") || host.endsWith(".logic.azure.com") || host.endsWith(".powerplatform.com") || host.endsWith(".environment.api.powerplatform.com") ? url.toString() : null;
  }
}

/** What is posted: Discord's `content` (2000 characters at most), Slack's `text`, a Teams card. */
export function webhookBody(kind: ChatKind, text: string): string {
  switch (kind) {
    case "discord": return JSON.stringify({ content: text.slice(0, 1990), allowed_mentions: { parse: [] } });
    case "slack": return JSON.stringify({ text: text.slice(0, 39000) });
    case "teams": return JSON.stringify({
      type: "message",
      attachments: [{ contentType: "application/vnd.microsoft.card.adaptive", content: {
        $schema: "http://adaptivecards.io/schemas/adaptive-card.json", type: "AdaptiveCard", version: "1.4",
        body: [{ type: "TextBlock", text: text.slice(0, 20000), wrap: true }],
      } }],
    });
  }
}

interface ConnectionsStore { webhooks: Partial<Record<ChatKind, boolean>>; tick: number }
export const useConnections = create<ConnectionsStore>(() => ({ webhooks: {}, tick: 0 }));

/** Reads which chat apps are connected. */
export async function refreshConnections(): Promise<void> {
  const webhooks: Partial<Record<ChatKind, boolean>> = {};
  for (const k of ["slack", "discord", "teams"] as ChatKind[]) {
    try { webhooks[k] = !!(await secrets.get(webhookAccount(k))); } catch { webhooks[k] = false; }
  }
  useConnections.setState((s) => ({ webhooks, tick: s.tick + 1 }));
}

export async function saveWebhook(kind: ChatKind, url: string): Promise<boolean> {
  try { await secrets.set(webhookAccount(kind), url); } catch { return false; }
  await refreshConnections();
  return true;
}

export async function removeWebhook(kind: ChatKind): Promise<void> {
  try { await secrets.remove(webhookAccount(kind)); } catch { /* already gone */ }
  await refreshConnections();
}

/** The chat apps that can take a page now. */
export const connectedChats = (): ChatKind[] => (["slack", "discord", "teams"] as ChatKind[]).filter((k) => useConnections.getState().webhooks[k]);

/** Posts text to the chat app's channel. Throws with words to show. */
export async function postToChat(kind: ChatKind, text: string): Promise<void> {
  const name = connector(kind).name;
  const url = await secrets.get(webhookAccount(kind)).catch(() => null);
  if (!url) throw new Error(`${name} isn’t connected.`);
  let status = 0;
  try {
    status = (await http.fetch({ url, method: "POST", headers: { "content-type": "application/json" }, body: webhookBody(kind, text), timeoutMs: 15_000 })).status;
  } catch (e) {
    throw new Error(`Couldn’t reach ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (status < 200 || status >= 300) throw new Error(`${name} answered ${status}. Check the webhook link in Settings › Connections.`);
}

// ---- MCP clients (the snippet shown in Plume AI › Workspace access)

export type MCPClient = "Codex" | "Claude Code" | "Claude Desktop" | "Cursor" | "Other MCP client";
export const MCP_CLIENTS: MCPClient[] = ["Codex", "Claude Code", "Claude Desktop", "Cursor", "Other MCP client"];
export const isCommandClient = (c: MCPClient) => c === "Codex" || c === "Claude Code";
export const removeCommand = (c: MCPClient) => (c === "Codex" ? "codex mcp remove plume" : "claude mcp remove --scope user plume");

/** The text to paste: a command for the CLIs, else the JSON for the client's MCP settings. */
export function mcpConfiguration(client: MCPClient, path: string, editing: boolean): string {
  const args = editing ? ["--mcp"] : ["--mcp", "--read-only"];
  if (isCommandClient(client)) {
    const quoted = `"${path.replace(/"/g, '\\"')}"`;
    const command = client === "Codex" ? "codex mcp add plume --" : "claude mcp add --scope user --transport stdio plume --";
    return [command, quoted, ...args].join(" ");
  }
  return JSON.stringify({ mcpServers: { plume: { args, command: path } } }, null, 2);
}

/** Where each client keeps its MCP settings on Windows (shown so the person can find it). */
export function mcpConfigPlace(client: MCPClient): string | null {
  switch (client) {
    case "Claude Desktop": return "%APPDATA%\\Claude\\claude_desktop_config.json";
    case "Cursor": return "%USERPROFILE%\\.cursor\\mcp.json";
    default: return null;
  }
}

/** An Outlook "Publish a calendar" ICS link, else null. */
export function outlookFeed(text: string): string | null {
  let raw = text.trim();
  if (raw.startsWith("webcal://")) raw = "https://" + raw.slice("webcal://".length);
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== "https:") return null;
  if (!["outlook.office365.com", "outlook.live.com", "outlook.office.com"].includes(url.hostname.toLowerCase())) return null;
  return url.pathname.toLowerCase().endsWith(".ics") ? url.toString() : null;
}
