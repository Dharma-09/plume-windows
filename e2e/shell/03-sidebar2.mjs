import { start, ok } from "./lib.mjs";
const t = await start(); const { page } = t;
const body = () => page.evaluate(() => document.querySelector(".shell-page")?.innerText || "");
const menuItem = (name) => page.locator(".menu .menu-item, [role=menuitem]", { hasText: name }).first();
await t.step("add folder", async () => { await page.click('.sb-group [aria-label="New folder"]'); await page.waitForTimeout(300); ok(await page.locator(".sb-rename").count(), "no rename field"); await page.keyboard.type("Projects"); await page.keyboard.press("Enter"); await page.waitForTimeout(300); ok(await page.locator(".sb-row", { hasText: "Projects" }).count()); });
await t.step("add tag", async () => { await page.click('.sb-group [aria-label="New tag"]'); await page.waitForTimeout(300); ok(await page.locator(".sb-rename").count()); await page.keyboard.type("Urgent"); await page.keyboard.press("Enter"); await page.waitForTimeout(300); ok(await page.locator(".sb-row", { hasText: "Urgent" }).count()); });
await t.step("rename cancel esc", async () => { await page.locator(".sb-row", { hasText: "Projects" }).click({ button: "right" }); await page.waitForTimeout(200); await t.shot("03-ctx"); await menuItem("Rename").click(); await page.keyboard.type("zzz"); await page.keyboard.press("Escape"); await page.waitForTimeout(200); ok(await page.locator(".sb-row", { hasText: "Projects" }).count()); });
await t.step("folder rename via ctx", async () => { await page.locator(".sb-row", { hasText: "Projects" }).click({ button: "right" }); await menuItem("Rename").click(); await page.keyboard.press("Control+A"); await page.keyboard.type("Clients"); await page.keyboard.press("Enter"); await page.waitForTimeout(200); ok(await page.locator(".sb-row", { hasText: "Clients" }).count()); });
await t.step("folder icon change", async () => { await page.locator(".sb-row", { hasText: "Clients" }).click({ button: "right" }); await menuItem("🎓").click(); await page.waitForTimeout(200); ok((await page.locator(".sb-row", { hasText: "Clients" }).innerText()).includes("🎓") || (await page.locator(".sb-row", { hasText: "Clients" }).locator(".ic").innerText()).includes("🎓")); });
await t.step("new note in folder", async () => { await page.locator(".sb-row", { hasText: "Clients" }).click({ button: "right" }); await menuItem("New Note in Folder").click(); await page.waitForTimeout(500); ok(/Clients/.test(await page.evaluate(() => document.body.innerText)), "folder chip not shown"); });
await t.step("tag colour change", async () => { await page.locator(".sb-row", { hasText: "Urgent" }).click({ button: "right" }); await t.shot("03-tagctx"); await menuItem("Red").click(); await page.waitForTimeout(200); });
await t.step("tag rename", async () => { await page.locator(".sb-row", { hasText: "Urgent" }).click({ button: "right" }); await menuItem("Rename").click(); const v = await page.locator(".sb-rename").inputValue(); console.log("  tag rename initial:", JSON.stringify(v)); await page.keyboard.press("Control+A"); await page.keyboard.type("Critical"); await page.keyboard.press("Enter"); await page.waitForTimeout(200); ok(await page.locator(".sb-row", { hasText: "Critical" }).count()); });
await t.step("persist reload", async () => { await page.reload(); await page.waitForSelector(".shell"); await page.waitForTimeout(500); ok(await page.locator(".sb-row", { hasText: "Clients" }).count() && await page.locator(".sb-row", { hasText: "Critical" }).count()); });
await t.step("delete folder while viewing", async () => { await page.locator(".sb-row", { hasText: "Clients" }).click(); await page.locator(".sb-row", { hasText: "Clients" }).click({ button: "right" }); await menuItem("Delete Folder").click(); await page.waitForTimeout(300); ok(!(await page.locator(".sb-row", { hasText: "Clients" }).count())); });
await t.step("delete tag", async () => { await page.locator(".sb-row", { hasText: "Critical" }).click({ button: "right" }); await menuItem("Delete Tag").click(); await page.waitForTimeout(300); ok(!(await page.locator(".sb-row", { hasText: "Critical" }).count())); });

