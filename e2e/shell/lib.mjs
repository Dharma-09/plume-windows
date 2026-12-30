import { launch, URL } from "../helpers.mjs";
export async function start(opts = {}) {
  const env = await launch(opts);
  await env.page.goto(URL); await env.page.waitForSelector(".shell", { timeout: 15000 }); await env.page.waitForTimeout(600);
  const results = [];
  env.step = async (name, fn) => {
    try { const r = await fn(); results.push([name, r === false ? "FAIL" : "PASS"]); if (r === false) console.log("FAIL", name); else console.log("PASS", name); }
    catch (e) { results.push([name, "FAIL"]); console.log("FAIL", name, "::", String(e.message).split("\n")[0].slice(0, 220)); }
  };
  env.shot = (n) => env.page.screenshot({ path: `e2e/shell/${n}.png` });
  env.finish = async () => { console.log("ERRORS:", env.errors.length); env.errors.slice(0, 10).forEach((e) => console.log(" -", e.slice(0, 200))); await env.browser.close(); };
  return env;
}
export const ok = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };
export const nav = (page) => page.evaluate(() => JSON.stringify({ s: window.__nav?.getState?.().section }));
