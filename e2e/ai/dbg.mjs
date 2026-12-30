import { launch2, URL } from "./util.mjs";
const { browser, page, errors } = await launch2();
page.setDefaultTimeout(8000);
await page.goto(URL, {waitUntil:"domcontentloaded"}); await page.waitForTimeout(2500);
await page.screenshot({ path: "e2e/ai/dbg.png" });
console.log(await page.locator("body").innerText().then(t=>t.slice(0,100)), errors);
await browser.close();
