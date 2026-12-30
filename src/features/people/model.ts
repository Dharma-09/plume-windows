// Pure pieces of People.swift, Account.swift and Teamspaces.swift: what the studio nine server sends, how people are
// shown, human error messages, invite codes, the wire format of shared pages and the sidebar layout. No React, no Tauri,
// so it is tested with vitest (see __tests__/model.test.ts).
import type { Note, UUID, Workspace } from "@/core/types";
import { decodeWorkspace, workspaceToJSON } from "@/core";

// ---------------------------------------------------------------- what the server sends (Account.swift)

export interface Person {
  id: string; email: string; name: string; title: string; company: string; department: string; pronouns: string;
  phone: string; location: string; timezone: string; bio: string; color: string; photo?: string | null; role?: string | null;
}
export interface SpaceSummary { id: string; name: string; icon: string; kind: string; role?: string | null }
export interface Channel { id: string; name: string; members: string[] }
export interface Space {
  id: string; name: string; icon: string; kind: string; joinDomain?: string | null; role?: string | null; members: Person[]; channels: Channel[];
}
export interface Me { profile: Person; spaces: SpaceSummary[]; canJoin: SpaceSummary[] }
export interface JoinPreview { space: SpaceSummary; members: number; invitedBy?: string | null }
export interface InviteLink { code: string; url: string; expiresAt?: number | null; maxUses?: number | null; uses?: number | null; active?: boolean | null }

/** The editable profile fields, in the order Settings › Profile shows them: key, title, hint. */
export const PROFILE_ROWS: [keyof Person & string, string, string][] = [
  ["name", "Name", "How you'd like to be called"],
  ["title", "Title or position", "Product lead, Student, Designer…"],
  ["company", "Company or school", ""],
  ["department", "Team or department", ""],
  ["pronouns", "Pronouns", "she/her, he/him, they/them…"],
  ["phone", "Phone", ""],
  ["location", "Location", "City, country"],
];
/** BlockColor.names: the colours a person can pick. */
export const PERSON_COLORS = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"] as const;

/** A person with every field filled (the server may leave some out). */
export function person(p: Partial<Person> | null | undefined): Person {
  return {
    id: p?.id ?? "", email: p?.email ?? "", name: p?.name ?? "", title: p?.title ?? "", company: p?.company ?? "", department: p?.department ?? "",
    pronouns: p?.pronouns ?? "", phone: p?.phone ?? "", location: p?.location ?? "", timezone: p?.timezone ?? "", bio: p?.bio ?? "",
    color: p?.color ?? "", photo: p?.photo ?? null, role: p?.role ?? null,
  };
}
/** The name to show: their name, else the part of the email before the @. */
export function shown(p: Pick<Person, "name" | "email">): string { return p.name ? p.name : (p.email.split("@").filter(Boolean)[0] ?? ""); }
export function initials(p: Pick<Person, "name" | "email">): string {
  return shown(p).split(/[ ._]+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]!.toUpperCase()).join("");
}
/** "Product lead · Acme" */
export function line(p: Pick<Person, "title" | "company">): string { return [p.title, p.company].filter(Boolean).join(" · "); }

export const isAdmin = (s: Pick<Space, "role">) => s.role === "owner" || s.role === "admin";
export const kindTitle = (kind: string) => (kind === "personal" ? "Personal" : kind === "company" ? "Company" : "Team");
export const peopleIn = (space: Space, channel: Channel) => space.members.filter((m) => channel.members.includes(m.id));
export const plural = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

// ---------------------------------------------------------------- Plume's own avatars (People.swift Avatars)

export const AVATAR_COUNT = 8;
/** 1…8, steady for a person (from their id, else their email, else any key such as the Windows user name). */
export function avatarNumber(key: string): number {
  let sum = 0;
  for (const ch of key) sum = (sum * 31 + ch.codePointAt(0)!) & 0xffffff;
  return (sum % AVATAR_COUNT) + 1;
}
export const avatarKey = (p: Partial<Pick<Person, "id" | "email">>) => (p.id ? p.id : p.email ?? "");

