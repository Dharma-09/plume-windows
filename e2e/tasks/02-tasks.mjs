import { launch, URL } from "../helpers.mjs";
const { browser, page, errors } = await launch();
await page.goto(URL); await page.waitForTimeout(1500);
await page.locator(".sb, nav, aside").first().getByText("Tasks",{exact:true}).click(); await page.waitForTimeout(500);
await page.screenshot({ path: "e2e/tasks/tasks-list.png" });
const btns = await page.$$eval("main button,main [role=button],.tk button, [role=tab]", els=>els.map(e=>(e.getAttribute("aria-label")||e.title||e.innerText||"").trim().replace(/\n/g," ").slice(0,40)).filter(Boolean));
console.log(JSON.stringify(btns));
console.log(errors);
await browser.close();
