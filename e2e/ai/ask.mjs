import { launch2, URL } from "./util.mjs";
const { browser, page, errors } = await launch2();
await page.goto(URL); await page.waitForTimeout(2000);
await page.keyboard.press("Control+k"); await page.waitForTimeout(500);
const qs = ["What's on tomorrow?", "When am I free Friday for an hour?", "Next call", "How busy is this week?", "When is my dentist?", "I have a meeting tomorrow with Jam at 3", "Remind me to call mum Sunday 6pm", "add lunch with Sam tomorrow at 1pm", "asdf qwerty"];
let i = 0;
for (const q of qs) {
  await page.fill(".ai-ask-input", q);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(900);
  const txt = await page.locator(".ai-card").innerText().catch(() => "(no card)");
  const note = await page.locator(".ai-note").innerText().catch(() => "");
  console.log("Q:", q, "\n  A:", txt.replace(/\n/g, " | "), note ? "\n  NOTE: " + note : "");
  await page.screenshot({ path: `e2e/ai/ask-${i++}.png` });
}
console.log("errors", errors);
await browser.close();
