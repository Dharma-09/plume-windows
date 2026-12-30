import { launch, URL } from "../helpers.mjs";
import { installMock } from "./mock.mjs";
const { browser, ctx, page, errors } = await launch();
await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
await installMock(page);
const boot = async () => { await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 120000 }); await page.waitForSelector("text=New page", { timeout: 120000 }); await page.waitForTimeout(800); };
await boot();
const k = page.keyboard; const w = (n = 300) => page.waitForTimeout(n);
await page.getByText("New page", { exact: true }).first().click(); await w(600);
await k.type("Mig"); await k.press("Enter"); await k.type("x"); await w(300);
await page.evaluate(async () => {
  const c = document.createElement("canvas"); c.width = 40; c.height = 30; c.getContext("2d").fillRect(0, 0, 40, 30);
  const blob = await new Promise((r) => c.toBlob(r, "image/png")); await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
});
await page.locator("[data-bt]").nth(1).click(); await k.press("End"); await k.press("Control+v"); await w(1500);
// turn the stored ref into a data URL, as an old build would have
await page.evaluate(() => {
  const ws = JSON.parse(localStorage.getItem("ws")); const files = JSON.parse(localStorage.getItem("files"));
  for (const n of ws.notes) for (const b of n.blocks) if (b.kind === "image") b.ref = "data:image/png;base64," + Object.values(files)[0];
  localStorage.setItem("ws", JSON.stringify(ws)); localStorage.setItem("files", "{}");
});
await boot();
await page.getByText("Mig", { exact: true }).first().click(); await w(2500);
console.log("after open:", await page.evaluate(() => JSON.parse(localStorage.getItem("ws")).notes.flatMap((n) => n.blocks).filter((b) => b.kind === "image").map((b) => b.ref.slice(0, 40))));
console.log("files:", Object.keys(await page.evaluate(() => JSON.parse(localStorage.getItem("files")))));
console.log(errors.filter((e) => !/404|win is not|reading 'start'|unregisterListener/.test(e)));
await browser.close();
