import { launch2, URL, txt } from "./util.mjs";
const { browser, ctx, page, errors } = await launch2({ viewport: { width: 380, height: 560 } });
await page.goto(URL + "/panel.html", { waitUntil: "domcontentloaded" }); await page.waitForTimeout(2500);
console.log("before:", (await txt(page, ".pn-list")).slice(0, 150));
await page.locator(".pn-check").first().click();
for (const ms of [500, 1500, 3500]) { await page.waitForTimeout(ms); console.log(ms, (await txt(page, ".pn-list")).slice(0, 150)); }
const ws = await page.evaluate(() => JSON.parse(localStorage.getItem("plume.workspace")).tasks.map(t => [t.title, t.status]));
console.log(ws);
// main window sees it?
const p2 = await ctx.newPage(); await p2.goto(URL, { waitUntil: "domcontentloaded" }); await p2.waitForTimeout(2000);
console.log("main today:", await p2.locator("text=Today · ").first().innerText());
console.log("errors", errors);
await browser.close();
