import { boot, newPage, blocks, shot } from "./h.mjs";
import path from "node:path";
const { browser, page, errors, ctx } = await boot();
await ctx.grantPermissions(["clipboard-read","clipboard-write"]);
await newPage(page);
const k = page.keyboard; const w=(n=300)=>page.waitForTimeout(n);
const png = path.resolve("e2e/notes/test.png");
await k.type("Images"); await k.press("Enter"); await k.type("before"); await k.press("Enter"); await w();
// slash image -> file chooser
const [fc] = await Promise.all([page.waitForEvent("filechooser",{timeout:5000}).catch(()=>null), (async()=>{ await k.type("/Image"); await k.press("Enter"); })()]);
console.log("filechooser:", !!fc);
if (fc) { await fc.setFiles(png); await w(800); }
console.log("blocks:", (await blocks(page)).map(b=>b.cls.replace("br br-","")));
await shot(page,"l1-image");
// paste image via synthetic clipboard event
await page.locator(".ne-tail").click(); await w(300);
const b64 = (await import("node:fs")).readFileSync(png).toString("base64");
await page.evaluate(async (b64)=>{
  const bin = atob(b64); const arr = new Uint8Array(bin.length); for (let i=0;i<bin.length;i++) arr[i]=bin.charCodeAt(i);
  const file = new File([arr], "x.png", {type:"image/png"});
  const dt = new DataTransfer(); dt.items.add(file);
  document.activeElement.dispatchEvent(new ClipboardEvent("paste",{clipboardData:dt,bubbles:true,cancelable:true}));
}, b64); await w(800);
console.log("after paste:", (await blocks(page)).map(b=>b.cls.replace("br br-","")));
// cover from image
await page.locator(".ne-addcover").click(); 
const [fc2] = await Promise.all([page.waitForEvent("filechooser",{timeout:5000}).catch(()=>null), page.locator(".popover [role=menuitem]",{hasText:"Choose Image"}).click()]);
console.log("cover filechooser:", !!fc2); if (fc2) { await fc2.setFiles(png); await w(1000); }
await shot(page,"l1-cover-img");
console.log("cover:", await page.evaluate(()=>document.querySelector(".ne-cover")?.style.backgroundImage.slice(0,40)));
// image block menu + caption
await page.locator(".img").first().click({button:"right"}); await w(300); console.log("img menu:", await page.evaluate(()=>document.querySelector(".popover")?.innerText.replace(/\n+/g," | "))); await k.press("Escape");
// persistence
await w(800);
await page.reload({waitUntil:"domcontentloaded"}); await page.waitForSelector("text=New page"); await w(1500);
await page.getByText("Notes",{exact:true}).first().click(); await w(500);
await page.locator("text=Images").first().click(); await w(1000);
console.log("persist imgs:", await page.locator(".img img").count(), "cover:", await page.locator(".ne-cover").count());
await shot(page,"l1-persist");
console.log(errors);
await browser.close();
