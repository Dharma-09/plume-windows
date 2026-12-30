import { start } from "./lib.mjs";
const c = await start(); const { page } = c;
const find = async (title)=> (await c.tasks()).find(t=>t.title===title);
await c.nav("Tasks");
const inp = page.locator(".tk-page .tk-new input").first();
await inp.fill("chore today"); await inp.press("Enter");
await page.locator(".tk-page .tk-row-title",{hasText:"chore"}).click();
const sheet = page.locator(".sheet");
await sheet.locator("select").nth(1).selectOption("weekly");
await sheet.getByRole("switch",{name:"Due"}).count();
let t = await find("Chore"); console.log("before", t.due, t.repeats);
await sheet.getByPlaceholder("Add a subtask").fill("s1"); await sheet.getByPlaceholder("Add a subtask").press("Enter");
await sheet.locator(".td-subcheck").click();
await sheet.getByRole("button",{name:"Done",exact:true}).click();
await page.getByLabel("Mark Chore as done").first().click(); await page.waitForTimeout(300);
t = await find("Chore"); console.log("after complete: due", t.due, "status", t.status, "completed", t.completed, "subs done:", t.subtasks.map(s=>s.done));
console.log("toast:", await page.locator(".tk-donetoast").count());
// habit
await page.locator(".tk-page .tk-row-title",{hasText:"Walk for 30"}).click();
await page.waitForTimeout(200); await sheet.locator("input[type=checkbox]").first().isChecked().catch(()=>{});
await page.keyboard.press("Escape");
await page.getByLabel("Mark Walk for 30 minutes as done").first().click(); await page.waitForTimeout(300);
t = await find("Walk for 30 minutes"); console.log("habit done: streak", t.streak, "due", t.due);
await page.locator(".tk-page .tk-row-title",{hasText:"Walk for 30"}).click(); await c.shot("habit-streak"); console.log("detail streak text:", await sheet.locator(".td-streak").innerText().catch(()=>"none")); await page.keyboard.press("Escape");
// dark
await page.evaluate(()=>document.documentElement.setAttribute("data-theme","dark")); await page.waitForTimeout(300); await c.shot("dark-tasks");
await page.locator(".seg button",{hasText:"Board"}).click(); await page.waitForTimeout(200); await c.shot("dark-board");
await page.locator(".tk-row-title").first().click(); await page.waitForTimeout(300); await c.shot("dark-detail"); await page.keyboard.press("Escape");
await c.nav("Home"); await c.shot("dark-home");
// narrow
await page.setViewportSize({width:760,height:600}); await page.waitForTimeout(300); await c.shot("narrow-home");
await c.nav("Tasks"); await page.waitForTimeout(300); await c.shot("narrow-tasks");
console.log("hscroll:", await page.evaluate(()=>document.documentElement.scrollWidth > innerWidth));
console.log("errors", c.errors);
await c.browser.close();
