import { open, addEvent, evs } from "./lib.mjs";
const { browser, page, errors } = await open("Week");
const log = (...a) => console.log(...a);
await addEvent(page, "Review tomorrow 10am for 1 hour");
await addEvent(page, "Gym today 8pm for 60 min");
log("1:", await evs(page));
// open inspector via click
await page.locator(".cal-event", { hasText: "Review" }).click({ position: { x: 20, y: 10 } }); await page.waitForTimeout(500);
await page.screenshot({ path: "e2e/calendar/05-inspector.png" });
log("inspector title:", await page.locator(".cal-ed-title").inputValue());
await page.locator(".cal-ed-title").fill("Review (edited)");
await page.locator(".cal-form input.input").nth(2).fill("Room 5");
await page.locator(".cal-form textarea").fill("Bring slides");
const selects = page.locator(".cal-form select");
log("selects", await selects.count());
await selects.nth(1).selectOption({ label: "Every week" }).catch(e=>log("repeat select err", e.message.slice(0,100)));
await selects.nth(2).selectOption({ label: "30 min before" });
await page.getByRole("button", { name: "Save", exact: true }).click(); await page.waitForTimeout(600);
log("2:", await evs(page));
// reopen to verify
await page.locator(".cal-event", { hasText: "Review" }).first().click({ position: { x: 20, y: 10 } }); await page.waitForTimeout(400);
log("loc:", await page.locator(".cal-form input.input").nth(2).inputValue(), "notes:", await page.locator(".cal-form textarea").inputValue(), "repeat:", await selects.nth(1).inputValue(), "alert:", await selects.nth(2).inputValue());
await page.screenshot({ path: "e2e/calendar/05-inspector2.png" });
await page.keyboard.press("Escape"); await page.waitForTimeout(300);
log("inspector closed by Esc:", await page.locator(".cal-ed-title").count() === 0);
// context menu
await page.locator(".cal-event", { hasText: "Gym" }).click({ button: "right", position: { x: 20, y: 8 } }); await page.waitForTimeout(300);
await page.screenshot({ path: "e2e/calendar/05-menu.png" });
log("menu:", (await page.locator("[role=menu]").allInnerTexts()).join("").replace(/\n/g, " | "));
await page.getByText("Duplicate", { exact: true }).click(); await page.waitForTimeout(500);
log("after dup:", await evs(page));
await page.locator(".cal-event", { hasText: "Gym" }).first().click({ button: "right", position: { x: 20, y: 8 } });
await page.getByText("Move to Tomorrow", { exact: true }).click(); await page.waitForTimeout(500);
log("after move:", await evs(page));
await page.screenshot({ path: "e2e/calendar/05-after-move.png" });
// delete via menu then undo with ctrl+z
const before = (await evs(page)).length;
await page.locator(".cal-event", { hasText: "Gym" }).first().click({ button: "right", position: { x: 20, y: 8 } });
await page.getByText("Delete", { exact: true }).click(); await page.waitForTimeout(500);
log("after delete:", before, "->", (await evs(page)).length);
await page.mouse.click(700, 400); // focus body
await page.keyboard.press("Control+z"); await page.waitForTimeout(600);
log("after undo:", (await evs(page)).length);
log("errors", errors);
await browser.close();
