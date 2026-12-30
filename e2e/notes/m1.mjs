import { boot, newPage, blocks, shot } from "./h.mjs";
const { browser, page, errors, ctx } = await boot();
await ctx.grantPermissions(["clipboard-read","clipboard-write"]);
await newPage(page);
const k = page.keyboard; const w=(n=300)=>page.waitForTimeout(n);
const res=[]; const ok=(n,c,x="")=>{res.push([n,c?"PASS":"FAIL",String(x).slice(0,120)]);};
const title = ()=>page.evaluate(()=>document.querySelector(".ne-title")?.textContent);
await k.type("Parent"); await k.press("Enter"); await k.type("intro"); await k.press("Enter"); await w();
// child page via slash
await k.type("/Page"); await w(200); const rows = await page.evaluate(()=>[...document.querySelectorAll(".slash-row")].map(r=>r.innerText.replace(/\n.*/,""))); console.log("rows for /Page:", rows);
await k.press("Enter"); await w(600);
console.log("after /Page: title=", await title(), "crumbs:", await page.evaluate(()=>document.querySelector(".ne-crumbs")?.innerText.replace(/\n+/g," > ")));
await shot(page,"m1-child");
ok("child page opened (breadcrumb Parent)", /Parent/.test(await page.evaluate(()=>document.querySelector(".ne-crumbs")?.innerText||"")));
await page.locator(".ne-title").click(); await k.type("Child one"); await k.press("Enter"); await k.type("child body"); await w(500);
// go back to parent via breadcrumb
await page.locator(".ne-crumb", {hasText:"Parent"}).first().click(); await w(500);
console.log("parent blocks:", (await blocks(page)).map(b=>b.cls.replace("br br-","")+":"+b.text));
console.log("Pages inside:", await page.evaluate(()=>document.querySelector(".ne-section")?.innerText.replace(/\n+/g," | ")));
console.log("sidebar:", await page.evaluate(()=>document.querySelector(".sb")?.innerText.replace(/\n+/g," | ").slice(150,420)));
await shot(page,"m1-parent");
// click child page block
await page.locator(".br-page, .pb, [class*=page-block]").first().click().catch(()=>{}); await w(500);
console.log("after click child: ", await title());
// tabs: + button
await page.locator('.tabs [title*="New"], [aria-label="New tab"]').first().click().catch(async()=>{ await page.locator("text=+").first().click().catch(()=>{}); }); await w(500);
console.log("tabs html:", await page.evaluate(()=>document.querySelector("[class*=tab]")?.outerHTML.slice(0,300)));
await shot(page,"m1-tabs");
console.table(res); console.log(errors);
await browser.close();
