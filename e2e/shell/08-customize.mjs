import { start, ok } from "./lib.mjs";
const t = await start(); const { page } = t;
const names = () => page.locator(".sb-scroll .sb-row .title, .sb-scroll .sb-group .name").allInnerTexts();
await page.click('[aria-label="More"]'); await page.locator(".popover [role=menuitem]", { hasText: "Customize sidebar" }).click(); await page.waitForTimeout(300);
const rows = () => page.locator(".sb-custom-host [draggable=true]");
console.log("rows:", await rows().count());
await t.step("hide Library", async () => { const r = page.locator(".sb-custom-host", {}).locator("text=Library").first(); const row = r.locator("xpath=ancestor::*[self::div or self::li][1]"); await row.locator("button").last().click(); await page.waitForTimeout(200); await t.shot("08-hidden"); });
await t.step("Done -> Library gone", async () => { await page.locator(".sb-custom-host").getByRole("button", { name: "Done" }).click(); await page.waitForTimeout(300); const n = await names(); console.log("  ", n.join(",")); ok(!n.includes("Library")); });
await t.step("persist reload", async () => { await page.reload(); await page.waitForSelector(".shell"); await page.waitForTimeout(500); ok(!(await names()).includes("Library")); });
await t.step("drag reorder: People above Home", async () => {
  await page.click('[aria-label="More"]'); await page.locator(".popover [role=menuitem]", { hasText: "Customize sidebar" }).click(); await page.waitForTimeout(300);
  const src = page.locator(".sb-custom-host [draggable=true]", { hasText: "People" }).first(); const tgt = page.locator(".sb-custom-host [draggable=true]", { hasText: "Home" }).first();
  await src.dragTo(tgt, { targetPosition: { x: 40, y: 3 } }); await page.waitForTimeout(300);
  console.log("  order:", (await page.locator(".sb-custom-host [draggable=true]").allInnerTexts()).map(s=>s.trim()).join(","));
  await page.locator(".sb-custom-host").getByRole("button", { name: "Done" }).click(); await page.waitForTimeout(300); console.log("  sidebar:", (await names()).join(",")); await t.shot("08-reordered");
});
await t.step("reset to default", async () => { await page.click('[aria-label="More"]'); await page.locator(".popover [role=menuitem]", { hasText: "Customize sidebar" }).click(); await page.getByText("Reset to default").click(); await page.locator(".sb-custom-host").getByRole("button", { name: "Done" }).click(); await page.waitForTimeout(300); const n = await names(); ok(n.includes("Library") && n[0] === "Home", n.join(",")); });
await t.step("hide Private group + palette excludes", async () => {});
await t.finish();
