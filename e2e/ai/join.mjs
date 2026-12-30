import { launch2, URL, txt } from "./util.mjs";
const { browser, ctx, page, errors } = await launch2({ viewport: { width: 520, height: 80 } });
await page.addInitScript(() => {
  const cbs = {}; let n = 1; const handlers = {}; window.__invokes = [];
  window.__TAURI_INTERNALS__ = {
    transformCallback(cb) { const id = n++; window["_" + id] = cb; return id; },
    invoke(cmd, args) {
      window.__invokes.push([cmd, args]);
      if (cmd === "plugin:event|listen") { handlers[args.event] = args.handler; return Promise.resolve(n++); }
      if (cmd === "plugin:event|unlisten") return Promise.resolve();
      if (cmd === "shell_open") return Promise.resolve();
      return Promise.reject("no " + cmd);
    },
    convertFileSrc: (x) => x,
  };
  window.__emit = (event, payload) => { const h = handlers[event]; if (h) window["_" + h]({ event, id: 1, payload }); return !!h; };
});
await page.goto(URL + "/join.html", { waitUntil: "domcontentloaded" }); await page.waitForTimeout(1500);
console.log("empty bar children:", await page.locator(".jb *").count());
const emit = (s) => page.evaluate((x) => window.__emit("join://state", x), s);
console.log("listener registered:", await emit({ title: "Design review", url: "https://meet.google.com/abc-defg-hij", startsAt: Date.now() + 5 * 60000 + 30000, color: "#007aff" }));
await page.waitForTimeout(1300);
console.log("bar:", await txt(page, ".jb"));
await page.screenshot({ path: "e2e/ai/j-1.png" });
await emit({ title: "Standup", url: "https://zoom.us/j/1", startsAt: Date.now() + 45000, color: "#34c759" }); await page.waitForTimeout(1300);
console.log("urgent:", await page.locator(".jb-pill.urgent").count(), await txt(page, ".jb"));
await page.screenshot({ path: "e2e/ai/j-2.png" });
await emit({ title: "Lunch (no link)", url: "", startsAt: Date.now() + 15 * 60000, color: "#ff9500" }); await page.waitForTimeout(1300);
console.log("nolink:", await txt(page, ".jb"), "join btn:", await page.locator(".jb-join").count());
await page.screenshot({ path: "e2e/ai/j-3.png" });
await emit({ title: "Started", url: "https://teams.microsoft.com/l/x", startsAt: Date.now() - 4 * 60000, color: "#5856d6" }); await page.waitForTimeout(1300);
console.log("started:", await txt(page, ".jb"));
await page.screenshot({ path: "e2e/ai/j-4.png" });
// clicks
await page.locator(".jb-main").click(); await page.waitForTimeout(200);
console.log("storage after join:", await page.evaluate(() => localStorage.getItem("plume.join.action") ?? Object.keys(localStorage)));
const keys = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])));
console.log(keys);
await page.getByTitle("Meeting Notes").click(); await page.waitForTimeout(100);
console.log("after notes:", await page.evaluate(() => Object.entries(localStorage).filter(([k]) => /join/i.test(k))));
await page.getByTitle("Hide Until Next Time").click();
console.log("shell_open calls:", JSON.stringify(await page.evaluate(() => window.__invokes.filter(i => i[0] === "shell_open"))));
await emit(null); await page.waitForTimeout(300);
console.log("hidden:", await page.locator(".jb *").count());
console.log("errors", errors);
await browser.close();
