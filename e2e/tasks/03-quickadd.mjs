import { start } from "./lib.mjs";
const c = await start(); const { page } = c;
await c.nav("Tasks");
const inp = page.locator(".tk-page .tk-new input").first();
for (const t of ["buy milk tomorrow 6pm !! #errands", "pay rent on 5th", "dentist next monday", "ship it !!!", "plain task", "#solo", "write report in 3 days", "gym every day"]) { await inp.fill(t); await inp.press("Enter"); await page.waitForTimeout(150); }
const ts = (await c.tasks());
for (const t of ts) console.log(JSON.stringify({title:t.title,due:t.due,hasTime:t.hasTime,p:t.priority,tags:t.tags?.length,remind:t.remind,repeat:t.repeat,status:t.status}));
await c.shot("tasks-quickadd");
console.log(c.errors);
await c.browser.close();
