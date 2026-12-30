import { open, addEvent, evs } from "./lib.mjs";
const { browser, page, errors } = await open("Week");
await page.setViewportSize({ width: 1280, height: 1000 });
const log = (...a) => console.log(...a);
const menu = async () => (await page.locator("[role=menuitem]").allInnerTexts()).join(" | ");
// via More menu
await page.locator(".cal-round[title=More]").click(); await page.waitForTimeout(250);
log("more menu:", await menu());
await page.screenshot({ path: "e2e/calendar/09-more.png" });
await page.getByText("Settings…", { exact: true }).click(); await page.waitForTimeout(600);
log("pane:", await page.locator(".pane-title").innerText());
await page.screenshot({ path: "e2e/calendar/09-calendars.png" });
// change settings
const sel = page.locator(".pane-title").locator("xpath=ancestor::*[1]");
const selects = page.locator("select");
log("selects:", await selects.count());
// holiday country -> Germany via value DE
await selects.first().selectOption("DE"); await page.waitForTimeout(1500);
// event length 45
const labels = await page.locator(".row .label").allInnerTexts(); log("rows:", labels.join(" | "));
// toggles
const toggles = page.locator("[role=switch], .switch");
log("switch count", await toggles.count());
// Accounts
await page.getByText("Accounts", { exact: true }).first().click(); await page.waitForTimeout(400);
log("pane:", await page.locator(".pane-title").innerText());
// subscribe bad link
const link = page.getByPlaceholder("webcal:// or https:// link to an .ics calendar");
await link.fill("hello world"); await page.getByRole("button", { name: "Subscribe" }).click(); await page.waitForTimeout(300);
log("bad link err:", await page.locator("text=isn't a calendar link").count());
await link.fill("webcal://example.com/cal.ics"); await page.getByRole("button", { name: "Subscribe" }).click(); await page.waitForTimeout(1500);
log("subscribed list:", await page.locator(".cal-saved").allInnerTexts());
await link.fill("https://example.com/cal.ics"); await page.getByRole("button", { name: "Subscribe" }).click(); await page.waitForTimeout(800);
log("dup err:", await page.locator("text=already subscribe").count());
// New calendar
await page.getByRole("button", { name: "New Calendar…" }).click(); await page.waitForTimeout(300);
await page.locator(".input").last().fill("Family"); await page.keyboard.press("Enter"); await page.waitForTimeout(600);
log("local list:", await page.locator(".cal-saved").allInnerTexts());
// rename
await page.locator(".cal-saved", { hasText: "Family" }).getByRole("button", { name: "Rename" }).click(); await page.waitForTimeout(300);
await page.locator(".input").last().fill("Family 2"); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
// colour
await page.locator(".cal-saved", { hasText: "Family 2" }).getByTitle("Colour").click(); await page.waitForTimeout(250);
log("colour menu:", await menu());
await page.getByText("Purple", { exact: true }).click(); await page.waitForTimeout(400);
// holidays menus
await page.getByRole("button", { name: "Add country holidays" }).click(); await page.waitForTimeout(250);
log("country menu items:", await page.locator("[role=menuitem]").count());
await page.getByText("Germany", { exact: true }).click(); await page.waitForTimeout(1500);
await page.getByRole("button", { name: "Add religious holidays" }).click(); await page.waitForTimeout(250);
await page.getByText("Christian holidays").click(); await page.waitForTimeout(1500);
await page.screenshot({ path: "e2e/calendar/09-accounts.png", fullPage: false });
log("after:", await page.locator(".cal-saved").allInnerTexts());
// delete one
await page.locator(".cal-saved", { hasText: "Family 2" }).getByTitle("Remove").click(); await page.waitForTimeout(300);
await page.screenshot({ path: "e2e/calendar/09-confirm.png" });
await page.getByRole("button", { name: "Delete", exact: true }).click(); await page.waitForTimeout(500);
log("after delete:", await page.locator(".cal-saved").allInnerTexts());
// close and check sidebar list
await page.keyboard.press("Escape"); await page.waitForTimeout(400);
log("sidebar calendars:", (await page.locator(".cal-side-list").innerText()).replace(/\n/g," | "));
log("errors", errors);
await browser.close();
