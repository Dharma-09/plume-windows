import { boot, newPage, blocks, shot } from "./h.mjs";
const { browser, page, errors } = await boot();
await newPage(page);
const kb = page.keyboard;
await kb.type("T"); await kb.press("Enter");
await kb.type("- bullet a"); await kb.press("Enter"); await kb.type("bullet b");
await page.waitForTimeout(300);
console.log(await page.evaluate(()=>{const r=document.querySelector(".br-bullet"); const q=r.querySelector(".br-line"); const bt=r.querySelector(".bt"); const cs=getComputedStyle(bt); return {html:r.outerHTML.slice(0,900), bt:bt.getBoundingClientRect().x, line:q.getBoundingClientRect().x, ta:cs.textAlign, disp:getComputedStyle(q).display, w: bt.getBoundingClientRect().width}}));
await browser.close();
