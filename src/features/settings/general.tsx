// Settings › General (GeneralPane in Settings.swift) and Settings › Notes & pages (NotesPane).
import { useEffect, useState } from "react";
import { CircleCheck, CircleMinus } from "lucide-react";
import { usePrefs, type MenuBarStyle, type Theme } from "@/store/prefs";
import { hotkey, notify, pc, shell } from "@/platform";
import { Button, IconButton, Row, Select, Switch } from "@/ui";
import { TypewriterSettings } from "@/features/typewriter";
import { Dim, ExtraSwitch, Group, PaneHeader, PrefSwitch, useExtra } from "./pieces";
import { COMMON_ZONES, HOTKEYS, timeIn } from "./panes";

/** `extra` keys this pane writes for other areas (the Mac's UserDefaults keys under an area namespace). */
export const KEYS = {
  weatherCity: "calendar.weatherCity", weatherUnit: "calendar.weatherUnit", homeAddress: "calendar.homeAddress", zones: "calendar.extraTimeZones",
  newPageIcon: "newPage.icon", newPageFont: "newPage.font", newPageSmall: "newPage.smallText", newPageWide: "newPage.fullWidth",
} as const;

const THEMES: { value: Theme; label: string }[] = [{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }];
const TRAY: { value: MenuBarStyle; label: string }[] = [
  { value: "dateIcon", label: "Calendar with today's date" },
  { value: "icon", label: "Plume" },
  { value: "date", label: "Date, such as Wed 16 Dec" },
  { value: "nextEvent", label: "Next event, such as Standup in 12m" },
];

/** What Windows says about Plume's notifications, as UNUserNotificationCenter's status on the Mac. */
export function notifyDetail(status: string): string | undefined {
  switch (status) {
    case "disabledForUser": return "Off for Plume, so reminders and call alerts won't appear. Turn on Notifications for Plume in Windows Settings.";
    case "disabledForApplication": return "Plume's notifications are turned off, so reminders and call alerts won't appear. Turn them on in Windows Settings.";
    case "disabledByGroupPolicy": return "Notifications are turned off for this PC by its administrator, so reminders and call alerts won't appear.";
    case "disabledByManifest": return "Notifications are turned off for this copy of Plume.";
    default: return undefined;
  }
}

/** Whether Windows lets Plume show alerts, checked by itself, with what to do when it doesn't. */
function NotificationStatus() {
  const [status, setStatus] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    let live = true;
    const check = () => { void pc.notifyStatus().then((s) => { if (live) setStatus(s); }, () => { if (live) setStatus("unknown"); }); };
    check();
    window.addEventListener("focus", check);
    return () => { live = false; window.removeEventListener("focus", check); };
  }, []);
  const off = !!status && status !== "enabled" && status !== "unknown";
  const detail = status ? notifyDetail(status) : undefined;
  return (
    <Group title="Notifications" caption="Task reminders, alerts before calls and the morning briefing come as notifications.">
      <Row label="Notifications" desc={detail ?? (sent ? "Sent. If nothing appeared, check Do not disturb in Windows." : status === "unknown" ? "Windows decides whether Plume's notifications show. Turn them on or off for Plume in Windows Settings." : undefined)}>
        {status === "enabled" && <span className="set-on"><CircleCheck size={15} /> On</span>}
        {!off && <Button onClick={() => { void notify.show({ title: "Plume", body: "Notifications are on." }).catch(() => {}); setSent(true); }}>Send a test</Button>}
        {(off || status === "unknown") && <Button onClick={() => void shell.open("ms-settings:notifications")}>Open Notification Settings</Button>}
      </Row>
    </Group>
  );
}

function AutostartRow() {
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { shell.autostart.get().then(setOn, () => setOn(false)); }, []);
  const change = async (v: boolean) => {
    setOn(v); setError(null);
    try { await shell.autostart.set(v); setOn(await shell.autostart.get()); } catch (e) { setError(String(e)); setOn(!v); }
  };
  return (
    <Row label="Open Plume at login" desc={error ?? undefined}>
      <Switch label="Open Plume at login" checked={!!on} onChange={(v) => void change(v)} />
    </Row>
  );
}

function ZonesRow() {
  const [zones, setZones] = useExtra<string[]>(KEYS.zones, []);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  const left = COMMON_ZONES.filter((z) => !zones.includes(z));
  const name = (id: string) => id.replace(/_/g, " ");
  return (
    <div className="set-zones">
      {zones.map((id) => (
        <div key={id} className="set-zone">
          <span>{name(id)}</span>
          <span style={{ flex: 1 }} />
          <span className="muted tabular">{timeIn(id, new Date())}</span>
          <IconButton title={`Remove ${name(id)}`} onClick={() => setZones(zones.filter((z) => z !== id))}><CircleMinus size={15} /></IconButton>
        </div>
      ))}
      <select className="select" style={{ width: 200 }} value="" onChange={(e) => { if (e.target.value) setZones([...zones, e.target.value]); }} disabled={left.length === 0}>
        <option value="">Add a time zone</option>
        {left.map((z) => <option key={z} value={z}>{name(z)}</option>)}
      </select>
    </div>
  );
}

function TextExtra({ k, placeholder, width, onCommit }: { k: string; placeholder: string; width: number; onCommit?: () => void }) {
  const [value, setValue] = useExtra<string>(k, "");
  return <input className="input" style={{ width }} placeholder={placeholder} value={value} onChange={(e) => setValue(e.target.value)} onBlur={onCommit} onKeyDown={(e) => { if (e.key === "Enter") onCommit?.(); }} />;
}

