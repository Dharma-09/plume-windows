// Settings › Calendars and Settings › Accounts (Settings.swift CalendarsPane, Integrations.swift AccountsPane, Holidays.swift).
import { useEffect, useMemo, useState } from "react";
import { Building2, CalendarDays, Cloud, Globe2, Mail, Plus, RefreshCw, Rss, Server, Trash2 } from "lucide-react";
import type { CalSource } from "@/core/types";
import { useEvents, holidayChoice, detectedCountry, type SavedCalendar } from "@/store/events";
import { usePrefs } from "@/store/prefs";
import { shell } from "@/platform";
import { Button, Group, PaneHeader, Row, Select, Switch, toast, useConfirm, useMenu } from "@/ui";
import { HOLIDAY_ALL, HOLIDAY_HERE, accountKind, hourName, regionName, regions, sourceGroup, type AccountIcon } from "./logic";
import { Dot, useAsk } from "./pieces";

export const CALENDAR_COLORS: [string, string][] = [
  ["Red", "#ff3b30"], ["Orange", "#ff9500"], ["Yellow", "#ffcc00"], ["Green", "#34c759"], ["Mint", "#00c7be"], ["Teal", "#30b0c7"],
  ["Blue", "#007aff"], ["Indigo", "#5856d6"], ["Purple", "#af52de"], ["Pink", "#ff2d55"], ["Brown", "#a2845e"], ["Gray", "#8e8e93"],
];
const WINDOWS_ACCOUNTS = "ms-settings:emailandaccounts";
const WINDOWS_CALENDAR_PRIVACY = "ms-settings:privacy-calendar";

// ---------------------------------------------------------------- Calendars

