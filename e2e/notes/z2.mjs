import { boot, newPage, blocks, shot } from "./h.mjs";
import path from "node:path";
const { browser, page, errors, ctx } = await boot();
const k0 = page.keyboard; const w=(n=300)=>page.waitForTimeout(n);
const k = { type:(s,o)=>k0.type(s,o), press: async(x)=>{ await k0.press(x); await w(130);} };
const res=[]; const ok=(n,c,x="")=>{res.push([n,c?"PASS":"FAIL",String(x).slice(0,160)]);};
const kinds = ()=>page.evaluate(()=>[...document.querySelectorAll("[data-block]")].map(r=>(r.querySelector("[data-bt]")?.textContent??"")));
await newPage(page); await k.type("Hello World"); 
// title split with Enter in the middle
for (let i=0;i<5;i++) await k.press("ArrowLeft"); await k.press("Enter"); await w(300);
ok("Enter mid-title splits to first block", (await page.evaluate(()=>document.querySelector(".ne-title").textContent))==="Hello " && (await kinds())[0]==="World", await kinds());
// TOC
await k.press("End"); await k.press("Enter"); await k.type("# First H"); await k.press("Enter"); await k.type("## Second H"); await k.press("Enter"); await k.type("/Table of contents"); await k.press("Enter"); await w(400);
console.log("toc:", await page.evaluate(()=>document.querySelector(".br-toc")?.innerText.replace(/\n+/g," | ")), await page.evaluate(()=>[...document.querySelectorAll("[data-block]")].map(r=>r.className.match(/br-(\w+)/)[1])));
// @ date
await page.locator(".ne-tail").click(); await w(250); await k.type("due @"); await w(300); await k.type("Tomorrow"); await w(300); await k.press("Enter"); await w(400);
console.log("date mention:", (await kinds()).slice(-1));
// image ctx menu
const png = path.resolve("e2e/notes/test.png");
await page.locator(".ne-tail").click(); await w(250);
const [fc] = await Promise.all([page.waitForEvent("filechooser"), (async()=>{ await k.type("/Image"); await k.press("Enter"); })()]); await fc.setFiles(png); await w(700);
await page.locator(".img img").first().click({button:"right"}); await w(300);
console.log("img menu:", await page.evaluate(()=>document.querySelector(".popover")?.innerText.replace(/\n+/g," | ")));
await k.press("Escape");
await page.locator(".img img").first().click(); await w(300);
console.log("img click:", await page.evaluate(()=>document.querySelector(".scrim, .lightbox, .popover")?.className));
await shot(page,"z2");
console.table(res); console.log(errors);
await browser.close();
