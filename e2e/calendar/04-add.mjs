import { launch, URL } from "../helpers.mjs";
const { browser, page, errors } = await launch();
const log = (...a) => console.log(...a);
await page.goto(URL); await page.waitForTimeout(1500);
await page.getByText("Calendar", { exact: true }).first().click();
await page.waitForTimeout(1000);
// keyboard new event
await page.keyboard.press("Control+n"); await page.waitForTimeout(400);
log("sheet open:", await page.locator(".cal-add-input").count());
await page.keyboard.type("Lunch with Sam at Noma tomorrow 1pm for 90 min every week alert 10m");
await page.waitForTimeout(500);
await page.screenshot({ path: "e2e/calendar/04-add-preview.png" });
log("preview:", (await page.locator(".cal-preview").innerText()).replace(/\n/g," | "));
await page.keyboard.press("Enter"); await page.waitForTimeout(800);
log("sheet closed:", await page.locator(".cal-add-input").count()===0);
await page.screenshot({ path: "e2e/calendar/04-after-add.png" });
log("events in grid:", await page.locator(".cal-event").allInnerTexts());
// second: plain, today
await page.keyboard.press("Control+n"); await page.waitForTimeout(300);
await page.keyboard.type("Standup today 9pm for 30 min"); await page.keyboard.press("Enter"); await page.waitForTimeout(600);
// reminder
await page.keyboard.press("Control+n"); await page.waitForTimeout(300);
await page.keyboard.type("remind me to call mom friday 5pm");
log("reminder preview:", (await page.locator(".cal-preview").innerText()).replace(/\n/g," | "));
await page.keyboard.press("Enter"); await page.waitForTimeout(600);
await page.screenshot({ path: "e2e/calendar/04-after-3.png" });
log("toasts:", await page.locator("[class*=toast]").allInnerTexts());
// all-day
await page.keyboard.press("Control+n"); await page.waitForTimeout(300);
await page.keyboard.type("Conference all day Dec 28"); 
log("allday preview:", (await page.locator(".cal-preview").innerText()).replace(/\n/g," | "));
await page.keyboard.press("Enter"); await page.waitForTimeout(600);
// persistence
await page.reload(); await page.waitForTimeout(2000);
log("after reload events:", await page.locator(".cal-event").allInnerTexts());
log("errors", errors);
await browser.close();
