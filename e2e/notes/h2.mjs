import { boot, newPage, blocks, shot } from "./h.mjs";
const { browser, page, errors, ctx } = await boot();
await newPage(page);
const k = page.keyboard; const w=(n=250)=>page.waitForTimeout(n);
const vis = ()=>page.evaluate(()=>[...document.querySelectorAll("[data-block]")].map(r=>r.querySelector("[data-bt]")?.textContent ?? r.className));
await k.type("Sel"); await k.press("Enter"); await w(300);
for (const t of ["one","two","three"]) { await k.type(t); if (t!=="three") await k.press("Enter"); await w(80); }
await w(500);
await k.press("Escape"); await k.press("Control+d"); await w(300);
console.log("dup", await vis(), await page.evaluate(()=>document.activeElement?.tagName+"."+document.activeElement?.className));
await page.evaluate(()=>{window.addEventListener("keydown",e=>console.log("KD",e.key,e.ctrlKey,e.defaultPrevented,document.activeElement.tagName),true);window.addEventListener("keydown",e=>console.log("KD-bubble",e.key,e.defaultPrevented));}); page.on("console",m=>{if(/^(KD|UNDO)/.test(m.text()))console.log(m.text())});
await k.press("Control+z"); await w(300);
console.log("undo1", await vis());
await k.press("Control+z"); await w(300);
console.log("undo2", await vis());
await browser.close();
