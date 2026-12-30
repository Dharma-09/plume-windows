// StudioNineLicense.swift's UI: the Licence pane and the lock screen shown when the trial is over.
// The rules themselves (keys, device passes, the trial) run in Rust (src-tauri/src/license.rs) behind `platform.license`.
import { useEffect, useState, type KeyboardEvent } from "react";
import { create } from "zustand";
import { BadgeCheck, Check } from "lucide-react";
import { license, shell, windows, type LicenseState } from "@/platform";
import { Button, Row, Spinner, useConfirm } from "@/ui";
import { Card, Group } from "./pieces";
import { describeLeft, licenseReady, priceFor } from "./panes";
import appIcon from "./appicon.png";

const NAME = "Plume";
const STORE_URL = "https://getstudionine.com";

// ---------- the licence state, shared by the pane and the lock screen ----------

interface LicenseStore {
  state: LicenseState | null;
  price: string;
  /** What the form holds (LicenseText), kept outside the views so typing survives switching panes. */
  key: string; email: string; error: string | null; busy: boolean;
  refresh: () => Promise<void>;
  patch: (p: Partial<LicenseStore>) => void;
  enter: () => Promise<boolean>;
}

export const useLicense = create<LicenseStore>((set, get) => ({
  state: null, price: "CA$3.99", key: "", email: "", error: null, busy: false,
  refresh: async () => { try { set({ state: await license.get() }); } catch { /* the app keeps the last answer */ } },
  patch: (p) => set(p),
  /** LicenseGate.enter: activates a typed key with the email it was bought with. */
  enter: async () => {
    const { key, email } = get();
    if (!licenseReady(key, email) || get().busy) return false;
    set({ busy: true, error: null });
    try {
      // The server needs the purchase email (unless the launcher already activated the key on this PC).
      const state = await license.activate(key.trim(), email.trim());
      set({ state, key: "", email: "", busy: false, error: null });
      return true;
    } catch (e) {
      set({ busy: false, error: String(e).replace(/^Error:\s*/, "") });
      return false;
    }
  },
}));

let started = false;
/** Reads the licence once and follows `license://changed`. */
function startLicense() {
  if (started) return;
  started = true;
  void useLicense.getState().refresh();
  void license.onChanged((state) => useLicense.setState({ state }));
  void shell.locale().then((l) => useLicense.setState({ price: priceFor(l.region) })).catch(() => {});
}

export function useLicenseState() {
  useEffect(startLicense, []);
  return useLicense();
}

/** Locked: the trial is over, or the first trial is waiting for the server to confirm it (unless this build is free). */
export const isLocked = (s: LicenseState | null) => !!s && (s.state === "expired" || (s.state === "unlicensed" && !s.free));
const isStore = (s: LicenseState | null) => !!s && (s.menuTitle.includes("Microsoft Store") || (s.message ?? "").includes("Microsoft Store"));
/** "6 days" from the menu line ("Free trial · 6 days left · Buy Plume…"), or from daysLeft. */
function trialLeft(s: LicenseState): string {
  const m = /Free trial · (.+?) left/.exec(s.menuTitle);
  return m ? m[1]! : describeLeft((s.daysLeft ?? 0) * 86400);
}

/** The Licence page's headline and the line under it (LicenseGate.standing). */
export function standing(s: LicenseState | null, price: string): { title: string; detail: string } {
  if (!s) return { title: NAME, detail: "" };
  switch (s.state) {
    case "licensed": return { title: `${NAME} is yours`, detail: s.free ? "" : s.message ?? "" };
    case "trial": return { title: `Free trial · ${trialLeft(s)} left`, detail: s.message ?? `Then ${price} once to keep using ${NAME}. No subscription.` };
    case "unlicensed": return { title: "Free trial · waiting to connect", detail: s.message ?? "" };
    default: return { title: "Your free trial is over", detail: s.message ?? `Buy once for ${price}, then everything comes back.` };
  }
}

/** The gate's notice (why a key is not working, connect to start the trial...): the message, unless it is only the default line. */
export const noticeOf = (s: LicenseState | null) => (s?.state !== "licensed" && s?.message && !/^(Buy once for|Then .* once to keep)/.test(s.message) ? s.message : null);

