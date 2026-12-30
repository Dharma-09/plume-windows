import { boot, newPage, blocks, shot } from "./h.mjs";
const { browser, page, errors } = await boot();
await newPage(page);
const kb = page.keyboard;
await kb.type("My Title", { delay: 5 });
await kb.press("Enter");
const lines = ["# H1","## H2","### H3","- bullet a","bullet b","","1. num a","num b","","[] todo a","todo b","","> quote","","! callout","","``` ","let x = 1","","---","plain **bold** and *ital* and `code` and ~~strike~~ end"];
for (const l of lines) {
  if (l === "") { await kb.press("Enter"); await kb.press("Enter"); continue; }
  await kb.type(l, { delay: 3 }); await kb.press("Enter");
}
await page.waitForTimeout(500);
console.log(JSON.stringify(await blocks(page), null, 1));
await shot(page, "b1");
console.log(await page.evaluate(()=>document.querySelector(".k-text:last-child, .br:nth-last-child(2) .bt")?.innerHTML));
console.log(errors);
await browser.close();
