import { boot, newPage, blocks, shot } from "./h.mjs";
const { browser, page, errors, ctx } = await boot();
await ctx.grantPermissions(["clipboard-read","clipboard-write"]);
await newPage(page);
const k = page.keyboard; const w=(n=300)=>page.waitForTimeout(n);
const res=[]; const ok=(n,c,x="")=>{res.push([n,c?"PASS":"FAIL",String(x).slice(0,110)]);};
await k.type("Menu page"); await k.press("Enter"); await k.type("body text"); await w(500);
const pop = ()=>page.evaluate(()=>document.querySelector(".popover")?.innerText.replace(/\n+/g," | "));
const open = async()=>{ await page.locator('[aria-label="Page actions"]').click(); await w(250); };
const act = async(t)=>{ await page.locator(".popover .ap-row", {hasText:t}).first().click(); await w(350); };
const cls = ()=>page.evaluate(()=>document.querySelector(".ne").className);
// fonts
await open(); await act("Appearance & layout"); await act("Serif"); ok("Serif font", /font-serif/.test(await cls()), await cls());
await page.keyboard.press("Escape"); await w();
await open(); await act("Appearance & layout"); await act("Mono"); ok("Mono font", /font-mono/.test(await cls()), await cls());
await open(); await act("Appearance & layout"); await act("Small text"); ok("small text", /small/.test(await cls()), await cls());
await open(); await act("Appearance & layout"); await act("Full width"); ok("full width", /wide/.test(await cls()), await cls());
await shot(page,"j3-appearance");
await page.keyboard.press("Escape"); await w(200);
// lock
await open(); await act("Lock page"); await w(300);
ok("locked: title not editable", await page.evaluate(()=>document.querySelector(".ne-title").contentEditable==="false"), "");
ok("locked: Unlock button", await page.locator(".ne-tool", {hasText:"Locked"}).count()>0 || await page.locator("[title^='This page is locked']").count()>0);
await shot(page,"j3-locked");
await page.locator("[title^='This page is locked']").click().catch(()=>{}); await w(300);
ok("unlocked", await page.evaluate(()=>document.querySelector(".ne-title").contentEditable==="true"));
// favorite
await page.locator('[aria-label="Add to Favorites"]').click(); await w(300);
ok("favorite shows in sidebar/list star", await page.locator('[aria-label="Remove from Favorites"]').count()===1);
console.log("sidebar:", await page.evaluate(()=>document.querySelector(".sb")?.innerText.replace(/\n+/g," | ").slice(0,400)));
// copy link / copy contents
await open(); await act("Copy page contents"); await w(300);
const clip = await page.evaluate(()=>navigator.clipboard.readText()); ok("copy page contents", /body text/.test(clip), JSON.stringify(clip));
await open(); await act("Copy link"); await w(300);
ok("copy link", /^plume:\/\/note\//i.test(await page.evaluate(()=>navigator.clipboard.readText())), await page.evaluate(()=>navigator.clipboard.readText()));
// More submenu
await open(); await act("More"); console.log("MORE:", await pop()); await shot(page,"j3-more"); await page.keyboard.press("Escape"); await w(200);
// Version history
await open(); await act("Version history"); await w(500); await shot(page,"j3-history"); console.log("HISTORY:", await page.evaluate(()=>document.querySelector(".sheet, .scrim")?.innerText.replace(/\n+/g," | ").slice(0,300)));
await page.keyboard.press("Escape"); await w(200);
// duplicate
await open(); await act("Duplicate"); await w(500);
console.log("list:", await page.evaluate(()=>[...document.querySelectorAll(".sb [class*=item], .sb a, .sb button")].map(e=>e.innerText.trim()).filter(t=>/Menu page/.test(t))));
ok("duplicate creates page", (await page.evaluate(()=>document.querySelector(".ne-title").textContent)).startsWith("Menu page"), await page.evaluate(()=>document.querySelector(".ne-title").textContent));
// trash
await open(); await act("Move to Trash"); await w(500);
await shot(page,"j3-trash");
console.log("after trash url/body:", await page.evaluate(()=>document.body.innerText.slice(0,500).replace(/\n+/g," | ")));
console.table(res); console.log(errors);
await browser.close();
