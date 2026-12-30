import { launch, URL } from "../helpers.mjs";
const { browser, page, errors } = await launch();
page.on("pageerror",e=>console.log("PE",String(e).slice(0,300)));
await page.goto(URL); await page.waitForTimeout(2500);
await page.screenshot({ path: "e2e/calendar/03.png" });
console.log(await page.evaluate(() => document.body.innerText.slice(0,300)));
await browser.close();
