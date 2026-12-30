import { boot, newPage, blocks, shot } from "./h.mjs";
const { browser, page, errors } = await boot();
await newPage(page);
await shot(page, "a1");
console.log(await page.evaluate(()=>document.activeElement?.outerHTML.slice(0,200)));
console.log(await blocks(page));
console.log(errors);
await browser.close();
