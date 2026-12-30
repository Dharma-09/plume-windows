import { launch, URL } from "./helpers.mjs";
const { browser, page, errors } = await launch();
await page.goto(URL); await page.waitForTimeout(2500);
await page.screenshot({ path: "e2e/smoke.png" });
console.log("title:", await page.title(), "| errors:", errors.length); errors.slice(0, 10).forEach((e) => console.log(" -", e.slice(0, 200)));
await browser.close();
