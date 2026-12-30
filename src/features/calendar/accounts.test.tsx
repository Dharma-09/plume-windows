// Windows calendars are grouped by their account in the sidebar and the Accounts pane; a refused Windows calendar shows how to allow it.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { calendars } from "@/platform";
import { useEvents } from "@/store/events";
import { CalendarsList, AccountsPane } from "./index";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeAll(() => {
  if (!("ResizeObserver" in globalThis)) (globalThis as Record<string, unknown>).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
});
let host: HTMLDivElement, root: Root;
beforeEach(() => { host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });
const show = async (el: JSX.Element) => { await act(async () => { root.render(el); await new Promise((r) => setTimeout(r, 30)); }); };

describe("Windows accounts", () => {
  it("lists each account with its calendars and what kind it is", async () => {
    vi.spyOn(calendars, "windowsCalendars").mockResolvedValue([
      { id: "w1", name: "Calendar", color: "#0078d4", kind: "windows", account: "Outlook" },
      { id: "w2", name: "Birthdays", color: "#ff2d55", kind: "windows", account: "Outlook" },
      { id: "w3", name: "Calendar", color: "#4285f4", kind: "windows", account: "someone@gmail.com" },
    ]);
    await act(async () => { await useEvents.getState().refreshSources(); });
    await show(<CalendarsList />);
    const titles = [...host.querySelectorAll(".cal-side-group-title")].map((e) => e.textContent);
    expect(titles).toEqual(["On this PC", "Outlook", "someone@gmail.com", "Holidays"]);
    await show(<AccountsPane />);
    expect(host.textContent).toContain("Outlook · 2 calendars: Calendar, Birthdays");
    expect(host.textContent).toContain("Google · 1 calendar: Calendar");
    expect(host.textContent).not.toContain("Open Privacy Settings");
  });

  it("says how to allow the calendar when Windows refuses", async () => {
    vi.spyOn(calendars, "windowsCalendars").mockRejectedValue("Windows did not share the calendar: Access is denied.");
    await act(async () => { await useEvents.getState().refreshSources(); });
    expect(useEvents.getState().windowsError).toContain("Access is denied");
    await show(<AccountsPane />);
    expect(host.textContent).toContain("Open Privacy Settings");
    expect(host.textContent).toContain("Allow calendar access first.");
  });
});
