import { boot, newPage, blocks, shot } from "./h.mjs";
const { browser, page, errors, ctx } = await boot();
await newPage(page);
const k = page.keyboard; const w=(n=250)=>page.waitForTimeout(n);
await k.type("Find me"); await k.press("Enter"); await w(300);
await k.type("apple banana apple cherry"); await k.press("Enter"); await k.type("Apple pie and apple tart"); await w(400);
// find
await k.press("Control+f"); await w(300);
await k.type("apple"); await w(400);
await page.locator(".findbar .iconbtn").first().click(); await w(200); await shot(page,"i1-find"); await page.locator(".findbar .iconbtn").first().click();
console.log("count:", await page.evaluate(()=>document.querySelector(".findbar-count")?.innerText));
await k.press("Enter"); await w(200); await k.press("Enter"); await w(200);
console.log("marks:", await page.evaluate(()=>document.querySelectorAll(".bt mark, .bt .find, .bt [class*=find]").length));
// replace
await page.locator(".findbar .iconbtn").first().click(); await w(200);
await page.locator('input[placeholder="Replace with"]').fill("PEAR"); 
await page.locator(".findbar .btn", {hasText:"Replace"}).first().click(); await w(300);
console.log("after replace one:", (await blocks(page)).map(b=>b.text));
await page.locator(".findbar .btn", {hasText:"All"}).click(); await w(300);
console.log("after replace all:", (await blocks(page)).map(b=>b.text));
console.log("count:", await page.evaluate(()=>document.querySelector(".findbar-count")?.innerText));
await k.press("Escape"); await w(200);
console.log("findbar closed:", await page.evaluate(()=>!document.querySelector(".findbar")));
await k.press("Control+z"); await w(300);
console.log("undo replace all:", (await blocks(page)).map(b=>b.text));
console.log(errors);
await browser.close();
