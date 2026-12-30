import { start } from "./lib.mjs";
const c = await start(); const { page } = c;
const find = async (title)=> (await c.tasks()).find(t=>t.title===title);
await c.nav("Tasks");
await page.locator(".tk-page .tk-new input").first().fill("Walk 2"); await page.keyboard.press("Enter");
// complete + toast + undo
await page.getByRole("main").getByLabel("Mark Walk 2 as done").click();
await page.waitForTimeout(300); await c.shot("list-done-toast");
console.log("toast:", await page.locator(".tk-donetoast").innerText().catch(()=>"NONE"));
let t = await find("Walk 2"); console.log("done:", t.status, t.completed, "streak", t.streak, "due", t.due);
await page.locator(".tk-donetoast button").click(); await page.waitForTimeout(300);
t = await find("Walk 2"); console.log("undo:", t.status, t.completed, t.streak, t.due);
// ctrl+z path
await page.getByRole("main").getByLabel("Mark Read something new as done").click(); await page.waitForTimeout(200);
await page.mouse.click(600,600); await page.keyboard.press("Control+z"); await page.waitForTimeout(300);
t = await find("Read something new"); console.log("ctrl+z undo:", t.status);
// toast disappears after 3s
await page.getByRole("main").getByLabel("Mark Read something new as done").click(); await page.waitForTimeout(3600);
console.log("toast gone:", await page.locator(".tk-donetoast").count()===0);
await c.shot("list-after-done");
console.log("Done section:", await page.getByText("Done",{exact:true}).count());
// context menu
await page.locator(".tk-row-title",{hasText:"Plan the week"}).first().click({button:"right"}); await page.waitForTimeout(200); await c.shot("list-ctx");
console.log("menu:", (await page.locator(".popover").innerText()).replace(/\n/g,"|"));
await page.locator(".popover").getByText("Tomorrow",{exact:true}).click(); await page.waitForTimeout(300);
t = await find("Plan the week"); console.log("moved:", t.due);
await page.locator(".tk-row-title",{hasText:"Plan the week"}).first().click({button:"right"});
await page.locator(".popover").getByText("Urgent",{exact:true}).click(); t=await find("Plan the week"); console.log("prio", t.priority);
await page.locator(".tk-row-title",{hasText:"Plan the week"}).first().click({button:"right"});
await page.locator(".popover").getByText("Work").click(); t=await find("Plan the week"); console.log("folder", t.folder);
await page.locator(".tk-row-title",{hasText:"Plan the week"}).first().click({button:"right"});
await page.locator(".popover").getByText("Delete Task").click(); t=await find("Plan the week"); console.log("deleted", !t);
await c.shot("list-final");
// reload persistence
await page.reload(); await page.waitForTimeout(1500);
console.log("after reload tasks:", (await c.tasks()).map(t=>t.title+":"+t.status).join(", "));
console.log("errors", c.errors);
await c.browser.close();
