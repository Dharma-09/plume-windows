import { launch, URL } from "../helpers.mjs";
const { browser, page, errors } = await launch();
await page.goto(URL); await page.waitForTimeout(2500);
await page.screenshot({ path: "e2e/ai/00-main.png" });
await page.keyboard.press("Control+k"); await page.waitForTimeout(600);
await page.screenshot({ path: "e2e/ai/01-ask.png" });
console.log(await page.locator(".ai-ask").count());
console.log("errors", errors);
await browser.close();