// ---------------------------------------------------------------- the server (Account.swift Server)

export const DEFAULT_API = "https://api.getstudionine.com";
/** A custom server must use https, except one on this PC, so the sign-in token never travels in the clear. */
export function safeBase(base: string): boolean {
  try {
    const u = new URL(base);
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (u.protocol === "https:") return true;
    return u.protocol === "http:" && ["localhost", "127.0.0.1", "::1"].includes(host);
  } catch { return false; }
}
/** The base to use: the first safe custom one, else studio nine's. */
export function serverBase(custom: (string | null | undefined)[]): string {
  for (const c of custom) { const t = (c ?? "").trim(); if (t && safeBase(t)) return t.replace(/\/+$/, ""); }
  return DEFAULT_API;
}
export function isLocalServer(base: string): boolean {
  try { const h = new URL(base).hostname; return h === "localhost" || h === "127.0.0.1"; } catch { return false; }
}

// ---------------------------------------------------------------- problems, said the way a person would say them

export class Problem extends Error {
  constructor(message: string) { super(message); this.name = "Problem"; }
  static offline = () => new Problem("Plume can't reach studio nine. Check your internet connection and try again.");
  static signedOut = () => new Problem("You're signed out. Sign in under Settings › Profile.");
  static expired = () => new Problem("Your sign-in has expired. Sign in again under Settings › Profile.");
  static notUnderstood = () => new Problem("studio nine sent an answer Plume doesn't understand. Update Plume, then try again.");

  /** Turns any failure from talking to the server into a sentence for the person. */
  static from(error: unknown, base: string = DEFAULT_API): Problem {
    if (error instanceof Problem) return error;
    if (error instanceof SyntaxError) return Problem.notUnderstood();
    const text = error instanceof Error ? error.message : String(error);
    const t = text.toLowerCase();
    if (/timed? ?out|timeout/.test(t)) return new Problem("studio nine took too long to answer. Try again in a moment.");
    if (/certificate|tls|ssl|handshake/.test(t)) return new Problem("The connection to studio nine isn't secure, so Plume stopped. Check the date and time on your PC, then try again.");
    if (/dns|resolve|lookup|no such host|connection refused|connect error|failed to connect|could not connect|host/.test(t)) {
      let host = base; try { host = new URL(base).host; } catch { /* keep */ }
      return new Problem(`Plume can't connect to studio nine's server (${host}). Check your connection, or try again later.`);
    }
    if (/network|offline|unreachable|failed to fetch|io error|connection reset|broken pipe/.test(t)) return Problem.offline();
    return new Problem(`Something went wrong: ${text}`);
  }

  /** What a non-2xx answer means. `said` is the server's {"error": "..."} when it sent one. */
  static fromStatus(status: number, said: string | null): Problem {
    if (said) return new Problem(said);
    if (status === 429) return new Problem("Too many tries. Wait a few minutes, then try again.");
    if (status >= 500) return new Problem(`studio nine's server had a problem (error ${status}). Try again in a minute.`);
    return new Problem(`studio nine said no (error ${status}).`);
  }
}
export function saidError(body: string): string | null {
  try { const o = JSON.parse(body); return o && typeof o.error === "string" ? o.error : null; } catch { return null; }
}

