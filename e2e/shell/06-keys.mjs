import { start, ok } from "./lib.mjs";
const t = await start(); const { page } = t;
const on = () => page.evaluate(() => document.querySelector(".sb-row.on .title")?.textContent || "");
const txt = () => page.evaluate(() => document.querySelector(".shell-page")?.innerText.slice(0, 200) || "");
const pr = async (k) => { await page.keyboard.press(k); await page.waitForTimeout(350); };
await page.locator(".shell").click({ position: { x: 700, y: 400 } });
for (const [k, exp] of [["Control+1", "Today"], ["Control+2", "Today"], ["Control+3", "Calendar"], ["Control+4", "Notes"], ["Control+5", "Tasks"]]) {
  await t.step(k, async () => { if (exp==="Notes") await page.locator(".sb-row",{hasText:"Today"}).first().click(); await pr(k); const o = await on(); ok(o === exp, `on=${o}`); });
}
await t.step("Ctrl+2 shows Upcoming tab", async () => { await pr("Control+2"); await t.shot("06-upcoming"); });
await t.step("Ctrl+R toggles tasks/today", async () => { await pr("Control+5"); await pr("Control+r"); ok(await on() === "Today"); await pr("Control+r"); ok(await on() === "Tasks"); });
await t.step("Ctrl+J planner", async () => { await pr("Control+j"); ok(await on() === "Plume AI"); });
await t.step("Ctrl+K ask sheet", async () => { await pr("Control+k"); await t.shot("06-ask"); ok(await page.locator(".scrim, [role=dialog]").count()); await pr("Escape"); ok(!(await page.locator(".scrim").count()), "ask sheet not closed by Esc"); });
await t.step("Ctrl+/ shortcuts sheet", async () => { await pr("Control+/"); await t.shot("06-shortcuts"); ok(/shortcut/i.test(await page.evaluate(() => document.body.innerText))); await pr("Escape"); ok(!(await page.locator(".scrim").count()), "shortcuts not closed"); });
await t.step("Ctrl+, settings", async () => { await pr("Control+,"); ok(await page.locator(".set-page").count()); await pr("Escape"); ok(!(await page.locator(".set-page").count())); });
await t.step("Ctrl+\\ sidebar", async () => { await pr("Control+\\"); ok(await page.locator(".rail").count()); await pr("Control+\\"); ok(await page.locator(".sb").count()); });
await t.step("Ctrl+N new page", async () => { const n = await page.locator(".sb-list .sb-row").count(); await pr("Control+n"); ok(await page.locator(".sb-list .sb-row").count() === n + 1); });
await t.step("Ctrl+Alt+N new page", async () => { const n = await page.locator(".sb-list .sb-row").count(); await pr("Control+Alt+n"); ok(await page.locator(".sb-list .sb-row").count() === n + 1); });
await t.step("Ctrl+N in calendar = new event", async () => { await pr("Control+3"); await pr("Control+n"); await t.shot("06-newevent"); ok(await page.locator(".scrim, [role=dialog]").count()); await pr("Escape"); });
await t.step("Calendar Ctrl+1..6 modes", async () => { for (const k of ["1","2","3","4","5","6"]) { await pr("Control+"+k); } await t.shot("06-agenda"); await pr("Control+3"); await t.shot("06-month"); });
await t.step("Ctrl+F search", async () => { await page.locator(".sb-row",{hasText:"Notes"}).first().click(); await pr("Control+f"); ok(await page.locator(".wsearch").count()); await page.keyboard.type("walk"); await page.waitForTimeout(300); await t.shot("06-search"); ok(/Walk for 30/.test(await page.evaluate(() => document.querySelector(".wsearch").innerText))); });
await t.step("search click task opens detail", async () => { await page.locator(".wline", { hasText: "Walk for" }).click(); await page.waitForTimeout(300); ok(await page.locator("[role=dialog], .sheet").count()); await pr("Escape"); });
await t.step("search Esc exits", async () => { await pr("Escape"); ok(!(await page.locator(".wsearch").count())); });
await t.step("search notes + nothing + Done", async () => { await pr("Control+f"); await page.keyboard.type("zzzzqq"); ok(/Nothing matches/.test(await page.evaluate(() => document.querySelector(".wsearch").innerText))); await page.locator(".wsearch-bar button", { hasText: "Done" }).click(); ok(!(await page.locator(".wsearch").count())); });
await t.step("search note result opens note", async () => { await pr("Control+f"); await page.keyboard.type("welcome"); await page.locator(".wline", { hasText: "Welcome to Plume" }).first().click(); await page.waitForTimeout(400); ok(!(await page.locator(".wsearch").count())); });
await t.step("search in input: Ctrl+F while editing", async () => { await page.locator("[contenteditable=true]").first().click(); await pr("Control+f"); console.log("   search opened from editor:", await page.locator(".wsearch").count()); await pr("Escape"); });
await t.step("Ctrl+Z nothing to undo toast", async () => { await page.locator(".shell").click({ position: { x: 5, y: 5 } }).catch(()=>{}); await pr("Control+z"); await t.shot("06-undo"); });
await t.step("Ctrl+Shift+? ignored", async () => { await pr("Control+Shift+p"); ok(!(await page.locator(".pal").count())); });
await t.finish();
