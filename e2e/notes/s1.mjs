import { boot, newPage, blocks, shot } from "./h.mjs";
const { browser, page, errors, ctx } = await boot();
const k = page.keyboard; const w=(n=300)=>page.waitForTimeout(n);
const kinds = ()=>page.evaluate(()=>[...document.querySelectorAll("[data-block]")].map(r=>(r.className.match(/br-(\w+)/)[1])));
await newPage(page); await k.type("Objects"); await k.press("Enter"); await w(300);
for (const q of ["Task","Event","Link to note","Linked database"]) {
  await k.type("/"+q); await k.press("Enter"); await w(500);
  await page.locator(".ne-tail").click(); await w(300);
}
await page.setViewportSize({width:1280,height:1100});
console.log(await kinds());
await shot(page,"s1-objects");
console.log(await page.evaluate(()=>document.querySelector(".ne-blocks").innerText.replace(/\n+/g," | ")));
console.log(errors);
await browser.close();
