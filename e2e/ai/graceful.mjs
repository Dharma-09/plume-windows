import { launch2, URL, txt } from "./util.mjs";
const { browser, ctx, page, errors } = await launch2();
await page.goto(URL, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(1500);
await page.getByText("Plume AI", { exact: true }).first().click(); await page.waitForTimeout(500);
// mic
await page.getByRole("button", { name: "Talk to Plume" }).first().click().catch(async (e) => { console.log("mic locate:", await page.locator(".ai-composer button").allInnerTexts(), await page.locator(".ai-composer button").evaluateAll(b=>b.map(x=>x.getAttribute("aria-label")||x.title))); });
await page.waitForTimeout(800);
console.log("voice hint:", await txt(page, ".ai-hint"), "| composer:", await txt(page, ".ai-composer-wrap"));
// Ollama with no server
await page.getByRole("button", { name: "AI Settings" }).click(); await page.waitForTimeout(500);
await page.getByRole("radio", { name: /Ollama/ }).click(); await page.waitForTimeout(300);
console.log("ollama status:", await txt(page, ".ai-group-caption"));
await page.getByRole("button", { name: "Test", exact: true }).click(); await page.waitForTimeout(2500);
console.log("ollama test:", await txt(page, ".ai-test-result"));
await page.keyboard.press("Escape"); await page.waitForTimeout(300);
await page.fill(".ai-composer-input", "plan my week"); await page.keyboard.press("Enter"); await page.waitForTimeout(3000);
console.log("ollama chat:", await page.locator(".ai-reply-text").allInnerTexts());
// claude without key
await page.getByRole("button", { name: "AI Settings" }).click(); await page.waitForTimeout(500);
await page.getByRole("radio", { name: /Anthropic/ }).click(); await page.waitForTimeout(300);
console.log("claude status:", await txt(page, ".ai-group-caption"), "| Test disabled:", await page.getByRole("button", { name: "Test", exact: true }).isDisabled());
await page.keyboard.press("Escape"); await page.waitForTimeout(300);
await page.getByRole("button", { name: "New chat" }).click();
await page.fill(".ai-composer-input", "plan my week"); await page.keyboard.press("Enter"); await page.waitForTimeout(1500);
console.log("claude nokey chat:", await page.locator(".ai-reply-text").allInnerTexts());
// Claude CLI (not in tauri)
await page.getByRole("button", { name: "AI Settings" }).click(); await page.waitForTimeout(500);
await page.getByRole("radio", { name: /Claude Code/ }).click(); await page.waitForTimeout(1200);
console.log("cli row:", await txt(page, ".ai-pane .row, .ai-pane"));
await page.screenshot({ path: "e2e/ai/g-cli.png" });
// workspace access
await page.getByText("Workspace access", { exact: true }).click(); await page.waitForTimeout(600);
console.log("mcp snippet:", await txt(page, ".ai-snippet"));
await page.locator(".ai-pane select").selectOption({ index: 1 }).catch(()=>{});
await page.locator(".ai-pane [role=switch]").click(); await page.waitForTimeout(300);
console.log("mcp snippet edit:", await txt(page, ".ai-snippet"));
await page.getByRole("button", { name: /Copy/ }).first().click().catch(()=>{});
await page.screenshot({ path: "e2e/ai/g-mcp.png" });
console.log("errors", errors);
await browser.close();
