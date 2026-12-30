import { describe, expect, it } from "vitest";
import type { Note, Workspace } from "@/core/types";
import {
  Problem, applyPulled, avatarNumber, channelNamed, cleanCode, cleanEmail, dropLeft, emptyTeamState, expandChannelGuests, fromWireDate, labelWorkspaceGuest, initials, joinCode, line,
  moveSlot, needsPush, noteFromWire, noteToWire, normalizeHidden, normalizeOrder, person, personNamed, planRefresh, safeBase, serverBase,
  shown, teamChildren, teamRoots, toWireDate, SIDEBAR_SLOTS, type Space, type TeamPage,
} from "../model";

const A = "11111111-1111-1111-1111-111111111111", B = "22222222-2222-2222-2222-222222222222", C = "33333333-3333-3333-3333-333333333333";
const mkNote = (id: string, o: Partial<Note> = {}): Note => ({
  id, title: "Page " + id[0], icon: "📝", cover: "", blocks: [{ id: "AAAAAAAA-0000-0000-0000-000000000000", kind: "text", text: "hi", checked: false, indent: 0, color: "" }],
  fullWidth: false, locked: false, font: "", smallText: false, tags: [], favorite: false, published: false, events: [], people: [],
  created: "2026-12-01T10:00:00.000Z", updated: "2026-12-02T10:00:00.000Z", ...o,
});
const ws = (notes: Note[]): Workspace => ({ version: 1, tasks: [], notes, folders: [], tags: [], recent: [], databases: [], trash: [], templates: [] });
const page = (id: string, o: Partial<TeamPage> = {}): TeamPage => ({ id, title: "T" + id[0], icon: "", updatedAt: 100, updatedBy: "x", ...o });

