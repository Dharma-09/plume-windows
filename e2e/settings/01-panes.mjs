import { launch, URL } from "../helpers.mjs";
const { browser, page, errors } = await launch();
await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 120000 }); await page.waitForSelector("body", { timeout: 120000 }); await page.waitForTimeout(8000);
await page.keyboard.press("Control+,"); await page.waitForTimeout(800);
for (const pane of ["General", "Notes & pages", "Workspace", "Licence", "Report a Bug", "About"]) {
  await page.click(`.set-row:has-text("${pane}")`); await page.waitForTimeout(600);
  await page.screenshot({ path: `e2e/settings/${pane.replace(/\W+/g, "-")}.png` });
}
// workspace pane: the Keep in picker
await page.click('.set-row:has-text("Workspace")'); await page.waitForTimeout(400);
console.log(await page.$$eval(".set-content select option", (o) => o.map((x) => x.textContent)));
// General: quiet mode toggle persists
await page.click('.set-row:has-text("General")'); await page.waitForTimeout(400);
console.log(await page.evaluate(() => document.querySelector(".set-content")?.innerText.slice(0, 600)));
console.log(errors);
await browser.close();
