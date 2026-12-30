import { start } from "./lib.mjs";
const c = await start(); const { page } = c;
await c.nav("Tasks");
const inp = page.locator(".tk-page .tk-new input").first();
await inp.fill("Detail test"); await inp.press("Enter"); await page.waitForTimeout(200);
await page.locator(".tk-row-title",{hasText:"Detail test"}).first().click(); await page.waitForTimeout(400);
await c.shot("detail-open");
const sheet = page.locator(".sheet");
const T = async()=> (await c.tasks()).find(t=>t.title.startsWith("Detail test")||t.title==="Renamed");
// title edit
await sheet.locator(".td-title").fill("Renamed"); 
let t = await T(); console.log("title", t.title);
// status
await sheet.locator("select").nth(0).selectOption("doing"); t=await T(); console.log("status", t.status);
// priority
await sheet.getByRole("button",{name:"Urgent"}).click(); t=await T(); console.log("priority", t.priority);
// due switch
await sheet.getByRole("switch",{name:"Due"}).click(); t=await T(); console.log("due", t.due, t.hasTime);
await sheet.locator("input[type=date]").fill("2026-12-30"); t=await T(); console.log("due date", t.due);
await sheet.getByLabel("Time").check(); t=await T(); console.log("hasTime", t.hasTime, t.due);
await sheet.locator("input[type=datetime-local]").first().fill("2026-12-30T14:30"); t=await T(); console.log("due dt", t.due);
// remind
await sheet.getByRole("switch",{name:"Remind me"}).click(); t=await T(); console.log("remind", t.remind);
// repeat
await sheet.locator("select").nth(1).selectOption("weekly"); t=await T(); console.log("repeats", t.repeats);
await sheet.getByLabel("Daily habit").check(); t=await T(); console.log("habit", t.habit, t.repeats);
await c.shot("detail-habit");
// folder
const opts = await sheet.locator("select").nth(2).locator("option").allInnerTexts(); console.log("folders", opts);
await sheet.locator("select").nth(2).selectOption({index:1}); t=await T(); console.log("folder", t.folder);
// subtasks
const sub = sheet.getByPlaceholder("Add a subtask");
await sub.fill("sub A"); await sub.press("Enter"); await sub.fill("sub B"); await sub.press("Enter");
await sheet.locator(".td-subcheck").first().click(); t=await T(); console.log("subs", JSON.stringify(t.subtasks.map(s=>[s.title,s.done])));
await sheet.locator(".td-x[title=Remove]").last().click(); t=await T(); console.log("subs after remove", t.subtasks.length);
// notes
await sheet.locator(".td-notes").fill("some notes"); t=await T(); console.log("notes", t.notes);
// tags
await sheet.locator(".td-tag",{hasText:"Health"}).click(); t=await T(); console.log("tags", t.tags.length);
const nt = sheet.getByPlaceholder("New tag"); await nt.fill("#fresh"); await nt.press("Enter"); t=await T(); console.log("tags", t.tags.length, (await c.ws()).tags.map(x=>x.name).join());
// links: note new
await sheet.getByRole("button",{name:"Note"}).click(); await page.waitForTimeout(200); await c.shot("detail-notemenu");
await page.getByText("New Note").click(); t=await T(); console.log("linkedNotes", t.linkedNotes.length);
await sheet.getByRole("button",{name:"Event"}).click(); await page.waitForTimeout(200); await c.shot("detail-eventmenu");
await page.keyboard.press("Escape"); console.log("sheet still open after menu esc", await page.locator(".sheet").count());
await c.shot("after-esc"); console.log(await page.locator("input[placeholder^=\"Add a person\"]").count());
const per = sheet.getByPlaceholder("Add a person…"); await per.fill("Jane Doe jane@x.com"); await per.press("Enter"); t=await T(); console.log("people", JSON.stringify(t.people));
await c.shot("detail-full");
// toggle done via ring
await sheet.locator(".td-head .tk-ringbtn").click(); t=await T(); console.log("completed", t.status, t.completed, t.streak);
await sheet.getByRole("button",{name:"Done",exact:true}).click(); await page.waitForTimeout(300);
console.log("sheet closed", await page.locator(".sheet").count()===0);
// reopen & delete
await page.locator(".tk-row-title",{hasText:"Renamed"}).first().click().catch(()=>console.log("row hidden after complete?"));
await page.waitForTimeout(300);
console.log("errors", c.errors);
await c.browser.close();