const buyAll = () => void shell.open(`${STORE_URL}/buy.html`);
const openLauncher = () => void shell.open(`${STORE_URL}/download.html`);

// ---------- the Licence pane ----------

const FEATURES: [string, [string, string][]][] = [
  ["Your days", [
    ["Tray calendar", "A month, your days ahead and your reminders, a click away."],
    ["Every calendar", "Outlook, Google, iCloud and the rest, as Windows has them."],
    ["Join calls", "One click into Zoom, Meet, Teams and Webex."],
  ]],
  ["Typing", [
    ["Say it, it's added", "“Lunch with Sam Fri 1pm at Noma” becomes the event."],
    ["Reminders too", "“remind me to buy milk tomorrow 6pm”."],
    ["Repeats and alerts", "every weekday, alert 10m, for 90 min, /work."],
  ]],
];

export function LicensePane() {
  const { state, price, key, email, error, busy, patch, enter, refresh } = useLicenseState();
  const [confirm, ask] = useConfirm();
  useEffect(() => { void refresh(); }, [refresh]);
  const head = standing(state, price);
  const licensed = state?.state === "licensed";
  const store = isStore(state);
  const onEnter = (e: KeyboardEvent) => { if (e.key === "Enter") void enter(); };

  return (
    <>
      {confirm}
      <div className="lic-hero">
        <div className="lic-glow"><img src={appIcon} width={104} height={104} alt="" /></div>
        <h1>{head.title}</h1>
        {head.detail && <p className="muted">{head.detail}</p>}
        {licensed && <div className="lic-badge"><BadgeCheck size={15} /> Licensed</div>}
      </div>

      <Group title="Plan">
        {licensed && state?.key ? (<>
          <Row label="Licence key" desc="Kept on this PC for every studio nine app.">
            <span className="lic-mono muted">{state.key}</span>
          </Row>
          <Row label="Remove from this PC" desc="Takes the key off this PC, so you can use it on another one. Plume locks again here once the trial is over.">
            <Button variant="danger" onClick={() => ask(`Remove your licence key from this PC? ${NAME} will lock until a key is entered again.`, "Remove key", async () => {
              try { useLicense.setState({ state: await license.deactivate() }); } catch (e) { useLicense.setState({ error: String(e) }); }
            })}>Deactivate</Button>
          </Row>
        </>) : licensed ? (
          <Row label={store ? "Microsoft Store" : "Licence"} desc={state?.message || (state?.free ? "This build of Plume needs no licence." : undefined)} />
        ) : store ? (
          <Row label={`Buy ${NAME}`} desc={`${price} once. Opens the Microsoft Store.`}>
            <Button variant="primary" onClick={() => void license.buy()}>Buy</Button>
          </Row>
        ) : (<>
          <Row label={`Buy ${NAME}`} desc={`${price} once. Opens the shop in your browser.`}>
            <Button variant="primary" onClick={() => void license.buy()}>Buy</Button>
          </Row>
          <Row label="Licence key" desc={<span className={error ? "lic-error" : undefined}>{error ?? noticeOf(state) ?? "Paste the SN9- key from your email. The launcher adds it for you."}</span>}>
            <input className="input lic-mono" style={{ width: 190 }} placeholder="SN9-…" value={key} onChange={(e) => patch({ key: e.target.value, error: null })} onKeyDown={onEnter} spellCheck={false} />
          </Row>
          <Row label="Email" desc="The email address you bought the key with.">
            <input className="input" style={{ width: 190 }} type="email" placeholder="you@example.com" value={email} onChange={(e) => patch({ email: e.target.value, error: null })} onKeyDown={onEnter} />
            <Button disabled={!licenseReady(key, email) || busy} onClick={() => void enter()}>{busy ? <Spinner /> : null}Activate</Button>
          </Row>
        </>)}
      </Group>

      {!store && (
        <Group title="studio nine">
          <Row label="Every app" desc="One key for every studio nine app."><Button onClick={buyAll}>Get All Apps</Button></Row>
          <Row label="studio nine launcher" desc="Installs and updates your apps, and adds your key to each."><Button onClick={openLauncher}>Open</Button></Row>
        </Group>
      )}

      <div className="lic-included">
        <h2>What's included</h2>
        <p className="muted">Everything {NAME} does, for {price} once.</p>
      </div>
      <Card className="lic-features">
        {FEATURES.map(([group, items]) => (
          <div key={group}>
            <div className="lic-fgroup">{group.toUpperCase()}</div>
            {items.map(([name, text], i) => (
              <div key={name} className="lic-feature" data-last={i === items.length - 1 || undefined}>
                <div><div className="lic-fname">{name}</div><div className="muted">{text}</div></div>
                <Check size={16} className="lic-check" />
              </div>
            ))}
          </div>
        ))}
      </Card>
    </>
  );
}

