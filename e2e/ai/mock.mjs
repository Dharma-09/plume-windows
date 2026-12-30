import { launch2, URL, txt } from "./util.mjs";
const { browser, page, errors } = await launch2();
const reqs = [];
const day = (n) => { const d = new Date(Date.now() + n * 86400000); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };
await page.route("http://mock.test/**", async (route) => {
  const req = route.request();
  if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
  const body = JSON.parse(req.postData() || "{}");
  reqs.push({ auth: req.headers()["authorization"], url: req.url(), n: body.messages?.length, tools: body.tools?.length, last: body.messages?.at(-1) });
  const hdr = { "access-control-allow-origin": "*", "content-type": "application/json" };
  const last = body.messages.at(-1);
  const user = [...body.messages].reverse().find((m) => m.role === "user")?.content ?? "";
  const reply = (message) => route.fulfill({ status: 200, headers: hdr, body: JSON.stringify({ choices: [{ message }] }) });
  if (/401test/.test(user)) return route.fulfill({ status: 401, headers: hdr, body: JSON.stringify({ error: { message: "bad key" } }) });
  if (/slowtest/.test(user)) { await new Promise((r) => setTimeout(r, 6000)); return reply({ role: "assistant", content: "late" }); }
  if (!body.tools && /hello from plume/i.test(JSON.stringify(body.messages))) return reply({ role: "assistant", content: "Hello from the mock model!" });
  if (last.role === "tool") {
    const outs = body.messages.filter((m) => m.role === "tool").map((m) => m.content);
    return reply({ role: "assistant", content: "FINAL: tools said " + outs.map((o) => o.slice(0, 60)).join(" || ") });
  }
  if (/multitool/.test(user)) return reply({ role: "assistant", content: null, tool_calls: [
    { id: "c1", type: "function", function: { name: "create_task", arguments: JSON.stringify({ title: "Buy milk mock", due: day(1) }) } },
    { id: "c2", type: "function", function: { name: "create_event", arguments: JSON.stringify({ title: "Mock standup", start: day(2) + "T09:30" }) } },
    { id: "c3", type: "function", function: { name: "bogus_tool", arguments: "{}" } },
  ] });
  if (/plain/.test(user)) return reply({ role: "assistant", content: "Plain mock answer." });
  return reply({ role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "get_day", arguments: JSON.stringify({ date: day(0) }) } }] });
});
await page.goto(URL, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(2000);
await page.getByText("Plume AI", { exact: true }).first().click(); await page.waitForTimeout(600);
await page.getByRole("button", { name: "AI Settings" }).click(); await page.waitForTimeout(800);
await page.screenshot({ path: "e2e/ai/set-1.png" });
console.log("pane:", await txt(page, ".ai-pane"));
await page.getByRole("radio", { name: /OpenAI/ }).click(); await page.waitForTimeout(500);
await page.screenshot({ path: "e2e/ai/set-2.png" });
console.log("status:", await txt(page, ".ai-group-caption"));
await page.locator("input[placeholder='https://api.openai.com/v1']").fill("http://mock.test/v1");
await page.locator("input[placeholder='gpt-4o-mini']").fill("mock-model"); await page.keyboard.press("Enter");
await page.locator("input[aria-label='API key']").fill("sk-test-123"); await page.keyboard.press("Enter"); await page.waitForTimeout(600);
console.log("saved msg/status:", await txt(page, ".ai-group-caption"), "| key placeholder:", await page.locator("input[aria-label='API key']").getAttribute("placeholder"));
await page.getByRole("button", { name: "Test", exact: true }).click(); await page.waitForTimeout(1500);
console.log("test result:", await txt(page, ".ai-test-result"));
await page.screenshot({ path: "e2e/ai/set-3.png" });
// persistence
await page.reload({ waitUntil: "domcontentloaded" }); await page.waitForTimeout(2000);
await page.getByText("Plume AI", { exact: true }).first().click(); await page.waitForTimeout(600);
console.log("after reload provider chip:", await txt(page, ".ai-provider"), "| foot:", await txt(page, ".ai-composer-foot"));
const send = async (t, wait = 2500) => { await page.fill(".ai-composer-input", t); await page.keyboard.press("Enter"); await page.waitForTimeout(wait); };
await send("plain question");
await send("summarize my day");
await page.screenshot({ path: "e2e/ai/mock-1.png" });
await send("multitool please", 3000);
await page.screenshot({ path: "e2e/ai/mock-2.png" });
console.log("replies:", await page.locator(".ai-reply").allInnerTexts());
await send("401test", 2500);
console.log("err reply:", await page.locator(".ai-reply-text.bad").allInnerTexts());
await send("slowtest", 800);
console.log("busy stop button:", await page.getByRole("button", { name: "Stop" }).count());
await page.screenshot({ path: "e2e/ai/mock-busy.png" });
await page.getByRole("button", { name: "Stop" }).click(); await page.waitForTimeout(800);
console.log("after stop last reply:", (await page.locator(".ai-reply-text").allInnerTexts()).at(-1));
console.log("reqs:", JSON.stringify(reqs.map(r => ({ auth: r.auth, url: r.url, n: r.n, tools: r.tools }))));
// verify task and event exist
await page.getByText("Tasks", { exact: true }).first().click(); await page.waitForTimeout(800);
console.log("task visible:", await page.getByText("Buy milk mock").count());
console.log("errors", errors);
await browser.close();
