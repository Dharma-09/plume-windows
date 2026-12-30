import { open, addEvent, evs } from "./lib.mjs";
const { browser, page, errors } = await open("Day");
await page.setViewportSize({ width: 1280, height: 1000 });
const log = (...a) => console.log(...a);
// dblclick in day column
const col = page.locator(".cal-column").first(); const cb = await col.boundingBox();
await page.mouse.dblclick(cb.x + 60, cb.y + 52 * 14 + 10); await page.waitForTimeout(500);
log("seed:", await page.locator(".cal-add-input").inputValue(), "| preview:", (await page.locator(".cal-preview").innerText()).replace(/\n/g," | "));
await page.keyboard.press("Enter"); await page.waitForTimeout(600);
log("created:", await evs(page));
// drag in day view across
const e = page.locator(".cal-event").first(); const b = await e.boundingBox();
await page.mouse.move(b.x+60,b.y+10); await page.mouse.down(); await page.mouse.move(b.x+60,b.y+30,{steps:3}); await page.mouse.move(b.x+60,b.y+10-104,{steps:5}); await page.mouse.up(); await page.waitForTimeout(500);
log("day drag up 2h:", await evs(page));
// sets: update/delete
await page.locator(".cal-side-set").click(); await page.getByText("Save Shown Calendars as a Set…").click(); await page.waitForTimeout(300);
await page.locator(".input").last().fill("Solo"); await page.keyboard.press("Enter"); await page.waitForTimeout(300);
await page.locator(".cal-side-set").click(); await page.waitForTimeout(200);
log("menu with current set:", (await page.locator("[role=menuitem]").allInnerTexts()).join(" | "));
await page.locator("[role=menuitem]", { hasText: "Delete “Solo”" }).click(); await page.waitForTimeout(300);
log("after delete set:", await page.locator(".cal-side-set").innerText());
// alt+shift click: only this one
await page.locator(".cal-side-row", { hasText: "Plume" }).click({ modifiers: ["Alt", "Shift"] }); await page.waitForTimeout(300);
log("alt+shift only Plume: holidays ticked:", await page.locator(".cal-side-row", { hasText: "Holidays in" }).locator(".cal-check svg").count(), "plume ticked:", await page.locator(".cal-side-row", { hasText: "Plume" }).locator(".cal-check svg").count());
// Ask button
await page.getByTitle("Ask Plume (Ctrl+K)").click(); await page.waitForTimeout(600);
await page.screenshot({ path: "e2e/calendar/18-ask.png" });
log("errors", errors);
await browser.close();
