import { boot, newPage, blocks, shot } from "./h.mjs";
const { browser, page, errors, ctx } = await boot();
await ctx.grantPermissions(["clipboard-read","clipboard-write"]);
const k = page.keyboard; const w=(n=300)=>page.waitForTimeout(n);
const res=[]; const ok=(n,c,x="")=>{res.push([n,c?"PASS":"FAIL",String(x).slice(0,140)]);};
const open = async()=>{ await page.locator('[aria-label="Page actions"]').click(); await w(250); };
const act = async(t)=>{ await page.locator(".popover .ap-row", {hasText:t}).first().click(); await w(350); };
const title = ()=>page.evaluate(()=>document.querySelector(".ne-title")?.textContent);
await newPage(page); await k.type("Features"); await k.press("Enter"); await k.type("first line"); await k.press("Enter"); await k.type("second line"); await w(500);
// Typewriter
await page.locator(".ne-tool",{hasText:"Typewriter"}).click(); await w(600); await shot(page,"t1-typewriter");
console.log("typewriter:", await page.evaluate(()=>document.body.innerText.slice(0,200).replace(/\n+/g," | ")), await page.evaluate(()=>[...document.querySelectorAll("[class*=tw], [class*=typewriter]")].map(e=>e.className).slice(0,4)));
await k.press("Escape"); await w(400);
// Write (AI)
await page.locator(".ne-tool",{hasText:/^\s*Write\s*$/}).click(); await w(500); await shot(page,"t1-write");
console.log("write panel: see shot");
await k.press("Escape"); await w(300);
// dictate
await page.locator(".ne-tool",{hasText:"Dictate"}).click(); await w(700); await shot(page,"t1-dictate");
console.log("dictate:", await page.evaluate(()=>document.querySelector(".ne-error")?.innerText||"(no error shown)"), await page.evaluate(()=>document.querySelector(".ne-tool.rec")?!0:!1));
// More > Select all blocks, Add page inside, Save as template, Paste image
await open(); await act("More"); await act("Select all blocks"); await w(300);
ok("select all blocks", await page.locator(".br.picked").count()===2, await page.locator(".br.picked").count()); await k.press("Escape"); await w(200);
await open(); await act("More"); await act("Save as template"); await w(500); await shot(page,"t1-savetpl"); console.log("save as template ->", await page.evaluate(()=>document.querySelector(".trash-toast, .ne-toast, .toast, .notice, .sheet")?.innerText));
await open(); await act("More"); await act("Paste image"); await w(500); console.log("paste image w/o image ->", await page.evaluate(()=>document.querySelector(".scrim")?.innerText)); await shot(page,"t1-pasteimg"); await k.press("Escape"); await w(300); if (await page.locator(".scrim").count()) await page.locator(".scrim .btn").first().click();
await open(); await act("More"); await act("Add page inside"); await w(600); ok("Add page inside opens child", /Features/.test(await page.evaluate(()=>document.querySelector(".ne-crumbs")?.innerText||"")), await page.evaluate(()=>document.querySelector(".ne-crumbs")?.innerText.replace(/\n/g," > ")));
await page.locator(".ne-crumb",{hasText:"Features"}).first().click(); await w(500);
// Move to
await open(); await act("Move to"); console.log("move to:", await page.evaluate(()=>document.querySelector(".popover")?.innerText.replace(/\n+/g," | ").slice(0,300))); await shot(page,"t1-moveto"); await k.press("Escape");
// Template shows after Save as template
await newPage(page); await w(400); console.log("templates grid:", await page.evaluate(()=>[...document.querySelectorAll(".ne-template")].map(e=>e.innerText.trim())));
// history: type, wait, edit — can't wait 5 minutes: check opening again after edits
await page.getByText("Features",{exact:true}).first().click(); await w(400);
await open(); await act("Version history"); await shot(page,"t1-history");
console.log(errors);
await browser.close();
