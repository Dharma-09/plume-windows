import { launch, URL } from "../helpers.mjs";
const { browser, page, errors } = await launch();
await page.goto(URL); await page.waitForTimeout(1500);
const txt = async()=> (await page.evaluate(()=>document.body.innerText));
const ta = page.locator(".hm-capture textarea");
const log=(...a)=>console.log(...a);
// 1. add as task via button
await ta.click(); await ta.fill("buy milk tomorrow !! #errands");
await page.screenshot({ path: "e2e/tasks/home-typed.png" });
await page.getByRole("button",{name:"Add as task"}).click();
await page.waitForTimeout(400);
log("after task add, has buy milk:", (await txt()).includes("buy milk") || (await txt()).includes("Buy milk"));
// 2. ctrl+shift+enter
await ta.click(); await ta.fill("call mom friday"); await ta.press("Control+Shift+Enter"); await page.waitForTimeout(300);
log("call mom:", (await txt()).toLowerCase().includes("call mom"), "jot cleared:", await ta.inputValue()==="");
// 3. save as page ctrl+enter
await ta.click(); await ta.fill("My idea page\nline two\nline three"); await ta.press("Control+Enter"); await page.waitForTimeout(600);
await page.screenshot({ path: "e2e/tasks/home-page.png" });
log("page nav title:", (await txt()).slice(0,200).replace(/\n/g," | "));
await page.getByText("Home",{exact:true}).first().click(); await page.waitForTimeout(400);
// 4. enter -> AI/ task intent
await ta.click(); await ta.fill("remind me to water plants"); await ta.press("Enter"); await page.waitForTimeout(600);
await page.screenshot({ path: "e2e/tasks/home-intent-task.png" });
log("after intent task:", (await txt()).slice(0,300).replace(/\n/g," | "));
await page.getByText("Home",{exact:true}).first().click(); await page.waitForTimeout(400);
await ta.click(); await ta.fill("lunch with Sam tomorrow at 1pm"); await ta.press("Enter"); await page.waitForTimeout(800);
await page.screenshot({ path: "e2e/tasks/home-intent-event.png" });
log("after event:", (await txt()).slice(0,300).replace(/\n/g," | "));
await page.getByText("Home",{exact:true}).first().click(); await page.waitForTimeout(400);
await ta.click(); await ta.fill("what is the capital of France?"); await ta.press("Enter"); await page.waitForTimeout(800);
await page.screenshot({ path: "e2e/tasks/home-ai.png" });
log("after AI:", (await txt()).slice(0,300).replace(/\n/g," | "));
// tiles
for (const t of ["New page","Meeting notes","Ask Plume AI","Templates","Library"]) {
  await page.getByText("Home",{exact:true}).first().click(); await page.waitForTimeout(300);
  await page.locator(".hm-tile",{hasText:t}).click(); await page.waitForTimeout(500);
  log("tile",t,"->",(await txt()).slice(0,120).replace(/\n/g," | "));
}
log("errors", errors);
await browser.close();
