import { start, ok } from "./lib.mjs";
const t = await start(); const { page } = t;
const snap = () => page.evaluate(() => JSON.stringify({ p: JSON.parse(localStorage.getItem("plume.prefs") || "{}"), theme: document.documentElement.dataset.theme }));
await page.keyboard.press("Control+,"); await page.waitForTimeout(400);
const toggled = {};
for (const p of ["General", "Notes & pages", "Calendars", "Meetings", "Plume AI"]) {
  await page.locator(".set-row", { hasText: p }).first().click(); await page.waitForTimeout(400);
  const sw = page.locator(".set-content [role=switch]"); const n = await sw.count();
  for (let i = 0; i < n; i++) {
    const el = sw.nth(i); const label = (await el.getAttribute("aria-label")) || `#${i}`;
    const before = await el.getAttribute("aria-checked"); const s0 = await snap();
    await t.step(`${p}: switch "${label}"`, async () => {
      await el.scrollIntoViewIfNeeded(); await el.click({ timeout: 3000 }); await page.waitForTimeout(150);
      const after = await el.getAttribute("aria-checked"); ok(after !== before, "aria did not flip");
      const s1 = await snap(); ok(s0 !== s1, "prefs storage unchanged");
    });
  }
  const sel = page.locator(".set-content select"); const m = await sel.count();
  for (let i = 0; i < m; i++) {
    const el = sel.nth(i); if (!(await el.isVisible().catch(()=>false)) || (await el.evaluate((e)=>!!e.closest('.set-dim')).catch(()=>true))) { console.log('  skip dimmed select', i); continue; } const opts = await el.locator("option").evaluateAll((o) => o.map((x) => x.value));
    const cur = await el.inputValue({timeout:2000}).catch(()=>null); if (cur===null) continue; const next = opts.find((o) => o !== cur && o !== "");
    if (next === undefined) continue;
    await t.step(`${p}: select #${i} (${cur} -> ${next})`, async () => {
      const s0 = await snap(); await el.scrollIntoViewIfNeeded(); await el.selectOption(next); await page.waitForTimeout(200);
      ok((await el.inputValue()) === next, "value not kept"); ok(s0 !== (await snap()), "storage unchanged");
    });
  }
}
await t.shot("10-after");
const before = await snap();
await page.reload(); await page.waitForSelector(".shell"); await page.waitForTimeout(500);
await t.step("prefs persisted over reload", async () => { ok(before === (await snap())); });
await t.finish();
