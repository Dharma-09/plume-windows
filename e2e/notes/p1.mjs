import { boot, newPage, blocks, shot } from "./h.mjs";
const { browser, page, errors, ctx } = await boot();
await ctx.grantPermissions(["clipboard-read","clipboard-write"]);
const k = page.keyboard; const w=(n=300)=>page.waitForTimeout(n);
const res=[]; const ok=(n,c,x="")=>{res.push([n,c?"PASS":"FAIL",String(x).slice(0,120)]);};
const kinds = ()=>page.evaluate(()=>[...document.querySelectorAll("[data-block]")].map(r=>(r.className.match(/br-(\w+)/)[1])));
await newPage(page); await k.type("Blocks"); await k.press("Enter"); await w(300);
await k.type("hello");
const map = {1:"heading1",2:"heading2",3:"heading3",4:"todo",5:"bullet",6:"numbered",7:"toggle",8:"code",0:"text"};
for (const d of [1,2,3,4,5,6,7,8,0]) { await k.press("Control+Alt+"+d); await w(200); const kd=(await kinds())[0]; ok("Ctrl+Alt+"+d, kd===map[d], kd); }
// grip menu: turn into, color, delete
await page.locator(".ne-blocks .br").first().hover();
await page.locator(".ne-blocks .br").first().locator(".br-grip").click(); await w(300);
await page.locator(".popover .ap-row",{hasText:"Turn into"}).click(); await w(300);
console.log("turn into:", await page.evaluate(()=>document.querySelector(".popover")?.innerText.replace(/\n+/g," | ")));
await page.locator(".popover .ap-row",{hasText:"Quote"}).first().click(); await w(300);
ok("turn into Quote", (await kinds())[0]==="quote", (await kinds())[0]);
await page.locator(".ne-blocks .br").first().hover();
await page.locator(".ne-blocks .br").first().locator(".br-grip").click(); await w(300);
await page.locator(".popover .ap-row",{hasText:"Color"}).first().click(); await w(300);
await page.locator(".popover .ap-row",{hasText:"Blue background"}).first().click(); await w(300);
await shot(page,"p1-color");
ok("block bg colour applied", await page.evaluate(()=>!!document.querySelector(".ne-blocks .br-body").style.background), await page.evaluate(()=>document.querySelector(".ne-blocks .br-body").style.background));
// Alt-click add above, click add below
await page.locator(".ne-blocks .br").first().hover();
await page.locator(".ne-blocks .br").first().locator(".br-add").click({modifiers:["Alt"]}); await w(300);
ok("Alt+click + adds above", (await kinds()).length===2 && (await kinds())[1]==="quote", await kinds());
await k.type("above");
await page.locator(".ne-blocks .br").first().hover();
await page.locator(".ne-blocks .br").first().locator(".br-add").click(); await w(300);
ok("+ adds below with slash open", await page.locator(".slash").count()===1, (await kinds()).join(","));
await k.press("Escape");
// callout icon + code language
await page.locator(".ne-tail").click(); await w(300); await k.type("/Callout"); await k.press("Enter"); await w(300); await k.type("note this"); await w(200);
await page.locator(".br-callout-icon").click(); await w(300); await page.locator(".emoji-btn").nth(2).click(); await w(300);
console.log("callout icon:", await page.evaluate(()=>document.querySelector(".br-callout-icon").innerText));
await page.locator(".ne-tail").click(); await w(300);
await k.type("/Code"); await k.press("Enter"); await w(300); await k.type("const a = 1;"); await k.press("Enter"); await k.type("function f(){}"); await w(300);
await shot(page,"p1-code");
console.log("code chrome:", await page.evaluate(()=>document.querySelector(".br-code-chrome")?.innerText));
await page.locator(".br-code-chrome button").first().click(); await w(300); console.log("lang menu:", await page.evaluate(()=>document.querySelector(".popover")?.innerText.replace(/\n+/g," | ").slice(0,150)));
await shot(page,"p1-lang");
await k.press("Escape");
console.log("kinds:", await kinds());
console.table(res); console.log(errors);
await browser.close();
