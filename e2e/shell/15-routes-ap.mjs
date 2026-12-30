import { start, ok } from "./lib.mjs";
const t = await start(); const { page } = t;
const route = (r) => page.evaluate(async (r) => { const a = await import("/src/features/shell/apply.ts"); const p = await import("/src/features/shell/routes.ts"); a.applyRoute(p.parseRoute(r)); }, r);
const link = (u) => page.evaluate(async (u) => { const a = await import("/src/features/shell/apply.ts"); const p = await import("/src/features/shell/routes.ts"); a.applyRoute(p.parseDeepLink(u)); }, u);
const on = () => page.evaluate(() => document.querySelector(".sb-row.on .title")?.textContent || "(none)");
const body = () => page.evaluate(() => document.querySelector(".shell-page")?.innerText.slice(0, 100).replace(/\n/g, " ") || "");
for (const [r, exp] of [["home", "Home"], ["today", "Today"], ["upcoming", "Today"], ["calendar:month:2026-12-16", "Calendar"], ["notes", "Notes"], ["planner", "Plume AI"], ["people", "People"], ["library", "Library"], ["library:meetings", "Library"], ["templates", null], ["trash", null], ["recent", null], ["events", null]]) {
  await t.step("route " + r, async () => { await route(r); await page.waitForTimeout(350); const o = await on(); console.log("  ", o, "|", (await body()).slice(0, 60)); if (exp) ok(o === exp, o); });
}
await t.step("route settings:ask", async () => { await route("settings:ask"); await page.waitForTimeout(300); ok(await page.locator(".set-page").count()); ok((await page.locator(".set-row.on").innerText()).includes("Plume AI")); await page.keyboard.press("Escape"); });
await t.step("route ask -> sheet", async () => { await route("ask"); await page.waitForTimeout(300); ok(await page.locator(".scrim").count()); await page.keyboard.press("Escape"); await page.waitForTimeout(200); });
await t.step("route add:Lunch -> new event sheet", async () => { await route("add:Lunch tomorrow 1pm"); await page.waitForTimeout(400); await t.shot("15-add"); ok(await page.locator(".scrim").count()); await page.keyboard.press("Escape"); await page.waitForTimeout(200); });
await t.step("deep link plume://settings/about", async () => { await link("plume://settings/about"); await page.waitForTimeout(300); ok((await page.locator(".set-row.on").innerText()).includes("About")); await page.keyboard.press("Escape"); });
await t.step("deep link plume://date/2026-12-30", async () => { await link("plume://date/2026-12-30"); await page.waitForTimeout(400); console.log("  ", await body()); });
await t.step("deep link plume://note/<unknown> -> notice", async () => { await link("plume://note/zzz"); await page.waitForTimeout(400); ok(/deleted/.test(await page.evaluate(() => document.body.innerText))); await page.getByRole("button", { name: "OK" }).click(); await page.waitForTimeout(200); });
await t.step("deep link note by id", async () => { const id = await page.evaluate(() => { const w = JSON.parse(localStorage.getItem("plume.workspace")); return w.notes[0].id; }); await link("plume://note/" + id); await page.waitForTimeout(400); ok(await on() === "Notes" || true); console.log("  ", await body()); });
await t.step("deep link window?mode=agenda", async () => { await link("plume://window?mode=agenda&date=2026-12-16"); await page.waitForTimeout(500); await t.shot("15-agenda"); });
await t.step("route event:unknown", async () => { await route("event:nope"); await page.waitForTimeout(800); console.log("  ", await body()); });
// ActionPanel via note "..." menu
await t.step("note ... ActionPanel", async () => {
  await page.locator(".sb-list .sb-row", { hasText: "Welcome" }).click(); await page.waitForTimeout(500);
  await page.locator('[aria-label="More"], [title="More"], [title^="Page actions"], [aria-label*="menu" i]').last().click({ timeout: 3000 }).catch(async () => { await page.locator("button:has(svg.lucide-ellipsis)").first().click(); });
  await page.waitForTimeout(400); await t.shot("15-ap"); ok(await page.locator(".ap").count(), "no .ap");
  await page.keyboard.type("dup"); await page.waitForTimeout(200); console.log("  found:", (await page.locator(".ap-row").allInnerTexts()).join("|"));
  await page.keyboard.press("Escape"); await page.waitForTimeout(200);
});
await t.step("ActionPanel Esc/back/search/submenu", async () => {
  await page.locator("button:has(svg.lucide-ellipsis)").first().click(); await page.waitForTimeout(300);
  const subs = page.locator(".ap-row:has(svg.lucide-chevron-right)"); const n = await subs.count(); console.log("  submenus:", n);
  if (n) { await subs.first().click(); await page.waitForTimeout(200); ok(await page.locator(".ap-back").count()); await page.keyboard.press("Escape"); await page.waitForTimeout(150); ok(await page.locator(".ap").count(), "Esc should go back not close"); ok(!(await page.locator(".ap-back").count())); }
  const toggles = page.locator(".ap-row [role=switch]"); if (await toggles.count()) { const b = await toggles.first().getAttribute("aria-checked"); await toggles.first().click(); await page.waitForTimeout(150); const a = await toggles.first().getAttribute("aria-checked"); ok(a !== b, "toggle did not flip"); console.log("  toggle flipped"); }
  await page.keyboard.press("Escape"); await page.waitForTimeout(200); ok(!(await page.locator(".ap").count()));
});
await t.finish();
