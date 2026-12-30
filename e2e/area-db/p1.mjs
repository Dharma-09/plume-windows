import { launch, URL } from "../helpers.mjs";
const { browser, ctx, page, errors } = await launch(); page.setDefaultTimeout(8000);
const log = (k, v) => console.log(k.padEnd(34), v);
const shot = (n) => page.screenshot({ path: `e2e/area-db/${n}.png` });
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "content-type": "application/json" };
let mode = "offline"; // offline | online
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
  if (mode === "offline") return route.abort();
  const body = r.postData() ? JSON.parse(r.postData()) : null;
  reqs.push(`${m} ${p}`);
  if (p === "/auth/magic") { if (!/@/.test(body.email)) return json(route, 400, { error: "That email address doesn't look right." }); if (body.email.startsWith("limit")) return json(route, 429, {}); return json(route, 200, { ok: true }); }
  if (p === "/me/verify") { if (body.code !== "123456") return json(route, 400, { error: "That code is wrong or has expired." }); return json(route, 200, { token: "tok123", me: meBody() }); }
  let mm;
  if ((mm = p.match(/^\/join\/(\w+)$/))) { if (m === "GET") return mm[1] === "abcd23efgh" ? json(route, 200, { space: { id: "s5", name: "Book club", icon: "📚", kind: "personal" }, members: 4, invitedBy: "Sam" }) : json(route, 404, { error: "That invite link has expired or doesn't exist." }); mkSpace("s5", "Book club", "📚", "personal"); myspaces.push({ id: "s5", name: "Book club", icon: "📚", kind: "personal", role: "member" }); return json(route, 200, spaces.s5); }
  if (r.headers()["authorization"] !== "Bearer tok123") return json(route, 401, { error: "no" });
  if (p === "/me" && m === "GET") return json(route, 200, meBody());
  if (p === "/me" && m === "PUT") { Object.assign(me, body); return json(route, 200, meBody()); }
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
process.once("uncaughtException", async (e) => { console.log("FAIL", String(e).slice(0,300)); await page.screenshot({ path: "e2e/area-db/p-fail.png" }); await browser.close(); process.exit(1); });
await page.goto(URL); await page.waitForTimeout(1500);
await page.getByText("People", { exact: true }).first().click(); await page.waitForTimeout(500);
await shot("p-signedout");
log("signed-out text", (await page.locator(".pp-center").innerText()).replace(/\s+/g, " ").slice(0, 120));
log("New workspace btn hidden", await page.getByRole("button", { name: "New workspace" }).count());
const email = page.locator('.pp-signin input[type=email]');
log("send disabled when empty", await page.getByRole("button", { name: "Email me a code" }).isDisabled());
await email.fill("not-an-email"); await page.getByRole("button", { name: "Email me a code" }).click(); await page.waitForTimeout(500);
log("bad email msg", await page.locator(".pp-signin").innerText().then(t=>t.replace(/\s+/g," ")));
await email.fill("me@example.com"); await page.getByRole("button", { name: "Email me a code" }).click(); await page.waitForTimeout(800);
log("offline msg", await page.locator(".pp-signin").innerText().then(t=>t.replace(/\s+/g," ")));
await shot("p-offline");
// online
mode = "online";
await email.fill("limit@example.com"); await page.getByRole("button", { name: "Email me a code" }).click(); await page.waitForTimeout(500);
log("429 msg", (await page.locator(".pp-signin").innerText()).replace(/\s+/g, " "));
await email.fill("me@example.com"); await page.getByRole("button", { name: "Email me a code" }).click(); await page.waitForTimeout(600);
log("code step", (await page.locator(".pp-signin").innerText()).replace(/\s+/g, " "));
const code = page.locator('.pp-signin input[placeholder="123456"]');
log("sign in disabled", await page.getByRole("button", { name: "Sign in", exact: true }).isDisabled());
await code.fill("12345"); log("5 digits disabled", await page.getByRole("button", { name: "Sign in", exact: true }).isDisabled());
await code.fill("111111"); await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForTimeout(600);
log("wrong code msg", (await page.locator(".pp-signin").innerText()).replace(/\s+/g, " "));
await page.getByText("Use a different email").click(); log("email re-enabled", await email.isEnabled());
await email.fill("me@example.com"); await page.getByRole("button", { name: "Email me a code" }).click(); await page.waitForTimeout(500);
await page.locator('.pp-signin input[placeholder="123456"]').fill("123 456"); await page.keyboard.press("Enter"); await page.waitForTimeout(1500);
await shot("p-signedin");
log("signed in page", (await page.locator(".pp-page").innerText()).replace(/\s+/g, " ").slice(0, 300));
log("reqs", reqs.join(", "));
// members
await shot("p-members");
// members tab -> Channels
await page.getByRole("button", { name: "Channels", exact: true }).click(); await page.waitForTimeout(300);
log("channels", (await page.locator(".pp-scroll").innerText()).replace(/\s+/g, " ").slice(0, 200));
await page.getByRole("button", { name: "New channel" }).click(); await page.waitForTimeout(300);
await page.locator('input[placeholder=launch]').fill("design"); await page.locator('.pp-vstack label.pp-hstack input[type=checkbox]').first().check();
await shot("p-newchannel");
await page.getByRole("button", { name: "Create", exact: true }).click(); await page.waitForTimeout(600);
log("channels after", (await page.locator(".pp-scroll").innerText()).replace(/\s+/g, " ").slice(0, 200));
// channel menu: delete #design
await page.locator('[aria-label="More for #design"]').click(); await page.waitForTimeout(200); await shot("p-chmenu");
await page.getByText("Delete #design").click(); await page.waitForTimeout(600);
log("after delete channel", (await page.locator(".pp-scroll").innerText()).replace(/\s+/g, " ").slice(0, 120));
// invite tab
await page.getByRole("button", { name: "Invite", exact: true }).click(); await page.waitForTimeout(500);
await page.getByRole("button", { name: "Make a link" }).click(); await page.waitForTimeout(600);
await shot("p-invite");
log("invite panel", (await page.locator(".pp-scroll").innerText()).replace(/\s+/g, " ").slice(0, 400));
await page.locator('input[placeholder^="sam@"]').fill("a@x.com, bad@x.com"); await page.getByRole("button", { name: "Send invitations" }).click(); await page.waitForTimeout(600);
log("email invites", (await page.locator(".pp-scroll").innerText()).replace(/\s+/g, " ").match(/Sent to[^.]*\.[^.]*\./)?.[0]);
await page.locator('input[placeholder^="sam@"]').fill("???"); await page.getByRole("button", { name: "Send invitations" }).click(); await page.waitForTimeout(400);
log("bad email invite", (await page.locator(".pp-scroll").innerText()).replace(/\s+/g, " ").match(/Enter at least[^.]*\./)?.[0]);
// turn off link
await page.getByRole("button", { name: "Turn off" }).click().catch(()=>log("turn off","no btn")); await page.waitForTimeout(400);
// settings tab
await page.getByRole("button", { name: "Settings", exact: true }).click(); await page.waitForTimeout(300);
await page.locator('.pp-field input.input').first().fill("Launch crew"); await page.getByRole("button", { name: "Save", exact: true }).click(); await page.waitForTimeout(700);
log("renamed ws", (await page.locator(".pp-list").innerText()).replace(/\s+/g, " "));
await shot("p-settings");
// New workspace
await page.locator(".pp-head").getByRole("button", { name: "New workspace" }).click(); await page.waitForTimeout(300);
log("create disabled empty", await page.getByRole("button", { name: "Create", exact: true }).isDisabled());
await page.getByRole("button", { name: "Company" }).click(); await page.locator('input[placeholder^="Name"]').fill("Corp"); await page.keyboard.press("Enter"); await page.waitForTimeout(800);
log("after create", (await page.locator(".pp-list").innerText()).replace(/\s+/g, " ") + " | " + (await page.locator(".pp-space-head").innerText()).replace(/\s+/g," "));
// join with link
await page.locator(".pp-head").getByRole("button", { name: "Join with a link" }).click(); await page.waitForTimeout(300);
await page.locator('input[placeholder="Paste the invite link"]').fill("garbage"); log("look disabled for junk", await page.getByRole("button", { name: "Look" }).isDisabled());
await page.locator('input[placeholder="Paste the invite link"]').fill("https://getstudionine.com/join/zzzzzzzzzz"); await page.getByRole("button", { name: "Look" }).click(); await page.waitForTimeout(500);
log("bad link", (await page.locator(".sheet, [role=dialog]").last().innerText()).replace(/\s+/g, " ").slice(-120));
await page.locator('input[placeholder="Paste the invite link"]').fill("https://getstudionine.com/join/abcd23efgh"); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
await shot("p-join");
await page.getByRole("button", { name: "Join", exact: true }).last().click(); await page.waitForTimeout(900);
log("joined", (await page.locator(".pp-list").innerText()).replace(/\s+/g, " "));
// company join
await page.getByRole("button", { name: "Join", exact: true }).first().click().catch(()=>{}); await page.waitForTimeout(600);
log("list now", (await page.locator(".pp-list").innerText()).replace(/\s+/g, " "));
// members tab context menu
await page.locator(".pp-list-row", { hasText: "Launch crew" }).click(); await page.waitForTimeout(500);
await page.locator(".pp-card", { hasText: "Sam Lee" }).click({ button: "right" }); await page.waitForTimeout(200); await shot("p-membermenu");
await page.getByText("Make admin").click(); await page.waitForTimeout(500);
log("sam role", (await page.locator(".pp-card", { hasText: "Sam Lee" }).innerText()).replace(/\s+/g," "));
// sidebar teamspaces
await shot("p-sidebar");
log("sidebar teamspaces", (await page.locator(".pp-side").innerText().catch(()=>"none")).replace(/\s+/g," "));
log("errors", JSON.stringify(errors.filter(e=>!/ERR_FAILED/.test(e))));
await browser.close();
