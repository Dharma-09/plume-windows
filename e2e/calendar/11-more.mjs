import { open, addEvent, evs } from "./lib.mjs";
const { browser, page, errors, ctx } = await open("Week");
await ctx.grantPermissions(["clipboard-read","clipboard-write"]);
await page.setViewportSize({ width: 1280, height: 1000 });
const log = (...a) => console.log(...a);
await addEvent(page, "Planning meeting tomorrow 2pm for 1 hour");
// conflict preview
await page.keyboard.press("Control+n"); await page.waitForTimeout(250);
await page.keyboard.type("Design review tomorrow 2:30pm for 1 hour");
await page.waitForTimeout(400);
log("clash preview:", (await page.locator(".cal-preview").innerText()).replace(/\n/g," | "));
await page.screenshot({ path: "e2e/calendar/11-clash.png" });
await page.locator(".cal-link").click(); await page.waitForTimeout(600);
log("after move-instead:", await evs(page));
// Add disabled when empty + Esc closes
await page.keyboard.press("Control+n"); await page.waitForTimeout(250);
log("Add disabled when empty:", await page.getByRole("button", { name: "Add", exact: true }).isDisabled());
await page.keyboard.press("Escape"); await page.waitForTimeout(250);
log("esc closed:", await page.locator(".cal-add-input").count() === 0);
// new calendar target /name
await page.keyboard.press("Control+n"); await page.waitForTimeout(250);
await page.keyboard.type("Pizza night Dec 26 7pm /nonexistent"); await page.waitForTimeout(300);
log("unknown cal preview:", (await page.locator(".cal-preview").innerText()).replace(/\n/g," | "));
await page.keyboard.press("Escape");
// search
await page.locator(".cal-searchbox input").fill("plan"); await page.waitForTimeout(800);
log("search:", (await page.locator(".cal-search").innerText()).replace(/\n/g," | "));
await page.screenshot({ path: "e2e/calendar/11-search.png" });
await page.locator(".cal-search-row").first().click(); await page.waitForTimeout(500);
log("after pick:", await page.locator(".cal-modes .on").innerText(), await page.locator(".cal-titlebar h1").innerText(), "search cleared:", await page.locator(".cal-searchbox input").inputValue() === "");
await page.locator(".cal-searchbox input").fill("zzzzzz"); await page.waitForTimeout(500);
log("nomatch:", await page.locator(".cal-search h3").innerText());
await page.keyboard.press("Control+f"); 
await page.locator(".cal-searchbox input").press("Escape"); await page.waitForTimeout(300);
log("esc cleared:", await page.locator(".cal-searchbox input").inputValue() === "");
// templates: save via menu then use in new event & More menu
await page.keyboard.press("Control+Shift+Digit2"); await page.waitForTimeout(300);
await page.locator(".cal-event", { hasText: "Planning" }).click({ button: "right", position: { x: 20, y: 8 } });
await page.getByText("Save as Template", { exact: true }).click(); await page.waitForTimeout(300);
await page.keyboard.press("Control+n"); await page.waitForTimeout(300);
log("templates in sheet:", await page.locator(".cal-flow .cal-pill").allInnerTexts());
await page.screenshot({ path: "e2e/calendar/11-templates.png" });
await page.locator(".cal-flow .cal-pill").first().click(); await page.waitForTimeout(600);
log("after template use:", await evs(page));
await page.locator(".cal-round[title=More]").click(); await page.waitForTimeout(200);
log("more menu:", (await page.locator("[role=menuitem]").allInnerTexts()).join(" | "));
await page.locator("[role=menuitem]", { hasText: "Planning meeting" }).click(); await page.waitForTimeout(500);
log("after more-template:", (await evs(page)).length);
// delete template via right click
await page.keyboard.press("Control+n"); await page.waitForTimeout(300);
await page.locator(".cal-flow .cal-pill").first().click({ button: "right" }); await page.waitForTimeout(300);
log("templates left:", await page.locator(".cal-flow .cal-pill").count());
// copy / get info / meeting notes
await page.keyboard.press("Escape");
await page.locator(".cal-event", { hasText: "Planning" }).first().click({ button: "right", position: { x: 20, y: 8 } });
await page.getByText("Copy", { exact: true }).click(); await page.waitForTimeout(300);
log("copied:", (await page.evaluate(() => navigator.clipboard.readText())).replace(/\n/g," | "));
await page.locator(".cal-event", { hasText: "Planning" }).first().click({ button: "right", position: { x: 20, y: 8 } });
await page.getByText("Take Meeting Notes", { exact: true }).click(); await page.waitForTimeout(800);
await page.screenshot({ path: "e2e/calendar/11-notes.png" });
log("notes page text:", (await page.locator("main").innerText()).replace(/\n/g," | ").slice(0,300));
log("errors", errors);
await browser.close();
