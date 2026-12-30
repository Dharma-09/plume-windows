import { launch2, URL, txt } from "./util.mjs";
const { browser, ctx, page, errors } = await launch2({ viewport: { width: 380, height: 560 } });
await page.addInitScript(() => { window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; }; });
await page.goto(URL + "/panel.html", { waitUntil: "domcontentloaded" }); await page.waitForTimeout(2500);
await page.screenshot({ path: "e2e/ai/p-0.png" });
console.log("month head:", await txt(page, ".pn-month-head"));
console.log("agenda:", (await txt(page, ".pn-list")).slice(0, 200));
console.log("input focused:", await page.evaluate(() => document.activeElement?.className));
// preview
const f = page.locator(".pn-field");
await f.fill("Lunch with Sam tomorrow 1pm at Noma /Work 30m repeat weekly"); await page.waitForTimeout(400);
console.log("preview:", await txt(page, ".pn-draft"));
await page.screenshot({ path: "e2e/ai/p-1.png" });
await f.press("Enter"); await page.waitForTimeout(1200);
console.log("toast:", await txt(page, ".pn-toast"));
await page.screenshot({ path: "e2e/ai/p-2.png" });
console.log("agenda after add:", (await txt(page, ".pn-list")).slice(0, 300));
console.log("dots:", await page.locator(".pn-dots i").count());
// undo
await page.locator(".pn-toast button", { hasText: "Undo" }).click(); await page.waitForTimeout(800);
console.log("toast after undo:", await txt(page, ".pn-toast"));
console.log("agenda after undo:", (await txt(page, ".pn-list")).slice(0, 200));
// plain event
await f.fill("Standup tomorrow 9am"); await f.press("Enter"); await page.waitForTimeout(1000);
console.log("toast2:", await txt(page, ".pn-toast"));
// reminder
await f.fill("remind me to call mum today 11pm"); await page.waitForTimeout(300);
console.log("rem preview:", await txt(page, ".pn-draft"));
await f.press("Enter"); await page.waitForTimeout(1000);
console.log("toast3:", await txt(page, ".pn-toast"));
// go to today to see reminders
await page.getByRole("button", { name: "Today" }).click().catch(() => {}); await page.waitForTimeout(500);
await page.screenshot({ path: "e2e/ai/p-3.png" });
console.log("list:", (await txt(page, ".pn-list")).slice(0, 400));
// complete reminder
const chk = page.locator(".pn-check").first();
if (await chk.count()) { await chk.click(); await page.waitForTimeout(900); console.log("after complete:", (await txt(page, ".pn-list")).slice(0, 200)); }
// empty -> disabled add
await f.fill("   "); await f.press("Enter"); await page.waitForTimeout(300);
console.log("blank preview:", await page.locator(".pn-draft").count());
// escape clears
await f.fill("abc"); await f.press("Escape"); await page.waitForTimeout(300);
console.log("esc clears:", await f.inputValue() === "");
// month nav
await page.getByTitle("Next month").click(); await page.waitForTimeout(300);
const h1 = await txt(page, ".pn-month-head"); await page.getByTitle("Previous month").click(); await page.getByTitle("Previous month").click();
console.log("month nav:", h1, "->", await txt(page, ".pn-month-head"));
await page.getByRole("button", { name: "Today" }).click(); await page.waitForTimeout(300);
// click a day
await page.locator(".pn-day").nth(20).click(); await page.waitForTimeout(300);
console.log("day selected list head:", (await txt(page, ".pn-head")));
// footer
for (const t of ["Open Plume", "Ask"]) { await page.getByRole("button", { name: t }).click(); }
await page.locator(".pn-fbtn").nth(2).click(); await page.waitForTimeout(200);
console.log("pinned class:", await page.locator(".pn-fbtn").nth(2).getAttribute("class"));
await page.getByTitle("Settings").click(); await page.waitForTimeout(300);
await page.screenshot({ path: "e2e/ai/p-4.png" });
console.log("settings menu:", await txt(page, "[role=menu]"));
await page.keyboard.press("Escape");
// right-click event row
await page.getByRole("button", { name: "Today" }).click().catch(()=>{});
const row = page.locator(".pn-row:not(.task)").first();
if (await row.count()) { await row.click({ button: "right" }); await page.waitForTimeout(300); console.log("row menu:", await txt(page, "[role=menu]")); await page.screenshot({ path: "e2e/ai/p-5.png" }); }
console.log("errors", errors);
await browser.close();
