import { boot, newPage, blocks, shot } from "./h.mjs";
const { browser, page, errors, ctx } = await boot();
await newPage(page);
const k = page.keyboard; const w=(n=300)=>page.waitForTimeout(n);
const title = ()=>page.evaluate(()=>document.querySelector(".ne-title")?.textContent);
const tabs = ()=>page.evaluate(()=>[...document.querySelectorAll(".nt-pill")].map(p=>p.innerText.trim()+(p.classList.contains("on")?"*":"")));
await k.type("Tab A"); await w(500);
console.log("tabs:", await tabs());
await page.locator('[aria-label="New tab"]').click(); await w(500);
console.log("after new tab:", await tabs(), "title:", await title());
// open another page in the second tab: click Welcome in the notes list
await page.locator(".np-list, .nl").first().waitFor({timeout:1000}).catch(()=>{});
await page.getByText("Welcome to Plume").nth(1).click(); await w(500);
console.log("tab2 opened welcome:", await tabs(), await title());
// switch to first tab
await page.locator(".nt-pill").first().click(); await w(400);
console.log("switched:", await tabs(), await title());
// ctrl+t
await k.press("Control+t"); await w(400); console.log("ctrl+t:", await tabs());
// close
await page.locator(".nt-close").last().click(); await w(400); console.log("closed:", await tabs());
// rename tab: click open tab
await page.locator(".nt-pill.on").click(); await w(300); 
await page.keyboard.press("Control+a"); await k.type("Renamed"); await k.press("Enter"); await w(400);
console.log("renamed:", await tabs(), await title());
// back/forward arrows
await page.getByText("Welcome to Plume").nth(1).click(); await w(400);
console.log("opened welcome in same tab:", await tabs());
await page.locator(".nt-strip").locator("xpath=preceding-sibling::*").first().click().catch(()=>{});
await page.mouse.click(518,20); await w(400); console.log("back:", await tabs(), await title());
await page.mouse.click(547,20); await w(400); console.log("fwd:", await tabs(), await title());
await shot(page,"m2-tabs");
console.log(errors);
await browser.close();
