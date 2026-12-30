import { launch, URL } from "../helpers.mjs";
const { browser, page, errors } = await launch();
const log = (k, v) => console.log(k.padEnd(34), v);
await page.goto(URL); await page.waitForTimeout(1500);
const shot = (n) => page.screenshot({ path: `e2e/area-db/${n}.png` });
await page.locator('[title="New database from template"]').first().click();
await page.getByText("Tasks", { exact: true }).last().click(); await page.waitForTimeout(300);
const tb = page.locator(".db-toolbar");
async function newRecord(title, status, owner, hours) {
  await tb.getByRole("button", { name: "New", exact: true }).click(); await page.waitForTimeout(150);
  await page.locator("#db-f-title").fill(title);
  await page.locator('.db-form select').first().selectOption(status);
  await page.locator('.db-form input[placeholder=Owner]').fill(owner);
  await page.locator('.db-form input[placeholder=Hours]').fill(hours);
  await page.keyboard.press("Enter"); await page.waitForTimeout(150); // Enter saves
}
await newRecord("Write docs","todo","Ann","3");
await newRecord("Fix bug","doing","Bob","10");
await newRecord("Ship","done","Ann","1");
await newRecord("apple","todo","Cy","7");
log("count", await page.locator(".db-sub").innerText());
const names = async () => (await page.locator('tbody tr input[aria-label=Name]').evaluateAll(els=>els.map(e=>e.value))).join(",");
log("order", await names());
// search
await page.locator('input[aria-label="Search records"]').fill("ann"); await page.waitForTimeout(200);
log("search ann (owner not title)", await names());
await page.locator('input[aria-label="Search records"]').fill("fix"); await page.waitForTimeout(200);
log("search fix", await names());
await page.locator('input[aria-label="Search records"]').fill(""); await page.waitForTimeout(200);
// filter
await tb.getByRole("button", { name: /Filter/ }).click();
await page.locator(".menu, [role=menu]").first().screenshot({path:"e2e/area-db/filtermenu.png"}).catch(()=>{});
await page.getByText("Owner", { exact: true }).last().click(); await page.waitForTimeout(200);
log("filter chips", (await page.locator(".db-filters").innerText()).replace(/\s+/g," "));
await page.locator('.db-filter input[placeholder=Value]').fill("Ann"); await page.waitForTimeout(200);
log("filter Owner contains/is Ann", await names());
log("ops", (await page.locator('.db-filter select').first().locator("option").allInnerTexts()).join("|"));
// add second filter status
await tb.getByRole("button", { name: /Filter/ }).click();
await page.getByText("Status", { exact: true }).last().click(); await page.waitForTimeout(200);
log("two filters AND", await names());
await page.locator('.db-filter select').nth(1).selectOption("or"); await page.waitForTimeout(200);
log("matchAll=or", await names()); await shot("filters");
// remove filters
await page.locator('.db-filter .rm').first().click(); await page.locator('.db-filter .rm').first().click(); await page.waitForTimeout(150);
log("filters removed", await names() + " chips=" + await page.locator(".db-filter").count());
// number filter
await tb.getByRole("button", { name: /Filter/ }).click();
await page.getByText("Hours", { exact: true }).last().click(); await page.waitForTimeout(150);
log("hours ops", (await page.locator('.db-filter select').first().locator("option").allInnerTexts()).join("|"));
await page.locator('.db-filter select').first().selectOption({ index: 2 }).catch(()=>{});
await page.locator('.db-filter input[placeholder=Value]').fill("5"); await page.waitForTimeout(200);
log("hours filter op#2 5", (await page.locator('.db-filter select').first().inputValue()) + " -> " + await names());
await tb.getByRole("button", { name: /Filter/ }).click(); await page.getByText("Clear Filters").click(); await page.waitForTimeout(150);
log("cleared", await names());
// sort
await tb.getByRole("button", { name: /Sort/ }).click();
await page.getByText("Name", { exact: true }).last().click().catch(()=>{});
await page.waitForTimeout(150);
log("sort btn text", await tb.getByRole("button", { name: /Sort|Name|By/ }).nth(0).innerText().catch(()=>"?"));
log("sorted", await names());
await tb.locator(".db-qbtn").nth(1).click(); await page.getByText("Descending").click(); await page.waitForTimeout(150);
log("sorted desc", await names());
await tb.locator(".db-qbtn").nth(1).click(); await page.getByText("Remove Sort").click(); await page.waitForTimeout(150);
log("sort removed", await names());
// Hours sort numeric
await tb.locator(".db-qbtn").nth(1).click(); await page.getByText("Hours", { exact: true }).last().click(); await page.waitForTimeout(150);
log("sort by Hours (numeric 1,3,7,10)", await names());
// board + group
await page.locator('.db-viewbtn').click(); await page.getByText("Board", { exact: true }).last().click(); await page.waitForTimeout(250);
await shot("board");
// drag Write docs card to Done column
const card = page.locator(".db-card", { hasText: "Write docs" });
const doneCol = page.locator(".db-col", { hasText: "Done" });
await card.dragTo(doneCol); await page.waitForTimeout(250);
log("cols after drag", (await page.locator(".db-col-title").allInnerTexts()).join(" | "));
log("Done col cards", (await doneCol.locator(".db-card").allInnerTexts()).join(","));
// group by Owner
await tb.getByRole("button", { name: /Group/ }).click(); await page.getByText("Owner", { exact: true }).last().click(); await page.waitForTimeout(250);
log("group by owner", (await page.locator(".db-col-title").allInnerTexts()).join(" | ")); await shot("board-owner");
// drag to another owner group
await page.locator(".db-card", { hasText: "apple" }).dragTo(page.locator(".db-col", { hasText: "Bob" })); await page.waitForTimeout(250);
log("after owner drag", (await page.locator(".db-col-title").allInnerTexts()).join(" | "));
// add in column
await page.locator(".db-col", { hasText: "Bob" }).locator(".db-plain").click(); await page.waitForTimeout(200);
await page.locator("#db-f-title").fill("Via column"); log("owner prefilled", await page.locator('.db-form input[placeholder=Owner]').inputValue());
await page.keyboard.press("Enter"); await page.waitForTimeout(200);
log("after add in col", (await page.locator(".db-col-title").allInnerTexts()).join(" | "));
await tb.getByRole("button", { name: /Group/ }).click(); await page.getByText("Status", { exact: true }).last().click(); await page.waitForTimeout(200);
log("group back status", (await page.locator(".db-col-title").allInnerTexts()).join(" | "));
// click card -> edit -> delete
await page.locator(".db-card", { hasText: "Via column" }).click(); await page.waitForTimeout(200);
await page.locator("#db-f-title").fill("Renamed"); await page.keyboard.press("Enter"); await page.waitForTimeout(200);
log("renamed card", await page.locator(".db-card", { hasText: "Renamed" }).count());
await page.locator(".db-card", { hasText: "Renamed" }).click(); await page.waitForTimeout(200);
await page.locator(".db-form-foot").getByRole("button", { name: "Delete" }).click(); await page.waitForTimeout(150);
await page.locator(".sheet, [role=dialog]").last().getByRole("button", { name: "Delete" }).click().catch(async()=>{ await page.getByRole("button",{name:"Delete"}).last().click(); });
await page.waitForTimeout(250);
log("deleted record", await page.locator(".db-card", { hasText: "Renamed" }).count() + " / " + await page.locator(".db-sub").innerText());
// field rename / delete via header
await page.locator('.db-viewbtn').click(); await page.getByText("Table", { exact: true }).last().click(); await page.waitForTimeout(200);
await page.locator('th button.th', { hasText: "Owner" }).click();
await page.getByText("Rename…").click(); await page.locator('.db-fieldform input').fill("Assignee"); await page.keyboard.press("Enter"); await page.waitForTimeout(200);
log("renamed field header", (await page.locator("th").allInnerTexts()).join(","));
await page.locator('th button.th', { hasText: "Assignee" }).click({ button: "right" });
await page.getByText("Delete Field…").click(); await page.waitForTimeout(150); await shot("delfield");
await page.getByRole("button", { name: "Delete", exact: true }).last().click(); await page.waitForTimeout(200);
log("deleted field", (await page.locator("th").allInnerTexts()).join(",") + " | " + await page.locator(".db-sub").innerText());
// db options menu
await page.locator('[title="Database options"]').click(); await page.getByText("Notify me of changes").click(); await page.waitForTimeout(400);
log("notify sub", await page.locator(".db-sub").innerText());
await page.locator('[title="Database options"]').click(); await page.getByText("New database from this template").click(); await page.waitForTimeout(300);
log("copy name", await page.locator(".db-name").inputValue() + " recs=" + await page.locator(".db-sub").innerText());
// rename db
await page.locator(".db-name").fill("My Tasks copy"); await page.reload(); await page.waitForTimeout(1500);
log("after reload sidebar", (await page.locator(".sb-list").allInnerTexts()).join("|").replace(/\s+/g," "));
await page.locator('[title="Database options"]').click().catch(()=>{});
log("errors", JSON.stringify(errors));
await browser.close();
