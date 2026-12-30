import { launch, URL } from "../helpers.mjs";
const { browser, page, errors } = await launch();
const log = (k, v) => console.log(k.padEnd(34), v);
await page.goto(URL); await page.waitForTimeout(1500);
const shot = (n) => page.screenshot({ path: `e2e/area-db/${n}.png` });
await page.locator('[title="New database from template"]').first().click();
await page.getByText("Projects", { exact: true }).last().click(); await page.waitForTimeout(300);
// add fields
async function addField(name, kind) {
  await page.getByRole("button", { name: "Field" }).first().click();
  await page.locator('.db-fieldform input[aria-label=Name]').fill(name);
  if (kind) await page.locator('.db-fieldform select').selectOption(kind);
  await page.locator('.db-fieldform button[type=submit]').click(); await page.waitForTimeout(150);
}
await addField("Owner", "text"); await addField("Billable", "checkbox"); await addField("Due", "date");
log("sub after fields", await page.locator('.db-sub').innerText());
// duplicate field name validation
await page.getByRole("button", { name: "Field" }).first().click();
await page.locator('.db-fieldform input[aria-label=Name]').fill("owner");
log("dup err", await page.locator('.db-fieldform .err').innerText().catch(()=> "none"));
log("dup submit disabled", await page.locator('.db-fieldform button[type=submit]').isDisabled());
await page.keyboard.press("Escape"); await page.waitForTimeout(200);
log("popover closed", (await page.locator('.db-fieldform').count()) === 0);
// add records via New
const iso = (d) => d.toISOString().slice(0,10);
const today = new Date();
const mk = (o) => { const d = new Date(today); d.setDate(d.getDate()+o); return iso(d); };
async function newRecord({ title, status, owner, budget, start, end, bill }) {
  await page.locator(".db-toolbar").getByRole("button", { name: "New", exact: true }).click(); await page.waitForTimeout(200);
  await page.locator("#db-f-title").fill(title);
  if (status) await page.locator('.db-form select').first().selectOption(status);
  if (owner) await page.locator('.db-form input[placeholder=Owner]').fill(owner);
  if (budget) await page.locator('.db-form input[placeholder=Budget]').fill(budget);
  if (start) { await page.locator('.db-form-row:has(label:text-is("Start")) input[type=checkbox]').check(); await page.locator('.db-form input[aria-label=Start]').fill(start); }
  if (end) { await page.locator('.db-form-row:has(label:text-is("End")) input[type=checkbox]').check(); await page.locator('.db-form input[aria-label=End]').fill(end); }
  await page.locator('.db-form-foot').getByRole("button", { name: "Save" }).click(); await page.waitForTimeout(200);
}
await newRecord({ title: "Alpha", status: "todo", owner: "Ann", budget: "100", start: mk(0), end: mk(3) });
await newRecord({ title: "Bravo", status: "doing", owner: "Bob", budget: "250.5", start: mk(1), end: mk(6) });
await newRecord({ title: "Charlie", status: "done", owner: "Ann", budget: "30" });
await newRecord({ title: "Delta", status: "todo", owner: "Cy", budget: "5", start: mk(2) });
await shot("dbg"); log("records", await page.locator(".db-sub").innerText().catch(()=>"GONE"));
await shot("db-table");
// invalid number in form
await page.locator(".db-toolbar").getByRole("button", { name: "New", exact: true }).click();
await page.locator("#db-f-title").fill("Bad");
await page.locator('.db-form input[placeholder=Budget]').fill("abc");
log("number err", await page.locator('.db-form .err').innerText().catch(()=>"none"));
log("save disabled", await page.locator('.db-form-foot').getByRole("button",{name:"Save"}).isDisabled());
await page.locator("#db-f-title").fill("");
log("empty title err", await page.locator('.db-form .err').innerText().catch(()=>"none"));
await page.locator('.db-form-foot').getByRole("button",{name:"Cancel"}).click();
// inline edit in table
const cell = page.locator('tbody tr').first().locator('input[aria-label=Name]');
await cell.fill("Alpha2"); await cell.press("Enter"); await page.waitForTimeout(150);
log("inline title", await page.locator('tbody tr').first().locator('input[aria-label=Name]').inputValue());
await page.locator('tbody tr').nth(1).locator('select[aria-label=Status]').selectOption("done");
await page.locator('tbody tr').nth(1).locator('input[aria-label=Billable]').check();
await page.locator('tbody tr').nth(1).locator('input[aria-label=Budget]').fill("abc"); await page.keyboard.press("Enter");
await page.waitForTimeout(150);
log("bad number reverted", await page.locator('tbody tr').nth(1).locator('input[aria-label=Budget]').inputValue());
// view loop
for (const v of ["Board","Calendar","Timeline","Chart","Dashboard","Table"]) {
  await page.locator('.db-viewbtn').click();
  await page.locator('.menu, [class*=menu]').getByText(v, { exact: true }).last().click().catch(async()=>{ await page.getByText(v,{exact:true}).last().click(); });
  await page.waitForTimeout(250);
  log("view "+v, (await page.locator('.db-records').innerText()).replace(/\s+/g," ").slice(0,200));
  await shot("view-"+v);
}
log("errors", JSON.stringify(errors));
await page.reload(); await page.waitForTimeout(1500);
log("persist (sidebar has Projects)", await page.getByText("Projects", {exact:true}).count());
await browser.close();
