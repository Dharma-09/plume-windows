import { boot, newPage, blocks, shot } from "./h.mjs";
const { browser, page, errors, ctx } = await boot();
await ctx.grantPermissions(["clipboard-read","clipboard-write"]);
const k0 = page.keyboard; const w=(n=300)=>page.waitForTimeout(n);
const k = { type:(s,o)=>k0.type(s,o), press: async(x)=>{ await k0.press(x); await w(130);} };
const res=[]; const ok=(n,c,x="")=>{res.push([n,c?"PASS":"FAIL",String(x).slice(0,160)]);};
const kinds = ()=>page.evaluate(()=>[...document.querySelectorAll("[data-block]")].map(r=>(r.className.match(/br-(\w+)/)[1])+":"+(r.querySelector("[data-bt]")?.textContent??"")));
const paste = async(text, html)=>{ await page.evaluate(([t,h])=>{ const dt=new DataTransfer(); dt.setData("text/plain",t); if(h) dt.setData("text/html",h); document.activeElement.dispatchEvent(new ClipboardEvent("paste",{clipboardData:dt,bubbles:true,cancelable:true})); },[text,html]); await w(500); };
await newPage(page); await k.type("Edge"); await k.press("Enter");
// Enter in heading gives text
await k.type("# Head"); await k.press("Enter"); await k.type("body");
ok("heading Enter -> text", (await kinds()).join()==="heading1:Head,text:body", await kinds());
// Backspace on empty heading -> text? 
await k.press("Control+End"); await k.press("Enter"); await k.type("## Sub"); await k.press("Home"); await k.press("Backspace");
console.log("backspace at start of heading:", await kinds());
// numbered renumbering
await page.locator(".ne-tail").click(); await w(200);
await k.type("1. a"); await k.press("Enter"); await k.type("b"); await k.press("Enter"); await k.type("c");
console.log("numbers:", await page.evaluate(()=>[...document.querySelectorAll(".br-number")].map(e=>e.innerText)));
await k.press("Tab"); console.log("numbers nested:", await page.evaluate(()=>[...document.querySelectorAll(".br-number")].map(e=>e.innerText)));
await k.press("Shift+Tab");
// delete middle numbered
await k.press("ArrowUp"); await k.press("Home"); await k.press("Backspace"); await k.press("Backspace");
console.log("after delete b:", await kinds());
// Quote Enter
await page.locator(".ne-tail").click(); await w(200); await k.type("> quoted"); await k.press("Enter"); console.log("quote enter ->", (await kinds()).slice(-2));
await k.type("x"); 
// code block: Enter newline, exit via ArrowDown?
await page.locator(".ne-tail").click(); await w(200); await k.type("``` "); await k.type("a"); await k.press("Enter"); await k.type("b"); 
console.log("code:", (await kinds()).slice(-1));
await k.press("ArrowDown"); console.log("after ArrowDown in last code line focus:", await page.evaluate(()=>document.activeElement?.className));
// paste multi-line markdown
await page.locator(".ne-tail").click(); await w(200);
await paste("# Pasted title\n- item 1\n- item 2\n\n1. one\n2. two\n> quote\n[] todo\nplain");
console.log("pasted md:", (await kinds()).slice(-9));
// paste url
await page.locator(".ne-tail").click(); await w(200);
await paste("https://example.com/page");
console.log("pasted url:", (await kinds()).slice(-2));
// paste html with bold
await page.locator(".ne-tail").click(); await w(200);
await paste("Hello bold world", "<p>Hello <b>bold</b> world</p><ul><li>one</li><li>two</li></ul>");
console.log("pasted html:", (await kinds()).slice(-4));
await shot(page,"v1");
console.table(res); console.log(errors);
await browser.close();
