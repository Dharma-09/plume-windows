import { boot, newPage } from "./h.mjs";
const { browser, page } = await boot();
await newPage(page);
const k = page.keyboard; const w=(n=200)=>page.waitForTimeout(n);
await k.type("S"); await k.press("Enter"); await w();
await k.type("/"); await w(300);
await page.screenshot({path:"e2e/notes/d2.png"});
console.log(await page.evaluate(()=>({pop:document.querySelector(".popover").getBoundingClientRect().toJSON(), cs:document.querySelector(".popover").style.cssText, caret:(()=>{const r=getSelection().getRangeAt(0).getClientRects()[0]; return r?.toJSON()})(), el:document.activeElement.getBoundingClientRect().toJSON(), inner:innerHeight, slash:document.querySelector(".slash").getBoundingClientRect().height })));
await browser.close();
