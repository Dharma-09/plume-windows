import { start } from "./lib.mjs";
const c = await start(); const { page } = c;
const ta = page.locator(".hm-capture textarea");
const d = new Date(Date.now()+40*60000); const hh = d.getHours()%12||12; const ap = d.getHours()>=12?"pm":"am"; const mm=String(d.getMinutes()).padStart(2,"0");
for (const txt of [`Team sync today at ${hh}:${mm}${ap}`, `Team sync today at ${hh}:${mm}${ap} https://meet.google.com/abc-defg-hij`]) {
await c.nav("Home");
await ta.fill(txt); await ta.press("Enter"); await page.waitForTimeout(1000);
console.log(txt, "=>", (await page.locator("main").first().innerText()).slice(0,100).replace(/\n/g," | "), "| toast:", await page.locator(".toast, [role=status]").allInnerTexts());
}
await c.browser.close();