// ---------- the lock screen ----------

/**
 * The licence lock (LicenseLockView), over the whole window. Renders nothing unless the licence says the app is locked,
 * so it can be mounted always. `preview` shows it regardless (screenshots, `--license-preview`).
 */
export function LockScreen({ preview }: { preview?: boolean } = {}) {
  const { state, price, key, email, error, busy, patch, enter } = useLicenseState();
  const [shake, setShake] = useState(false);
  if (!preview && !isLocked(state)) return null;
  const waiting = state?.state === "unlicensed";
  // A key is on this PC but not working yet (LicenseGate.pendingKey): the notice says why.
  const pendingKey = !!state?.message && /confirm your licence|key was bought with|clock is behind/.test(state.message);
  const title = pendingKey ? `Activate your licence for ${NAME}` : waiting ? `Connect to keep trying ${NAME}` : `Your free trial of ${NAME} is over`;
  const note = error ?? noticeOf(state);
  const unlock = async () => { if (!licenseReady(key, email)) return; const ok = await enter(); if (!ok) { setShake(true); setTimeout(() => setShake(false), 400); } };
  const onKey = (e: KeyboardEvent) => { if (e.key === "Enter") void unlock(); };

  return (
    <div className="lock-scrim" role="dialog" aria-modal="true" aria-label={title}>
      <div className={"lock-card" + (shake ? " shake" : "")}>
        <div className="lock-head">
          <img src={appIcon} width={44} height={44} alt="" />
          <div>
            <div className="lock-title">{title}</div>
            <div className="lock-muted">Unlock it with your studio nine licence key and the email you bought it with.</div>
          </div>
        </div>
        <label className="lock-label" htmlFor="lock-key">LICENCE KEY</label>
        <input id="lock-key" autoFocus className={"lock-field mono" + (error ? " bad" : "")} placeholder="SN9-…" spellCheck={false} value={key} onChange={(e) => patch({ key: e.target.value, error: null })} onKeyDown={onKey} />
        <label className="lock-label" htmlFor="lock-email" style={{ marginTop: 14 }}>EMAIL</label>
        <input id="lock-email" type="email" className={"lock-field" + (error ? " bad" : "")} placeholder="you@example.com" value={email} onChange={(e) => patch({ email: e.target.value, error: null })} onKeyDown={onKey} />
        <div className={"lock-note" + (note ? " warn" : "")}>{note ?? "Your key works on one PC at a time. The launcher adds it for you when you sign in."}</div>
        <div className="lock-buttons">
          <button type="button" className="lock-btn accent" disabled={!licenseReady(key, email) || busy} onClick={() => void unlock()}>{busy ? "Unlocking…" : "Unlock"}</button>
          <button type="button" className="lock-btn" onClick={() => void license.buy()}>Buy {NAME} · {price}</button>
        </div>
        <div className="lock-rule" />
        <div className="lock-links">
          <button type="button" className="lock-link" onClick={buyAll}>Get all apps</button>
          <button type="button" className="lock-link" onClick={openLauncher}>Open the launcher</button>
          <span style={{ flex: 1 }} />
          <button type="button" className="lock-quit" onClick={() => void windows.quit()}>Quit</button>
        </div>
      </div>
    </div>
  );
}
