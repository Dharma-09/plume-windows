import { launch2, URL, txt } from "./util.mjs";
const { browser, ctx, page, errors } = await launch2();
const hdr = { "access-control-allow-origin": "*", "content-type": "application/json" };
const bodies = [];
await page.route("http://mock.test/**", async (route) => {
  const req = route.request();
  if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { ...hdr, "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
  const body = JSON.parse(req.postData() || "{}"); bodies.push(body);
  const all = JSON.stringify(body.messages);
  let content = "Model says hi.";
  if (/Summarize the matching excerpts/.test(all)) content = "SUMMARY of excerpts.";
  else if (/calendar assistant/.test(all)) content = "MODEL ANSWER about schedule.";
  else if (/turn one sentence into a calendar entry/.test(all)) content = JSON.stringify({ kind: "event", title: "Model Event", start: new Date(Date.now() + 2 * 86400000).toISOString(), end: null, allDay: false, location: null, alertMinutes: null });
  route.fulfill({ status: 200, headers: hdr, body: JSON.stringify({ choices: [{ message: { role: "assistant", content } }] }) });
});
await page.addInitScript(() => {
  localStorage.setItem("plume.secret.openAI", "sk-x");
});
await page.goto(URL, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(1500);
// configure through prefs: use UI quickly
await page.getByText("Plume AI", { exact: true }).first().click();
await page.getByRole("button", { name: "AI Settings" }).click(); await page.waitForTimeout(600);
await page.getByRole("radio", { name: /OpenAI/ }).click();
await page.locator("input[placeholder='https://api.openai.com/v1']").fill("http://mock.test/v1"); await page.keyboard.press("Enter");
await page.locator("input[placeholder='gpt-4o-mini']").fill("m1"); await page.keyboard.press("Enter"); await page.waitForTimeout(600);
console.log("status:", await txt(page, ".ai-group-caption"));
// calendar defaults controls
const sel = page.locator(".ai-pane select"); console.log("pane selects:", await sel.count());
await sel.nth(0).selectOption({ label: "1 hour" }); await sel.nth(1).selectOption({ index: 0 });
await page.locator(".ai-pane [role=switch]").first().click();
await page.screenshot({ path: "e2e/ai/more-0.png" });
await page.locator(".ai-pane").evaluate((el) => el.scrollTo(0, 99999)); await page.waitForTimeout(200);
await page.keyboard.press("Escape"); await page.waitForTimeout(400);
// Ask sheet w/ model
await page.keyboard.press("Control+k"); await page.waitForTimeout(500);
await page.fill(".ai-ask-input", "What's on tomorrow?"); await page.keyboard.press("Enter"); await page.waitForTimeout(2000);
console.log("ask model:", await txt(page, ".ai-card"), "| status:", await txt(page, ".ai-status"));
await page.fill(".ai-ask-input", "dentist next week at 4pm"); await page.keyboard.press("Enter"); await page.waitForTimeout(2000);
console.log("ask add via model:", await txt(page, ".ai-card"));
await page.keyboard.press("Escape");
// Planner search summarize
await page.keyboard.press("Control+j"); await page.waitForTimeout(800);
console.log("ctrl+j planner:", await page.locator(".ai-planner").count());
await page.getByText("Search", { exact: true }).first().click(); await page.waitForTimeout(400);
await page.locator(".ai-search-field").fill("welcome"); await page.waitForTimeout(1200);
await page.getByRole("button", { name: /Summarize first/ }).click(); await page.waitForTimeout(1500);
console.log("summary:", await txt(page, ".ai-summary"));
await page.screenshot({ path: "e2e/ai/more-1.png" });
// click result opens note
await page.locator(".ai-result-title").first().click(); await page.waitForTimeout(800);
console.log("note open title:", await page.locator(".note-title, h1").first().innerText().catch(()=>"?"));
// Home bar -> planner prompt
await page.getByText("Home", { exact: true }).first().click(); await page.waitForTimeout(600);
await page.locator("text=Ask Plume AI, or jot something down…").first().click().catch(()=>{});
await page.waitForTimeout(500);
await page.screenshot({ path: "e2e/ai/more-2.png" });
console.log("errors", errors);
await browser.close();
