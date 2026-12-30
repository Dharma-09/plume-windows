import { open } from "./lib.mjs";
const { browser, page, errors } = await open("Week");
await page.waitForTimeout(500);
await page.screenshot({ path: "e2e/calendar/14-side.png" });
console.log(errors);
await browser.close();
