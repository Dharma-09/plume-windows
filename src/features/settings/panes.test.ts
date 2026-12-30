import { describe, expect, it } from "vitest";
import {
  PANES, SECTIONS, visiblePanes, visibleSections, paneMatches, paneInfo, startHistory, goTo, goBack, goForward,
  describeLeft, priceFor, placeOptions, placeOf, plumeIn, feedbackReady, licenseReady, pcDetails, oneDriveFolderFrom, folderKind, backupName, timeIn,
} from "./panes";

describe("settings panes", () => {
  it("lists every pane once, in the sidebar's sections", () => {
    const ids = SECTIONS.flatMap(([, panes]) => panes);
    expect(ids).toEqual(PANES.map((p) => p.id));
    expect(new Set(ids).size).toBe(12);
  });
  it("keeps the Mac titles", () => {
    expect(paneInfo("ask").title).toBe("Plume AI");
    expect(paneInfo("license").title).toBe("Licence");
    expect(paneInfo("feedback").title).toBe("Report a Bug");
  });
});

describe("settings search", () => {
  it("shows everything for an empty or blank search", () => {
    expect(visiblePanes("")).toHaveLength(12);
    expect(visiblePanes("   ")).toHaveLength(12);
  });
  it("matches titles, subtitles and keywords, ignoring case", () => {
    expect(visiblePanes("THEME").map((p) => p.id)).toEqual(["general"]);
    expect(visiblePanes("typewriter").map((p) => p.id)).toEqual(["notes"]);
    expect(visiblePanes("zoom").map((p) => p.id)).toContain("meetings");
    expect(visiblePanes("licence").map((p) => p.id)).toContain("license");
    expect(visiblePanes("onedrive").map((p) => p.id)).toContain("workspace");
  });
  it("ignores accents", () => {
    expect(paneMatches(paneInfo("about"), "vérsion")).toBe(true);
  });
  it("finds nothing for nonsense", () => {
    expect(visiblePanes("zzqx")).toEqual([]);
    expect(visibleSections("zzqx")).toEqual([]);
  });
  it("leaves out sections with no match", () => {
    const s = visibleSections("bug");
    expect(s.map((x) => x.name)).toEqual(["Plume"]);
    expect(s[0]!.panes.map((p) => p.id)).toEqual(["feedback"]);
  });
});

describe("settings history", () => {
  it("goes back and forward like SettingsNav", () => {
    let h = startHistory("general");
    h = goTo(h, "notes");
    h = goTo(h, "about");
    expect(h.back).toEqual(["general", "notes"]);
    h = goBack(h);
    expect(h.pane).toBe("notes");
    expect(h.forward).toEqual(["about"]);
    h = goForward(h);
    expect(h.pane).toBe("about");
    h = goBack(goBack(h));
    expect(h.pane).toBe("general");
    expect(goBack(h)).toBe(h);
    h = goTo(h, "ask");
    expect(h.forward).toEqual([]);
    expect(goForward(h)).toBe(h);
  });
  it("ignores going to the pane already shown", () => {
    const h = startHistory("general");
    expect(goTo(h, "general")).toBe(h);
  });
});

describe("helpers", () => {
  it("describes time left", () => {
    expect(describeLeft(6 * 86400 + 5)).toBe("6 days");
    expect(describeLeft(86400)).toBe("1 day");
    expect(describeLeft(5 * 3600 + 20)).toBe("5 h");
    expect(describeLeft(12 * 60)).toBe("12 min");
    expect(describeLeft(5)).toBe("1 min");
  });
  it("prices by region", () => {
    expect(priceFor("US")).toBe("$2.99");
    expect(priceFor("ca")).toBe("CA$3.99");
  });
  it("checks the forms", () => {
    expect(feedbackReady("It crashed", "Not crash", "")).toBe(true);
    expect(feedbackReady("bad", "Not crash", "")).toBe(false);
    expect(feedbackReady("It crashed", "Not crash", "nope")).toBe(false);
    expect(licenseReady("SN9-x", "a@b.c")).toBe(true);
    expect(licenseReady(" ", "a@b.c")).toBe(false);
  });
  it("describes the PC from a user agent", () => {
    expect(pcDetails("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")).toBe("Windows NT 10.0, x64");
    expect(pcDetails("something")).toBe("Windows");
  });
  it("finds the OneDrive folder and kinds of folders", () => {
    expect(oneDriveFolderFrom("C:\\Users\\sam\\AppData\\Roaming\\Plume")).toBe("C:\\Users\\sam\\OneDrive\\Plume");
    expect(oneDriveFolderFrom("D:\\Plume")).toBeNull();
    expect(folderKind("C:\\Users\\sam\\AppData\\Roaming\\Plume")).toBe("pc");
    expect(folderKind("C:\\Users\\sam\\OneDrive\\Plume")).toBe("onedrive");
    expect(folderKind("C:\\Users\\sam\\OneDrive - Acme\\Plume")).toBe("onedrive");
    expect(folderKind("D:\\Sync\\Plume")).toBe("custom");
  });
  it("names backups by date", () => {
    expect(backupName(new Date(2026, 0, 5))).toBe("Plume workspace 2026-01-05.json");
  });
  it("shows the time in a zone", () => {
    expect(timeIn("UTC", new Date(Date.UTC(2026, 0, 1, 15, 4)), "en-GB")).toBe("15:04");
    expect(timeIn("Not/AZone", new Date())).toBe("");
  });
});

describe("where the workspace is kept", () => {
  const personal = { path: "C:\\Users\\me\\OneDrive", label: "Personal" };
  const work = { path: "C:\\Users\\me\\OneDrive - Contoso", label: "Contoso" };
  it("puts Plume inside the real OneDrive folder", () => {
    expect(plumeIn("C:\\Users\\me\\OneDrive\\")).toBe("C:\\Users\\me\\OneDrive\\Plume");
    expect(plumeIn("D:\\Cloud\\OneDrive - Contoso")).toBe("D:\\Cloud\\OneDrive - Contoso\\Plume");
  });
  it("offers one OneDrive, or one per account", () => {
    expect(placeOptions([]).map((o) => o.label)).toEqual(["This PC", "OneDrive", "A folder you choose…"]);
    expect(placeOptions([personal]).map((o) => o.value)).toEqual(["pc", "onedrive:" + personal.path, "custom"]);
    expect(placeOptions([personal, work]).map((o) => o.label)).toEqual(["This PC", "OneDrive – Personal", "OneDrive – Contoso", "A folder you choose…"]);
  });
  it("knows which option the current folder is", () => {
    expect(placeOf("C:\\Users\\me\\AppData\\Roaming\\Plume", [personal])).toBe("pc");
    expect(placeOf(plumeIn(work.path), [personal, work])).toBe("onedrive:" + work.path);
    expect(placeOf("C:\\Users\\me\\OneDrive\\Notes\\Plume", [personal, work])).toBe("onedrive:" + personal.path);
    expect(placeOf("C:\\Users\\me\\OneDrive\\Plume", [])).toBe("onedrive");
    expect(placeOf("E:\\Backups\\Plume", [personal])).toBe("custom");
  });
});
