import { launch, URL } from "../helpers.mjs";
export async function start() {
  const c = await launch();
  await c.page.goto(URL); await c.page.waitForTimeout(1500);
  c.ws = async () => { await c.page.waitForTimeout(700); return JSON.parse(await c.page.evaluate(() => localStorage.getItem("plume.workspace"))); };
  c.nav = async (label) => { await c.page.locator("aside, nav, .sb").first().getByText(label, { exact: true }).first().click(); await c.page.waitForTimeout(400); };
  c.shot = (n) => c.page.screenshot({ path: `e2e/tasks/${n}.png` });
  c.tasks = async () => (await c.ws()).tasks;
  return c;
}
