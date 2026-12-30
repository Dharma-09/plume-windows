import { start, ok } from "./lib.mjs";
const t = await start(); const { page } = t;
await page.click('.sb-head [aria-label="New page"]'); await page.waitForTimeout(400);
await page.click('.sb-head [aria-label="New page"]'); await page.waitForTimeout(400);
console.log(await page.locator(".sb-list > .sb-row").allInnerTexts());
const src = page.locator(".sb-list > .sb-row", { hasText: "Untitled" }).first(); const tgt = page.locator(".sb-list > .sb-row", { hasText: "Welcome to Plume" }).first();
await src.dragTo(tgt); await page.waitForTimeout(400);
console.log("nest rows", await page.locator(".sb-nest .sb-row").allInnerTexts());
console.log(await page.locator(".sb-list > .sb-row").allInnerTexts());
await t.shot("03b");
// manual drag with mouse
const s2 = page.locator(".sb-list > .sb-row", { hasText: "Untitled" }).first();
const a = await s2.boundingBox(), b = await tgt.boundingBox();
await page.mouse.move(a.x + 40, a.y + a.height/2); await page.mouse.down(); await page.mouse.move(a.x + 40, a.y + 30, {steps: 5}); await page.mouse.move(b.x + 40, b.y + b.height/2, {steps: 10}); await page.mouse.up(); await page.waitForTimeout(400);
console.log("nest rows after mouse", await page.locator(".sb-nest .sb-row").allInnerTexts());
await t.finish();
