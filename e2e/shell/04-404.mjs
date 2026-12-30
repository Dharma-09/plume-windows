import { launch, URL } from "../helpers.mjs";
const { browser, page } = await launch();
page.on("response", (r) => { if (r.status() >= 400) console.log(r.status(), r.url()); });
await page.goto(URL); await page.waitForTimeout(2000); await browser.close();
