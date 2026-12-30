// Smoke test: the calendar's views render with a local event, add and undo work through the store.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useNav, type ViewMode } from "@/store/nav";
import { useEvents } from "@/store/events";
import { addDays, startOfDay } from "@/core/dates";
import { parseQuickAdd } from "@/core/quickAdd";
import { CalendarPage, EventsPage, NewEventSheet, EventInspector, CalendarSidebarSection, CalendarsPane, AccountsPane } from "./index";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeAll(() => {
  if (!("ResizeObserver" in globalThis)) (globalThis as Record<string, unknown>).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
});

let host: HTMLDivElement, root: Root;
beforeEach(() => { host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const show = async (el: JSX.Element) => { await act(async () => { root.render(el); await new Promise((r) => setTimeout(r, 20)); }); };

describe("calendar", () => {
  it("adds, repeats, moves and undoes local events", async () => {
    const s = useEvents.getState();
    const start = new Date(startOfDay(new Date()).getTime() + 14 * 3600_000);
    const r = await s.add({ title: "Standup", start, end: new Date(start.getTime() + 30 * 60_000), allDay: false, repeat: "daily" });
    expect(r.ok).toBe(true);
    await s.ensureRange(startOfDay(new Date()), addDays(new Date(), 7));
    const occ = useEvents.getState().on(addDays(start, 2)).find((e) => e.title === "Standup")!;
    expect(occ).toBeTruthy();
    await useEvents.getState().reschedule(occ.id, new Date(new Date(occ.start).getTime() + 3600_000), new Date(new Date(occ.end).getTime() + 3600_000));
    const moved = useEvents.getState().on(addDays(start, 2)).filter((e) => e.title === "Standup");
    expect(moved).toHaveLength(1);
    expect(new Date(moved[0]!.start).getHours()).toBe(15);
    expect(await useEvents.getState().undo()).toBe("Move “Standup”");
    expect(new Date(useEvents.getState().on(addDays(start, 2)).find((e) => e.title === "Standup")!.start).getHours()).toBe(14);
    const d = await useEvents.getState().addDraft(parseQuickAdd("Lunch with Sam tomorrow 1pm"));
    expect(d.ok).toBe(true);
  });

  it("renders every view", async () => {
    for (const mode of ["day", "week", "month", "year", "agenda"] as ViewMode[]) {
      act(() => useNav.setState({ mode, anchor: startOfDay(new Date()), section: { kind: "calendar" } }));
      await show(<CalendarPage />);
      expect(host.textContent).toContain("Today");
    }
    act(() => useNav.setState({ mode: "agenda" }));
    await show(<CalendarPage />);
    expect(host.textContent).toContain("Standup");
  });

  it("renders the sidebar, events page, sheets and panes", async () => {
    await show(<CalendarSidebarSection />);
    expect(host.textContent).toContain("All Calendars");
    await show(<EventsPage />);
    expect(host.textContent).toContain("The next two weeks");
    act(() => useNav.setState({ showAdd: true, addSeed: { text: "Gym tomorrow 6pm" } }));
    await show(<NewEventSheet />);
    expect(document.body.textContent).toContain("New Event");
    act(() => useNav.setState({ showAdd: false, inspected: useEvents.getState().events.find((e) => e.title === "Standup") ?? null }));
    await show(<EventInspector />);
    expect(document.body.textContent).toContain("Duplicate");
    act(() => useNav.setState({ inspected: null }));
    await show(<CalendarsPane />);
    expect(host.textContent).toContain("Working hours");
    await show(<AccountsPane />);
    expect(host.textContent).toContain("Subscribe to a calendar");
  });
});
