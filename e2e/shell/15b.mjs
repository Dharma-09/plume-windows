import { start, ok } from "./lib.mjs";
const t = await start(); const { page } = t;
await page.locator(".sb-list .sb-row", { hasText: "Welcome" }).click(); await page.waitForTimeout(500);
await page.locator("button:has(svg.lucide-ellipsis)").first().click(); await page.waitForTimeout(300);
await page.locator(".ap-row:has(svg.lucide-chevron-right)").first().click(); await page.waitForTimeout(200);
console.log("active", await page.evaluate(() => document.activeElement?.tagName + "." + document.activeElement?.className), "back:", await page.locator(".ap-back").count());
await page.keyboard.press("Escape"); await page.waitForTimeout(300);
console.log("ap:", await page.locator(".ap").count(), "back:", await page.locator(".ap-back").count());
await t.finish();
