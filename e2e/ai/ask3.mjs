import { launch, URL } from "../helpers.mjs";
const { browser, page, errors } = await launch();
await page.goto(URL); await page.waitForTimeout(2000);
await page.keyboard.press("Control+k"); await page.waitForTimeout(500);
for (const q of ["Next call","How busy is this week?"]) {
await page.fill(".ai-ask-input", q);
await page.keyboard.press("Enter"); await page.waitForTimeout(800);
console.log(q, await page.locator(".ai-ask").count(), await page.locator(".ai-card").allInnerTexts());
await page.screenshot({ path: "e2e/ai/nc.png" });
}
console.log("errors", errors);
await browser.close();
