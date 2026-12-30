import { describe, expect, it } from "vitest";
import { cleanPrefs, usePrefs } from "./prefs";

describe("prefs ranges (Prefs.swift accessors)", () => {
  it("keeps numbers in the ranges the Mac allows", () => {
    const p = cleanPrefs({ defaultMinutes: 2, daysAhead: 400, joinLead: 0, briefingTime: 5000, workStart: 30, workEnd: 3 });
    expect(p.defaultMinutes).toBe(5);
    expect(p.daysAhead).toBe(60);
    expect(p.joinLead).toBe(1);
    expect(p.briefingTime).toBe(1439);
    expect(p.workStart).toBe(23);
    expect(p.workEnd).toBe(24);
  });
  it("ends work after it starts", () => {
    expect(cleanPrefs({ workStart: 10, workEnd: 8 }).workEnd).toBe(11);
    expect(cleanPrefs({ workStart: 9, workEnd: 18 }).workEnd).toBe(18);
  });
  it("falls back for junk and unknown choices", () => {
    const p = cleanPrefs({ daysAhead: NaN as unknown as number, menuBar: "bogus" as never, theme: "pink" as never, hotKeyChoice: " " });
    expect(p.daysAhead).toBe(14);
    expect(p.menuBar).toBe("dateIcon");
    expect(p.theme).toBe("system");
    expect(p.hotKeyChoice).toBe("Ctrl+Alt+Space");
  });
  it("leaves fields that were not given alone", () => {
    expect(cleanPrefs({ quietMode: true })).toEqual({ quietMode: true, hotKeyChoice: "Ctrl+Alt+Space" });
  });
  it("applies the ranges when a setting changes", () => {
    usePrefs.getState().set({ workStart: 14 });
    expect(usePrefs.getState().workEnd).toBe(18);
    usePrefs.getState().set({ workEnd: 12 });
    expect(usePrefs.getState().workEnd).toBe(15);
    usePrefs.getState().set({ workStart: 9, workEnd: 18, daysAhead: 99 });
    expect(usePrefs.getState().daysAhead).toBe(60);
    usePrefs.getState().set({ daysAhead: 14 });
  });
});
