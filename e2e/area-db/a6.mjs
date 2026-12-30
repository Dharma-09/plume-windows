import { launch, URL } from "../helpers.mjs";
const { browser, page, errors } = await launch(); page.setDefaultTimeout(8000);
const log = (k, v) => console.log(k.padEnd(34), v);
const shot = (n) => page.screenshot({ path: `e2e/area-db/${n}.png` });
process.once("uncaughtException", async (e) => { console.log("FAIL", String(e).slice(0,400)); await page.screenshot({ path: "e2e/area-db/a6-fail.png" }).catch(()=>{}); process.exit(1); });
await page.goto(URL); await page.waitForTimeout(1500);
await page.locator('[title="New database from template"]').first().click();
await page.getByText("Contacts", { exact: true }).last().click(); await page.waitForTimeout(300);
const tb = page.locator(".db-toolbar");
// Form (response)
await tb.getByRole("button", { name: "Form" }).click(); await page.waitForTimeout(300);
log("form heading", await page.locator(".db-form h2").innerText());
log("form has status row", await page.locator('.db-form-row:has(label:text-is("Status"))').count());
await page.locator("#db-f-title").fill("Jane Doe");
await page.locator('.db-form input[placeholder=Email]').fill("jane@x.com");
await page.locator('.db-form-foot').getByRole("button", { name: "Submit" }).click(); await page.waitForTimeout(300);
log("records", await page.locator(".db-sub").innerText());
// open record, link note + task
await page.locator("tbody tr").first().locator("button.open").click({ force: true }); await page.waitForTimeout(300);
const sel = page.locator(".db-form select");
log("selects", await sel.count());
await page.locator('.db-form-row:has(label:text-is("Note")) select').selectOption({ index: 1 });
await page.locator('.db-form-row:has(label:text-is("Task")) select').selectOption({ index: 1 });
await shot("rec-form");
log("Open Note disabled while changed", await page.getByRole("button", { name: "Open Note" }).isDisabled());
await page.locator(".db-form-foot").getByRole("button", { name: "Save" }).click(); await page.waitForTimeout(300);
await page.locator("tbody tr").first().locator("button.open").click({ force: true }); await page.waitForTimeout(300);
log("Open Note enabled", await page.getByRole("button", { name: "Open Note" }).isEnabled());
await page.getByRole("button", { name: "Open Note" }).click(); await page.waitForTimeout(500);
log("opened note", (await page.locator(".ne-doc").innerText().catch(()=>"?")).slice(0,40).replace(/\n/g," "));
await page.locator(".sb-list").getByText("Contacts").first().click(); await page.waitForTimeout(300);
await page.locator("tbody tr").first().locator("button.open").click({ force: true }); await page.waitForTimeout(300);
await page.getByRole("button", { name: "Open Task" }).click(); await page.waitForTimeout(500);
await shot("open-task");
log("task open", (await page.locator("body").innerText()).replace(/\s+/g," ").slice(0,120));
await page.getByRole("button", { name: "Done", exact: true }).click(); await page.waitForTimeout(300);
// table layout
await shot("table-fixed");
// dark theme
await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark")); await page.waitForTimeout(300); await shot("db-dark");
await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
// board view w/ board empty column add
await page.locator('.db-viewbtn').click(); await page.getByText("Board", { exact: true }).last().click(); await page.waitForTimeout(250);
await page.locator(".db-col", { hasText: "In Progress" }).locator(".db-plain").click(); await page.waitForTimeout(200);
await page.locator("#db-f-title").fill("Doing guy"); await page.keyboard.press("Enter"); await page.waitForTimeout(250);
log("add in In Progress", await page.locator(".db-col", { hasText: "In Progress" }).innerText().then(t=>t.replace(/\s+/g," ")));
// dashboard
await page.locator('.db-viewbtn').click(); await page.getByText("Dashboard", { exact: true }).last().click(); await page.waitForTimeout(250); await shot("dash");
// calendar: click day creates record, month nav
await page.locator('.db-viewbtn').click(); await page.getByText("Calendar", { exact: true }).last().click(); await page.waitForTimeout(250);
await page.getByLabel("Next month").click(); await page.waitForTimeout(200);
const hdr = await page.locator(".db-cal-head .grow").innerText(); log("next month", hdr);
await page.locator(".db-day .num").nth(4).click(); await page.waitForTimeout(250);
log("start date prefilled", await page.locator('.db-form input[aria-label=Start]').inputValue());
await page.locator("#db-f-title").fill("Future"); await page.keyboard.press("Enter"); await page.waitForTimeout(250);
log("record on day", await page.locator(".db-day .db-link", { hasText: "Future" }).count());
// delete DB
await page.locator('[title="Database options"]').click(); await page.getByText("Delete Database…").click(); await page.waitForTimeout(250); await shot("del-db");
await page.getByRole("button", { name: "Cancel" }).last().click(); await page.waitForTimeout(150);
log("cancel keeps db", await page.locator(".db-name").count());
await page.locator('[title="Database options"]').click(); await page.getByText("Delete Database…").click();
await page.getByRole("button", { name: "Delete", exact: true }).last().click(); await page.waitForTimeout(500);
log("after delete: sidebar dbs", await page.locator(".sb-list").getByText("Contacts").count() + " page=" + (await page.locator("h1").first().innerText().catch(()=>"?")));
log("errors", JSON.stringify(errors.filter(e=>!/40\d/.test(e))));
await browser.close();
