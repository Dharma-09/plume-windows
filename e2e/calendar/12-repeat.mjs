import { open, addEvent, evs } from "./lib.mjs";
const { browser, page, errors, ctx } = await open("Week");
await page.setViewportSize({ width: 1280, height: 1000 });
const log = (...a) => console.log(...a);
await addEvent(page, "Yoga tomorrow 7am every day for 1 hour");
await page.screenshot({ path: "e2e/calendar/12-repeat.png" });
log("daily yoga count in week (expect 3: Thu Fri Sat):", (await evs(page)).length);
await page.locator(".cal-event", { hasText: "Yoga" }).nth(1).click({ position: { x: 20, y: 10 } }); await page.waitForTimeout(400);
const rep = page.locator(".cal-form select").nth(1);
log("inspector on occurrence: title", await page.locator(".cal-ed-title").inputValue(), "start", await page.locator(".cal-form input.input").nth(0).inputValue(), "repeat", await rep.inputValue());
await page.locator(".cal-ed-title").fill("Yoga flow");
await page.getByRole("button", { name: "Save", exact: true }).click(); await page.waitForTimeout(500);
log("after edit title:", await evs(page));
// drag second occurrence to later 1h
const e2 = page.locator(".cal-event", { hasText: "Yoga" }).nth(1); const b = await e2.boundingBox();
await page.mouse.move(b.x+40,b.y+10); await page.mouse.down(); await page.mouse.move(b.x+40,b.y+30,{steps:3}); await page.mouse.move(b.x+40,b.y+10+52,{steps:4}); await page.mouse.up(); await page.waitForTimeout(600);
log("after drag of one occurrence:", await evs(page));
// delete one occurrence via menu
await page.locator(".cal-event", { hasText: "Yoga" }).nth(2).click({ button: "right", position: { x: 20, y: 8 } });
await page.getByText("Delete", { exact: true }).click(); await page.waitForTimeout(500);
log("after delete one occurrence:", await evs(page));
await page.keyboard.press("Control+z"); await page.waitForTimeout(500);
log("after undo:", await evs(page));
// month view repeating count
await page.locator(".cal-modes button", { hasText: "Month" }).click(); await page.waitForTimeout(500);
log("month yoga lines:", await page.locator(".cal-month-line", { hasText: "Yoga" }).count());
// weekly repeat via inspector
await page.locator(".cal-modes button", { hasText: "Week" }).click(); await page.waitForTimeout(300);
await page.locator(".cal-event", { hasText: "Yoga" }).first().click({ position: { x: 20, y: 10 } }); await page.waitForTimeout(300);
await page.locator(".cal-form select").nth(1).selectOption("weekly");
await page.getByRole("button", { name: "Save", exact: true }).click(); await page.waitForTimeout(500);
log("after weekly:", await evs(page));
// Delete from inspector for repeating base
await page.locator(".cal-event", { hasText: "Yoga" }).first().click({ position: { x: 20, y: 10 } }); await page.waitForTimeout(300);
await page.getByRole("button", { name: "Delete" }).click(); await page.waitForTimeout(500);
log("after delete from inspector:", await evs(page));
// Agenda
await page.locator(".cal-modes button", { hasText: "Agenda" }).click(); await page.waitForTimeout(300);
log("agenda:", (await page.locator(".cal-agenda").innerText()).replace(/\n/g," | ").slice(0,200));
log("errors", errors);
await browser.close();
