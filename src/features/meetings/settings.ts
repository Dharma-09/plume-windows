// The meeting settings that are not in Prefs.swift (Meetings.swift and MeetingNotes.swift kept them in UserDefaults):
// kept in prefs `extra` under "meetings.*".
import { usePrefs } from "@/store/prefs";
import type { LinkKind } from "./logic";
import { LINK_KINDS } from "./logic";

export const KEYS = {
  kind: "meetings.linkKind",
  room: "meetings.room",
  lead: "meetings.lead",
  autoSend: "meetings.autoSend",
  notesAuto: "meetings.notesAuto",
  people: "meetings.people",
} as const;

const get = <T,>(key: string, fallback: T): T => { const v = usePrefs.getState().extra[key]; return (v === undefined || v === null ? fallback : v) as T; };

export const meetingPrefs = {
  /** Where calls happen: Jitsi unless changed. */
  kind: (): LinkKind => { const k = get<string>(KEYS.kind, "jitsi"); return (LINK_KINDS as string[]).includes(k) ? (k as LinkKind) : "jitsi"; },
  room: (): string => get<string>(KEYS.room, "").trim(),
  /** Minutes before the meeting for its alert: 30 unless changed. */
  lead: (): number => Number(get<number>(KEYS.lead, 30)) || 30,
  /** Open the invitation email by itself as soon as the meeting is set up (on unless turned off). */
  autoSend: (): boolean => get<boolean>(KEYS.autoSend, true) !== false,
  /** Open the notes page when a meeting starts (or when you click Join). On unless turned off. */
  notesAuto: (): boolean => get<boolean>(KEYS.notesAuto, true) !== false,
  /** Names Plume has met with, to their addresses: "jems" → "jems@example.com". */
  people: (): Record<string, string> => get<Record<string, string>>(KEYS.people, {}),
  remember: (pairs: Record<string, string>) => {
    const clean = Object.fromEntries(Object.entries(pairs).map(([k, v]) => [k.trim().toLowerCase(), v.toLowerCase()]).filter(([k]) => k && !k.includes("@")));
    if (!Object.keys(clean).length) return;
    usePrefs.getState().setExtra(KEYS.people, { ...meetingPrefs.people(), ...clean });
  },
};

/** A React hook over one meeting setting. */
export function useMeetingPref<T>(key: string, fallback: T): [T, (v: T) => void] {
  const v = usePrefs((s) => s.extra[key]);
  const set = usePrefs((s) => s.setExtra);
  return [(v === undefined || v === null ? fallback : v) as T, (nv: T) => set(key, nv)];
}