export function GeneralPane() {
  const p = usePrefs();
  const [unit, setUnit] = useExtra<string>(KEYS.weatherUnit, "c");
  // The shortcut is registered by the app services (features/panel) from the prefs; applying it here too takes effect at once.
  const [hotkeyError, setHotkeyError] = useState<string | null>(null);
  const applyHotkey = (on: boolean, choice: string) => {
    setHotkeyError(null);
    void hotkey.set(on ? choice : null).catch((e) => setHotkeyError(String(e).replace(/^Error:\s*/, "")));
  };

  return (
    <>
      <PaneHeader pane="general" />
      <NotificationStatus />

      <Group title="Appearance">
        <Row label="Theme"><Select className="w140" value={p.theme} options={THEMES} onChange={(theme) => p.set({ theme })} /></Row>
      </Group>

      <Group title="Tray">
        <Row label="Show"><Select className="w280" value={p.menuBar} options={TRAY} onChange={(menuBar) => p.set({ menuBar })} /></Row>
      </Group>

      <Group title="Opening" caption="Click Plume in the tray, or press the shortcut from anywhere. Right-click it for Settings and Quit.">
        <PrefSwitch title="Quiet mode" detail="Start in the tray. Pause meeting alerts, the Join bar and briefings. Task reminders stay on." k="quietMode" />
        <Row label="Open with a shortcut">
          <Switch label="Open with a shortcut" checked={p.hotKey} onChange={(hotKey) => { p.set({ hotKey }); applyHotkey(hotKey, p.hotKeyChoice); }} />
        </Row>
        <Dim disabled={!p.hotKey}>
          <Row label="Shortcut" desc={hotkeyError ? <span className="lic-error">{hotkeyError}</span> : undefined}>
            <Select className="w160" value={HOTKEYS.some((h) => h.value === p.hotKeyChoice) ? p.hotKeyChoice : HOTKEYS[0]!.value} options={HOTKEYS}
              onChange={(hotKeyChoice) => { p.set({ hotKeyChoice }); applyHotkey(p.hotKey, hotKeyChoice); }} />
          </Row>
        </Dim>
        <AutostartRow />
      </Group>

      <Group title="Weather" caption="A forecast on each day of the week and month, from Open-Meteo. Leave empty to hide it.">
        <Row label="City"><TextExtra k={KEYS.weatherCity} placeholder="e.g. Toronto" width={200} /></Row>
        <Row label="Units"><Select className="w100" value={unit} options={[{ value: "c", label: "°C" }, { value: "f", label: "°F" }]} onChange={setUnit} /></Row>
      </Group>

      <Group title="Travel time" caption="When an event has an address, its details show the drive and when to leave. To work this out, the home address and the event's address are sent to OpenStreetMap and a public routing server. Leave empty to turn it off.">
        <Row label="Home address"><TextExtra k={KEYS.homeAddress} placeholder="Street, city" width={260} /></Row>
      </Group>

      <Group title="Time zones" caption="Event details also show the time in these places.">
        <ZonesRow />
      </Group>

      <Group title="Calendar window">
        <PrefSwitch title="Hide weekends in Week view" k="hideWeekends" />
        <PrefSwitch title="Show week numbers" k="weekNumbers" />
      </Group>

      <Group title="Days ahead">
        <Row label="Show the next">
          <Select className="w120" value={p.daysAhead} options={[3, 7, 14, 30].map((d) => ({ value: d, label: `${d} days` }))} onChange={(daysAhead) => p.set({ daysAhead })} />
        </Row>
      </Group>
    </>
  );
}

// ---------- Notes & pages ----------

const PAGE_FONTS = [{ value: "", label: "Default" }, { value: "serif", label: "Serif" }, { value: "mono", label: "Mono" }];

export function NotesPane() {
  const [icon, setIcon] = useExtra<string>(KEYS.newPageIcon, "");
  const [font, setFont] = useExtra<string>(KEYS.newPageFont, "");
  return (
    <>
      <PaneHeader pane="notes" />
      <Group title="New pages">
        <Row label="Icon" desc="The emoji a new page starts with.">
          <input className="input" style={{ width: 60, textAlign: "center" }} placeholder="📝" value={icon} onChange={(e) => setIcon(e.target.value)} />
        </Row>
        <Row label="Font" desc="Default, Serif or Mono. Each page can still change its own.">
          <Select className="w140" value={font} options={PAGE_FONTS} onChange={setFont} />
        </Row>
        <ExtraSwitch title="Small text" detail="Start pages with smaller type." k={KEYS.newPageSmall} fallback={false} />
        <ExtraSwitch title="Full width" detail="Use the whole window instead of a centred column." k={KEYS.newPageWide} fallback={false} />
      </Group>

      <Group title="Writing">
        <PrefSwitch title="Check grammar and correct spelling" detail="Underline mistakes and fix typos as you type, in every note and in typewriter mode. Undo a correction with Ctrl+Z." k="noteWritingAssistance" />
        <PrefSwitch title="Suggest words as you type" detail="Shows the rest of a word or phrase in grey; press Tab to take it." k="noteSuggestions" />
      </Group>

      <TypewriterSettings />
    </>
  );
}
