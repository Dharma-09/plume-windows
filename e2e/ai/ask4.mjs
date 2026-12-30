import { launch2, URL } from "./util.mjs";
const { browser, page, errors } = await launch2();

await page.goto(URL, {waitUntil:"domcontentloaded"}); await page.waitForTimeout(2000);
await page.keyboard.press("Control+k"); await page.waitForTimeout(500);
const qs = ["add lunch with Sam tomorrow at 1pm", "asdf qwerty", "schedule dentist friday 10am", "what is overdue?"];
let i = 0;
for (const q of qs) {
  await page.fill(".ai-ask-input", q);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(1500);
  const txt = await page.locator(".ai-card").innerText().catch(() => "(no card)");
  const note = await page.locator(".ai-note").innerText().catch(() => "");
  console.log("Q:", q, "\n  A:", txt.replace(/\n/g, " | "), note ? "\n  NOTE: " + note : "");
  await page.screenshot({ path: `e2e/ai/askb-${i++}.png` });
  if (/Add\b/.test(txt)) { await page.locator(".ai-card button:has-text('Add')").click(); await page.waitForTimeout(1000); console.log(" after add:", await page.locator(".ai-note").innerText().catch(()=>"(none)")); await page.screenshot({ path: `e2e/ai/askb-${i}-added.png` }); }
}
console.log("errors", errors);
await browser.close();
