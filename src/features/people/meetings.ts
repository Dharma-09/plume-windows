// How the workspace's people and channels reach meetings (Meetings.resolve and the planner in the Mac app): "set up a meeting
// with Jems" finds Jems among the people in your workspaces, and "with #launch" invites everyone in that channel.
import { useAccountStore } from "./account";
import { expandChannelGuests, labelWorkspaceGuest } from "./model";

const state = () => { const s = useAccountStore.getState(); return { spaces: Object.values(s.spaces), me: s.me?.profile.id, signedIn: s.signedIn }; };

/** The address of someone in your workspaces by name ("Jems", "Jems Patel"), or null. */
export function workspaceAddress(name: string): string | null {
  const t = name.trim();
  if (!t) return null;
  const { spaces, me } = state();
  const label = labelWorkspaceGuest(spaces, me, t);
  const m = /<([^>]+)>$/.exec(label);
  return label !== t && m ? m[1]! : null;
}

/** Replaces each "#channel" guest with the people in it; `unknown` lists channels that don't exist, and `hint` says what to do about it. */
export function expandChannels<T extends { name?: string; email?: string }>(guests: T[]) {
  const { spaces, me, signedIn } = state();
  const r = expandChannelGuests(spaces, me, guests);
  return { ...r, hint: signedIn ? "Check the name under People." : "Sign in under Settings › Profile to use your workspace's channels." };
}

/** Attendee text ("Jems", "#launch", "Name <a@b.c>") with workspace people and channels filled in with their addresses. */
export function expandAttendeeLabels(attendees: string[]): string[] {
  const { spaces, me } = state();
  const out: string[] = [];
  for (const a of attendees) {
    const t = a.trim();
    if (t.startsWith("#") && !t.includes("@")) {
      const { guests } = expandChannelGuests(spaces, me, [{ name: t }]);
      if (guests.length && (guests[0] as { email?: string }).email) { out.push(...guests.map((g) => `${g.name} <${(g as { email: string }).email}>`)); continue; }
      out.push(a);
    } else out.push(labelWorkspaceGuest(spaces, me, a));
  }
  return out;
}

