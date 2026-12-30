import { start } from "./lib.mjs";
const c = await start(); const { page } = c;
const find = async (title)=> (await c.tasks()).find(t=>t.title===title);
const body = async()=> (await page.locator("main").first().innerText().catch(()=>"")).replace(/\n/g," | ");
// ---- Today
await c.nav("Today"); await c.shot("today");
console.log("TODAY:", (await body()).slice(0,400));
const tin = page.locator(".tk-page .tk-new input").first();
await tin.fill("today added !!"); await tin.press("Enter"); await page.waitForTimeout(200);
let t = await find("today added"); console.log("today add:", t && t.due, t && t.priority);
// strip: click next day
await page.getByTitle("Next day").click(); await page.waitForTimeout(300);
console.log("next day title:", await page.locator(".tk-title").innerText(), await page.locator(".tk-detail").innerText());
await tin.fill("tomorrow task"); await tin.press("Enter"); t = await find("tomorrow task"); console.log("tmrw due:", t.due);
await page.getByTitle("Previous day").click(); await page.getByTitle("Previous day").click(); await page.waitForTimeout(200);
console.log("yesterday:", await page.locator(".tk-title").innerText());
await page.locator(".tk-head-tools button.btn",{hasText:"Today"}).click(); await page.waitForTimeout(200);
console.log("back to", await page.locator(".tk-title").innerText());
await page.locator(".tk-strip-day").nth(8).click(); await page.waitForTimeout(200); console.log("strip click ->", await page.locator(".tk-title").innerText());
await page.locator(".tk-head-tools button.btn",{hasText:"Today"}).click();
// new event button
await page.getByRole("button",{name:/New event/}).click(); await page.waitForTimeout(400); await c.shot("today-newevent");
console.log("add event sheet:", (await page.locator(".sheet, [role=dialog]").first().innerText().catch(()=>"NONE")).slice(0,200).replace(/\n/g," | "));
await page.keyboard.press("Escape");
// ---- Upcoming
await page.getByRole("button",{name:"Upcoming"}).click(); await page.waitForTimeout(300); await c.shot("upcoming");
console.log("UPCOMING groups:", await page.locator(".tk-dayhead").count());
// drag a task between days
const src = page.locator(".tk-group").filter({hasText:"Tomorrow"}).locator(".tk-row").first();
const dstHead = page.locator(".tk-dayhead").nth(3);
const dst = page.locator(".tk-group.tk-drop").nth(3);
console.log("drag src text", await src.innerText().catch(()=>"none"));
await src.dragTo(dst); await page.waitForTimeout(300);
t = await find("tomorrow task"); console.log("after drag due:", t.due);
await c.shot("upcoming-dragged");
console.log("errors", c.errors);
await c.browser.close();
