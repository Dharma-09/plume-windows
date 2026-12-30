// The places in the window (WorkspaceSidebar.swift `allNav` / `mainNav`): the sidebar lists them with names, the icon rail with icons only.
// Slot order/hiding (Customize sidebar) belongs to features/people (Teamspaces.swift); this file only maps slots to places.
import type { LucideIcon } from "lucide-react";
import { Calendar, Clock, Contrast, FileText, House, Library, ListChecks, Moon, Sparkles, Sun, Users } from "lucide-react";
import type { Workspace } from "@/core/types";
import { overdue, taskDone, tasksOn } from "@/core";
import type { Section } from "@/store/nav";
import type { Theme } from "@/store/prefs";
import { SLOT_SECTIONS, WORK_SECTIONS, type SidebarSlot } from "@/features/people";

export interface Place { section: Section; title: string; icon: LucideIcon; tint: string; count: number }

export const tint = (name: string) => (name === "secondary" ? "var(--text-2)" : `var(--t-${name})`);

export function allPlaces(w: Workspace, now: Date = new Date()): Place[] {
  // Today and Upcoming are one page with two tabs
  return [
    { section: { kind: "home" }, title: "Home", icon: House, tint: tint("blue"), count: 0 },
    { section: { kind: "today" }, title: "Today", icon: Sun, tint: tint("orange"), count: tasksOn(w, now).filter((t) => !taskDone(t)).length + overdue(w, now).length },
    { section: { kind: "calendar" }, title: "Calendar", icon: Calendar, tint: tint("blue"), count: 0 },
    { section: { kind: "notes" }, title: "Notes", icon: FileText, tint: tint("yellow"), count: w.notes.length },
    { section: { kind: "tasks" }, title: "Tasks", icon: ListChecks, tint: tint("green"), count: w.tasks.filter((t) => !taskDone(t)).length },
    { section: { kind: "planner" }, title: "Plume AI", icon: Sparkles, tint: tint("purple"), count: 0 },
    { section: { kind: "library" }, title: "Library", icon: Library, tint: tint("brown"), count: 0 },
    { section: { kind: "people" }, title: "People", icon: Users, tint: tint("teal"), count: 0 },
    // Favorites sit at the top of Recent; the next two weeks' events are in Upcoming, the rest in Calendar.
    { section: { kind: "recent" }, title: "Recent", icon: Clock, tint: tint("gray"), count: w.notes.filter((n) => n.favorite).length },
  ];
}

export const workPlaces = (w: Workspace): Place[] => WORK_SECTIONS.map((s) => allPlaces(w).find((p) => p.section.kind === s)!).filter(Boolean);

/** The places in the order and with the hiding chosen under Customize sidebar. */
export function mainPlaces(w: Workspace, visible: SidebarSlot[]): Place[] {
  const all = allPlaces(w);
  return visible.flatMap((slot) => {
    if (slot === "work") return workPlaces(w);
    const kind = SLOT_SECTIONS[slot];
    const p = kind ? all.find((x) => x.section.kind === kind) : undefined;
    return p ? [p] : [];
  });
}

/** A steady colour for a name, so each database keeps its own tile colour. */
export function tileColor(name: string): string {
  const colors = ["teal", "blue", "indigo", "purple", "pink", "orange", "green"];
  let sum = 0;
  for (const c of name) sum += c.codePointAt(0)!;
  return tint(colors[sum % colors.length]!);
}

export const THEME_META: Record<Theme, { title: string; icon: LucideIcon; next: Theme }> = {
  system: { title: "System", icon: Contrast, next: "light" },
  light: { title: "Light", icon: Sun, next: "dark" },
  dark: { title: "Dark", icon: Moon, next: "system" },
};
