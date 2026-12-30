import { start, ok } from "./lib.mjs";
const t = await start(); const { page } = t;
const rows = async (q) => { await page.keyboard.press("Control+p"); await page.keyboard.type(q); await page.waitForTimeout(200); const r = await page.locator(".pal-row .t").allInnerTexts(); console.log(q, "=>", r.slice(0,6).join(" | ")); await page.keyboard.press("Escape"); };
await rows("walk for"); await rows("appearance"); await rows("settings"); await rows("hide inbox"); await rows("plan");
await page.keyboard.press("Control+p"); await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowDown"); console.log(await page.locator(".pal-row.on .t").innerText());
await page.keyboard.press("ArrowUp"); console.log(await page.locator(".pal-row.on .t").innerText());
await page.keyboard.press("Escape");
await t.finish();
