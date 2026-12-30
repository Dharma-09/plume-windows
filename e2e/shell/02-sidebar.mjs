import { start, ok } from "./lib.mjs";
const t = await start(); const { page } = t;
const body = () => page.evaluate(() => document.querySelector(".shell-page")?.innerText || "");
const row = (name) => page.locator(".sb-row", { hasText: name }).first();
for (const [label, expect] of [["Today", /Today|Overdue|Plan the week/], ["Calendar", /Day|Week|Month/], ["Notes", /Welcome|Notes|page/i], ["Tasks", /Tasks|Plan the week/], ["Plume AI", /Plume AI|Plan|Ask/i], ["Library", /Library|Pages/i], ["People", /People|Invite|account/i], ["Home", /Good (evening|morning|afternoon)/]]) {
  await t.step("nav " + label, async () => { await row(label).click(); await page.waitForTimeout(400); const b = await body(); ok(expect.test(b), "body: " + b.slice(0, 100)); });
}
await t.step("sidebar row on state", async () => { await row("Today").click(); ok(await row("Today").evaluate((e) => e.classList.contains("on"))); });
await t.step("fold Workspace group", async () => { await page.locator('[aria-label="Collapse Workspace"]').click(); ok(!(await page.locator(".sb-row", { hasText: "Calendar" }).count())); await page.locator('[aria-label="Expand Workspace"]').click(); ok(await page.locator(".sb-row", { hasText: "Calendar" }).count()); });
await t.step("fold Folders group + persists", async () => {
  await page.locator(".sb-group .name", { hasText: "Folders" }).click(); ok(!(await page.locator(".sb-row", { hasText: "Personal" }).count()));
  await page.reload(); await page.waitForSelector(".shell"); await page.waitForTimeout(500);
  ok(!(await page.locator(".sb-row", { hasText: "Personal" }).count()), "fold not persisted");
  await page.locator(".sb-group .name", { hasText: "Folders" }).click(); ok(await page.locator(".sb-row", { hasText: "Personal" }).count());
});
await t.step("folder page", async () => { await row("Work").first().click(); await page.waitForTimeout(300); });
await t.step("tag page", async () => { await page.locator(".sb-list .sb-row", { hasText: "Health" }).click(); await page.waitForTimeout(300); ok(/Health/.test(await body())); });
await t.step("recent button", async () => { await page.click('[aria-label="Recent"]'); await page.waitForTimeout(300); });
await t.step("new page button (header)", async () => { await page.click('.sb-head [aria-label="New page"]'); await page.waitForTimeout(500); ok(await page.locator(".sb-list .sb-row", { hasText: "Untitled" }).count(), "no untitled row"); });
await t.step("private + button new page", async () => { const n = await page.locator(".sb-list .sb-row").count(); await page.click('.sb-group [aria-label="New page"]'); await page.waitForTimeout(500); ok(await page.locator(".sb-list .sb-row").count() > n); });
await t.shot("02-after");
await t.step("pill AI", async () => ok(await page.locator(".sb-pill").count()));
await t.step("hide sidebar -> rail", async () => { await page.click('.sb-toggle'); await page.waitForTimeout(300); ok(await page.locator(".rail").count()); await t.shot("02-rail"); });
await t.step("rail buttons navigate", async () => { for (const n of ["Calendar", "Notes", "Tasks", "Today", "Home"]) { await page.click(`.rail [aria-label="${n}"]`); await page.waitForTimeout(200); } ok(/Good/.test(await body())); });
await t.step("rail search opens palette", async () => { await page.click('.rail [aria-label^="Search or jump"]'); ok(await page.locator(".pal").count()); await page.keyboard.press("Escape"); ok(!(await page.locator(".pal").count())); });
await t.step("rail trash", async () => { await page.click('.rail [aria-label="Trash"]'); await page.waitForTimeout(300); ok(/Trash/.test(await body())); });
await t.step("rail settings", async () => { await page.click('.rail [aria-label="Settings"]'); ok(await page.locator(".set-page").count()); await page.keyboard.press("Escape"); await page.waitForTimeout(200); ok(!(await page.locator(".set-page").count())); });
await t.step("rail appearance cycles", async () => { const a = await page.evaluate(() => document.documentElement.dataset.theme); await page.click('.rail [aria-label^="Appearance"]'); const b = await page.evaluate(() => document.documentElement.dataset.theme); console.log("  theme", a, "->", b); });
await t.step("rail inbox toggle", async () => { await page.click('.rail [aria-label$="the inbox"]'); });
await t.step("rail persists across reload", async () => { await page.reload(); await page.waitForSelector(".shell"); await page.waitForTimeout(400); ok(await page.locator(".rail").count()); });
await t.step("show sidebar again", async () => { await page.click('.rail [aria-label="Show sidebar"]'); ok(await page.locator(".sb").count()); });
await t.finish();
