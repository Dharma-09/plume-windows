import { boot, newPage, blocks, shot } from "./h.mjs";
import fs from "node:fs";
const { browser, page, errors, ctx } = await boot();
await ctx.grantPermissions(["clipboard-read","clipboard-write"]);
const k = page.keyboard; const w=(n=300)=>page.waitForTimeout(n);
const res=[]; const ok=(n,c,x="")=>{res.push([n,c?"PASS":"FAIL",String(x).slice(0,120)]);};
const title = ()=>page.evaluate(()=>document.querySelector(".ne-title")?.textContent);
const vis = ()=>page.evaluate(()=>[...document.querySelectorAll("[data-block]")].map(r=>(r.className.match(/br-(\w+)/)[1])+":"+(r.querySelector("[data-bt]")?.textContent??"")));
// templates
for (const t of ["Meeting notes","Daily journal","Project brief","Weekly review","Reading notes","To-do list"]) {
  await newPage(page);
  await page.locator(".ne-template", {hasText:t}).click(); await w(500);
  const v = await vis(); ok("template "+t, v.length>=2, await title()+" :: "+v.slice(0,4).join(" / "));
  if (t==="Meeting notes") await shot(page,"n1-tpl-meeting");
}
// Back/forward
await newPage(page); await k.type("Page X"); await w(400);
await newPage(page); await k.type("Page Y"); await w(600);
await page.locator(".np-list, body").first();
await page.getByText("Page X",{exact:true}).first().click(); await w(500);
ok("open X", await title()==="Page X", await title());
await page.mouse.click(518,20); await w(400); ok("back goes to prev", await title()!=="Page X", await title());
await page.mouse.click(547,20); await w(400); ok("forward returns", await title()==="Page X", await title());
// links: [[ and @
await k.press("Enter"); await w(200).catch(()=>{});
await page.locator(".ne-title").click(); await k.press("ArrowDown"); await w(200);
await k.type("see [["); await w(400); await shot(page,"n1-mention");
console.log("mention:", await page.evaluate(()=>document.querySelector(".mention-row")?.parentElement?.innerText.replace(/\n+/g," | ").slice(0,200)));
await k.type("Page Y"); await w(200); await k.press("Enter"); await w(400);
console.log("after link:", (await blocks(page)).map(b=>b.text));
await k.type(" and @"); await w(300); console.log("@ menu:", await page.evaluate(()=>document.querySelector(".mention-row")?.parentElement?.innerText.replace(/\n+/g," | ").slice(0,300)));
await shot(page,"n1-at");
await k.press("Escape"); await w(200);
// click link
await page.locator("[data-href]").first().click(); await w(500);
ok("click page link opens it", await title()==="Page Y", await title());
console.log("backlinks:", await page.evaluate(()=>document.querySelector(".ne-section")?.innerText.replace(/\n+/g," | ")));
console.table(res); console.log(errors);
await browser.close();
