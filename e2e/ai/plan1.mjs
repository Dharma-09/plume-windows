import { launch2, URL, txt } from "./util.mjs";
const { browser, page, errors } = await launch2();
await page.goto(URL, {waitUntil:"domcontentloaded"}); await page.waitForTimeout(2000);
await page.locator(".sidebar, nav, body").first(); 
await page.getByText("Plume AI", { exact: true }).first().click(); await page.waitForTimeout(900);
await page.screenshot({ path: "e2e/ai/plan-welcome.png" });
const send = async (t) => { await page.fill(".ai-composer-input", t); await page.keyboard.press("Enter"); await page.waitForTimeout(1500); };
await page.locator(".ai-choice", { hasText: "Today at a glance" }).click(); await page.waitForTimeout(1500);
console.log("glance:", await txt(page, ".ai-reply-text"));
await send("What’s overdue?");
await send("add task for tomorrow 12 pm drink water");
await send("lunch with Sam tomorrow at 1pm");
await send("set up a meeting with Sam tomorrow at 3");
await send("sam@example.com");
await send("hello there");
await page.screenshot({ path: "e2e/ai/plan-chat.png" });
console.log("replies:", await page.locator(".ai-reply-text").allInnerTexts());
console.log("mine:", await page.locator(".ai-mine").count());
// new chat
await page.getByRole("button", { name: "New chat" }).click(); await page.waitForTimeout(500);
console.log("welcome back:", await page.locator(".ai-welcome").count());
// search
await page.getByText("Search", { exact: true }).first().click(); await page.waitForTimeout(500);
await page.fill(".ai-search-field", "welcome"); await page.waitForTimeout(1200);
await page.screenshot({ path: "e2e/ai/plan-search.png" });
console.log("search:", await page.locator(".ai-result").allInnerTexts());
await page.fill(".ai-search-field", "lunch"); await page.waitForTimeout(1200);
console.log("search lunch:", await page.locator(".ai-result").allInnerTexts());
await page.fill(".ai-search-field", "zzzzz"); await page.waitForTimeout(1200);
console.log("none:", await txt(page, ".ai-scroll"));
// provider menu
await page.getByText("Chat", { exact: true }).first().click(); await page.waitForTimeout(400);
await page.locator(".ai-provider").click(); await page.waitForTimeout(500);
await page.screenshot({ path: "e2e/ai/plan-menu.png" });
console.log("errors", errors);
await browser.close();
