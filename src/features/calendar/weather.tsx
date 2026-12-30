// A daily forecast from Open-Meteo (free, no key) for the city set in Settings (Extras.swift Weather + WeatherBadge).
import { create } from "zustand";
import { Sun, CloudSun, Cloud, CloudFog, CloudDrizzle, CloudRain, CloudSnow, CloudLightning } from "lucide-react";
import { http } from "@/platform";
import { extra } from "@/store/prefs";
import { formatTime } from "@/core/format";
import { dayKey, weatherIcon, type WeatherIcon } from "./logic";

export const WEATHER_CITY = "calendar.weatherCity";
export const WEATHER_UNIT = "calendar.weatherUnit";

export interface WeatherDay { high: number; low: number; code: number; sunrise: Date | null; sunset: Date | null }
interface WeatherStore { days: Record<string, WeatherDay>; place: string | null; refresh: (force?: boolean) => Promise<void> }

let loadedFor = "";
let loadedAt = 0;
const enc = encodeURIComponent;

export const useWeather = create<WeatherStore>((set) => ({
  days: {}, place: null,
  refresh: async (force = false) => {
    const city = extra<string>(WEATHER_CITY, "").trim();
    const f = extra<string>(WEATHER_UNIT, "c") === "f";
    if (!city) { loadedFor = ""; set({ days: {}, place: null }); return; }
    const tag = city + (f ? "f" : "c");
    if (!force && tag === loadedFor && Date.now() - loadedAt < 3 * 3600_000) return;
    loadedFor = tag; loadedAt = Date.now();
    try {
      const g = await http.fetch({ url: `https://geocoding-api.open-meteo.com/v1/search?count=1&name=${enc(city)}`, timeoutMs: 15000 });
      const hit = (JSON.parse(g.body) as { results?: { name?: string; country_code?: string; latitude: number; longitude: number }[] }).results?.[0];
      if (!hit) { set({ place: "City not found", days: {} }); return; }
      set({ place: [hit.name, hit.country_code].filter(Boolean).join(", ") });
      const zone = enc(Intl.DateTimeFormat().resolvedOptions().timeZone || "auto");
      const r = await http.fetch({ url: `https://api.open-meteo.com/v1/forecast?latitude=${hit.latitude}&longitude=${hit.longitude}&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset&forecast_days=14&timezone=${zone}${f ? "&temperature_unit=fahrenheit" : ""}`, timeoutMs: 15000 });
      const d = (JSON.parse(r.body) as { daily?: Record<string, (string | number)[]> }).daily;
      if (!d?.time) return;
      const days: Record<string, WeatherDay> = {};
      d.time.forEach((t, i) => {
        const hi = d.temperature_2m_max?.[i], lo = d.temperature_2m_min?.[i], code = d.weather_code?.[i];
        if (typeof hi !== "number" || typeof lo !== "number" || typeof code !== "number") return;
        const time = (s: unknown) => (typeof s === "string" ? new Date(s) : null); // "2026-12-23T07:48" reads as local time
        days[String(t)] = { high: hi, low: lo, code, sunrise: time(d.sunrise?.[i]), sunset: time(d.sunset?.[i]) };
      });
      set({ days });
    } catch { loadedFor = ""; }
  },
}));

const ICONS: Record<WeatherIcon, { C: typeof Sun; color: string }> = {
  sun: { C: Sun, color: "#f5a623" }, cloudSun: { C: CloudSun, color: "#f5a623" }, cloud: { C: Cloud, color: "#8e8e93" },
  fog: { C: CloudFog, color: "#8e8e93" }, drizzle: { C: CloudDrizzle, color: "#30b0c7" }, rain: { C: CloudRain, color: "#007aff" },
  snow: { C: CloudSnow, color: "#5ac8fa" }, storm: { C: CloudLightning, color: "#5856d6" },
};
export function WeatherIconFor({ code, size = 12 }: { code: number; size?: number }) {
  const { C, color } = ICONS[weatherIcon(code)];
  return <C size={size} color={color} strokeWidth={2} />;
}

/** "☀ 12°" for a day, when there is a forecast. */
export function WeatherBadge({ day, compact = false }: { day: Date; compact?: boolean }) {
  const w = useWeather((s) => s.days[dayKey(day)]);
  if (!w) return null;
  const tip = w.sunrise ? `Sunrise ${formatTime(w.sunrise)}${w.sunset ? ` · Sunset ${formatTime(w.sunset)}` : ""}` : undefined;
  return (
    <span className="cal-weather" style={{ fontSize: compact ? 10.5 : 12 }} title={tip}>
      <WeatherIconFor code={w.code} size={compact ? 11 : 13} />
      <span>{Math.round(w.high)}°</span>
      {!compact && <span className="faint">{Math.round(w.low)}°</span>}
    </span>
  );
}