// ---------------------------------------------------------------- emails and invite codes

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
export function emailsIn(text: string): string[] { return (text.match(EMAIL) ?? []).map((e) => e.toLowerCase()); }
/** Checks the sign-in email: exactly one address and nothing else. Returns it cleaned, or throws a Problem. */
export function cleanEmail(email: string): string {
  const clean = email.trim().toLowerCase();
  const found = emailsIn(clean);
  if (found.length !== 1 || found[0] !== clean) throw new Problem("Enter your email address, like name@example.com.");
  return clean;
}
export function cleanCode(code: string): string {
  const digits = code.replace(/\D/g, "");
  if (digits.length !== 6) throw new Problem("The code is the 6 digits in the email from studio nine.");
  return digits;
}
/** The code in "https://getstudionine.com/join/<code>", "plume://join/<code>" or the bare code. */
export function joinCode(text: string): string | null {
  const trimmed = text.trim();
  const parts = trimmed.split("/").filter(Boolean);
  const last = parts.length ? parts[parts.length - 1]! : trimmed;
  const clean = last.split("?").filter(Boolean)[0] ?? last;
  return /^[a-z2-9]{10}$/.test(clean) ? clean : null;
}

export function inviteUsage(l: InviteLink, locale?: string): string {
  const parts = [`used ${l.uses ?? 0}${l.maxUses != null ? ` of ${l.maxUses}` : ""}`];
  if (l.expiresAt != null) parts.push(`until ${new Date(l.expiresAt).toLocaleDateString(locale, { year: "numeric", month: "short", day: "numeric" })}`);
  return parts.join(" · ");
}

// ---------------------------------------------------------------- people for meetings

