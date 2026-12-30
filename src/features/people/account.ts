// Account.swift: signing in (email and a 6-digit code: one way, no passwords), your profile, and the workspaces you share,
// on the studio nine server. The sign-in token lives in Windows Credential Manager (platform `secrets`, key
// "studionine-workspaces"); the profile and opened workspaces are kept in people.json in the app data folder so meetings can
// find people offline. The server defaults to studio nine's; prefs extra "account.apiBase" points Plume at another one
// (https, or http on this PC only).
import { create } from "zustand";
import * as platform from "@/platform";
import { appData, http, secrets } from "@/platform";
import { usePrefs } from "@/store/prefs";
import { useNav } from "@/store/nav";
import {
  Problem, channelNamed, cleanCode, cleanEmail, joinCode, person, personNamed, saidError, serverBase,
  type InviteLink, type JoinPreview, type Me, type Person, type Space,
} from "./model";

const TOKEN_KEY = "studionine-workspaces";
const CACHE = "people.json";

/** The server's address: prefs extra "account.apiBase" (or the template gallery's "gallery.apiBase"), else studio nine's. */
export function apiBase(): string {
  const extra = usePrefs.getState().extra;
  return serverBase([extra["account.apiBase"] as string | undefined, extra["gallery.apiBase"] as string | undefined]);
}

export interface AccountState {
  me: Me | null;
  /** Workspaces opened, by id. */
  spaces: Record<string, Space>;
  signedIn: boolean;
  /** false until the token and the cache have been read */
  ready: boolean;
  /** The last thing that went wrong in the background, for the places that show it. */
  problem: string | null;
  /** An invite link opened from outside (plume://join/<code> or a getstudionine.com/join link), waiting to be shown. "" = the sheet with an empty field. */
  pendingJoin: string | null;
  /** A workspace to show when People opens (from the sidebar). */
  spaceToOpen: string | null;
}

export const useAccountStore = create<AccountState>(() => ({
  me: null, spaces: {}, signedIn: false, ready: false, problem: null, pendingJoin: null, spaceToOpen: null,
}));

/** The account: `useAccount()` for everything, or `useAccount(s => s.signedIn)`. Actions are the `account` object. */
export function useAccount(): AccountState;
export function useAccount<T>(selector: (s: AccountState) => T): T;
export function useAccount<T>(selector?: (s: AccountState) => T) {
  return useAccountStore(selector ?? ((s) => s as unknown as T));
}

let token: string | null = null;
let started: Promise<void> | null = null;
const get = () => useAccountStore.getState();
const set = (p: Partial<AccountState>) => useAccountStore.setState(p);

/** Reads the token and the cache. Called once at import; await `account.ready()` before relying on `signedIn`. */
function init(): Promise<void> {
  if (started) return started;
  started = (async () => {
    try { token = await secrets.get(TOKEN_KEY); } catch { token = null; }
    if (token) {
      try {
        const raw = await appData.read(CACHE);
        const cache = raw ? (JSON.parse(raw) as { me?: Me | null; spaces?: Record<string, Space> }) : null;
        set({ signedIn: true, me: cache?.me ? normalizeMe(cache.me) : null, spaces: cache?.spaces ?? {} });
      } catch { set({ signedIn: true }); }
    }
    set({ ready: true });
  })();
  return started;
}

function save() {
  const { me, spaces } = get();
  void appData.write(CACHE, JSON.stringify({ me, spaces })).catch(() => {});
}

function forget() {
  void secrets.remove(TOKEN_KEY).catch(() => {});
  token = null;
  set({ signedIn: false, me: null, spaces: {} });
  void appData.write(CACHE, JSON.stringify({ me: null, spaces: {} })).catch(() => {});
}

const normalizeMe = (m: Me): Me => ({ profile: person(m.profile), spaces: m.spaces ?? [], canJoin: m.canJoin ?? [] });
const normalizeSpace = (s: Space): Space => ({ ...s, members: (s.members ?? []).map(person), channels: s.channels ?? [] });

function decode<T>(text: string): T {
  try { return JSON.parse(text) as T; } catch { throw Problem.notUnderstood(); }
}