export function CalendarsPane() {
  const p = usePrefs();
  const sources = useEvents((s) => s.sources);
  const writable = sources.filter((s) => s.kind === "local");
  const choice = (p.extra["calendar.holidayCountry"] as string | undefined) ?? HOLIDAY_HERE;
  const list = useMemo(() => regions(), []);
  const here = detectedCountry();
  useEffect(() => { void useEvents.getState().refreshSources(); }, []);
  const setCountry = (v: string) => { p.setExtra("calendar.holidayCountry", v); void useEvents.getState().refreshSources(); };
  void holidayChoice;

  return (
    <div>
      <PaneHeader title="Calendars" subtitle="Which calendars show, and where new events and reminders go." />

      <Group title="Holidays">
        <p className="desc muted small" style={{ margin: "4px 0 6px" }}>Plume shows the public holidays of your country, and hides holiday calendars of other countries. It finds your country from your Windows region (Settings › Time & language › Language & region).</p>
        <Row label="Show holidays for">
          <select className="select" style={{ width: 240 }} value={choice} onChange={(e) => setCountry(e.target.value)}>
            <option value={HOLIDAY_HERE}>Where this PC is{here ? ` (${regionName(here, navigator.language) ?? here})` : ""}</option>
            <option value={HOLIDAY_ALL}>Every country</option>
            <option disabled>──────────</option>
            {list.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
          </select>
        </Row>
      </Group>

      <Group title="New things go to">
        <p className="desc muted small" style={{ margin: "4px 0 6px" }}>Type /name to send one somewhere else: “Gym 6pm /personal”.</p>
        <Row label="Events">
          <select className="select" style={{ width: 220 }} value={p.defaultCalendar ?? ""} onChange={(e) => p.set({ defaultCalendar: e.target.value || null })}>
            <option value="">The PC's default (Plume)</option>
            {writable.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Row>
        <Row label="Reminders" desc="Reminders (“remind me to…”) become Plume tasks." />
      </Group>

      <Group title="Calendar defaults">
        <Row label="Event length" desc="How long a new event is when you don't say.">
          <Select value={p.defaultMinutes} onChange={(v) => p.set({ defaultMinutes: v })} options={[15, 30, 45, 60, 90, 120].map((m) => ({ value: m, label: m < 60 ? `${m} min` : m % 60 ? `${m / 60} hours` : m === 60 ? "1 hour" : `${m / 60} hours` }))} />
        </Row>
        <Row label="Alert before events">
          <Select value={p.defaultAlert} onChange={(v) => p.set({ defaultAlert: v })} options={[[-1, "None"], [0, "At start"], [5, "5 min"], [10, "10 min"], [15, "15 min"], [30, "30 min"], [60, "1 hour"]].map(([v, l]) => ({ value: v as number, label: l as string }))} />
        </Row>
        <Row label="Also add a task" desc="A matching task in Tasks for each timed event, so the meeting shows in your task list.">
          <Switch checked={p.alsoReminder} onChange={(v) => p.set({ alsoReminder: v })} />
        </Row>
      </Group>

      <Group title="Working hours">
        <p className="desc muted small" style={{ margin: "4px 0 6px" }}>Free time and “move to when you're free” look inside these hours.</p>
        <Row label="From"><Select value={p.workStart} onChange={(v) => p.set({ workStart: v })} options={[5, 6, 7, 8, 9, 10, 11, 12].map((h) => ({ value: h, label: hourName(h) }))} /></Row>
        <Row label="Until"><Select value={p.workEnd} onChange={(v) => p.set({ workEnd: v })} options={Array.from({ length: 11 }, (_, i) => 13 + i).map((h) => ({ value: h, label: hourName(h) }))} /></Row>
      </Group>

      <Group title="Agenda">
        <Row label="Show tasks due by the picked day"><Switch checked={p.showReminders} onChange={(v) => p.set({ showReminders: v })} /></Row>
        <Row label="Show events I declined"><Switch checked={p.showDeclined} onChange={(v) => p.set({ showDeclined: v })} /></Row>
        <Row label="Show the next"><Select value={p.daysAhead} onChange={(v) => p.set({ daysAhead: v })} options={[3, 7, 14, 30].map((d) => ({ value: d, label: `${d} days` }))} /></Row>
      </Group>

      <Group title="Calendar window">
        <Row label="Hide weekends in Week view"><Switch checked={p.hideWeekends} onChange={(v) => p.set({ hideWeekends: v })} /></Row>
        <Row label="Show week numbers"><Switch checked={p.weekNumbers} onChange={(v) => p.set({ weekNumbers: v })} /></Row>
      </Group>
    </div>
  );
}

// ---------------------------------------------------------------- Accounts

const SERVICES: [string, typeof Mail, string, string][] = [
  ["Google", Globe2, "#4285f4", "Gmail and Google Workspace calendars, with Meet links"],
  ["Microsoft Outlook", Mail, "#0078d4", "Outlook.com and Microsoft 365, with Teams links"],
  ["Exchange", Building2, "#0078d4", "Work accounts on Exchange servers"],
  ["Yahoo", Mail, "#6001d2", "Yahoo calendars"],
  ["iCloud", Cloud, "#30b0c7", "Apple calendars"],
];
const GOOGLE_HOLIDAYS: [string, string][] = [
  ["Australia", "en.australian"], ["Brazil", "en.brazilian"], ["Canada", "en.canadian"], ["China", "en.china"],
  ["France", "en.french"], ["Germany", "en.german"], ["India", "en.indian"], ["Ireland", "en.irish"],
  ["Italy", "en.italian"], ["Japan", "en.japanese"], ["Mexico", "en.mexican"], ["Netherlands", "en.dutch"],
  ["New Zealand", "en.new_zealand"], ["Singapore", "en.singapore"], ["South Africa", "en.sa"], ["Spain", "en.spain"],
  ["United Kingdom", "en.uk"], ["United States", "en.usa"],
];
const RELIGIOUS: [string, string][] = [
  ["Christian holidays", "en.christian"], ["Jewish holidays", "en.judaism"], ["Muslim holidays", "en.islamic"],
  ["Hindu holidays", "en.hinduism"], ["Orthodox holidays", "en.orthodox_christianity"],
];
const holidayLink = (id: string) => `https://calendar.google.com/calendar/ical/${id}%23holiday%40group.v.calendar.google.com/public/basic.ics`;
const ACCOUNT_ICONS: Record<AccountIcon, { Icon: typeof Mail; color: string }> = {
  google: { Icon: Globe2, color: "#4285f4" }, outlook: { Icon: Mail, color: "#0078d4" }, icloud: { Icon: Cloud, color: "#30b0c7" },
  yahoo: { Icon: Mail, color: "#6001d2" }, exchange: { Icon: Building2, color: "#0078d4" }, other: { Icon: CalendarDays, color: "var(--accent)" },
};

export function AccountsPane() {
  const store = useEvents();
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [askNode, ask] = useAsk();
  const [confirmNode, confirm] = useConfirm();
  useEffect(() => { void store.refreshSources(); }, []);
  const windowsCals = store.sources.filter((s) => s.kind === "windows" || s.kind === "google" || s.kind === "outlook");
  /** The accounts Windows holds calendars for, each with its calendars (as the Mac's account rows). */
  const byKind = useMemo(() => {
    const m = new Map<string, CalSource[]>();
    for (const s of windowsCals) { const g = sourceGroup(s); m.set(g, [...(m.get(g) ?? []), s]); }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [windowsCals]);

  const subscribe = async (url: string, name?: string) => {
    setBusy(true); setError(null);
    const r = await useEvents.getState().subscribe(url, name);
    setBusy(false);
    if (r.ok) { setLink(""); toast(`Subscribed${name ? ` to ${name}` : ""}`); } else setError(r.error);
  };
  const [countries, openCountries] = useMenu(() => GOOGLE_HOLIDAYS.map(([n, id]) => ({ label: n, onSelect: () => void subscribe(holidayLink(id), `Holidays in ${n}`) })));
  const [religious, openReligious] = useMenu(() => RELIGIOUS.map(([n, id]) => ({ label: n, onSelect: () => void subscribe(holidayLink(id), n) })));

  return (
    <div>
      <PaneHeader title="Accounts" subtitle="Google, Outlook, Exchange, iCloud and subscribed calendars." />

      <Group title="Calendars on Windows">
        <p className="desc muted small" style={{ margin: "4px 0 6px" }}>Plume reads the calendars of the accounts added to Windows. Turn sync on or off in Windows Settings › Accounts › Email & accounts. Changes there apply to other apps on this PC.</p>
        <Row label="Manage or disconnect accounts">
          <Button onClick={() => void shell.open(WINDOWS_ACCOUNTS)}>Email & accounts…</Button>
          <Button icon={<RefreshCw size={13} />} onClick={() => void store.refresh().then(() => toast("Calendars refreshed"))}>Refresh</Button>
        </Row>
        {store.windowsError && (
          <Row label="Calendar access" desc={`Allow Plume to read your calendars. ${store.windowsError}`}>
            <Button onClick={() => void shell.open(WINDOWS_CALENDAR_PRIVACY)}>Open Privacy Settings…</Button>
          </Row>
        )}
        {byKind.length === 0 && <Row label="No Windows accounts yet" desc={store.windowsError ? "Allow calendar access first." : "Add one below, or subscribe to a calendar by its link."} />}
        {byKind.map(([title, list]) => {
          const kind = accountKind(title);
          const { Icon, color } = ACCOUNT_ICONS[kind.icon];
          return (
            <div key={title} className="cal-acct">
              <Icon size={22} color={color} />
              <div className="grow"><div style={{ fontWeight: 500 }}>{title}</div><div className="small muted">{kind.name} · {list.length} calendar{list.length === 1 ? "" : "s"}: {list.map((c) => c.name).join(", ")}</div></div>
              <span className="cal-acct-dots">{list.slice(0, 8).map((c) => <Dot key={c.id} color={c.color} />)}</span>
            </div>
          );
        })}
      </Group>

      <Group title="Add an account">
        <p className="desc muted small" style={{ margin: "4px 0 6px" }}>Accounts are added to Windows once; Plume and every calendar app then see them. Nothing goes through our servers.</p>
        {SERVICES.map(([name, Icon, color, desc]) => (
          <div key={name} className="cal-acct">
            <Icon size={20} color={color} />
            <div className="grow"><div style={{ fontWeight: 500 }}>{name}</div><div className="small muted">{desc}</div></div>
            <Button onClick={() => void shell.open(WINDOWS_ACCOUNTS)}>Add…</Button>
          </div>
        ))}
        <div className="cal-acct">
          <Server size={20} color="var(--t-teal)" />
          <div className="grow"><div style={{ fontWeight: 500 }}>Any calendar by link</div><div className="small muted">Fastmail, Nextcloud, Proton and others that give an .ics address: subscribe below.</div></div>
        </div>
      </Group>

      <Group title="Subscribe to a calendar">
        <p className="desc muted small" style={{ margin: "4px 0 6px" }}>
          Holidays, sports fixtures, school terms, or your own calendar by its private address. Google Calendar: Settings › your calendar › Integrate calendar › Secret address in iCal format. Outlook.com: Settings › Calendar › Shared calendars › Publish a calendar › ICS link.
        </p>
        <div style={{ display: "flex", gap: 8, padding: "8px 0" }}>
          <input className="input" style={{ flex: 1 }} placeholder="webcal:// or https:// link to an .ics calendar" value={link} onChange={(e) => { setLink(e.target.value); setError(null); }} onKeyDown={(e) => { if (e.key === "Enter" && link.trim()) void subscribe(link); }} />
          <Button variant="primary" disabled={!link.trim() || busy} onClick={() => void subscribe(link)}>{busy ? "Subscribing…" : "Subscribe"}</Button>
        </div>
        {error && <div style={{ color: "var(--danger)", fontSize: 13 }}>{error}</div>}
        {store.saved.ics.map((c) => <SavedRow key={c.id} c={c} icon={<Rss size={14} />} ask={ask} confirm={confirm} />)}
      </Group>

      <Group title="On this PC">
        <p className="desc muted small" style={{ margin: "4px 0 6px" }}>Calendars kept by Plume beside your workspace. Events you add go here.</p>
        <div className="cal-saved"><Dot color="#007aff" size={10} /><span className="grow">Plume</span><span className="small faint">Default</span></div>
        {store.saved.local.map((c) => <SavedRow key={c.id} c={c} icon={null} ask={ask} confirm={confirm} />)}
        <Button icon={<Plus size={13} />} onClick={async () => { const n = await ask("New calendar", "Name it, such as Work or Family."); if (n) await useEvents.getState().addLocalCalendar(n, CALENDAR_COLORS[(store.saved.local.length + 3) % CALENDAR_COLORS.length]![1]); }}>New Calendar…</Button>
      </Group>

      <Group title="Holidays">
        <p className="desc muted small" style={{ margin: "4px 0 6px" }}>Your country's public holidays already show (Settings › Calendars). Add others as their own calendar.</p>
        <div style={{ display: "flex", gap: 8, padding: "8px 0" }}>
          <Button onClick={openCountries}>Add country holidays</Button>
          <Button onClick={openReligious}>Add religious holidays</Button>
        </div>
      </Group>
      {countries}{religious}{askNode}{confirmNode}
    </div>
  );
}

function SavedRow({ c, icon, ask, confirm }: { c: SavedCalendar; icon: React.ReactNode; ask: (t: string, m: string, p?: string, v?: string) => Promise<string | null>; confirm: (text: string, ok: string, run: () => void) => void }) {
  const [menu, open] = useMenu(() => CALENDAR_COLORS.map(([n, hex]) => ({ label: n, icon: <Dot color={hex} size={10} />, checked: hex === c.color, onSelect: () => void useEvents.getState().editCalendar(c.id, { color: hex }) })));
  return (
    <div className="cal-saved">
      <button type="button" className="iconbtn" title="Colour" onClick={open}><Dot color={c.color} size={10} /></button>
      {icon}
      <span className="grow" title={c.url}>{c.name}</span>
      <Button size="sm" onClick={async () => { const n = await ask("Rename calendar", "A new name for this calendar.", "", c.name); if (n) await useEvents.getState().editCalendar(c.id, { name: n }); }}>Rename</Button>
      <Button size="sm" variant="quiet" title="Remove" onClick={() => confirm(c.url ? `Unsubscribe from “${c.name}”?` : `Delete “${c.name}” and its events?`, c.url ? "Unsubscribe" : "Delete", () => void useEvents.getState().removeCalendar(c.id))}><Trash2 size={13} /></Button>
      {menu}
    </div>
  );
}