/** Someone in your workspaces by name ("Jems", "Jems Patel"), for setting up meetings. */
export function personNamed(spaces: Space[], meId: string | null | undefined, name: string): Person | null {
  const key = name.trim().toLowerCase();
  if (!key) return null;
  const everyone = spaces.flatMap((s) => s.members).filter((p) => p.id !== meId);
  return everyone.find((p) => p.name.toLowerCase() === key)
    ?? everyone.find((p) => p.name.toLowerCase().startsWith(key + " "))
    ?? everyone.find((p) => p.email.toLowerCase().startsWith(key + "@"))
    ?? null;
}
/** The people in a channel ("#launch"), and the workspace it belongs to. */
export function channelNamed(spaces: Space[], meId: string | null | undefined, raw: string): { space: Space; channel: Channel; people: Person[] } | null {
  const name = raw.toLowerCase().replace(/^[#\s]+|[#\s]+$/g, "");
  for (const space of [...spaces].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const channel = space.channels.find((c) => c.name === name);
    if (channel) return { space, channel, people: peopleIn(space, channel).filter((p) => p.id !== meId) };
  }
  return null;
}

// ---------------------------------------------------------------- teamspaces (Teamspaces.swift)

/** What the server says is in a workspace. `updatedAt` is the server's clock (ms); only ever compared with itself. */
export interface TeamPage { id: string; title: string; icon: string; parent?: string | null; updatedAt: number; updatedBy: string }

/** Kept on this PC (teamspaces.json in the app data folder): page → workspace, and the stamps of the last send/bring-in. */
export interface TeamState {
  shared: Record<UUID, string>;
  /** the page's `updated` (ms since 1970) when Plume last sent it */
  sent: Record<UUID, number>;
  /** the server's `updatedAt` for the copy Plume last brought in */
  seen: Record<UUID, number>;
}
export const emptyTeamState = (): TeamState => ({ shared: {}, sent: {}, seen: {} });

const UUID_RE = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/i;
/** The page id as a note id, or null when it isn't a UUID. */
export const pageUUID = (id: string): UUID | null => (UUID_RE.test(id) ? id.toUpperCase() : null);

const byTitle = (a: TeamPage, b: TeamPage) => a.title.localeCompare(b.title);
/** The workspace's pages at the top of its tree (no parent, or a parent that isn't shared with it). */
export function teamRoots(list: TeamPage[]): TeamPage[] {
  const ids = new Set(list.map((p) => p.id));
  return list.filter((p) => !p.parent || !ids.has(p.parent)).sort(byTitle);
}
export function teamChildren(list: TeamPage[], page: string): TeamPage[] { return list.filter((p) => p.parent === page).sort(byTitle); }

/** Swift's JSONEncoder writes a Date as seconds since 2001-01-01, so shared pages travel that way between PCs and Macs. */
const REFERENCE = Date.UTC(2001, 0, 1);
export const toWireDate = (iso: string): number => (Date.parse(iso) - REFERENCE) / 1000;
export const fromWireDate = (v: unknown): string | undefined =>
  typeof v === "number" && Number.isFinite(v) ? new Date(REFERENCE + v * 1000).toISOString() : typeof v === "string" ? v : undefined;
export const stamp = (iso: string): number => Date.parse(iso) || 0;

/** A page the way it is sent: its parent left out unless shared in the same workspace, never a favourite, Swift dates. */
export function noteToWire(note: Note, shared: Record<UUID, string>, space: string): Record<string, unknown> {
  const copy: Note = { ...note, favorite: false };
  if (copy.parent && shared[copy.parent] !== space) copy.parent = null;
  const o = workspaceToJSON({ version: 1, tasks: [], notes: [copy], folders: [], tags: [], recent: [], databases: [], trash: [], templates: [] }).notes as Record<string, unknown>[];
  const out = { ...o[0]! };
  out.created = toWireDate(copy.created);
  out.updated = toWireDate(copy.updated);
  return out;
}
/** A page from the server as a Note (dates in either form). Throws when it isn't one. */
export function noteFromWire(raw: unknown): Note {
  if (!raw || typeof raw !== "object") throw Problem.notUnderstood();
  const o = { ...(raw as Record<string, unknown>) };
  o.created = fromWireDate(o.created); o.updated = fromWireDate(o.updated);
  try { return decodeWorkspace({ notes: [o] }).notes[0]!; } catch { throw Problem.notUnderstood(); }
}

/** Puts a page brought in from the server into the workspace. Keeps where it sits on this PC; a new one goes to the top. */
export function applyPulled(ws: Workspace, incoming: Note): void {
  const note: Note = { ...incoming };
  const i = ws.notes.findIndex((n) => n.id === note.id);
  if (i >= 0) {
    const here = ws.notes[i]!;
    note.parent = here.parent ?? null; note.folder = here.folder ?? null; note.favorite = here.favorite;
    if (!note.parent) delete note.parent;
    if (!note.folder) delete note.folder;
    ws.notes[i] = note;
  } else {
    if (note.parent && !ws.notes.some((n) => n.id === note.parent)) delete note.parent;
    delete note.folder;
    ws.notes.push(note);
  }
}

/** Whether a page has changed since it was last sent ("newest save wins": your edits go out first). */
export function needsPush(note: Note, state: TeamState): boolean {
  const last = state.sent[note.id];
  return !(last !== undefined && last >= stamp(note.updated));
}

/**
 * What to do with the list of a workspace's pages (Teamspaces.refresh): mutates `state` (who is shared where) and returns the
 * pages to bring in now: pages others changed that are on this PC and have no unsent edits here. Pages not on this PC come
 * when opened; pages taken out of the workspace by someone else stay here, privately.
 */
export function planRefresh(space: string, list: TeamPage[], state: TeamState, local: (id: UUID) => Note | undefined): UUID[] {
  const listed = new Set(list.map((p) => pageUUID(p.id)).filter((x): x is UUID => !!x));
  for (const [id, s] of Object.entries(state.shared)) {
    if (s === space && !listed.has(id)) { delete state.shared[id]; delete state.sent[id]; delete state.seen[id]; }
  }
  const pull: UUID[] = [];
  for (const page of list) {
    const id = pageUUID(page.id); if (!id) continue;
    state.shared[id] = space;
    if (!(page.updatedAt > (state.seen[id] ?? 0))) continue;
    const here = local(id); if (!here) continue;
    if (stamp(here.updated) > (state.sent[id] ?? 0)) continue;
    pull.push(id);
  }
  return pull;
}

/** Pages of workspaces you left stay on this PC, as private pages. */
export function dropLeft(state: TeamState, spaces: string[]): void {
  const keep = new Set(spaces);
  for (const [id, s] of Object.entries(state.shared)) if (!keep.has(s)) delete state.shared[id];
}

// ---------------------------------------------------------------- customizing the sidebar (Teamspaces.swift SidebarSlot)

export type SidebarSlot = "home" | "today" | "work" | "planner" | "library" | "people" | "recent" | "teamspaces" | "private" | "databases" | "folders" | "tags";
export const SIDEBAR_SLOTS: SidebarSlot[] = ["home", "today", "work", "planner", "library", "people", "recent", "teamspaces", "private", "databases", "folders", "tags"];
export const SLOT_TITLES: Record<SidebarSlot, string> = {
  home: "Home", today: "Today", work: "Workspace", planner: "Plume AI", library: "Library", people: "People", recent: "Recent",
  teamspaces: "Teamspaces", private: "Private", databases: "Databases", folders: "Folders", tags: "Tags",
};
/** The section (useNav) a slot opens, for the slots that are one row. */
export const SLOT_SECTIONS: Partial<Record<SidebarSlot, "home" | "today" | "planner" | "library" | "people" | "recent">> = {
  home: "home", today: "today", planner: "planner", library: "library", people: "people", recent: "recent",
};
/** The places inside the Workspace group: Calendar, Notes and Tasks. */
export const WORK_SECTIONS = ["calendar", "notes", "tasks"] as const;
export const DEFAULT_HIDDEN: SidebarSlot[] = ["recent"];

/** A saved order with unknown names dropped and slots added in a newer Plume put in at their default place. */
export function normalizeOrder(saved: readonly string[] | null | undefined): SidebarSlot[] {
  const order = (saved ?? []).filter((s): s is SidebarSlot => (SIDEBAR_SLOTS as string[]).includes(s));
  const unique = [...new Set(order)];
  SIDEBAR_SLOTS.forEach((slot, index) => { if (!unique.includes(slot)) unique.splice(Math.min(index, unique.length), 0, slot); });
  return unique;
}
export function normalizeHidden(saved: readonly string[] | null | undefined): SidebarSlot[] {
  if (saved == null) return [...DEFAULT_HIDDEN];
  return saved.filter((s): s is SidebarSlot => (SIDEBAR_SLOTS as string[]).includes(s));
}
/** Moves `from` to sit where `to` is. */
export function moveSlot(order: SidebarSlot[], from: number, to: number): SidebarSlot[] {
  const next = [...order];
  const [item] = next.splice(from, 1);
  if (item) next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
  return next;
}

// ---------------------------------------------------------------- workspace people in meetings (Meetings.resolve, Planner)

/**
 * Meeting guests with each channel ("#launch") replaced by the people in it, as the Mac planner does; the channel names that
 * aren't in any workspace come back in `unknown`. Guests without a "#" are kept as they are.
 */
export function expandChannelGuests<T extends { name?: string; email?: string }>(
  spaces: Space[], meId: string | null | undefined, guests: T[],
): { guests: (T | { name: string; email: string })[]; unknown: string[] } {
  const out: (T | { name: string; email: string })[] = [], unknown: string[] = [];
  for (const g of guests) {
    if (g.name && g.name.startsWith("#") && !g.email) {
      const c = channelNamed(spaces, meId, g.name);
      if (c) out.push(...c.people.map((p) => ({ name: shown(p), email: p.email })));
      else unknown.push(g.name);
    } else out.push(g);
  }
  return { guests: out, unknown };
}

/** "Name <a@b.c>" for a bare name that is someone in your workspaces; anything else unchanged. */
export function labelWorkspaceGuest(spaces: Space[], meId: string | null | undefined, text: string): string {
  const t = text.trim();
  if (!t || t.includes("@") || t.startsWith("#")) return text;
  const p = personNamed(spaces, meId, t);
  return p ? `${t} <${p.email}>` : text;
}
