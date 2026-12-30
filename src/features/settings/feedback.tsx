// StudioNineFeedback.swift: the "Report a bug" page, sending to the studio nine API (POST /feedback).
import { useEffect, useReducer, type KeyboardEvent } from "react";
import { create } from "zustand";
import { CircleCheck } from "lucide-react";
import { http, pc, shell } from "@/platform";
import { extra } from "@/store/prefs";
import { Button, Segmented, Spinner } from "@/ui";
import { feedbackReady, pcDetails } from "./panes";

export const APP_ID = "plume";
const APP_NAME = "Plume";
const STORE_URL = "https://getstudionine.com";
const DEFAULT_API = "https://api.getstudionine.com";

export type FeedbackKind = "bug" | "feature";
const KIND_TITLE: Record<FeedbackKind, string> = { bug: "Something's wrong", feature: "An idea" };

/** The studio nine API, overridable with the `account.apiBase` setting. */
export const apiBase = () => (extra<string>("account.apiBase", "") || DEFAULT_API).replace(/\/+$/, "");

let versionCache: string | null = null;
export async function appVersion(): Promise<string> {
  if (versionCache) return versionCache;
  try { versionCache = await shell.appVersion(); } catch { versionCache = "unknown"; }
  return versionCache;
}
let pcCache: string | null = null;
/** "Windows 11 25H2 (build 26200), x64" from Windows itself once it has answered (`loadPcDetails`); until then, from the user agent. */
export const pcDetailsNow = () => pcCache ?? pcDetails(typeof navigator === "undefined" ? "" : navigator.userAgent);
export async function loadPcDetails(): Promise<string> {
  if (pcCache) return pcCache;
  try { pcCache = (await pc.details()) || null; } catch { pcCache = null; }
  return pcDetailsNow();
}

/** The website form, for places with no room for the in-app one (StudioNineFeedback.open). */
export async function openFeedbackSite() {
  const v = await appVersion();
  await shell.open(`${STORE_URL}/feedback.html?app=${encodeURIComponent(APP_ID)}&version=${encodeURIComponent(v)}`);
}

/** Sends a report; throws with the server's error, or a plain one. */
export async function sendFeedback(o: { kind: FeedbackKind; finding: string; desired: string; email: string; includePC: boolean }) {
  let text = o.finding.trim();
  const version = await appVersion();
  if (o.includePC) text += `\n\n— ${await loadPcDetails()}`;
  const body = { appId: APP_ID, appVersion: version, type: o.kind, finding: text, desired: o.desired.trim(), email: o.email.trim() };
  let res;
  try {
    res = await http.fetch({ url: `${apiBase()}/feedback`, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), timeoutMs: 20_000 });
  } catch { throw new Error("Couldn't send. Check your connection and try again."); }
  if (res.status < 200 || res.status >= 300) {
    let msg: string | undefined;
    try { const j = JSON.parse(res.body) as { error?: unknown }; if (typeof j.error === "string") msg = j.error; } catch { /* not JSON */ }
    throw new Error(msg ?? "Couldn't send. Check your connection and try again.");
  }
}

/** What the form holds, kept outside the view so typing survives page switches. */
interface FeedbackModel {
  kind: FeedbackKind; finding: string; desired: string; email: string; includePC: boolean;
  sending: boolean; sent: boolean; error: string | null; version: string;
  patch: (p: Partial<FeedbackModel>) => void;
  submit: () => Promise<void>;
}
export const useFeedback = create<FeedbackModel>((set, get) => ({
  kind: "bug", finding: "", desired: "", email: "", includePC: true, sending: false, sent: false, error: null, version: "",
  patch: (p) => set(p),
  submit: async () => {
    const m = get();
    if (m.sending || !feedbackReady(m.finding, m.desired, m.email)) return;
    set({ sending: true, error: null });
    try { await sendFeedback(m); set({ sent: true }); } catch (e) { set({ error: e instanceof Error ? e.message : String(e) }); }
    set({ sending: false });
  },
}));

export function FeedbackPane() {
  const m = useFeedback();
  const [, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { void loadPcDetails().then(again); }, []);
  useEffect(() => { if (!m.version) void appVersion().then((version) => m.patch({ version })); }, [m]);
  const ready = feedbackReady(m.finding, m.desired, m.email);
  const bug = m.kind === "bug";

  if (m.sent) {
    return (
      <div className="fb-thanks">
        <CircleCheck size={40} color="var(--accent)" />
        <div className="fb-thanks-title">Thanks, report sent</div>
        <div className="muted fb-small">{m.email ? `We'll reply to ${m.email} if we need more details.` : "We read every one."}</div>
        <Button onClick={() => m.patch({ finding: "", desired: "", sent: false })}>Send another</Button>
      </div>
    );
  }
  const onKey = (e: KeyboardEvent) => { if (e.key === "Enter" && e.ctrlKey) { e.preventDefault(); void m.submit(); } };
  return (
    <div className="fb-form" onKeyDown={onKey}>
      <div>
        <div className="fb-title">Report a bug</div>
        <div className="muted fb-small">Tell us what went wrong in {APP_NAME}. Reports go straight to the people who make it.</div>
      </div>
      <Segmented<FeedbackKind> value={m.kind} onChange={(kind) => m.patch({ kind })} options={(["bug", "feature"] as const).map((k) => ({ value: k, label: KIND_TITLE[k] }))} />
      <Field title={bug ? "What happened?" : "What's the idea?"} hint={bug ? "Steps, what you clicked, what you saw" : "What would you like to do"} value={m.finding} onChange={(finding) => m.patch({ finding })} />
      <Field title={bug ? "What did you expect?" : "Why would it help?"} hint={bug ? "What should have happened instead" : "The problem it solves for you"} value={m.desired} onChange={(desired) => m.patch({ desired })} />
      <label className="fb-field">
        <span className="fb-label">Email (optional, if you'd like a reply)</span>
        <input className="input" style={{ maxWidth: 320 }} type="email" placeholder="you@example.com" value={m.email} onChange={(e) => m.patch({ email: e.target.value })} />
      </label>
      <label className="fb-check">
        <input type="checkbox" checked={m.includePC} onChange={(e) => m.patch({ includePC: e.target.checked })} />
        <span>Include {APP_NAME} {m.version || "…"} and PC details ({pcDetailsNow()})</span>
      </label>
      <div className="fb-foot">
        {m.error && <span className="fb-error">{m.error}</span>}
        <span style={{ flex: 1 }} />
        <Button variant="primary" disabled={!ready || m.sending} onClick={() => void m.submit()} title="Ctrl+Enter" style={{ minWidth: 110, justifyContent: "center" }}>
          {m.sending && <Spinner />}{m.sending ? "Sending…" : "Send report"}
        </Button>
      </div>
    </div>
  );
}

function Field({ title, hint, value, onChange }: { title: string; hint: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="fb-field">
      <span className="fb-label">{title}</span>
      <textarea className="input fb-text" placeholder={hint} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