interface CallOptions { body?: unknown; raw?: string; type?: string; signed?: boolean }

/** Talks to the server. Returns the answer's text; throws a Problem said the way a person would say it. */
export async function call(method: string, path: string, o: CallOptions = {}): Promise<string> {
  await init();
  const signed = o.signed ?? true;
  const base = apiBase();
  let url: string;
  try { url = new URL(base + path).toString(); } catch { throw new Problem("The server address in Plume's settings isn't valid."); }
  const headers: Record<string, string> = {};
  if (signed) {
    if (!token) throw Problem.signedOut();
    headers.Authorization = `Bearer ${token}`;
  }
  let body: string | undefined;
  if (o.raw !== undefined) { body = o.raw; if (o.type) headers["Content-Type"] = o.type; }
  else if (o.body !== undefined) { body = JSON.stringify(o.body); headers["Content-Type"] = "application/json"; }
  let res: platform.HttpResponse;
  try { res = await http.fetch({ url, method, headers, body, timeoutMs: 20_000 }); } catch (e) { throw Problem.from(e, base); }
  return answer(res.status, res.body, signed);
}

function answer(status: number, body: string, signed: boolean): string {
  if (status >= 200 && status < 300) return body;
  if (status === 401 && signed) { forget(); throw Problem.expired(); }
  throw Problem.fromStatus(status, saidError(body));
}

// ---------------------------------------------------------------- binary requests (pictures)
// platform.http carries text only. When the lead adds `http.fetchBytes({url, method, headers, bodyBase64?, timeoutMs}) ->
// {status, headers, base64}` it is used; until then the webview's fetch is used (needs the server to allow it).
type BytesFetch = (req: { url: string; method?: string; headers?: Record<string, string>; bodyBase64?: string; timeoutMs?: number }) => Promise<{ status: number; headers: Record<string, string>; base64: string }>;
const fetchBytes = (): BytesFetch | undefined => (http as unknown as { fetchBytes?: BytesFetch }).fetchBytes;

const toBase64 = (bytes: Uint8Array) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };

async function sendBytes(method: string, path: string, bytes: Uint8Array, type: string): Promise<string> {
  await init();
  if (!token) throw Problem.signedOut();
  const base = apiBase();
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": type };
  const fb = fetchBytes();
  try {
    if (fb) {
      const r = await fb({ url: base + path, method, headers, bodyBase64: toBase64(bytes), timeoutMs: 30_000 });
      return answer(r.status, new TextDecoder().decode(Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0))), true);
    }
    const r = await fetch(base + path, { method, headers, body: new Blob([bytes as BlobPart], { type }) });
    return answer(r.status, await r.text(), true);
  } catch (e) { throw Problem.from(e, base); }
}

const photos = new Map<string, string>();
/** A picture from the server (photos need the sign-in), as a URL an <img> can show; null when it can't be had. */
export async function photo(link: string | null | undefined): Promise<string | null> {
  if (!link) return null;
  const hit = photos.get(link); if (hit) return hit;
  await init();
  if (!token) return null;
  try {
    let url: string | null = null;
    const fb = fetchBytes();
    if (fb) {
      const r = await fb({ url: link, headers: { Authorization: `Bearer ${token}` }, timeoutMs: 15_000 });
      if (r.status === 200) url = `data:${r.headers["content-type"] ?? "image/jpeg"};base64,${r.base64}`;
    } else {
      const r = await fetch(link, { headers: { Authorization: `Bearer ${token}` } });
      if (r.status === 200) url = URL.createObjectURL(await r.blob());
    }
    if (url) photos.set(link, url);
    return url;
  } catch { return null; }
}

