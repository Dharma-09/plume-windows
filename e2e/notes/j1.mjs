import { boot, newPage, blocks, shot } from "./h.mjs";
const { browser, page, errors, ctx } = await boot();
await newPage(page);
const k = page.keyboard; const w=(n=250)=>page.waitForTimeout(n);
await k.type("Menu page"); await k.press("Enter"); await k.type("body text"); await w(400);
await page.locator('[aria-label="Page actions"]').click(); await w(300);
await shot(page,"j1-menu");
console.log(await page.evaluate(()=>document.querySelector(".popover")?.innerText.replace(/\n+/g," | ")));
await browser.close();
