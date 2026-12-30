import { boot, newPage, blocks, shot } from "./h.mjs";
const { browser, page, errors } = await boot();
await page.evaluate(()=>{document.documentElement.dataset.theme="dark"}); await newPage(page);
const k = page.keyboard; const w=(n=250)=>page.waitForTimeout(n);
await k.type("Slash all"); await k.press("Enter"); await w(500);
await page.setViewportSize({width:1280,height:1700});
const qs = ["Text","Heading 1","Heading 2","Heading 3","Bulleted","Numbered","To-do","Quote","Code","Callout","Divider","Toggle","Table of contents","Table","Web bookmark"];
for (const q of qs) {
  await k.type("/" + q); if(q==="Table") { await k.press("ArrowDown"); }; await w(150);
  const rows = await page.evaluate(()=>document.querySelectorAll(".slash-row").length);
  await k.press("Enter"); await w(500);
  const bl = await blocks(page);
  const pops = await page.evaluate(()=>[...document.querySelectorAll(".popover, .scrim, dialog, .sheet")].map(e=>e.className+":"+e.textContent.slice(0,60)));
  console.log(q.padEnd(18), "rows", rows, "| blocks:", bl.map(b=>b.cls.replace("br br-","").replace(" heading","")).join(","), "| overlays:", JSON.stringify(pops));
  if (pops.length) { await shot(page, "d3-" + q.replace(/\W/g,"")); await k.press("Escape"); await w(200); }
  await page.locator(".ne-tail").click(); await w(300);
  const active = await page.evaluate(()=>document.activeElement?.className);
  if (!/bt/.test(active||"")) console.log("   focus not in block after tail click", active);
}
await shot(page, "x1-dark");
console.log(errors);
await browser.close();