describe("people", () => {
  it("shows a name, initials and line like the Mac", () => {
    expect(shown({ name: "", email: "sam.lee@example.com" })).toBe("sam.lee");
    expect(initials({ name: "", email: "sam.lee@example.com" })).toBe("SL");
    expect(initials({ name: "Priya Shah Rao", email: "" })).toBe("PS");
    expect(line({ title: "Product lead", company: "Acme" })).toBe("Product lead · Acme");
    expect(line({ title: "", company: "Acme" })).toBe("Acme");
  });
  it("gives each person the same avatar, 1 to 8", () => {
    // same arithmetic as Avatars.number(for:) in People.swift
    let sum = 0; for (const ch of "abc") sum = (sum * 31 + ch.charCodeAt(0)) & 0xffffff;
    expect(avatarNumber("abc")).toBe((sum % 8) + 1);
    expect(avatarNumber("abc")).toBe(avatarNumber("abc"));
    for (const k of ["", "x", "someone@example.com", "😀"]) { const n = avatarNumber(k); expect(n).toBeGreaterThanOrEqual(1); expect(n).toBeLessThanOrEqual(8); }
  });
  it("checks emails and codes", () => {
    expect(cleanEmail("  Sam@Example.com ")).toBe("sam@example.com");
    expect(() => cleanEmail("sam")).toThrow(Problem);
    expect(() => cleanEmail("a@b.co c@d.co")).toThrow("Enter your email address");
    expect(cleanCode("123 456")).toBe("123456");
    expect(() => cleanCode("12345")).toThrow("6 digits");
  });
  it("reads invite codes from links", () => {
    expect(joinCode("https://getstudionine.com/join/abcd23efgh")).toBe("abcd23efgh");
    expect(joinCode("plume://join/abcd23efgh")).toBe("abcd23efgh");
    expect(joinCode("abcd23efgh?x=1")).toBe("abcd23efgh");
    expect(joinCode(" abcd23efgh ")).toBe("abcd23efgh");
    expect(joinCode("abcd1")).toBeNull();
    expect(joinCode("ABCD23EFGH")).toBeNull();
    expect(joinCode("abcd01efgh")).toBeNull(); // no 0 or 1
  });
  it("only trusts https servers, or http on this PC", () => {
    expect(safeBase("https://x.example")).toBe(true);
    expect(safeBase("http://localhost:8787")).toBe(true);
    expect(safeBase("http://127.0.0.1:8787")).toBe(true);
    expect(safeBase("http://example.com")).toBe(false);
    expect(serverBase(["http://evil.example", "http://localhost:8787/"])).toBe("http://localhost:8787");
    expect(serverBase([undefined, " "])).toBe("https://api.getstudionine.com");
  });
  it("says what went wrong like a person", () => {
    expect(Problem.fromStatus(400, "Nope.").message).toBe("Nope.");
    expect(Problem.fromStatus(429, null).message).toMatch(/Too many tries/);
    expect(Problem.fromStatus(503, null).message).toBe("studio nine's server had a problem (error 503). Try again in a minute.");
    expect(Problem.fromStatus(404, null).message).toBe("studio nine said no (error 404).");
    expect(Problem.from("operation timed out").message).toMatch(/took too long/);
    expect(Problem.from(new SyntaxError("x")).message).toMatch(/doesn't understand/);
    expect(Problem.from("dns error: failed to lookup address").message).toBe("Plume can't connect to studio nine's server (api.getstudionine.com). Check your connection, or try again later.");
  });
  it("finds people and channels for meetings", () => {
    const me = person({ id: "me", name: "Me", email: "me@x.com" });
    const jems = person({ id: "j", name: "Jems Patel", email: "jems@x.com" });
    const ana = person({ id: "a", name: "Ana", email: "ana.b@x.com" });
    const space: Space = { id: "s", name: "Team", icon: "🚀", kind: "team", members: [me, jems, ana], channels: [{ id: "c", name: "launch", members: ["me", "j"] }] };
    expect(personNamed([space], "me", "jems")?.id).toBe("j");
    expect(personNamed([space], "me", "Jems Patel")?.id).toBe("j");
    expect(personNamed([space], "me", "ana.b")?.id).toBe("a");
    expect(personNamed([space], "me", "me")).toBeNull();
    const ch = channelNamed([space], "me", "#Launch ");
    expect(ch?.channel.id).toBe("c");
    expect(ch?.people.map((p) => p.id)).toEqual(["j"]);
  });
  it("puts workspace people and channels into a meeting", () => {
    const me = person({ id: "me", name: "Me", email: "me@x.com" });
    const jems = person({ id: "j", name: "Jems Patel", email: "jems@x.com" });
    const space: Space = { id: "s", name: "Team", icon: "🚀", kind: "team", members: [me, jems], channels: [{ id: "c", name: "launch", members: ["me", "j"] }] };
    const r = expandChannelGuests([space], "me", [{ name: "#launch" }, { name: "Sam", email: "sam@y.com" }, { name: "#nope" }]);
    expect(r.guests).toEqual([{ name: "Jems Patel", email: "jems@x.com" }, { name: "Sam", email: "sam@y.com" }]);
    expect(r.unknown).toEqual(["#nope"]);
    expect(labelWorkspaceGuest([space], "me", "jems")).toBe("jems <jems@x.com>");
    expect(labelWorkspaceGuest([space], "me", "Zed")).toBe("Zed");
    expect(labelWorkspaceGuest([space], "me", "a@b.co")).toBe("a@b.co");
  });
});

describe("teamspaces", () => {
  it("builds the tree of a workspace's pages", () => {
    const list = [page("b", { title: "Beta" }), page("a", { title: "Alpha" }), page("c", { title: "Child", parent: "a" }), page("o", { title: "Orphan", parent: "zzz" })];
    expect(teamRoots(list).map((p) => p.id)).toEqual(["a", "b", "o"]);
    expect(teamChildren(list, "a").map((p) => p.id)).toEqual(["c"]);
  });
  it("sends dates the way Swift's JSONEncoder does, and reads them back", () => {
    expect(toWireDate("2001-01-01T00:00:00.000Z")).toBe(0);
    expect(fromWireDate(86400)).toBe("2001-01-02T00:00:00.000Z");
    const n = mkNote(A, { parent: B, favorite: true });
    const wire = noteToWire(n, { [A]: "s", [B]: "other" }, "s");
    expect(wire.parent).toBeUndefined();          // parent not shared in the same workspace
    expect(wire.favorite).toBe(false);
    expect(typeof wire.updated).toBe("number");
    const kept = noteToWire(n, { [A]: "s", [B]: "s" }, "s");
    expect(kept.parent).toBe(B);
    const back = noteFromWire(JSON.parse(JSON.stringify(wire)));
    expect(back.updated).toBe(n.updated);
    expect(back.created).toBe(n.created);
    expect(back.blocks[0]!.text).toBe("hi");
    expect(back.favorite).toBe(false);
  });
  it("keeps where a page sits on this PC when bringing it in", () => {
    const w = ws([mkNote(A, { parent: C, folder: B, favorite: true, title: "old" }), mkNote(C)]);
    applyPulled(w, mkNote(A, { title: "new", parent: null, favorite: false }));
    const a = w.notes.find((n) => n.id === A)!;
    expect(a.title).toBe("new");
    expect(a.parent).toBe(C); expect(a.folder).toBe(B); expect(a.favorite).toBe(true);
    // a new page: its parent only if that page is here, no folder
    applyPulled(w, mkNote(B, { parent: "99999999-9999-9999-9999-999999999999", folder: C }));
    const b = w.notes.find((n) => n.id === B)!;
    expect(b.parent).toBeUndefined(); expect(b.folder).toBeUndefined();
  });
  it("sends a page only when it changed since it was sent", () => {
    const s = emptyTeamState();
    const n = mkNote(A);
    expect(needsPush(n, s)).toBe(true);
    s.sent[A] = Date.parse(n.updated);
    expect(needsPush(n, s)).toBe(false);
    expect(needsPush({ ...n, updated: "2026-12-03T00:00:00.000Z" }, s)).toBe(true);
  });
  it("newest save wins: brings in others' edits, unless there are unsent edits here", () => {
    const s = emptyTeamState();
    const here: Record<string, Note> = {
      [A]: mkNote(A),                                                   // sent, unchanged since: take theirs
      [B]: mkNote(B, { updated: "2026-12-05T00:00:00.000Z" }),           // edited here after sending: ours goes out first
    };
    s.sent[A] = Date.parse(here[A]!.updated); s.seen[A] = 50;
    s.sent[B] = Date.parse("2026-12-02T00:00:00.000Z"); s.seen[B] = 50;
    s.shared[C] = "sp";                                               // no longer listed: stays here, privately
    s.shared["44444444-4444-4444-4444-444444444444"] = "other";        // another workspace: untouched
    const list = [page(A, { updatedAt: 100 }), page(B, { updatedAt: 100 }), page("55555555-5555-5555-5555-555555555555", { updatedAt: 100 }), page("not-a-uuid")];
    const pull = planRefresh("sp", list, s, (id) => here[id]);
    expect(pull).toEqual([A]);
    expect(s.shared[C]).toBeUndefined();
    expect(s.shared["55555555-5555-5555-5555-555555555555"]).toBe("sp");   // known, brought in when opened
    expect(s.shared["44444444-4444-4444-4444-444444444444"]).toBe("other");
    // seen already: nothing to bring in
    s.seen[A] = 100;
    expect(planRefresh("sp", list, s, (id) => here[id])).toEqual([]);
  });
  it("keeps pages of workspaces you left as private pages", () => {
    const s = emptyTeamState();
    s.shared[A] = "x"; s.shared[B] = "y";
    dropLeft(s, ["y"]);
    expect(s.shared).toEqual({ [B]: "y" });
  });
});

describe("sidebar layout", () => {
  it("adds slots from a newer Plume at their default place and drops unknown ones", () => {
    expect(normalizeOrder(null)).toEqual(SIDEBAR_SLOTS);
    const o = normalizeOrder(["tags", "home", "bogus", "home"]);
    expect(o.length).toBe(SIDEBAR_SLOTS.length);
    // as SidebarLayout.init: each missing slot goes in at min(its default index, count)
    expect(o.slice(0, 4)).toEqual(["tags", "today", "work", "planner"]);
    expect(o.indexOf("tags")).toBeLessThan(o.indexOf("home"));
    expect(new Set(o).size).toBe(o.length);
  });
  it("hides Recent by default", () => {
    expect(normalizeHidden(undefined)).toEqual(["recent"]);
    expect(normalizeHidden([])).toEqual([]);
  });
  it("moves a slot", () => {
    expect(moveSlot(["home", "today", "work"] as never, 0, 2)).toEqual(["today", "work", "home"]);
  });
});
