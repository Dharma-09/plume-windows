// Background work of the calendar in the main window: refresh every few minutes and when the window comes back into
// focus, the weather, and the alerts of local Plume events (with Join when they have a call link).
import { addDays, startOfDay } from "@/core/dates";
import { formatTime, minutesText } from "@/core/format";
import { useEvents } from "@/store/events";
import { useNav } from "@/store/nav";
import { usePrefs } from "@/store/prefs";
import { notify, shell, windows } from "@/platform";
import { serviceName } from "./logic";
import { useWeather } from "./weather";

let started = false;
const REFRESH_MS = 5 * 60_000;

export function startCalendarServices(): () => void {
  if (started || typeof window === "undefined") return () => {};
  started = true;
  const store = useEvents.getState();
  const today = startOfDay(new Date());
  void store.refreshSources().then(() => store.ensureRange(addDays(today, -7), addDays(today, 45)));
  void useWeather.getState().refresh();

  let lastRefresh = Date.now();
  const refresh = () => { lastRefresh = Date.now(); void useEvents.getState().refresh(); void useWeather.getState().refresh(); };
  const timer = setInterval(refresh, REFRESH_MS);
  const onFocus = () => { if (Date.now() - lastRefresh > 30_000) refresh(); };
  window.addEventListener("focus", onFocus);

  // weather follows the city setting
  let city = `${usePrefs.getState().extra["calendar.weatherCity"] ?? ""}|${usePrefs.getState().extra["calendar.weatherUnit"] ?? ""}`;
  const unsubPrefs = usePrefs.subscribe((p) => {
    const now = `${p.extra["calendar.weatherCity"] ?? ""}|${p.extra["calendar.weatherUnit"] ?? ""}`;
    if (now !== city) { city = now; void useWeather.getState().refresh(true); }
  });

  // alerts of local events and subscribed calendars
  const links = new Map<string, string>();
  let lastCheck = Date.now() - 60_000;
  const check = () => {
    const now = Date.now();
    const s = useEvents.getState();
    // Plume's own events and subscribed calendars (nothing else alerts for those); the Windows calendar app alerts for its accounts
    const alerting = new Set(s.sources.filter((x) => x.kind === "local" || x.kind === "ics").map((x) => x.id));
    const list = s.between(new Date(now - 86400_000), new Date(now + 2 * 86400_000)).filter((e) => alerting.has(e.calendarId) && e.alerts?.length);
    for (const e of list) {
      const start = new Date(e.start).getTime();
      for (const m of e.alerts ?? []) {
        const at = start - m * 60_000;
        if (at <= lastCheck || at > now) continue;
        const tag = `event:${e.id}`;
        if (e.callLink) links.set(tag, e.callLink);
        const when = e.allDay ? "Today" : m === 0 ? `Now · ${formatTime(new Date(start))}` : `In ${minutesText(m)} · ${formatTime(new Date(start))}`;
        void notify.show({
          title: e.title, body: [when, e.location].filter(Boolean).join("\n"), tag,
          actions: e.callLink ? [{ id: "join", title: `Join ${serviceName(e.callLink)}` }] : undefined,
        });
      }
    }
    lastCheck = now;
  };
  const alertTimer = setInterval(check, 30_000);
  const unlisten = notify.onAction(({ tag, action }) => {
    if (!tag?.startsWith("event:")) return;
    const link = links.get(tag);
    if (action === "join" && link) { void shell.open(link); return; }
    const id = tag.slice("event:".length);
    const e = useEvents.getState().events.find((x) => x.id === id);
    void windows.showMain();
    if (e) useNav.getState().patch({ inspected: e });
  });

  return () => {
    started = false;
    clearInterval(timer); clearInterval(alertTimer);
    window.removeEventListener("focus", onFocus);
    unsubPrefs();
    void unlisten.then((f) => f());
  };
}
