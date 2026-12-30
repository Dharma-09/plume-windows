import { start } from "./lib.mjs";
const c = await start(); const { page } = c;
const find = async (title)=> (await c.tasks()).find(t=>t.title===title);
await c.nav("Tasks");
const inb = page.locator(".tk-inbox");
// inbox new task
const ii = inb.locator(".tk-new input"); await ii.fill("inbox one tomorrow 9am"); await ii.press("Enter"); let t=await find("Inbox one"); console.log("inbox add:", t && [t.due,t.hasTime,t.folder]);
// filters
for (const f of ["Tasks","Notes","All"]) { await inb.locator(".seg button",{hasText:f}).click(); await page.waitForTimeout(150); console.log("filter",f,":",(await inb.locator(".tk-inbox-list").innerText()).replace(/\n/g," | ").slice(0,200)); }
await inb.locator(".seg button",{hasText:"Notes"}).click(); await c.shot("inbox-notes");
// click a note line in inbox
await inb.locator(".tk-inbox-list").getByText("Welcome to Plume").first().click(); await page.waitForTimeout(500);
console.log("note opened:", (await page.locator("main").first().innerText()).slice(0,60).replace(/\n/g," | "));
// Complete task from inbox
await c.nav("Tasks"); await inb.locator(".seg button",{hasText:"All"}).click();
await inb.getByLabel("Mark Read something new as done").click(); await page.waitForTimeout(200); console.log("inbox complete toast:", await page.locator(".tk-donetoast").count());
// Recent
await page.getByTitle("Recent").first().click().catch(async()=>{ await page.locator("button[title*=Recent]").first().click(); }); await page.waitForTimeout(400); await c.shot("recent");
console.log("RECENT:", (await page.locator("main").first().innerText()).replace(/\n/g," | ").slice(0,400));
// open a task to make it recent
await c.nav("Tasks"); await page.locator(".tk-page .tk-row-title",{hasText:"Walk for 30"}).click(); await page.keyboard.press("Escape");
await page.getByTitle("Recent").first().click(); await page.waitForTimeout(300);
console.log("RECENT2:", (await page.locator("main").first().innerText()).replace(/\n/g," | ").slice(0,300));
// folder collection
await page.locator("nav").getByText("Work",{exact:true}).first().click(); await page.waitForTimeout(400); await c.shot("folder");
console.log("FOLDER:", (await page.locator("main").first().innerText()).replace(/\n/g," | ").slice(0,300));
const fi = page.locator(".tk-page .tk-new input").first(); await fi.fill("in work folder"); await fi.press("Enter"); t = await find("in work folder"); console.log("folder add:", t.folder);
// tag collection
await page.locator("nav").getByText("Health",{exact:true}).first().click(); await page.waitForTimeout(400); await c.shot("tag");
console.log("TAG:", (await page.locator("main").first().innerText()).replace(/\n/g," | ").slice(0,300));
const ti = page.locator(".tk-page .tk-new input").first(); await ti.fill("tagged new"); await ti.press("Enter"); t = await find("tagged new"); console.log("tag add:", t.tags.length);
await page.getByRole("button",{name:"New Note"}).click(); await page.waitForTimeout(500); console.log("new note in tag:", (await page.locator("main").first().innerText()).slice(0,60).replace(/\n/g," | "));
console.log("errors", c.errors);
await c.browser.close();
