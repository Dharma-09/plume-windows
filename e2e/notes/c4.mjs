import { boot, newPage, blocks } from "./h.mjs";
const { browser, page } = await boot();
await newPage(page);
const k = page.keyboard; const w=(n=250)=>page.waitForTimeout(n);
await k.type("T"); await k.press("Enter"); await w();
await k.type("alpha"); await w(1500); await k.type(" beta"); await w(1500);
await k.press("Control+z");
for (const d of [0,50,300,1000]) { await w(d); console.log(d, JSON.stringify((await blocks(page)).map(b=>b.text)), await page.evaluate(()=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>/workspace/i.test(k))||"")||"null")?.notes?.[0]?.blocks?.map(b=>b.text))); }
console.log(Object.keys(await page.evaluate(()=>({...localStorage}))));
await browser.close();
