import { open, addEvent, evs } from "./lib.mjs";
const { browser, page, errors } = await open("Month");
const log = (...a) => console.log(...a);
for (const t of process.env.NOSEED ? [] : ["Dentist Dec 29 3pm", "Team sync Dec 29 10am for 30 min", "Lunch Dec 29 noon", "Call A Dec 29 9am","Call B Dec 29 11am","Call C Dec 29 4pm", "Retreat all day Dec 30", "Standup tomorrow 9am every weekday", "Zoom call Dec 31 2pm https://zoom.us/j/123456789"]) await addEvent(page, t);
await page.waitForTimeout(500);
await page.screenshot({ path: "e2e/calendar/07-month.png" });
log("month lines:", (await page.locator(".cal-month-line").count()), "chips", await page.locator(".cal-chip").allInnerTexts(), "more:", await page.locator(".cal-month-more").allInnerTexts());
// month: click line opens inspector
await page.locator(".cal-month-line", { hasText: "Call A" }).click(); await page.waitForTimeout(300);
log("inspector from month:", await page.locator(".cal-ed-title").inputValue()); await page.keyboard.press("Escape");
// chip click
await page.locator(".cal-chip", { hasText: "Retreat" }).click(); await page.waitForTimeout(300);
log("chip inspector:", await page.locator(".cal-ed-title").inputValue(), "allday checked:", await page.locator(".cal-form input[type=checkbox]").isChecked()); await page.screenshot({ path: "e2e/calendar/07-allday-ed.png" }); await page.keyboard.press("Escape");
// dblclick day cell -> day view
await page.locator(".cal-month-cell").nth(20).dblclick({ position: { x: 10, y: 60 } }); await page.waitForTimeout(400);
log("mode after dblclick:", await page.locator(".cal-modes .on").innerText(), "title:", await page.locator(".cal-titlebar h1").innerText());
// next/prev
await page.getByTitle("Next (Ctrl+→)").click(); await page.waitForTimeout(300);
log("next day:", await page.locator(".cal-titlebar h1").innerText());
await page.keyboard.press("Control+ArrowLeft"); await page.waitForTimeout(200);
await page.keyboard.press("Control+ArrowLeft"); await page.waitForTimeout(200);
log("ctrl-left x2:", await page.locator(".cal-titlebar h1").innerText());
await page.keyboard.press("Control+t"); await page.waitForTimeout(200);
log("ctrl-t:", await page.locator(".cal-titlebar h1").innerText());
// views by shortcut
for (const [i,n] of [[1,"Day"],[2,"Week"],[3,"Month"],[4,"Year"],[5,"Tasks"],[6,"Agenda"]]) { await page.keyboard.press(`Control+Shift+Digit${i}`); await page.waitForTimeout(200); log("ctrl+shift+"+i, await page.locator(".cal-modes .on").innerText(), "expect", n); }
await page.screenshot({ path: "e2e/calendar/07-agenda.png" });
log("agenda:", (await page.locator(".cal-agenda").innerText()).replace(/\n/g," | ").slice(0,600));
// year: click a day
await page.keyboard.press("Control+Shift+Digit4"); await page.waitForTimeout(300);
await page.screenshot({ path: "e2e/calendar/07-year.png" });
await page.locator(".cal-year-day:not(.out)", { hasText: /^29$/ }).last().click(); await page.waitForTimeout(300);
log("year click ->", await page.locator(".cal-modes .on").innerText(), await page.locator(".cal-titlebar h1").innerText());
await page.screenshot({ path: "e2e/calendar/07-day.png" });
log("day events:", await evs(page));
log("errors", errors);
await browser.close();
