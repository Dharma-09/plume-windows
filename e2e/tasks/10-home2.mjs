import { start } from "./lib.mjs";
const c = await start(); const { page } = c;
const ta = page.locator(".hm-capture textarea");
const d = new Date(Date.now()+40*60000); const hh = d.getHours()%12||12; const ap = d.getHours()>=12?"pm":"am"; const mm=String(d.getMinutes()).padStart(2,"0");
await ta.fill(`Lunch with Sam today at ${hh}:${mm}${ap} https://meet.google.com/abc-defg-hij`); await ta.press("Enter"); await page.waitForTimeout(1000);
await c.nav("Home"); await page.waitForTimeout(500);
await c.shot("home-event");
console.log((await page.locator(".hm").innerText()).replace(/\n/g," | ").slice(0,700));
// take notes
const tn = page.getByRole("button",{name:/Take notes|Open notes/}).first();
if (await tn.count()) { await tn.click(); await page.waitForTimeout(700); console.log("take notes ->", (await page.locator("main").first().innerText()).slice(0,200).replace(/\n/g," | ")); await c.shot("home-meetingnotes"); }
await c.nav("Home"); await page.waitForTimeout(400);
console.log("meeting card:", (await page.locator(".hm-card",{hasText:"Meeting notes"}).innerText()).replace(/\n/g," | "));
await page.locator(".hm-sched").first().click(); await page.waitForTimeout(400); await c.shot("home-inspect");
console.log("inspect:", (await page.locator(".sheet, [role=dialog], aside").last().innerText().catch(()=>"?")).slice(0,200).replace(/\n/g," | "));
await page.keyboard.press("Escape");
// home task row: complete + open
await c.nav("Home");
await page.locator(".hm-tasks .tk-row-title").first().click(); await page.waitForTimeout(300); console.log("home task click -> sheet", await page.locator(".sheet").count()); await page.keyboard.press("Escape");
await page.locator(".hm-card",{hasText:"Tasks"}).getByLabel(/Mark Plan the week as done/).click(); await page.waitForTimeout(300);
console.log("home task toast", await page.locator(".tk-donetoast").count(), "row struck", await page.locator(".hm-tasks .tk-row.done").count());
await c.shot("home-done");
await page.waitForTimeout(3500); console.log("after 3.5s rows:", await page.locator(".hm-tasks .tk-row").count());
// card links
for (const [txt, expect] of [["All tasks","Tasks"],["Calendar","Calendar"],["Library","Library"]]) { await c.nav("Home"); await page.locator(".hm-more",{hasText:txt}).first().click(); await page.waitForTimeout(300); console.log("more",txt,"->",(await page.locator("main").first().innerText()).slice(0,30).replace(/\n/g," | ")); }
// shift+enter newline, empty
await c.nav("Home"); await ta.click(); await ta.fill("line1"); await ta.press("Shift+Enter"); await ta.type("line2"); console.log("multi:", JSON.stringify(await ta.inputValue()));
await ta.fill("   "); await ta.press("Enter"); console.log("blank enter no-op, tools hidden:", await page.locator(".hm-capture-tools").count()===0);
console.log("errors", c.errors);
await c.browser.close();
