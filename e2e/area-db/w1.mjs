import { launch, URL } from "../helpers.mjs";
const { browser, ctx, page, errors } = await launch(); page.setDefaultTimeout(8000);
const log = (k, v) => console.log(k.padEnd(34), v);
const shot = (n) => page.screenshot({ path: `e2e/area-db/${n}.png` });
process.once("uncaughtException", async (e) => { console.log("FAIL", String(e).slice(0,400)); await page.screenshot({ path: "e2e/area-db/w-fail.png" }).catch(()=>{}); process.exit(1); });
await page.goto(URL); await page.waitForTimeout(1500);
// open welcome note
await page.locator(".sb-list").getByText("Welcome to Plume").first().click(); await page.waitForTimeout(500);
// new page instead
await page.keyboard.press("Control+n"); await page.waitForTimeout(500);
await page.locator('[contenteditable=true]').first().click();
await page.keyboard.type("Typewriter test"); await page.keyboard.press("Enter"); await page.keyboard.type("First line from editor."); await page.waitForTimeout(300);
await page.keyboard.press("Control+Alt+t"); await page.waitForTimeout(700);
await shot("tw-open");
log("root present", await page.locator(".tw-root").count());
log("footer", (await page.locator(".tw-footer").innerText()).replace(/\s+/g," "));
// type
await page.keyboard.type("Hello typewriter world. This is a test of the machine."); await page.waitForTimeout(500);
log("footer after typing", (await page.locator(".tw-footer").innerText()).replace(/\s+/g," "));
await shot("tw-typed");
await page.keyboard.press("Enter"); await page.keyboard.type("Second line"); await page.waitForTimeout(300);
await page.keyboard.press("Backspace"); await page.keyboard.press("Backspace"); await page.waitForTimeout(200);
log("footer after bksp", (await page.locator(".tw-footer").innerText()).replace(/\s+/g," "));
// shortcuts
await page.keyboard.press("Control+/"); await page.waitForTimeout(300); log("shortcuts dialog", await page.locator(".tw-keys").count()); await shot("tw-keys");
await page.keyboard.press("Control+/"); await page.waitForTimeout(200); log("shortcuts closed", await page.locator(".tw-keys").count());
await page.keyboard.press("Control+/"); await page.keyboard.press("Escape"); await page.waitForTimeout(200); log("esc closes shortcuts only", `${await page.locator(".tw-keys").count()} root=${await page.locator(".tw-root").count()}`);
const bg = () => page.locator(".tw-root").evaluate(e => getComputedStyle(e).backgroundColor);
const b0 = await bg(); await page.keyboard.press("Control+Shift+L"); await page.waitForTimeout(300); const b1 = await bg(); log("night toggle bg", `${b0} -> ${b1}`); await shot("tw-night");
await page.keyboard.press("Control+Shift+L"); await page.waitForTimeout(200);
await page.keyboard.press("Control+Shift+S"); log("sound toggled aria", await page.locator('[aria-label^="Key sounds"]').getAttribute("aria-label"));
await page.keyboard.press("Control+Shift+F"); await page.waitForTimeout(200); await page.keyboard.press("Control+Shift+F");
await page.keyboard.press("Control+Shift+D"); log("focus aria", await page.locator('button[aria-label^="Focus"]').getAttribute("aria-label"));
await page.keyboard.press("Control+Shift+M"); await page.waitForTimeout(200); await shot("tw-nomachine"); await page.keyboard.press("Control+Shift+M");
await page.keyboard.press("Control+Shift+G"); await page.waitForTimeout(200); log("goal footer", (await page.locator(".tw-footer").innerText()).replace(/\s+/g," "));
await page.keyboard.press("Control+Shift+R"); await page.waitForTimeout(1200); log("sprint footer", (await page.locator(".tw-footer").innerText()).replace(/\s+/g," ")); await page.keyboard.press("Control+Shift+R");
await page.keyboard.press("Control+="); await page.keyboard.press("Control+="); await page.waitForTimeout(200); await shot("tw-bigger"); await page.keyboard.press("Control+0");
// bar menu
const reveal = async () => { await page.mouse.move(300 + Math.random()*50, 700); await page.mouse.move(400, 720); await page.waitForTimeout(200); };
await reveal(); log("bar opacity", await page.locator(".tw-bar").evaluate(e=>getComputedStyle(e).opacity));
await reveal(); await page.getByLabel("More options").click(); await page.waitForTimeout(300); await shot("tw-more");
await page.getByText("Larger", { exact: true }).first().click(); await page.waitForTimeout(200);
await reveal(); await page.getByLabel("More options").click(); await page.getByText("Classic portable").click(); await page.waitForTimeout(300); await shot("tw-classic");
await reveal(); await page.getByLabel("More options").click(); await page.getByText("Slim carriage").click(); await page.waitForTimeout(200);
await reveal(); await page.getByLabel("More options").click(); const paperItems = await page.locator(".popover").innerText(); log("more menu", paperItems.replace(/\s+/g," ").slice(0,300)); await page.keyboard.press("Escape"); await page.waitForTimeout(200);
await reveal(); await page.locator('button[title="Typeface"]').click(); await page.waitForTimeout(200); log("faces", (await page.locator(".popover").innerText()).replace(/\s+/g," ")); await page.keyboard.press("Escape");
// tear
await page.keyboard.press("Control+Enter"); await page.waitForTimeout(1200);
log("badge", await page.locator(".tw-badge").innerText().catch(()=>"none")); await shot("tw-tear");
log("footer after tear", (await page.locator(".tw-footer").innerText()).replace(/\s+/g," "));
await page.keyboard.type("Page two text."); await page.waitForTimeout(400);
log("pages panel", (await page.locator(".tw-pages").innerText().catch(()=>"none")).replace(/\s+/g," "));
await page.locator(".tw-card").first().click(); await page.waitForTimeout(300); await shot("tw-editpage");
const ta = page.locator('.tw-editor textarea'); log("page editor text", (await ta.inputValue()).slice(0,80));
await ta.fill("First page EDITED."); await page.keyboard.press("Control+Enter"); await page.waitForTimeout(400);
log("editor closed", await page.locator(".tw-editor").count());
await page.keyboard.type(" more"); await page.waitForTimeout(300);
log("typing still works after editor", (await page.locator(".tw-footer").innerText()).replace(/\s+/g," "));
// Done
await reveal(); await page.locator(".tw-bar").getByRole("button", { name: "Done" }).click(); await page.waitForTimeout(800);
log("root closed", await page.locator(".tw-root").count());
await shot("tw-closed");
const body = await page.locator(".note-editor, main").first().innerText().catch(()=>"?");
log("note content", body.replace(/\s+/g," ").slice(0,300));
// reload and verify saved
await page.reload(); await page.waitForTimeout(1800);
await page.locator(".sb-list").getByText("Typewriter test").first().click(); await page.waitForTimeout(600);
log("after reload", (await page.locator("body").innerText()).replace(/\s+/g," ").match(/First page EDITED[^|]{0,120}/)?.[0]);
await shot("tw-reload");
log("errors", JSON.stringify(errors.filter(e=>!/40\d/.test(e))));
await browser.close();
