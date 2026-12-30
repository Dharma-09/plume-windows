import { launch2, URL, txt } from "./util.mjs";
const { browser, page, errors } = await launch2();
await page.goto(URL, {waitUntil:"domcontentloaded"}); await page.waitForTimeout(2000);
const tasksCount = () => page.locator("text=Tasks").first().locator("xpath=following::*[1]").innerText().catch(()=>"?");
await page.keyboard.press("Control+k"); await page.waitForTimeout(500);
// example chip click
await page.locator(".ai-example", { hasText: "What's on tomorrow?" }).click(); await page.waitForTimeout(1200);
console.log("chip:", await txt(page, ".ai-card"));
// add + undo
await page.fill(".ai-ask-input", "meeting with Jam tomorrow at 3pm"); await page.keyboard.press("Enter"); await page.waitForTimeout(1500);
console.log("add:", await txt(page, ".ai-card"));
await page.screenshot({ path: "e2e/ai/ask5-added.png" });
await page.locator(".ai-card button:has-text('Undo')").click(); await page.waitForTimeout(1000);
console.log("undo:", await txt(page, ".ai-card"));
// verify event gone: ask tomorrow
await page.fill(".ai-ask-input", "What's on tomorrow?"); await page.keyboard.press("Enter"); await page.waitForTimeout(1500);
console.log("tomorrow after undo:", await txt(page, ".ai-card"));
// add then verify visible
await page.fill(".ai-ask-input", "yoga tomorrow 7am"); await page.keyboard.press("Enter"); await page.waitForTimeout(1500);
await page.fill(".ai-ask-input", "What's on tomorrow?"); await page.keyboard.press("Enter"); await page.waitForTimeout(1500);
console.log("tomorrow after add:", await txt(page, ".ai-card"));
await page.screenshot({ path: "e2e/ai/ask5-tom.png" });
// empty input: button disabled
await page.fill(".ai-ask-input", ""); console.log("send disabled:", await page.locator(".ai-round").isDisabled());
// Esc closes
await page.keyboard.press("Escape"); await page.waitForTimeout(400);
console.log("closed:", (await page.locator(".ai-ask").count()) === 0);
// reopen via home bar / sidebar Plume AI
console.log("errors", errors);
await browser.close();
