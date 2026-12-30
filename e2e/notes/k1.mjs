import { boot, newPage, blocks, shot } from "./h.mjs";
const { browser, page, errors, ctx } = await boot();
await ctx.grantPermissions(["clipboard-read","clipboard-write"]);
await newPage(page);
const k = page.keyboard; const w=(n=300)=>page.waitForTimeout(n);
const res=[]; const ok=(n,c,x="")=>{res.push([n,c?"PASS":"FAIL",String(x).slice(0,110)]);};
await k.type("Cover page"); await w(400);
// icon
await page.locator('[aria-label="Change note icon"]').click(); await w(300);
await shot(page,"k1-icons");
await page.locator(".emoji-btn").nth(5).click(); await w(300);
const icon = await page.evaluate(()=>document.querySelector(".ne-icon").innerText); ok("icon change", icon.trim()==="✅", icon);
console.log("tab/sidebar icon:", await page.evaluate(()=>document.querySelector(".ne-crumb.current")?.innerText));
// remove icon
await page.locator('[aria-label="Change note icon"]').click(); await w(300);
await page.locator(".emoji-foot .btn", {hasText:"Remove"}).click().catch(e=>console.log("no remove", String(e).slice(0,60))); await w(300);
console.log("icon after remove:", JSON.stringify(await page.evaluate(()=>document.querySelector(".ne-icon").innerText)));
// cover
await page.locator(".ne-addcover").click(); await w(400);

await page.locator(".popover .menu-item, .popover [role=menuitem]", {hasText:"Ocean"}).first().click(); await w(500);
ok("cover set", await page.locator(".ne-cover").count()===1);
await shot(page,"k1-cover");
await page.locator(".ne-cover-btn").click(); await w(300); console.log("change cover menu:", await page.evaluate(()=>document.querySelector(".popover")?.innerText.replace(/\n+/g," | ")));
await shot(page,"k1-covermenu2");
await page.locator(".popover [role=menuitem]", {hasText:"Remove"}).click().catch(e=>console.log("no remove item")); await w(400);
ok("cover removed", await page.locator(".ne-cover").count()===0);
console.table(res); console.log(errors);
await browser.close();
