import { start } from "./lib.mjs";
const c = await start(); const { page } = c;
const find = async (title)=> (await c.tasks()).find(t=>t.title===title);
await c.nav("Tasks");
// drag inbox-panel "Read something new" to list Today group
await page.locator(".tk-inbox .tk-row",{hasText:"Read something new"}).dragTo(page.locator(".tk-page-body .tk-group").filter({hasText:"Today"}).first()); await page.waitForTimeout(300);
let t = await find("Read something new"); console.log("to today:", t.due);
// drag Plan the week to No date
await page.locator(".tk-page-body .tk-row",{hasText:"Plan the week"}).dragTo(page.locator(".tk-page-body .tk-group").filter({hasText:"No date"}).first()).catch(e=>console.log("no no-date group now", e.message.slice(0,60)));
await page.waitForTimeout(300); t = await find("Plan the week"); console.log("plan due:", t.due);
await c.shot("listdnd");
console.log("errors", c.errors); await c.browser.close();
