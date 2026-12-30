// Smoke test: every pane renders in a browser-like page (no Tauri: platform calls use their browser fallbacks).
import { describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { useNav } from "@/store/nav";
import { PANES } from "./panes";
import { SettingsPage, useSettingsNav } from "./SettingsPage";
import { LockScreen, useLicense } from "./license";
import { useFeedback } from "./feedback";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function mount(node: React.ReactNode) {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => { root.render(node); });
  return { el, unmount: () => act(() => root.unmount()) };
}

describe("SettingsPage", () => {
  it("renders every pane with its title in the sidebar", async () => {
    for (const p of PANES) {
      useNav.setState({ settingsPane: p.id, settings: true });
      const { el, unmount } = await mount(<SettingsPage />);
      expect(el.querySelector(".set-row.on")?.textContent).toBe(p.title);
      unmount();
    }
  });
  it("filters the sidebar by the search", async () => {
    useSettingsNav.setState({ search: "typewriter" });
    const { el, unmount } = await mount(<SettingsPage />);
    expect([...el.querySelectorAll(".set-row")].map((b) => b.textContent)).toEqual(["Notes & pages"]);
    useSettingsNav.setState({ search: "" });
    unmount();
  });
  it("keeps the bug report form between page switches", async () => {
    useFeedback.setState({ finding: "It broke" });
    useNav.setState({ settingsPane: "feedback" });
    const { el, unmount } = await mount(<SettingsPage />);
    expect((el.querySelector("textarea") as HTMLTextAreaElement).value).toBe("It broke");
    unmount();
  });
});

describe("LockScreen", () => {
  it("shows only when locked", async () => {
    useLicense.setState({ state: { state: "trial", daysLeft: 3, menuTitle: "Free trial · 3 days left · Buy Plume…" } });
    const a = await mount(<LockScreen />);
    // the licence is read again on mount (browser fallback: licensed), so nothing shows
    expect(a.el.querySelector(".lock-card")).toBeNull();
    a.unmount();
    const b = await mount(<LockScreen preview />);
    expect(b.el.querySelector(".lock-title")?.textContent).toContain("Plume");
    b.unmount();
  });
});
