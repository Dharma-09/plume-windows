import { open, addEvent, evs } from "./lib.mjs";
const { browser, page, errors, ctx } = await open("Week");
await page.setViewportSize({ width: 1280, height: 1000 });
const log = (...a) => console.log(...a);
await page.locator(".cal-round[title=More]").click(); await page.getByText("Settings…", { exact: true }).click(); await page.waitForTimeout(400);
await page.locator(".settings-nav, nav, [class*=side]").getByText("General", { exact: true }).first().click(); await page.waitForTimeout(400);
const city = page.getByPlaceholder("e.g. Toronto");
await city.fill("Toronto"); await city.press("Enter"); await city.blur(); await page.waitForTimeout(4000);
await page.keyboard.press("Escape"); await page.waitForTimeout(600);
log("weather badges week:", await page.locator(".cal-weather").count());
await page.screenshot({ path: "e2e/calendar/13-week-weather.png" });
for (const m of ["Month","Day","Agenda"]) { await page.locator(".cal-modes button", { hasText: m }).click(); await page.waitForTimeout(400); log(m, "badges:", await page.locator(".cal-weather").count()); }
await page.locator(".cal-modes button", { hasText: "Month" }).click(); await page.waitForTimeout(300);
await page.screenshot({ path: "e2e/calendar/13-month-weather.png" });
log("errors", errors);
await browser.close();
