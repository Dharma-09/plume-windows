import { open, addEvent, evs } from "./lib.mjs";
const { browser, ctx, page, errors } = await open("Week");
const log = (...a) => console.log(...a);
// mock the lookups
await page.route("**/nominatim.openstreetmap.org/**", (r) => { const u = r.request().url(); r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: JSON.stringify([u.includes("Home") ? { lat: "43.7", lon: "-79.4" } : { lat: "43.6", lon: "-79.3" }]) }); });
await page.route("**/router.project-osrm.org/**", (r) => r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: JSON.stringify({ routes: [{ duration: 1500 }] }) }));
// set the home address through prefs storage, then reload
await page.evaluate(() => { const k = Object.keys(localStorage).find((x) => /prefs/i.test(x)); const v = JSON.parse(localStorage.getItem(k) || "{}"); v.extra = { ...(v.extra || {}), "calendar.homeAddress": "Home St, Toronto" }; localStorage.setItem(k, JSON.stringify(v)); });
await page.reload(); await page.waitForTimeout(1500);
await page.getByText("Calendar", { exact: true }).first().click(); await page.waitForTimeout(500);
await addEvent(page, "Dinner today 7pm for 90 min at Noma Copenhagen");
log(await evs(page));
await page.locator(".cal-event", { hasText: "Dinner" }).click({ position: { x: 20, y: 10 } }); await page.waitForTimeout(1200);
await page.screenshot({ path: "e2e/calendar/20-travel.png" });
log("facts:", (await page.locator(".cal-ed-facts").innerText()).replace(/\n/g, " | "));
console.log(errors);
await browser.close();
