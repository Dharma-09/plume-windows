import { boot, newPage, blocks, shot } from "./h.mjs";
const { browser, page, errors, ctx } = await boot();
await ctx.grantPermissions(["clipboard-read","clipboard-write"]);
const k0 = page.keyboard; const w=(n=300)=>page.waitForTimeout(n);
const k = { type:(s,o)=>k0.type(s,o), press: async(x)=>{ await k0.press(x); await w(130);} };
const res=[]; const ok=(n,c,x="")=>{res.push([n,c?"PASS":"FAIL",String(x).slice(0,160)]);};
const kinds = ()=>page.evaluate(()=>[...document.querySelectorAll("[data-block]")].map(r=>(r.querySelector("[data-bt]")?.textContent??"")));
await newPage(page); await k.type("Drag"); await k.press("Enter");
for (const t of ["alpha","beta","gamma","delta"]) { await k.type(t); if (t!=="delta") await k.press("Enter"); }
await w(300);
// ArrowLeft at start goes to end of previous
await k.press("Home"); await k.press("ArrowLeft"); await k.type("!"); ok("ArrowLeft at start -> prev end", (await kinds())[2]==="gamma!", await kinds());
await k.press("ArrowRight"); await k.type("?"); ok("ArrowRight at end -> next start", (await kinds())[3]==="?delta", await kinds());
// mouse drag across blocks selects whole blocks
const bts = page.locator(".ne-blocks .bt");
const a = await bts.nth(0).boundingBox(), c = await bts.nth(2).boundingBox();
await page.mouse.move(a.x+5, a.y+8); await page.mouse.down(); await page.mouse.move(a.x+40, a.y+30, {steps:4}); await page.mouse.move(c.x+30, c.y+10, {steps:8}); await page.mouse.up(); await w(300);
ok("mouse drag across blocks picks blocks", await page.locator(".br.picked").count()===3, await page.locator(".br.picked").count());
await shot(page,"w1-dragpick");
await k.press("Escape"); await w(200);
// Enter on picked -> back to typing
await bts.nth(1).click(); await k.press("Escape"); await k.press("Enter"); await w(200);
ok("Enter on picked returns to typing", /bt/.test(await page.evaluate(()=>document.activeElement.className)), await page.evaluate(()=>document.activeElement.className));
// drag block via grip to between
const rows = page.locator(".ne-blocks .br");
await rows.nth(0).hover(); const grip = rows.nth(0).locator(".br-grip"); const gb = await grip.boundingBox();
const tb = await rows.nth(2).boundingBox();
const before = await kinds();
await page.mouse.move(gb.x+8, gb.y+10); 
await page.evaluate(()=>{}); 
// html5 drag via dispatch
const dt = await page.evaluateHandle(()=>new DataTransfer());
await grip.dispatchEvent("dragstart",{dataTransfer:dt});
await rows.nth(2).dispatchEvent("dragover",{dataTransfer:dt, clientX: tb.x+100, clientY: tb.y+tb.height-2});
await rows.nth(2).dispatchEvent("drop",{dataTransfer:dt, clientX: tb.x+100, clientY: tb.y+tb.height-2});
await grip.dispatchEvent("dragend",{dataTransfer:dt}); await w(400);
const after = await kinds(); ok("grip drag reorders (dispatch)", JSON.stringify(before)!==JSON.stringify(after), JSON.stringify(before)+"->"+JSON.stringify(after));
// drag page from list into folder in sidebar / drag note onto note
console.table(res); console.log(errors);
await browser.close();
