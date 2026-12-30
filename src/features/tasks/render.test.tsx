// Smoke test: every page of the Tasks and Home areas renders with the starter workspace, and the basic clicks work.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useWorkspace } from "@/store/workspace";
import { useNav } from "@/store/nav";
import { starterWorkspace } from "@/core";
import { TodayPage, UpcomingPage, DayTabs, TasksPage, InboxPanel, RecentPage, CollectionPage, TaskDetail, DoneToast, TodoView } from "./index";
import { HomeView } from "@/features/home";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  useWorkspace.setState({ ws: starterWorkspace(new Date()), justDone: null, fading: new Set() });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });
const show = (el: JSX.Element) => act(() => root.render(el));

describe("pages render", () => {
  it("Today, Upcoming, tabs", () => {
    show(<><DayTabs /><TodayPage /></>);
    expect(host.textContent).toContain("Plan the week");
    expect(host.textContent).toContain("you have");
    show(<UpcomingPage />);
    expect(host.textContent).toContain("The next two weeks");
  });
  it("Tasks in each layout", () => {
    for (const layout of ["list", "board", "calendar"]) {
      act(() => useNav.setState({ tasksLayout: layout }));
      show(<TasksPage />);
      expect(host.textContent).toContain("Tasks");
    }
    expect(host.textContent).toContain("Plan the week");
  });
  it("Inbox, Recent, collections, to-do, Home", () => {
    const ws = useWorkspace.getState().ws;
    show(<InboxPanel />);
    expect(host.textContent).toContain("Read something new");
    show(<RecentPage />);
    expect(host.textContent).toContain("Welcome to Plume");
    show(<CollectionPage folder={ws.folders[0].id} />);
    expect(host.textContent).toContain("Work");
    show(<CollectionPage tag={ws.tags[0].id} />);
    expect(host.textContent).toContain("#Health");
    show(<TodoView />);
    expect(host.textContent).toContain("Plan My Day");
    show(<HomeView />);
    expect(host.textContent).toContain("Jump back in");
  });
  it("task sheet and the done toast", () => {
    const t = useWorkspace.getState().ws.tasks[0];
    show(<><TaskDetail id={t.id} onClose={() => {}} /><DoneToast /></>);
    expect(document.body.textContent).toContain("Subtasks  0/2");
    act(() => useWorkspace.getState().complete(t.id));
    expect(document.body.textContent).toContain("Done: Plan the week");
    act(() => useWorkspace.getState().undoDone());
    expect(useWorkspace.getState().ws.tasks[0].status).toBe("todo");
    show(<TaskDetail id="missing" onClose={() => {}} />);
    expect(document.body.textContent).toContain("This task was deleted.");
  });
});