// page tree
await t.step("tree: add sub page", async () => {
  await page.locator(".sb-list .sb-row", { hasText: "Welcome to Plume" }).hover();
  await page.locator('.sb-list .sb-row', { hasText: "Welcome to Plume" }).locator('[aria-label="Add a page inside"]').click({ force: true }); await page.waitForTimeout(500);
  ok(await page.locator(".sb-nest .sb-row", { hasText: "Untitled" }).count(), "no child row");
});
await t.step("tree: collapse/expand", async () => { const chev = page.locator(".sb-list .sb-row", { hasText: "Welcome to Plume" }).locator(".chev"); await chev.click(); ok(!(await page.locator(".sb-nest .sb-row", { hasText: "Untitled" }).count())); await chev.click(); ok(await page.locator(".sb-nest .sb-row", { hasText: "Untitled" }).count()); });
await t.shot("03-tree");
await t.step("tree ctx: favorite", async () => { await page.locator(".sb-list .sb-row", { hasText: "Welcome to Plume" }).click({ button: "right" }); await t.shot("03-pagectx"); await menuItem("Remove from Favorites").click(); await page.waitForTimeout(200); });
await t.step("tree ctx: duplicate", async () => { await page.locator(".sb-list .sb-row", { hasText: "Welcome to Plume" }).first().click({ button: "right" }); await menuItem("Duplicate").click(); await page.waitForTimeout(500); ok(await page.locator(".sb-list .sb-row", { hasText: /Welcome to Plume/ }).count() >= 2); });
await t.step("tree ctx: move to top level", async () => { const child = page.locator(".sb-nest .sb-row", { hasText: "Untitled" }).first(); await child.click({ button: "right" }); await menuItem("Move to Top Level").click(); await page.waitForTimeout(300); ok(!(await page.locator(".sb-nest .sb-row", { hasText: "Untitled" }).count())); });
await t.step("drag page onto another (nest)", async () => {
  const untitled = page.locator(".sb-list > .sb-row", { hasText: "Untitled" }).first(); const target = page.locator(".sb-list > .sb-row", { hasText: "Welcome to Plume" }).first();
  await untitled.dragTo(target); await page.waitForTimeout(400);
  ok(await page.locator(".sb-nest .sb-row", { hasText: "Untitled" }).count(), "drag nest failed");
});
await t.step("drag onto Private header (un-nest)", async () => {
  const child = page.locator(".sb-nest .sb-row", { hasText: "Untitled" }).first(); await child.dragTo(page.locator(".sb-group", { hasText: "Private" }).first()); await page.waitForTimeout(400);
  ok(!(await page.locator(".sb-nest .sb-row", { hasText: "Untitled" }).count()), "un-nest failed");
});
await t.step("trash page via ctx", async () => { const r = page.locator(".sb-list > .sb-row", { hasText: "Untitled" }).first(); await r.click({ button: "right" }); await menuItem("Move to Trash").click(); await page.waitForTimeout(400); await t.shot("03-trashed"); });
await t.step("view all appears >12", async () => { for (let i = 0; i < 12; i++) { await page.click('.sb-head [aria-label="New page"]'); await page.waitForTimeout(80); } await page.waitForTimeout(300); ok(await page.locator(".sb-row", { hasText: "View all" }).count()); await page.locator(".sb-row", { hasText: "View all" }).click(); await page.waitForTimeout(300); });
await t.step("new database menu", async () => { await page.click('.sb-group [aria-label="New database from template"]'); await t.shot("03-dbmenu"); const items = await page.locator(".menu [role=menuitem], .menu .menu-item").allInnerTexts(); console.log("  db templates:", items.join("|")); ok(items.length > 0); await page.keyboard.press("Escape"); });
await t.finish();
