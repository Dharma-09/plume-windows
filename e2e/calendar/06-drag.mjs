import { open, addEvent, evs } from "./lib.mjs";
const { browser, page, errors } = await open("Week");
const log = (...a) => console.log(...a);
await addEvent(page, "Gym today 8pm for 60 min");
const ev = () => page.locator(".cal-event", { hasText: "Gym" }).first();
let b = await ev().boundingBox(); log("box", b);
// drag down 1 hour (52px) + a bit, to the right one day
await page.mouse.move(b.x + 40, b.y + 12); await page.mouse.down();
await page.mouse.move(b.x + 40, b.y + 12 + 20, { steps: 4 });
await page.mouse.move(b.x + 40 + 139, b.y + 12 - 26, { steps: 6 });
await page.screenshot({ path: "e2e/calendar/06-dragging.png" });
await page.mouse.up(); await page.waitForTimeout(500);
log("after move (expect Thu 7:30PM-8:30PM):", await evs(page));
b = await ev().boundingBox(); log("new box x", b.x, "y", b.y);
// stretch from grip
const grip = ev().locator(".cal-event-grip");
const gb = await grip.boundingBox(); log("grip", gb);
await page.mouse.move(gb.x + gb.width/2, gb.y + gb.height/2); await page.mouse.down();
await page.mouse.move(gb.x + gb.width/2, gb.y + 20, { steps: 4 });
await page.mouse.move(gb.x + gb.width/2, gb.y + 52 + 4, { steps: 4 });
await page.mouse.up(); await page.waitForTimeout(500);
log("after stretch (expect +1h => 7:30-9:30 PM):", await evs(page));
// click without moving opens inspector (not changes)
await ev().click({ position: { x: 30, y: 10 } }); await page.waitForTimeout(300);
log("inspector via click:", await page.locator(".cal-ed-title").count());
await page.keyboard.press("Escape");
// double click empty column makes new event
const col = page.locator(".cal-column").nth(1); const cb = await col.boundingBox();
await page.mouse.dblclick(cb.x + 30, cb.y + 52 * 14 + 5 - 0); await page.waitForTimeout(500);
log("dblclick sheet:", await page.locator(".cal-add-input").count(), await page.locator(".cal-add-input").inputValue().catch(()=>""));
await page.screenshot({ path: "e2e/calendar/06-dblclick.png" });
log("errors", errors);
await browser.close();
