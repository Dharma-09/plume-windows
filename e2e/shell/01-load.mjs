import { launch, URL } from "../helpers.mjs";
const { browser, page, errors } = await launch();
await page.goto(URL); await page.waitForTimeout(2500);
await page.screenshot({ path: "e2e/shell/01.png" });
console.log(await page.evaluate(() => document.body.innerText.slice(0, 1500)));
console.log(errors);
await browser.close();
