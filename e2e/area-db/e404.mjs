import { launch, URL } from "../helpers.mjs";
const { browser, page } = await launch();
page.on("response", r => { if (r.status()>=400) console.log("HTTP", r.status(), r.url()); });
page.on("console", m => { if (m.type()==="error") console.log("CONSOLE", m.location().url); });
await page.goto(URL); await page.waitForTimeout(2000); await browser.close();
