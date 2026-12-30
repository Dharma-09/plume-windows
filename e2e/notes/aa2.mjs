import { launch, URL } from "../helpers.mjs";
const { browser, ctx, page, errors } = await launch();
await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
await page.addInitScript(() => {
  const files = {}; window.__files = files; window.__calls = [];
  let cb = 1;
  window.__TAURI_INTERNALS__ = {
    transformCallback: () => cb++,
    unregisterCallback: () => {},
    convertFileSrc: (p) => p,
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    invoke: async (cmd, args) => {
      window.__calls.push(cmd);
      switch (cmd) {
        case "workspace_read": return { json: localStorage.getItem("ws"), modified: null, path: "C:\\Plume\\workspace.json" };
        case "workspace_write": case "workspace_write_force": localStorage.setItem("ws", args.json); return Date.now();
        case "workspace_folder": return "C:\\Plume";
        case "attachment_write": files["C:\\Plume\\Attachments\\" + args.id + ".png"] = args.base64; return "ok";
        case "read_file_base64": if (files[args.path]) return files[args.path]; throw new Error("nofile " + args.path);
        case "history_versions": return "[]";
        case "secret_get": return null;
        case "plugin:event|listen": return 1;
        case "plugin:event|unlisten": return null;
        default: return null;
      }
    },
  };
});
await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 120000 });
await page.waitForSelector("text=New page", { timeout: 120000 }); await page.waitForTimeout(800);
const k = page.keyboard; const w = (n = 300) => page.waitForTimeout(n);
await page.getByText("New page", { exact: true }).first().click(); await w(600);
await k.type("Pics"); await k.press("Enter"); await k.type("hello"); await w(300);
// make a png blob, put on the clipboard, paste with Ctrl+V
await page.evaluate(async () => {
  const c = document.createElement("canvas"); c.width = 40; c.height = 30; const g = c.getContext("2d"); g.fillStyle = "#e33"; g.fillRect(0, 0, 40, 30);
  const blob = await new Promise((r) => c.toBlob(r, "image/png"));
  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
});
await page.locator("[data-bt]").nth(1).click(); await k.press("End"); await k.press("Control+v"); await w(1500);
const ref = await page.evaluate(() => JSON.parse(localStorage.getItem("ws")).notes[0].blocks.map((b) => [b.kind, (b.ref || "").slice(0, 40)]));
console.log("blocks", JSON.stringify(ref));
console.log("files", Object.keys(await page.evaluate(() => window.__files)));
console.log("img rendered", await page.evaluate(() => { const i = document.querySelector(".ne img"); return i ? [i.src.slice(0, 30), i.naturalWidth] : null; }));
console.log(errors.filter((e) => !/404/.test(e)));
await browser.close();
