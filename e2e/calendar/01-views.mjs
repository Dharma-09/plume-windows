import { launch, URL } from "../helpers.mjs";
const { browser, page, errors } = await launch();
page.on("response", (r) => { if (r.status() >= 400) console.log("HTTP", r.status(), r.url()); });
await page.goto(URL); await page.waitForTimeout(2000);
await page.getByText("Calendar", { exact: true }).first().click();
await page.waitForTimeout(1200);
await page.screenshot({ path: "e2e/calendar/01-week.png" });
for (const m of ["Day", "Month", "Year", "Tasks", "Agenda", "Week"]) {
  await page.locator(".cal-modes button", { hasText: m }).click(); await page.waitForTimeout(600);
  await page.screenshot({ path: `e2e/calendar/01-${m.toLowerCase()}.png` });
}
console.log(errors);
await browser.close();
