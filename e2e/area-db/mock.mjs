const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "content-type": "application/json" };
export async function install(ctx){
const state = { mode: "online" }; const mode0 = 0; // offline | online
const reqs = [];
const me = { id: "u1", email: "me@example.com", name: "Me Tester", title: "", company: "", department: "", pronouns: "", phone: "", location: "", timezone: "", bio: "", color: "blue" };
const other = { id: "u2", email: "sam@example.com", name: "Sam Lee", title: "Designer", company: "Acme", department: "", pronouns: "he/him", phone: "", location: "", timezone: "", bio: "", color: "green" };
const spaces = {};
const mkSpace = (id, name, icon, kind) => (spaces[id] = { id, name, icon, kind, role: "owner", members: [{ ...me, role: "owner" }, { ...other, role: "member" }], channels: [{ id: "c1", name: "general", members: ["u1", "u2"] }] });
mkSpace("s1", "Launch team", "🚀", "team");
let myspaces = [{ id: "s1", name: "Launch team", icon: "🚀", kind: "team", role: "owner" }];
const pagesStore = {};
const meBody = () => ({ profile: me, spaces: myspaces, canJoin: [{ id: "s9", name: "Acme Inc", icon: "🏢", kind: "company" }] });
const json = (route, status, obj) => route.fulfill({ status, headers: cors, body: JSON.stringify(obj) });
await ctx.route("**/api.getstudionine.com/**", async (route) => {
  const r = route.request(); const u = new globalThis.URL(r.url()); const p = u.pathname; const m = r.method();
  if (m === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
  if (state.mode === "offline") return route.abort();
  let body = null; try { body = r.postData() ? JSON.parse(r.postData()) : null; } catch {}
  reqs.push(`${m} ${p}`);
  if (p === "/auth/magic") { if (!/@/.test(body.email)) return json(route, 400, { error: "That email address doesn't look right." }); if (body.email.startsWith("limit")) return json(route, 429, {}); return json(route, 200, { ok: true }); }
  if (p === "/me/verify") { if (body.code !== "123456") return json(route, 400, { error: "That code is wrong or has expired." }); return json(route, 200, { token: "tok123", me: meBody() }); }
  let mm;
  if ((mm = p.match(/^\/join\/(\w+)$/))) { if (m === "GET") return mm[1] === "abcd23efgh" ? json(route, 200, { space: { id: "s5", name: "Book club", icon: "📚", kind: "personal" }, members: 4, invitedBy: "Sam" }) : json(route, 404, { error: "That invite link has expired or doesn't exist." }); mkSpace("s5", "Book club", "📚", "personal"); myspaces.push({ id: "s5", name: "Book club", icon: "📚", kind: "personal", role: "member" }); return json(route, 200, spaces.s5); }
  if (r.headers()["authorization"] !== "Bearer tok123") return json(route, 401, { error: "no" });
  if (p === "/me" && m === "GET") return json(route, 200, meBody());
  if (p === "/me" && m === "PUT") { Object.assign(me, body); return json(route, 200, meBody()); }
  if (p === "/me/photo") { if (m === "PUT") { me.photo = "https://api.getstudionine.com/photos/u1.jpg"; } else delete me.photo; return json(route, 200, meBody()); }
  if (p === "/me/signout") return json(route, 200, {});
  if (p === "/spaces" && m === "POST") { const id = "s" + (Object.keys(spaces).length + 1); mkSpace(id, body.name, body.icon, body.kind); myspaces.push({ id, name: body.name, icon: body.icon, kind: body.kind, role: "owner" }); return json(route, 200, spaces[id]); }
  if ((mm = p.match(/^\/spaces\/(\w+)\/pages$/))) return json(route, 200, { pages: (pagesStore[mm[1]] ?? []) });
  if ((mm = p.match(/^\/spaces\/(\w+)\/pages\/([\w-]+)$/))) {
    if (m === "PUT") { const pg = JSON.parse(r.postData()); (pagesStore[mm[1]] ??= []).push({ id: mm[2], title: pg.title ?? "Shared", icon: pg.icon ?? "", parent: null, updatedAt: 111 }); return json(route, 200, { updatedAt: 111 }); }
    return json(route, 200, { updatedAt: 111, page: {} });
  }
  if ((mm = p.match(/^\/spaces\/(\w+)\/invites\/email$/))) return json(route, 200, { sent: body.emails.filter((e) => !e.startsWith("bad")), failed: body.emails.filter((e) => e.startsWith("bad")) });
  if ((mm = p.match(/^\/spaces\/(\w+)\/invites\/(\w+)$/)) && m === "DELETE") { return json(route, 200, {}); }
  if ((mm = p.match(/^\/spaces\/(\w+)\/invites$/))) { if (m === "POST") return json(route, 200, { code: "abcd23efgh", url: "https://getstudionine.com/join/abcd23efgh", active: true, uses: 0 }); return json(route, 200, { invites: [{ code: "abcd23efgh", url: "https://getstudionine.com/join/abcd23efgh", active: true, uses: 0, maxUses: 10 }] }); }
  if ((mm = p.match(/^\/spaces\/(\w+)\/channels\/(\w+)\/members$/))) { const ch = spaces[mm[1]].channels.find((c) => c.id === mm[2]); ch.members.push(...body.members); return json(route, 200, spaces[mm[1]]); }
  if ((mm = p.match(/^\/spaces\/(\w+)\/channels\/(\w+)$/)) && m === "DELETE") { spaces[mm[1]].channels = spaces[mm[1]].channels.filter((c) => c.id !== mm[2]); return json(route, 200, {}); }
  if ((mm = p.match(/^\/spaces\/(\w+)\/channels$/))) { spaces[mm[1]].channels.push({ id: "c" + (spaces[mm[1]].channels.length + 1), name: body.name, members: ["u1", ...body.members] }); return json(route, 200, spaces[mm[1]]); }
  if ((mm = p.match(/^\/spaces\/(\w+)\/members\/(\w+)$/))) { if (m === "PATCH") { spaces[mm[1]].members.find((x) => x.id === mm[2]).role = body.role; return json(route, 200, spaces[mm[1]]); } spaces[mm[1]].members = spaces[mm[1]].members.filter((x) => x.id !== mm[2]); return json(route, 200, {}); }
  if ((mm = p.match(/^\/spaces\/(\w+)\/join$/))) { mkSpace("s9", "Acme Inc", "🏢", "company"); myspaces.push({ id: "s9", name: "Acme Inc", icon: "🏢", kind: "company", role: "member" }); return json(route, 200, spaces.s9); }
  if ((mm = p.match(/^\/spaces\/(\w+)$/))) { if (m === "GET") return spaces[mm[1]] ? json(route, 200, spaces[mm[1]]) : json(route, 404, { error: "Not found" }); if (m === "PATCH") { Object.assign(spaces[mm[1]], body); const s = myspaces.find((x) => x.id === mm[1]); Object.assign(s, body); return json(route, 200, spaces[mm[1]]); } if (m === "DELETE") { delete spaces[mm[1]]; myspaces = myspaces.filter((x) => x.id !== mm[1]); return json(route, 200, {}); } }
  json(route, 404, { error: "unknown " + p });
});

return { state, reqs, me, spaces, pagesStore };
}
const cors0 = 0;
