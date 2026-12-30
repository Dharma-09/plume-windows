import { launch, URL } from "../helpers.mjs";
const { browser, page, errors } = await launch();
await page.goto(URL); await page.waitForTimeout(2000);
await page.screenshot({ path: "e2e/tasks/home.png" });
console.log(await page.evaluate(()=>document.body.innerText.slice(0,1500)));
const btns = await page.$$eval("button,[role=button],a", els=>els.map(e=>(e.getAttribute("aria-label")||e.innerText||e.title||"").trim().slice(0,40)).filter(Boolean));
console.log(JSON.stringify(btns));
console.log(errors);
await browser.close();
