import { launch, URL } from "../helpers.mjs";
const { browser, page, errors } = await launch();
page.on("response", r => { if (r.status()>=400) console.log("HTTP", r.status(), r.url()); });
await page.goto(URL); await page.waitForTimeout(2000);
for (const t of ["Blank","Notes","Tasks","Projects","Contacts"]) {
  await page.locator('[title="New database from template"]').first().click();
  await page.getByText(t, { exact: true }).last().click();
  await page.waitForTimeout(400);
  const name = await page.locator('.db-name').inputValue();
  const sub = await page.locator('.db-sub').innerText();
  console.log(t, "=>", JSON.stringify(name), "|", sub);
  await page.screenshot({ path: `e2e/area-db/t-${t}.png` });
}
console.log(errors);
await browser.close();
