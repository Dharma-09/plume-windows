import { launch2, URL, txt } from "./util.mjs";
const { browser, page, errors } = await launch2();
await page.goto(URL, {waitUntil:"commit", timeout:120000}); await page.waitForTimeout(2000);
await page.getByText("Library", { exact: true }).first().click(); await page.waitForTimeout(800);
for (const t of ["Private","Teamspaces","Meeting notes"]) {
  const b = page.getByText(t, { exact: true }).first();
  if (await b.count()) { await b.click(); await page.waitForTimeout(500); console.log(t, "=>", (await page.locator("main, .lib-page, body").first().innerText()).replace(/\s+/g," ").slice(0,300)); }
}
await page.screenshot({ path: "e2e/ai/lib.png" });
await page.goto(URL + "/join.html", {waitUntil:"commit", timeout:120000}); await page.waitForTimeout(1500);
await page.goto(URL + "/panel.html", {waitUntil:"commit", timeout:120000}); await page.waitForTimeout(2000);
console.log("panel:", (await txt(page, "body")).slice(0,120));
console.log("errors", errors);
await browser.close();
