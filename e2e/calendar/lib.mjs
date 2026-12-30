import { launch, URL } from "../helpers.mjs";
export { launch, URL };
export async function open(mode) {
  const c = await launch();
  const { page } = c;
  await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 150000 }); await page.waitForSelector("text=Calendar", { timeout: 150000 }); await page.waitForTimeout(1200);
  await page.getByText("Calendar", { exact: true }).first().click();
  await page.waitForTimeout(600);
  if (mode) await page.locator(".cal-modes button", { hasText: mode }).click();
  await page.waitForTimeout(300);
  return c;
}
export async function addEvent(page, text) {
  await page.keyboard.press("Control+n"); await page.waitForTimeout(250);
  await page.keyboard.type(text); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
}
export const grid = (page) => page.locator(".cal-event");
export async function evs(page) { return (await page.locator(".cal-event").allInnerTexts()).map((t) => t.replace(/\n/g, " | ")); }
