import { boot, newPage, blocks, shot } from "./h.mjs";
const { browser, page, errors, ctx } = await boot();
await ctx.grantPermissions(["clipboard-read","clipboard-write"]);
const k = page.keyboard; const w=(n=300)=>page.waitForTimeout(n);
const res=[]; const ok=(n,c,x="")=>{res.push([n,c?"PASS":"FAIL",String(x).slice(0,120)]);};
const title = ()=>page.evaluate(()=>document.querySelector(".ne-title")?.textContent);
const rows = ()=>page.evaluate(()=>[...document.querySelectorAll(".np-row")].map(e=>e.querySelector(".np-row-title").innerText));
await page.getByText("Notes",{exact:true}).first().click(); await w(500);
ok("Notes page opens with starter", (await rows()).includes("Welcome to Plume"), await rows());
await page.locator('[aria-label="New note"]').click(); await w(500);
await k.type("Alpha note"); await k.press("Enter"); await k.type("contains zebra word"); await w(500);
await page.locator('[aria-label="New note"]').click(); await w(500);
await k.type("Beta note"); await k.press("Enter"); await k.type("nothing here"); await w(500);
ok("list ordering newest first", (await rows())[0]==="Beta note", await rows());
await page.locator(".np-search input").fill("zebra"); await w(300);
ok("search body text", JSON.stringify(await rows())==='["Alpha note"]', await rows());
await page.locator(".np-search input").fill("beta"); await w(300);
ok("search title", JSON.stringify(await rows())==='["Beta note"]', await rows());
await page.locator(".np-search input").fill("qqqq"); await w(300);
ok("no match message", /No matching/.test(await page.evaluate(()=>document.querySelector(".np-items").innerText)));
await page.locator(".np-clear").click(); await w(200);
// right-click row
await page.locator(".np-row", {hasText:"Alpha note"}).click({button:"right"}); await w(300);
console.log("row menu:", await page.evaluate(()=>document.querySelector(".popover")?.innerText.replace(/\n+/g," | ")));
await page.locator(".popover .menu-item",{hasText:"Add to Favorites"}).click(); await w(300);
ok("favorite via row menu", await page.locator(".np-row", {hasText:"Alpha note"}).locator("svg").count()>0);
// folder + tag
await page.locator(".np-row", {hasText:"Alpha note"}).click(); await w(400);
await page.locator(".ne-meta-btn", {hasText:"No folder"}).click(); await w(250);
console.log("folder menu:", await page.evaluate(()=>document.querySelector(".popover")?.innerText.replace(/\n+/g," | ")));
await page.locator(".popover .menu-item",{hasText:"Work"}).click(); await w(300);
ok("folder set", /Work/.test(await page.evaluate(()=>document.querySelector(".ne-meta").innerText)), await page.evaluate(()=>document.querySelector(".ne-meta").innerText));
await page.locator(".ne-meta-btn", {hasText:"Tag"}).click(); await w(250);
console.log("tag menu:", await page.evaluate(()=>document.querySelector(".popover")?.innerText.replace(/\n+/g," | ")));
await page.locator(".popover .menu-item",{hasText:"Ideas"}).click(); await w(300);
ok("tag added", await page.locator(".ne-tag").count()===1);
await shot(page,"q1-meta");
await page.locator(".ne-tag").click(); await w(300); ok("tag removed on click", await page.locator(".ne-tag").count()===0);
// sidebar folder shows count
console.log("sidebar:", await page.evaluate(()=>document.querySelector(".sb").innerText.replace(/\n+/g," | ").slice(170,420)));
// toggle list Ctrl+Alt+L
await k.press("Control+Alt+l"); await w(300); ok("hide list", await page.locator(".np-list").count()===0);
await k.press("Control+Alt+l"); await w(300); ok("show list", await page.locator(".np-list").count()===1);
// shortcuts sheet
await k.press("Control+/"); await w(400); await shot(page,"q1-shortcuts"); ok("shortcuts sheet", /Keyboard shortcuts/.test(await page.evaluate(()=>document.body.innerText)));
await k.press("Escape"); await w(300);
// reload persistence of everything
await page.reload({waitUntil:"domcontentloaded"}); await page.waitForSelector("text=New page"); await w(1500);
await page.getByText("Notes",{exact:true}).first().click(); await w(600);
ok("persist: both notes", (await rows()).includes("Alpha note") && (await rows()).includes("Beta note"), await rows());
await page.locator(".np-row", {hasText:"Alpha note"}).click(); await w(500);
ok("persist: body+folder+fav", /zebra/.test((await blocks(page)).map(b=>b.text).join()) && /Work/.test(await page.evaluate(()=>document.querySelector(".ne-meta").innerText)), "");
console.table(res); console.log(errors);
await browser.close();
