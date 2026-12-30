import { launch, URL } from "../helpers.mjs";
export { launch, URL };
export async function boot() {
  const r = await launch();
  await r.page.goto(URL, { waitUntil: "domcontentloaded", timeout: 90000 }); await r.page.waitForSelector("text=New page", { timeout: 90000 }); await r.page.waitForTimeout(800);
  return r;
}
export async function newPage(page) {
  const b = page.getByText("New page", { exact: true }).first(); if (await b.count()) await b.click(); else await page.keyboard.press("Control+Alt+n");
  await page.waitForTimeout(600);
}
export const blocks = (page) => page.evaluate(() => [...document.querySelectorAll("[data-block]")].map(r => ({ cls: r.className.replace(/\s+/g," "), text: r.querySelector("[data-bt]")?.textContent ?? "" })));
export const shot = (page, n) => page.screenshot({ path: `e2e/notes/${n}.png` });
