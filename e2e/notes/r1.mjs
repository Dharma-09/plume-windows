import { boot, newPage, blocks, shot } from "./h.mjs";
const { browser, page, errors, ctx } = await boot();
const k = page.keyboard; const w=(n=300)=>page.waitForTimeout(n);
const res=[]; const ok=(n,c,x="")=>{res.push([n,c?"PASS":"FAIL",String(x).slice(0,140)]);};
const raw = async ()=>(await blocks(page)).map(b=>b.text);
await newPage(page);
const T = "A fast title with 123 numbers";
await k.type(T, {delay:0}); await w(500);
ok("title fast typing", await page.evaluate(()=>document.querySelector(".ne-title").textContent)===T);
await k.press("Enter"); await w(200);
// inline markdown typed fast
const s = "plain **bold text** then *italic* and `code` and ~~gone~~ and [link](https://x.com) end";
await k.type(s, {delay:0}); await w(600);
let r = await raw(); ok("inline markdown typed fast keeps text", r[0]===s, r[0]);
// type in the middle after styles drawn
await k.press("Control+Home"); await k.press("ArrowRight"); await k.press("ArrowRight"); await k.type("XYZ", {delay:0}); await w(300);
r = await raw(); ok("insert mid text with styles", r[0].startsWith("plXYZain **bold"), r[0].slice(0,25));
// caret at end after more typing with bold span active
await k.press("Control+End"); await k.type(" tail words typed fast", {delay:0}); await w(300); r = await raw(); ok("append at end", r[0].endsWith("end tail words typed fast"), r[0].slice(-30));
// type inside bold span
await k.press("Control+Home"); for (let i=0;i<14;i++) await k.press("ArrowRight"); // inside **bold
await k.type("QQ", {delay:0}); await w(300); r = await raw(); console.log("in bold:", r[0].slice(0,40));
// rapid Enter+typing multiple blocks
await k.press("Control+End");
for (let i=0;i<15;i++) { await k.press("Enter"); await k.type("line "+i+" fast", {delay:0}); }
await w(600); r = await raw(); ok("15 rapid lines", r.length===16 && r[15]==="line 14 fast" && r[1]==="line 0 fast", r.length+" "+r.slice(-2));
// speed: very rapid keys with delay 0 and Enter without waits
await k.type("a\nb\nc", {delay:0}); await w(500); r = await raw(); console.log("newline typing:", r.slice(-4));
// special chars
await k.type("!@#$%^&()_+{}|:\"<>?", {delay:0}); await w(300);
console.log("special:", (await raw()).slice(-1));
// emoji + unicode
await k.type("héllo wörld 日本語 😀", {delay:0}); await w(300); console.log("unicode:", (await raw()).slice(-1));
// long paragraph word-wrap + caret at end remains visible
await shot(page,"r1");
console.table(res); console.log(errors);
await browser.close();
