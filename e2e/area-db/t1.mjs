import { launch, URL } from "../helpers.mjs";
const { browser, ctx, page, errors } = await launch(); page.setDefaultTimeout(6000);
const log = (k, v) => console.log(k.padEnd(34), v);
const shot = (n) => page.screenshot({ path: `e2e/area-db/${n}.png` });
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "application/json" };
let offline = true;
const list = { categories: ["Work", "Life"], templates: [
  { slug: "weekly", title: "Weekly Review", icon: "🗓", category: "Work", summary: "Plan the week", featured: true, outline: ["Wins", "Blockers", "Next"] },
  { slug: "trip", title: "Trip Plan", icon: "✈️", category: "Life", summary: "Pack and go", featured: false, outline: ["Flights", "Hotel"] },
] };
const pageOf = (slug) => ({ slug, title: slug, icon: "📝", page: { title: "Page {{today}} " + slug, icon: "📝", blocks: [
  { kind: "heading1", text: "Hello " + slug }, { kind: "todo", text: "A task", checked: false }, { kind: "bullet", text: "Point" }, { kind: "callout", text: "Note" }, { kind: "table", text: "a\tb\n1\t2" }, { kind: "weirdkind", text: "unknown" }],
  children: [{ title: "Child page", blocks: [{ kind: "text", text: "child body" }] }] } });
await ctx.route("**/api.getstudionine.com/**", async (route) => {
  const u = route.request().url();
  if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
  if (offline) return route.abort();
  if (u.includes("/templates?app=plume")) return route.fulfill({ status: 200, headers: cors, body: JSON.stringify(list) });
  const m = u.match(/templates\/([^?]+)/); if (m) return route.fulfill({ status: 200, headers: cors, body: JSON.stringify(pageOf(decodeURIComponent(m[1]))) });
  route.fulfill({ status: 404, headers: cors, body: "{}" });
});
await page.goto(URL); await page.waitForTimeout(1500);
await page.getByText("Templates", { exact: true }).first().click(); await page.waitForTimeout(1200);
log("tabs offline", (await page.locator(".tg-chip").allInnerTexts()).join("|"));
log("offline msg", await page.locator(".tg-offline").innerText().catch(()=>"none"));
log("cards (Featured, offline)", (await page.locator(".tg-card .name").allInnerTexts()).join("|"));
await shot("tg-offline");
await page.locator(".tg-chip", { hasText: "Basics" }).click(); await page.waitForTimeout(200);
const basics = await page.locator(".tg-card .name").allInnerTexts();
log("basics", basics.join("|"));
await shot("tg-basics");
// search
await page.locator('input[aria-label="Search templates"]').fill("meeting"); await page.waitForTimeout(200);
log("search meeting", (await page.locator(".tg-card .name").allInnerTexts()).join("|"));
await page.locator('input[aria-label="Search templates"]').fill("zzzz"); await page.waitForTimeout(200);
log("search none", await page.locator(".tg-empty").innerText());
await page.locator('input[aria-label="Search templates"]').fill("");
// preview + use basic
await page.locator(".tg-card").first().click(); await page.waitForTimeout(300); await shot("tg-preview");
log("preview title", await page.locator(".tg-preview-head .t").innerText());
await page.getByRole("button", { name: "Cancel" }).click(); await page.waitForTimeout(200);
log("preview closed", await page.locator(".tg-preview").count());
await page.locator(".tg-card").first().click(); await page.waitForTimeout(200);
await page.getByRole("button", { name: "Use template" }).click(); await page.waitForTimeout(600);
log("use basic -> note title", await page.locator('textarea, [aria-label=Title], .note-title').first().inputValue().catch(()=>"?"));
await shot("tg-used");
// ONLINE
offline = false;
await page.locator("body").press("Control+p"); await page.waitForTimeout(400); await shot("tg-pal");
await page.keyboard.type("Templates"); await page.waitForTimeout(400); await shot("tg-pal2");
await page.keyboard.press("Enter"); await page.waitForTimeout(800);
await shot("tg-nav");
await page.locator('[aria-label="Refresh templates"]').click().catch(()=>{}); await page.waitForTimeout(1200);
log("tabs online", (await page.locator(".tg-chip").allInnerTexts()).join("|"));
log("cards featured online", (await page.locator(".tg-card .name").allInnerTexts()).join("|"));
await page.locator(".tg-chip", { hasText: "Life" }).click(); await page.waitForTimeout(200);
log("Life", (await page.locator(".tg-card .name").allInnerTexts()).join("|"));
await page.locator(".tg-card").first().click(); await page.waitForTimeout(800); await shot("tg-preview-online");
log("preview body", (await page.locator(".tg-preview-body").innerText()).replace(/\s+/g," "));
await page.keyboard.press("Enter"); await page.waitForTimeout(800);
const sbtxt = await page.locator(".sb-list").first().innerText(); log("sidebar after use", sbtxt.replace(/\s+/g," "));
await shot("tg-used-online");
// back offline: reload -> cache
offline = true;
await page.reload(); await page.waitForTimeout(1500);
await page.getByText("Templates", { exact: true }).first().click(); await page.waitForTimeout(1500);
log("offline after cache msg", await page.locator(".tg-offline").innerText().catch(()=>"none"));
log("cached tabs", (await page.locator(".tg-chip").allInnerTexts()).join("|"));
log("cached cards", (await page.locator(".tg-card .name").allInnerTexts()).join("|"));
await page.locator(".tg-card").first().click(); await page.waitForTimeout(500);
log("cached preview body", (await page.locator(".tg-preview-body").innerText()).replace(/\s+/g," ").slice(0,100));
log("errors", JSON.stringify(errors));
await browser.close();
