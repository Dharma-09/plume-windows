import { launch, URL } from "./h.mjs";
const { browser, page } = await launch();
page.on("response", r=>{ if (r.status()>=400) console.log(r.status(), r.url()); });
await page.goto(URL,{waitUntil:"domcontentloaded",timeout:90000}); await page.waitForTimeout(3000);
await browser.close();
