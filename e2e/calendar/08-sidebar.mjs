import { open, addEvent, evs } from "./lib.mjs";
const { browser, page, errors } = await open("Week");
await page.setViewportSize({ width: 1280, height: 1250 });
const log = (...a) => console.log(...a);
await addEvent(page, "Zoom call today 11pm for 30 min https://zoom.us/j/123456789");
await addEvent(page, "Other thing Dec 24 10am");
await page.waitForTimeout(500);
await page.screenshot({ path: "e2e/calendar/08-side.png" });
log("upnext:", await page.locator(".cal-upnext").innerText().catch(()=>"none"));
log("join buttons:", await page.locator(".cal-join").allInnerTexts());
log("calendars:", (await page.locator(".cal-side-list").innerText()).replace(/\n/g," | "));
// toggle Plume off
await page.locator(".cal-side-row", { hasText: "Plume" }).click(); await page.waitForTimeout(400);
log("events with Plume hidden:", await evs(page), "chips", await page.locator(".cal-chip").allInnerTexts());
await page.locator(".cal-side-row", { hasText: "Plume" }).click(); await page.waitForTimeout(400);
log("events with Plume shown:", (await evs(page)).length);
// mini month
log("mini title:", await page.locator(".cal-mini-head .grow").innerText());
await page.getByTitle("Next month").click(); await page.waitForTimeout(200);
log("mini next:", await page.locator(".cal-mini-head .grow").innerText(), "main title:", await page.locator(".cal-titlebar h1").innerText());
await page.locator(".cal-mini-day:not(.out)", { hasText: /^15$/ }).click(); await page.waitForTimeout(300);
log("after click 15 Jan:", await page.locator(".cal-titlebar h1").innerText());
log("mini dots count:", await page.locator(".cal-mini-dots i").count());
// set picker
await page.locator(".cal-side-set").click(); await page.waitForTimeout(200);
log("set menu:", (await page.locator("[role=menuitem]").allInnerTexts()).join(" | "));
await page.getByText("Save Shown Calendars as a Set…").click(); await page.waitForTimeout(300);
await page.locator(".input").last().fill("Work"); await page.getByRole("button", { name: "Save", exact: true }).click(); await page.waitForTimeout(300);
log("set button now:", await page.locator(".cal-side-set").innerText());
await page.locator(".cal-side-row", { hasText: "Plume" }).click(); await page.waitForTimeout(200);
await page.keyboard.press("Alt+1"); await page.waitForTimeout(300);
log("alt+1:", await page.locator(".cal-side-set").innerText(), "Plume ticked:", await page.locator(".cal-side-row", { hasText: "Plume" }).locator(".cal-check svg").count());
await page.keyboard.press("Alt+2"); await page.waitForTimeout(300);
log("alt+2:", await page.locator(".cal-side-set").innerText(), "Plume ticked:", await page.locator(".cal-side-row", { hasText: "Plume" }).locator(".cal-check svg").count());
// theme
await page.locator(".cal-side-sets .iconbtn").click(); await page.waitForTimeout(300);
log("theme:", await page.evaluate(() => document.documentElement.dataset.theme));
await page.screenshot({ path: "e2e/calendar/08-side2.png" });
await page.locator(".cal-side-sets .iconbtn").click(); await page.waitForTimeout(200);
await page.locator(".cal-side-sets .iconbtn").click(); await page.waitForTimeout(200);
log("theme after 3:", await page.evaluate(() => document.documentElement.dataset.theme));
// add account
await page.locator(".cal-side-add").click(); await page.waitForTimeout(600);
log("settings pane:", (await page.locator("h1,h2").allInnerTexts()).slice(0,4));
await page.screenshot({ path: "e2e/calendar/08-accounts.png" });
log("errors", errors);
await browser.close();
