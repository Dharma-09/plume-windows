import { launch, URL } from "../helpers.mjs";
const { browser, ctx, page, errors } = await launch();
await ctx.addInitScript(() => { window.__notes = []; window.Notification = class { constructor(t,o){ window.__notes.push([t,o&&o.body]); } static requestPermission(){ return Promise.resolve("granted"); } static get permission(){ return "granted"; } }; });
await page.goto(URL); await page.waitForTimeout(1500);
// startup path: craft workspace
const ws = JSON.parse(await page.evaluate(()=>localStorage.getItem("plume.workspace")));
console.log("seed keys ok", !!ws.tasks);
const t0 = ws.tasks[2]; t0.title = "ring at startup"; t0.remind = new Date(Date.now()+6000).toISOString();
await page.evaluate((j)=>{ localStorage.setItem("plume.workspace", j); localStorage.setItem("plume.workspace.m", String(Date.now())); }, JSON.stringify(ws));
await page.reload(); await page.waitForTimeout(9000); console.log("startup notes:", JSON.stringify(await page.evaluate(()=>window.__notes)));
console.log("startup notes:", JSON.stringify(await page.evaluate(()=>window.__notes)));
// live path via UI
await page.locator("aside, nav").first().getByText("Tasks",{exact:true}).first().click();
const inp = page.locator(".tk-page .tk-new input").first(); await inp.fill("live remind"); await inp.press("Enter");
await page.locator(".tk-row-title",{hasText:"live remind"}).first().click(); await page.waitForTimeout(300);
const sheet = page.locator(".sheet");
const d = new Date(Date.now()+75000); const p=n=>String(n).padStart(2,"0");
const v = `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
await sheet.getByRole("switch",{name:"Remind me"}).click();
await sheet.locator("input[type=datetime-local]").fill(v);
console.log("set remind", v, "now", new Date().toTimeString().slice(0,8));
await sheet.getByRole("button",{name:"Done",exact:true}).click();
await page.waitForTimeout(800);
console.log("stored remind:", JSON.stringify((JSON.parse(await page.evaluate(()=>localStorage.getItem("plume.workspace"))).tasks.filter(t=>t.title==="live remind").map(t=>[t.remind,t.due]))));
await page.waitForTimeout(94000);
console.log("live notes:", JSON.stringify(await page.evaluate(()=>window.__notes)));
console.log("errors", errors);
await browser.close();