/** Squares a picture and shrinks it to 512 pixels, as JPEG. `src` is any URL an <img> can load. */
export async function squareJPEG(src: string, side = 512): Promise<Uint8Array> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  await new Promise<void>((ok, fail) => { img.onload = () => ok(); img.onerror = () => fail(new Problem("Plume can't open that file as a picture. Choose a PNG, JPEG or WebP image.")); img.src = src; });
  const w = img.naturalWidth, h = img.naturalHeight, s = Math.min(w, h);
  if (!s) throw new Problem("Plume couldn't prepare that picture. Try a different one.");
  const out = Math.min(side, s);
  const canvas = document.createElement("canvas");
  canvas.width = out; canvas.height = out;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Problem("Plume couldn't prepare that picture. Try a different one.");
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, out, out);
  ctx.drawImage(img, (w - s) / 2, (h - s) / 2, s, s, 0, 0, out, out);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.85));
  if (!blob) throw new Problem("Plume couldn't prepare that picture. Try a different one.");
  return new Uint8Array(await blob.arrayBuffer());
}

// ---------------------------------------------------------------- the account's actions

const setMe = (me: Me) => { set({ me: normalizeMe(me) }); save(); };

export const account = {
  ready: init,
  base: apiBase,

  // sign in
  async sendCode(email: string) {
    const clean = cleanEmail(email);
    await call("POST", "/auth/magic", { body: { email: clean }, signed: false });
  },
  async verify(email: string, code: string) {
    const digits = cleanCode(code);
    const text = await call("POST", "/me/verify", { body: { email: email.trim().toLowerCase(), code: digits }, signed: false });
    const a = decode<{ token: string; me: Me }>(text);
    if (!a?.token || !a.me) throw Problem.notUnderstood();
    try { await secrets.set(TOKEN_KEY, a.token); } catch {
      throw new Problem("Plume couldn't save your sign-in in Credential Manager. Make sure you're signed in to Windows, and try again.");
    }
    token = a.token;
    set({ signedIn: true, problem: null });
    setMe(a.me);
    await refreshSpaces();
  },
  async signOut() {
    if (token) { try { await call("POST", "/me/signout"); } catch { /* signed out here regardless */ } }
    forget();
  },

  // profile
  async refresh() {
    await init();
    if (!get().signedIn) return;
    try {
      setMe(decode<Me>(await call("GET", "/me")));
      set({ problem: null });
      await refreshSpaces();
    } catch (e) { set({ problem: Problem.from(e, apiBase()).message }); }
  },
  async saveProfile(fields: Record<string, string>) {
    setMe(decode<Me>(await call("PUT", "/me", { body: fields })));
  },
  /** Sets the profile picture from an image (any URL an <img> can load): squared and shrunk to 512 pixels before it's sent. */
  async setPhoto(src: string) {
    const jpeg = await squareJPEG(src);
    setMe(decode<Me>(await sendBytes("PUT", "/me/photo", jpeg, "image/jpeg")));
  },
  async removePhoto() {
    await call("DELETE", "/me/photo");
    await account.refresh();
  },

  // workspaces
  async space(id: string): Promise<Space> {
    const s = normalizeSpace(decode<Space>(await call("GET", `/spaces/${id}`)));
    set({ spaces: { ...get().spaces, [id]: s } }); save();
    return s;
  },
  async createSpace(name: string, icon: string, kind: string): Promise<Space> {
    const s = normalizeSpace(decode<Space>(await call("POST", "/spaces", { body: { name, icon, kind } })));
    set({ spaces: { ...get().spaces, [s.id]: s } });
    await account.refresh();
    return s;
  },
  async updateSpace(id: string, fields: Record<string, unknown>) {
    const s = normalizeSpace(decode<Space>(await call("PATCH", `/spaces/${id}`, { body: fields })));
    set({ spaces: { ...get().spaces, [id]: s } });
    await account.refresh();
  },
  async deleteSpace(id: string) {
    await call("DELETE", `/spaces/${id}`);
    const spaces = { ...get().spaces }; delete spaces[id]; set({ spaces });
    await account.refresh();
  },
  async remove(personId: string, space: string) {
    await call("DELETE", `/spaces/${space}/members/${personId}`);
    if (personId === get().me?.profile.id) { const spaces = { ...get().spaces }; delete spaces[space]; set({ spaces }); await account.refresh(); }
    else await account.space(space);
  },
  async setRole(role: string, personId: string, space: string) {
    const s = normalizeSpace(decode<Space>(await call("PATCH", `/spaces/${space}/members/${personId}`, { body: { role } })));
    set({ spaces: { ...get().spaces, [space]: s } }); save();
  },
  async newInvite(space: string, days: number | null, uses: number | null): Promise<InviteLink> {
    const body: Record<string, number> = {};
    if (days != null) body.expiresInDays = days;
    if (uses != null) body.maxUses = uses;
    return decode<InviteLink>(await call("POST", `/spaces/${space}/invites`, { body }));
  },
  async invites(space: string): Promise<InviteLink[]> {
    return decode<{ invites: InviteLink[] }>(await call("GET", `/spaces/${space}/invites`)).invites ?? [];
  },
  async turnOff(code: string, space: string) { await call("DELETE", `/spaces/${space}/invites/${code}`); },
  /** Emails a join link; returns who it went to and who it couldn't reach. */
  async emailInvites(emails: string[], space: string): Promise<{ sent: string[]; failed: string[] }> {
    const a = decode<{ sent: string[]; failed: string[] }>(await call("POST", `/spaces/${space}/invites/email`, { body: { emails } }));
    return { sent: a.sent ?? [], failed: a.failed ?? [] };
  },
  async preview(code: string): Promise<JoinPreview> { return decode<JoinPreview>(await call("GET", `/join/${code}`, { signed: false })); },
  async join(code: string): Promise<Space> {
    const s = normalizeSpace(decode<Space>(await call("POST", `/join/${code}`)));
    set({ spaces: { ...get().spaces, [s.id]: s } });
    await account.refresh();
    return s;
  },
  async joinByDomain(id: string) {
    const s = normalizeSpace(decode<Space>(await call("POST", `/spaces/${id}/join`)));
    set({ spaces: { ...get().spaces, [id]: s } });
    await account.refresh();
  },
  async createChannel(name: string, members: string[], space: string) {
    const s = normalizeSpace(decode<Space>(await call("POST", `/spaces/${space}/channels`, { body: { name, members } })));
    set({ spaces: { ...get().spaces, [space]: s } }); save();
  },
  async add(people: string[], channel: string, space: string) {
    const s = normalizeSpace(decode<Space>(await call("POST", `/spaces/${space}/channels/${channel}/members`, { body: { members: people } })));
    set({ spaces: { ...get().spaces, [space]: s } }); save();
  },
  async deleteChannel(channel: string, space: string) {
    await call("DELETE", `/spaces/${space}/channels/${channel}`);
    await account.space(space);
  },

  // people for meetings
  /** Someone in your workspaces by name ("Jems", "Jems Patel"). */
  person(name: string): Person | null { const s = get(); return personNamed(Object.values(s.spaces), s.me?.profile.id, name); },
  /** The people in a channel ("#launch"), and the workspace it belongs to. */
  channel(name: string) { const s = get(); return channelNamed(Object.values(s.spaces), s.me?.profile.id, name); },

  // navigation
  /** Shows a workspace in People (from the sidebar or the account menu). */
  openSpace(id: string) { set({ spaceToOpen: id }); useNav.getState().go({ kind: "people" }); },
  /**
   * An invite link opened from outside: plume://join/<code> or https://getstudionine.com/join/<code>. Opens People and the
   * Join sheet with the code (an empty field when the link has no valid code). Call from the deep-link handler.
   */
  openJoinLink(url: string) {
    set({ pendingJoin: joinCode(url) ?? "" });
    useNav.getState().go({ kind: "people" });
  },
  clearPendingJoin() { set({ pendingJoin: null }); },
};

async function refreshSpaces() {
  const ids = (get().me?.spaces ?? []).map((s) => s.id);
  for (const id of ids) { try { await account.space(id); } catch { /* shown when opened */ } }
  // drop workspaces left or deleted elsewhere
  const keep = new Set(ids);
  set({ spaces: Object.fromEntries(Object.entries(get().spaces).filter(([k]) => keep.has(k))) });
  save();
}

/** The invite code waiting to be shown (null when none). */
export const usePendingJoin = () => useAccountStore((s) => s.pendingJoin);

if (typeof window !== "undefined") void init();
