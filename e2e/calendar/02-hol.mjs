import { launch, URL } from "../helpers.mjs";
for (let i=0;i<3;i++){
const { browser, page, errors } = await launch();
await page.goto(URL); await page.waitForTimeout(1500);
await page.getByText("Calendar", { exact: true }).first().click();
await page.locator(".cal-modes button", { hasText: "Month" }).click();
await page.waitForTimeout(3500);
console.log(await page.locator(".cal-chip").allInnerTexts());
await browser.close();}
