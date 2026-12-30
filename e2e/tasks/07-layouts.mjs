import { start } from "./lib.mjs";
const c = await start(); const { page } = c;
const find = async (title)=> (await c.tasks()).find(t=>t.title===title);
await c.nav("Tasks");
// ---- Board
await page.locator(".seg button",{hasText:"Board"}).click(); await page.waitForTimeout(300); await c.shot("board");
console.log("columns:", await page.locator(".tk-column-head").allInnerTexts());
// add in column "Backlog"
const bl = page.locator(".tk-column").nth(0).locator("input");
await bl.fill("backlog item"); await bl.press("Enter"); let t = await find("backlog item"); console.log("board add status:", t.status);
// drag to In Progress
await page.locator(".tk-column").nth(0).locator(".tk-row",{hasText:"backlog item"}).dragTo(page.locator(".tk-column").nth(2)); await page.waitForTimeout(200);
t = await find("backlog item"); console.log("after drag to doing:", t.status);
await page.locator(".tk-column").nth(2).locator(".tk-row",{hasText:"backlog item"}).dragTo(page.locator(".tk-column").nth(3)); await page.waitForTimeout(300);
t = await find("backlog item"); console.log("after drag to done:", t.status, t.completed);
await page.locator(".tk-column").nth(3).locator(".tk-row",{hasText:"backlog item"}).dragTo(page.locator(".tk-column").nth(1)); await page.waitForTimeout(300);
t = await find("backlog item"); console.log("done -> todo:", t.status, t.completed);
await c.shot("board2");
console.log("board has inbox panel:", await page.locator(".tk-inbox").count());
// ---- Calendar
await page.locator(".seg button",{hasText:"Calendar"}).click(); await page.waitForTimeout(300); await c.shot("month");
console.log("month head:", await page.locator(".tk-month-head .t").innerText(), "cells", await page.locator(".tk-cell").count(), "inbox", await page.locator(".tk-inbox").count());
// drag Plan the week from today to 28
const cell28 = page.locator(".tk-cell:not(.out)").filter({has: page.locator(".tk-cell-n",{hasText:/^28$/})});
await page.locator(".tk-cell-task",{hasText:"Plan the week"}).dragTo(cell28); await page.waitForTimeout(300);
t = await find("Plan the week"); console.log("month drag due:", t.due);
// double click day -> new task
await page.locator(".tk-cell:not(.out)").filter({has: page.locator(".tk-cell-n",{hasText:/^30$/})}).dblclick({position:{x:40,y:50}}); await page.waitForTimeout(400);
console.log("dblclick sheet:", await page.locator(".sheet").count(), (await c.tasks()).filter(t=>t.title==="New task").map(t=>t.due));
await c.shot("month-dbl");
await page.keyboard.press("Escape");
// prev/next month
await page.getByTitle("Next month").click(); console.log("next:", await page.locator(".tk-month-head .t").innerText());
await page.getByTitle("Previous month").click(); await page.getByTitle("Previous month").click(); console.log("prev:", await page.locator(".tk-month-head .t").innerText());
await page.locator(".tk-month-head button",{hasText:"Today"}).click(); console.log("today:", await page.locator(".tk-month-head .t").innerText());
// click a cell task opens detail
await page.locator(".tk-cell-task",{hasText:"New task"}).first().click(); await page.waitForTimeout(300); console.log("cell task click sheet", await page.locator(".sheet").count());
await page.keyboard.press("Escape");
// layout persistence after reload?
await page.reload(); await page.waitForTimeout(1200); console.log("after reload", (await page.locator("main").first().innerText()).slice(0,60).replace(/\n/g," | "));
console.log("errors", c.errors); await c.browser.close();
console.log("errors", c.errors);
await c.browser.close();
