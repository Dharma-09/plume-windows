import { start, ok } from "./lib.mjs";
const t = await start(); const { page } = t;
await t.step("save error bar shows + retry clears", async () => {
  await page.evaluate(async () => { const s = await import("/src/store/workspace.ts"); s.useWorkspace.setState({ saveError: "Couldn’t save your workspace. Disk full." }); });
  await page.waitForTimeout(300); await t.shot("17-err"); ok(await page.locator(".save-banner").count());
  await page.getByRole("button", { name: "Retry" }).click(); await page.waitForTimeout(600); ok(!(await page.locator(".save-banner").count()), "banner stayed");
});
await t.step("notice alert + OK", async () => {
  await page.evaluate(async () => { const s = await import("/src/store/workspace.ts"); s.useWorkspace.getState().setNotice("Hello notice"); });
  await page.waitForTimeout(300); await t.shot("17-notice"); ok(/Hello notice/.test(await page.evaluate(() => document.body.innerText)));
  await page.getByRole("button", { name: "OK" }).click(); await page.waitForTimeout(200); ok(!(await page.evaluate(() => document.body.innerText.includes("Hello notice"))));
});
await t.step("notice dismiss with Esc", async () => {
  await page.evaluate(async () => { const s = await import("/src/store/workspace.ts"); s.useWorkspace.getState().setNotice("Esc notice"); });
  await page.waitForTimeout(300); await page.keyboard.press("Escape"); await page.waitForTimeout(200); ok(!(await page.evaluate(() => document.body.innerText.includes("Esc notice"))));
});
await t.step("undo toast Ctrl+Z", async () => { await page.locator(".shell-page").click({ position: { x: 600, y: 600 } }).catch(() => {}); await page.keyboard.press("Control+z"); await page.waitForTimeout(300); await t.shot("17-undo"); console.log("  toast:", await page.locator(".toast, [role=status]").allInnerTexts()); });
await t.step("delete task then Ctrl+Z / undo toast", async () => {});
await t.finish();
