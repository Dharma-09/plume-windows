import { launch2, URL, txt } from "./util.mjs";
const { browser, ctx, page, errors } = await launch2();
const popups = [];
await ctx.route("**/*", (r) => r.continue());
ctx.on("page", (p) => { popups.push(p.url()); });
await page.addInitScript(() => { window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; }; });
await page.goto(URL, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(2000);
// ---- Settings > Meetings
await page.keyboard.press("Control+,"); await page.waitForTimeout(700);
await page.getByText("Meetings", { exact: true }).first().click(); await page.waitForTimeout(700);
await page.screenshot({ path: "e2e/ai/m-0.png", fullPage: false });
console.log("meetings pane:", (await txt(page, ".meetings-pane")).slice(0, 200));
const selects = page.locator(".meetings-pane select");
console.log("selects:", await selects.count());
await selects.nth(0).selectOption({ label: "Zoom" }).catch(async (e) => console.log("zoom opt err", String(e).slice(0,100), await selects.nth(0).locator("option").allInnerTexts()));
await page.waitForTimeout(300);
console.log("room input:", await page.locator(".meetings-pane input.input").count());
await page.locator(".meetings-pane input.input").first().fill("https://zoom.us/j/123456789"); await page.waitForTimeout(300);
await page.screenshot({ path: "e2e/ai/m-1.png" });
// toggle every switch
const sw = page.locator(".meetings-pane [role=switch]");
const n = await sw.count(); console.log("switches:", n);
const before = []; for (let i = 0; i < n; i++) before.push(await sw.nth(i).getAttribute("aria-checked"));
for (let i = n - 1; i >= 0; i--) await sw.nth(i).click();
await page.waitForTimeout(300);
const after = []; for (let i = 0; i < n; i++) after.push(await sw.nth(i).getAttribute("aria-checked"));
console.log("switch before", before.join(), "after", after.join());
await page.screenshot({ path: "e2e/ai/m-2.png" });
// briefing button
await page.getByRole("button", { name: "Send a Briefing" }).click(); await page.waitForTimeout(800);
console.log("toast after briefing:", await txt(page, ".toast, .toasts"));
await page.reload({ waitUntil: "domcontentloaded" }); await page.waitForTimeout(2000);
await page.keyboard.press("Control+,"); await page.waitForTimeout(700);
await page.getByText("Meetings", { exact: true }).first().click(); await page.waitForTimeout(700);
const after2 = []; for (let i = 0; i < n; i++) after2.push(await page.locator(".meetings-pane [role=switch]").nth(i).getAttribute("aria-checked"));
console.log("persisted switches:", after2.join(), "same as after:", after2.join() === after.join());
console.log("persisted room:", await page.locator(".meetings-pane input.input").first().inputValue(), "kind:", await page.locator(".meetings-pane select").nth(0).inputValue());
console.log("errors", errors);
await browser.close();
