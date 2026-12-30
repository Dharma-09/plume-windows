import { beforeEach, describe, expect, it, vi } from "vitest";
import { accountKind, freeSlots, sourceGroup, travelText, travelWorthy } from "./logic";

const at = (d: number, h = 0, m = 0) => new Date(2026, 11, d, h, m);
const ev = (id: string, s: Date, e: Date, extra: Record<string, unknown> = {}) => ({ id, start: s.toISOString(), end: e.toISOString(), allDay: false, ...extra });

describe("travel text", () => {
  it("says the drive and when to leave, five minutes early", () => {
    // 25 min drive, arriving 15:00: leave by 14:30
    expect(travelText(25 * 60, at(21, 15))).toMatch(/^25 min drive · leave by 2:30\s?PM$/i);
  });
  it("says hours for whole hours and at least a minute", () => {
    expect(travelText(3600, at(21, 15))).toMatch(/^1 h drive/);
    expect(travelText(20, at(21, 15))).toMatch(/^1 min drive/);
    expect(travelText(95 * 60, at(21, 15))).toMatch(/^95 min drive/);
  });
  it("looks up only real addresses when a home is set", () => {
    expect(travelWorthy("1 Main St, Toronto", "Noma, Copenhagen")).toBe(true);
    expect(travelWorthy("", "Noma, Copenhagen")).toBe(false);
    expect(travelWorthy("  ", "Noma")).toBe(false);
    expect(travelWorthy("1 Main St", "https://zoom.us/j/1")).toBe(false);
    expect(travelWorthy("1 Main St", " ")).toBe(false);
  });
});

describe("accounts", () => {
  it("names the kind of account from what Windows calls it", () => {
    expect(accountKind("someone@gmail.com")).toEqual({ name: "Google", icon: "google" });
    expect(accountKind("Outlook")).toEqual({ name: "Outlook", icon: "outlook" });
    expect(accountKind("Hotmail")).toMatchObject({ icon: "outlook" });
    expect(accountKind("iCloud")).toMatchObject({ icon: "icloud" });
    expect(accountKind("Yahoo Mail")).toMatchObject({ icon: "yahoo" });
    expect(accountKind("Contoso Exchange")).toMatchObject({ icon: "exchange" });
    expect(accountKind("Fastmail")).toEqual({ name: "Account", icon: "other" });
  });
  it("groups Windows calendars under their account and the rest under their kind", () => {
    const s = (kind: "local" | "windows" | "ics" | "holidays", account?: string) => ({ id: "x", name: "n", color: "#000", kind, account });
    expect(sourceGroup(s("windows", "Gmail"))).toBe("Gmail");
    expect(sourceGroup(s("windows"))).toBe("Windows");
    expect(sourceGroup(s("windows", "  "))).toBe("Windows");
    expect(sourceGroup(s("local"))).toBe("On this PC");
    expect(sourceGroup(s("ics", "ignored"))).toBe("Subscribed");
    expect(sourceGroup(s("holidays"))).toBe("Holidays");
  });
});

describe("free events", () => {
  it("do not block free time (availability: free)", () => {
    const list = [ev("a", at(21, 10), at(21, 11)), ev("b", at(21, 13), at(21, 15), { free: true })];
    const slots = freeSlots(list, at(21), 30, 9, 18, at(20));
    expect(slots.map(([a, b]) => [a.getHours(), b.getHours()])).toEqual([[9, 10], [11, 18]]);
  });
});

const fetch = vi.fn();
vi.mock("@/platform", () => ({ http: { fetch: (...a: unknown[]) => fetch(...a) } }));
const home = { value: "" };
vi.mock("@/store/prefs", () => ({ extra: (_k: string, d: unknown) => (home.value ? home.value : d) }));

describe("estimateTravel", () => {
  beforeEach(() => { fetch.mockReset(); home.value = ""; vi.resetModules(); });
  const answer = (url: string) => {
    if (url.includes("nominatim")) return { status: 200, body: JSON.stringify([url.includes("Home") ? { lat: "43.7", lon: "-79.4" } : { lat: "43.6", lon: "-79.3" }]) };
    return { status: 200, body: JSON.stringify({ routes: [{ duration: 1500 }] }) };
  };
  it("does nothing without a home address", async () => {
    const { estimateTravel } = await import("./travel");
    expect(await estimateTravel("Noma", at(21, 15))).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("finds both places, times the drive and says when to leave", async () => {
    home.value = "Home St";
    fetch.mockImplementation(async (r: { url: string }) => answer(r.url));
    const { estimateTravel } = await import("./travel");
    const text = await estimateTravel("Noma", at(21, 15));
    expect(text).toMatch(/^25 min drive · leave by 2:30/i);
    expect(fetch.mock.calls.some((c) => String(c[0].url).includes("router.project-osrm.org/route/v1/driving/-79.4,43.7;-79.3,43.6"))).toBe(true);
  });
  it("gives up quietly when a place is not found or the router fails", async () => {
    home.value = "Home St";
    fetch.mockImplementation(async (r: { url: string }) => (r.url.includes("nominatim") ? { status: 200, body: "[]" } : answer(r.url)));
    const { estimateTravel } = await import("./travel");
    expect(await estimateTravel("Nowhere", at(21, 15))).toBeNull();
    fetch.mockImplementation(async () => { throw new Error("offline"); });
    expect(await estimateTravel("Other", at(21, 15))).toBeNull();
  });
});
