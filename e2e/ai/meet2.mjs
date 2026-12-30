import { launch2, URL, txt } from "./util.mjs";
const { browser, ctx, page, errors } = await launch2();
await page.addInitScript(() => { window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; }; });
await page.goto(URL, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(2000);
await page.getByText("Plume AI", { exact: true }).first().click(); await page.waitForTimeout(600);
const send = async (t, wait = 2500) => { await page.fill(".ai-composer-input", t); await page.keyboard.press("Enter"); await page.waitForTimeout(wait); };
await send("set up a meeting with sam@example.com about the launch page tomorrow at 3");
console.log("reply:", await page.locator(".ai-reply-text").last().innerText());
console.log("save ics button:", await page.getByRole("button", { name: /Save invitation/ }).count());
const opened = await page.evaluate(() => window.__opened);
console.log("opened:", opened.map((u) => decodeURIComponent(u)));
await page.screenshot({ path: "e2e/ai/ms-1.png" });
// meeting with someone w/o address, then supply it
await send("meeting with Jems tomorrow at 5pm");
console.log("reply2:", await page.locator(".ai-reply-text").last().innerText());
await send("jems@example.com");
console.log("reply3:", await page.locator(".ai-reply-text").last().innerText());
// now meeting in a few minutes
const soon = await page.evaluate(() => { const d = new Date(Date.now() + 20 * 60000); let h = d.getHours(), m = d.getMinutes(); const ap = h >= 12 ? "pm" : "am"; h = h % 12 || 12; return `${h}:${String(m).padStart(2, "0")}${ap}`; });
console.log("soon:", soon);
await send(`set up a meeting with lee@example.com today at ${soon}`);
console.log("reply4:", await page.locator(".ai-reply-text").last().innerText());
// home up next
await page.getByText("Home", { exact: true }).first().click(); await page.waitForTimeout(1200);
await page.screenshot({ path: "e2e/ai/ms-home.png" });
console.log("home:", (await txt(page, ".hm-next")));
const take = page.getByRole("button", { name: /Take notes|Open notes/ });
console.log("take notes btn:", await take.count());
if (await take.count()) { await take.first().click(); await page.waitForTimeout(1500); await page.screenshot({ path: "e2e/ai/ms-notes.png" }); console.log("note page text:", (await page.locator("body").innerText()).slice(0, 600).replace(/\n/g," | ")); }
// library
await page.getByText("Library", { exact: true }).first().click(); await page.waitForTimeout(800);
await page.screenshot({ path: "e2e/ai/lib-0.png" });
for (const t of ["Recents", "Favorites", "Teamspaces", "Private", "Meeting notes", "Databases", "Templates"]) {
  await page.locator(".lib-tab", { hasText: t }).click(); await page.waitForTimeout(500);
  console.log("tab", t, "=>", (await page.locator(".lib").innerText()).replace(/\n/g, " | ").slice(0, 220));
  await page.screenshot({ path: `e2e/ai/lib-${t.replace(/ /g,"")}.png` });
}
await page.locator(".lib-tab", { hasText: "Meeting notes" }).click();
await page.locator(".lib input.input").fill("zzzzz"); await page.waitForTimeout(300);
console.log("search none:", await txt(page, ".lib-empty"));
await page.locator(".lib input.input").fill(""); 
await page.getByRole("button", { name: "New page" }).last().click(); await page.waitForTimeout(1000);
await page.screenshot({ path: "e2e/ai/lib-new.png" });
console.log("errors", errors);
await browser.close();
