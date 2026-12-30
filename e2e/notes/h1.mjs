import { boot, newPage, blocks, shot } from "./h.mjs";
const { browser, page, errors, ctx } = await boot();
await ctx.grantPermissions(["clipboard-read","clipboard-write"]);
await newPage(page);
const k = page.keyboard; const w=(n=250)=>page.waitForTimeout(n);
const vis = ()=>page.evaluate(()=>[...document.querySelectorAll("[data-block]")].map(r=>r.querySelector("[data-bt]")?.textContent ?? r.className));
const res=[]; const ok=(n,c,x="")=>{res.push([n,c?"PASS":"FAIL",String(x).slice(0,100)]);};
await k.type("Sel"); await k.press("Enter"); await w(300);
for (const t of ["one","two","three","four","five"]) { await k.type(t); if (t!=="five") await k.press("Enter"); await w(80); }
await w(300);
await k.press("Escape"); await w(200);
console.log("picked:", await page.evaluate(()=>document.querySelectorAll(".br.picked").length), await page.evaluate(()=>document.querySelector(".selbar")?.innerText));
await k.press("Shift+ArrowUp"); await k.press("Shift+ArrowUp"); await w(200);
let picked = await page.evaluate(()=>[...document.querySelectorAll(".br.picked")].map(r=>r.innerText.trim()));
ok("Esc + Shift+Up picks 3", picked.length===3, picked);
await shot(page,"h1-picked");
await k.press("Backspace"); await w(300);
let v = await vis(); ok("Backspace deletes picked", JSON.stringify(v)==='["one","two"]', v);
await shot(page,"h1-deleted");
console.log("toast:", await page.evaluate(()=>document.querySelector(".ne-toast")?.innerText));
await page.locator(".ne-toast-undo").click().catch(async()=>{ await k.press("Control+z"); }); await w(400);
v = await vis(); ok("Undo after delete restores", v.length===5, v);
// ctrl+A twice
await page.locator(".ne-blocks .bt").nth(1).click(); await k.press("Control+a"); await k.press("Control+a"); await w(200);
picked = await page.evaluate(()=>document.querySelectorAll(".br.picked").length); ok("Ctrl+A twice picks all", picked===5, picked);
await k.press("Control+d"); await w(300); v = await vis(); ok("Ctrl+D duplicates picked", v.length===10, v.length);
await k.press("Control+z"); await w(300); v = await vis(); ok("undo duplicate", v.length===5, v.length);
// click on a block, Esc, Ctrl+Shift+Down moves
await page.locator(".ne-blocks .bt").nth(0).click(); await k.press("Control+Shift+ArrowDown"); await w(300);
v = await vis(); ok("Ctrl+Shift+Down moves block", v[0]==="two" && v[1]==="one", v);
await k.press("Control+Shift+ArrowUp"); await w(300);
// copy/paste picked blocks
await k.press("Escape"); await k.press("Shift+ArrowDown"); await w(100); await k.press("Control+c"); await w(300);
const clip = await page.evaluate(()=>navigator.clipboard.readText()); ok("copy picked -> markdown", /one/.test(clip)&&/two/.test(clip), JSON.stringify(clip));
await k.press("Control+x"); await w(300); v = await vis(); ok("cut removes", v.length===3, v);
await page.locator(".ne-blocks .bt").nth(2).click(); await k.press("End"); await k.press("Control+v"); await w(400);
v = await vis(); ok("paste multi-line creates blocks", v.length>=5, v);
// grip click menu
await page.locator(".ne-blocks .br").nth(1).hover(); await page.locator(".ne-blocks .br").nth(1).locator(".br-grip").click(); await w(300);
await shot(page,"h1-gripmenu");
console.log("grip menu:", await page.evaluate(()=>document.querySelector(".popover")?.innerText.replace(/\n+/g," | ")));
await k.press("Escape"); await w(200);
// drag block 
const before = await vis();
const src = page.locator(".ne-blocks .br").nth(0).locator(".br-grip"); 
await page.locator(".ne-blocks .br").nth(0).hover();
const sb = await src.boundingBox(); const tb = await page.locator(".ne-blocks .br").nth(3).boundingBox();
await page.mouse.move(sb.x+sb.width/2, sb.y+sb.height/2); await page.mouse.down(); await page.mouse.move(sb.x+5, sb.y+40, {steps:5}); await page.mouse.move(tb.x+100, tb.y+tb.height-3, {steps:10}); await page.mouse.up(); await w(400);
const after = await vis(); ok("drag block reorders", JSON.stringify(before)!==JSON.stringify(after), JSON.stringify(before)+" -> "+JSON.stringify(after));
console.table(res); console.log(errors);
await browser.close();
