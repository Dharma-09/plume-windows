import { launch, URL } from "../helpers.mjs";
const { browser, ctx, page, errors } = await launch();
await ctx.grantPermissions(["notifications"]).catch(()=>{});
const log = (k, v) => console.log(k.padEnd(34), v);
await page.goto(URL); await page.waitForTimeout(1500);
const shot = (n) => page.screenshot({ path: `e2e/area-db/${n}.png` });
// make a DB with data
await page.locator('[title="New database from template"]').first().click();
await page.getByText("Tasks", { exact: true }).last().click(); await page.waitForTimeout(300);
for (const [t,s] of [["One","todo"],["Two","doing"]]) {
  await page.locator(".db-toolbar").getByRole("button", { name: "New", exact: true }).click();
  await page.locator("#db-f-title").fill(t); await page.locator('.db-form select').first().selectOption(s); await page.keyboard.press("Enter"); await page.waitForTimeout(150);
}
await page.locator('[title="Database options"]').click(); await page.getByText("Notify me of changes").click(); await page.waitForTimeout(400);
log("notify (granted)", await page.locator(".db-sub").innerText());
// new page
await page.keyboard.press("Control+n"); await page.waitForTimeout(500);
await shot("newpage");
await page.locator('[contenteditable=true]').nth(1).click().catch(()=>{});
await page.keyboard.type("Linked test"); await page.keyboard.press("Enter"); await page.keyboard.type("/linked"); await page.waitForTimeout(400);
await shot("slash");
log("menu text", (await page.locator("body").innerText()).includes("Database") ? "has Database" : "no");
await page.keyboard.press("Enter"); await page.waitForTimeout(400);
await shot("block-unlinked");
log("link btn", await page.getByRole("button", { name: /Link a database/ }).count());
await page.getByRole("button", { name: /Link a database/ }).click(); await page.waitForTimeout(200);
await shot("block-linkmenu");
await page.getByText("Tasks", { exact: true }).last().click(); await page.waitForTimeout(400);
log("block rows", (await page.locator(".db-block").innerText()).replace(/\s+/g," ").slice(0,160));
// view change in block
await page.locator(".db-block .db-viewbtn").click(); await page.locator("body").getByText("Board", { exact: true }).last().click(); await page.waitForTimeout(300);
await shot("block-board");
log("block board cols", (await page.locator(".db-block .db-col-title").allInnerTexts()).join("|"));
// edit in block
await page.locator(".db-block .db-card", { hasText: "One" }).click(); await page.waitForTimeout(200);
await page.locator("#db-f-title").fill("One!"); await page.keyboard.press("Enter"); await page.waitForTimeout(250);
log("edit in block", await page.locator(".db-block .db-card").allInnerTexts().then(a=>a.join("|")));
// reload persist
await page.reload(); await page.waitForTimeout(1800); await page.locator(".sb-list").getByText("Untitled").first().click(); await page.waitForTimeout(500);
log("after reload block", (await page.locator(".db-block").count()) + " " + (await page.locator(".db-block .db-col-title").allInnerTexts()).join("|"));
await shot("block-reload");
// title link opens db
await page.locator(".db-block-title").click(); await page.waitForTimeout(300);
log("title link -> db", await page.locator(".db-name").inputValue());
log("errors", JSON.stringify(errors));
await browser.close();
