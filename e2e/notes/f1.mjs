import { boot, newPage, blocks, shot } from "./h.mjs";
const { browser, page, errors } = await boot();
await newPage(page);
const k = page.keyboard; const w=(n=250)=>page.waitForTimeout(n);
const vis = ()=>page.evaluate(()=>[...document.querySelectorAll("[data-block]")].map(r=>(r.className.match(/br-(\w+)/)[1])+":"+r.querySelector("[data-bt]")?.textContent));
await k.type("Todos"); await k.press("Enter"); await w(300);
await k.type("[] buy milk"); await k.press("Enter"); await w(150); await k.type("call mom"); await w(100);
await page.locator(".br-check").first().click(); await w(300);
console.log("checked:", await page.evaluate(()=>[...document.querySelectorAll(".br-check")].map(c=>c.classList.contains("on"))));
await k.press("Control+Enter"); await w(300);
console.log("ctrl+enter toggles todo:", await page.evaluate(()=>[...document.querySelectorAll(".br-check")].map(c=>c.classList.contains("on"))));
await shot(page,"f1-todo");
// empty todo + Enter -> exits to text
await k.press("Control+End"); await k.press("Enter"); await w(150); await k.press("Enter"); await w(200);
console.log("enter on empty todo:", await vis());
// toggle with children
await k.type("/Toggle"); await k.press("Enter"); await w(300); await k.type("Parent toggle"); await k.press("Enter"); await w(200);
console.log("after Enter in toggle:", await vis());
await k.press("Tab"); await w(200); await k.type("child 1"); await k.press("Enter"); await k.type("child 2"); await w(200);
console.log(await vis());
await k.press("Shift+Tab"); await w(100); await k.press("Shift+Tab"); await w(100);
await k.type("after");
// fold toggle
await page.locator("button.br-toggle").first().click(); await w(300);
console.log("folded toggle:", await vis());
await shot(page,"f1-folded");
await page.locator("button.br-toggle").first().click(); await w(300);
console.log("unfolded toggle:", await vis());
// heading fold
await k.press("Control+End"); await k.press("Enter"); await k.type("# Head"); await k.press("Enter"); await k.type("under head"); await k.press("Enter"); await w(200);
await k.type("## Sub"); await k.press("Enter"); await k.type("under sub"); await w(200);
await k.press("Enter"); await k.type("# Next head"); await w(200);
console.log(await vis());
const fold = page.locator('[aria-label="Fold section"]').first();
await page.locator(".br-heading1").filter({hasText:"Head"}).first().hover();
await fold.click(); await w(300);
console.log("heading folded:", await vis());
await shot(page,"f1-headfold");
await page.locator('[aria-label="Show section"]').first().click(); await w(300);
console.log("heading unfolded:", await vis());
await page.reload({waitUntil:"domcontentloaded"}); await w(2000);
console.log("after reload", await vis());
console.log(errors);
await browser.close();
