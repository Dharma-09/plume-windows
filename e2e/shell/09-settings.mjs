import { start, ok } from "./lib.mjs";
const t = await start(); const { page } = t;
const prefs = () => page.evaluate(() => localStorage.getItem("plume.prefs") || "{}");
await page.keyboard.press("Control+,"); await page.waitForTimeout(400);
const panes = ["Profile", "General", "Notes & pages", "Calendars", "Accounts", "Meetings", "Workspace", "Connections", "Plume AI", "Licence", "Report a Bug", "About"];
for (const p of panes) {
  await t.step("render " + p, async () => {
    await page.locator(".set-row", { hasText: p }).first().click(); await page.waitForTimeout(500);
    const h = await page.locator(".set-content").first().innerText();
    ok(h.length > 20, "empty pane");
    await t.shot("09-" + p.replace(/\W+/g, "_"));
    const sw = await page.locator(".set-content [role=switch]").count(), sel = await page.locator(".set-content select").count(), inp = await page.locator(".set-content input").count(), btn = await page.locator(".set-content button").count();
    console.log(`  ${p}: switches=${sw} selects=${sel} inputs=${inp} buttons=${btn}`);
  });
}
await t.finish();
