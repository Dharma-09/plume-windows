// How long it takes to drive to an event's place from the home address set in Settings › General (Extras.swift Travel).
// The Mac asks Apple Maps. Here the places are found with OpenStreetMap's Nominatim and the drive timed with the public
// OSRM router (free, no key, no traffic). Nothing is looked up unless a home address is set.
import { http } from "@/platform";
import { extra } from "@/store/prefs";
import { travelText, travelWorthy } from "./logic";

export const HOME_ADDRESS = "calendar.homeAddress";
type Point = { lat: number; lon: number };
const places = new Map<string, Promise<Point | null>>();
const drives = new Map<string, Promise<number | null>>();

async function geocode(query: string): Promise<Point | null> {
  const r = await http.fetch({ url: `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`, headers: { "Accept-Language": "en" }, timeoutMs: 15000 });
  if (r.status !== 200) return null;
  const hit = (JSON.parse(r.body) as { lat?: string; lon?: string }[])[0];
  const lat = Number(hit?.lat), lon = Number(hit?.lon);
  return hit && Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
}
/** A place found once per session (a failed lookup is tried again next time). */
function locate(query: string): Promise<Point | null> {
  const key = query.trim().toLowerCase();
  let p = places.get(key);
  if (!p) { p = geocode(query).catch(() => null); places.set(key, p); p.then((v) => { if (!v) places.delete(key); }); }
  return p;
}

async function route(a: Point, b: Point): Promise<number | null> {
  const r = await http.fetch({ url: `https://router.project-osrm.org/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=false`, timeoutMs: 15000 });
  if (r.status !== 200) return null;
  const seconds = (JSON.parse(r.body) as { routes?: { duration?: number }[] }).routes?.[0]?.duration;
  return typeof seconds === "number" && seconds >= 0 ? seconds : null;
}

/** "25 min drive · leave by 2:35 PM", or null when there is no home address, no address in the place, or no answer. */
export async function estimateTravel(place: string, arriving: Date): Promise<string | null> {
  const home = extra<string>(HOME_ADDRESS, "").trim();
  if (!travelWorthy(home, place)) return null;
  try {
    const [from, to] = await Promise.all([locate(home), locate(place)]);
    if (!from || !to) return null;
    const key = `${from.lat},${from.lon}>${to.lat},${to.lon}`;
    let d = drives.get(key);
    if (!d) { d = route(from, to).catch(() => null); drives.set(key, d); d.then((v) => { if (v === null) drives.delete(key); }); }
    const seconds = await d;
    return seconds === null ? null : travelText(seconds, arriving);
  } catch { return null; }
}
