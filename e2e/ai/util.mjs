import { chromium } from "playwright-core";
export const URL = process.env.PLUME_URL || "http://localhost:1420";
/** Like helpers.launch, but kills vite HMR so other agents' edits do not reload the page mid-test. */
export async function launch2({ viewport = { width: 1280, height: 800 }, headless = true } = {}) {
  const browser = await chromium.launch({ channel: "msedge", headless });
  const ctx = await browser.newContext({ viewport });
  await ctx.addInitScript(() => {
    const W = window.WebSocket;
    window.WebSocket = function (url, proto) {
      if (proto === "vite-hmr" || (Array.isArray(proto) && proto.includes("vite-hmr"))) {
        return { addEventListener() {}, removeEventListener() {}, send() {}, close() {}, readyState: 0 };
      }
      return new W(url, proto);
    };
    window.WebSocket.prototype = W.prototype; Object.assign(window.WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
  });
  const page = await ctx.newPage(); page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", (e) => errors.push("PAGEERR " + String(e)));
  page.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) errors.push(m.text()); });
  return { browser, ctx, page, errors };
}
export const txt = async (page, sel) => (await page.locator(sel).count()) ? (await page.locator(sel).first().innerText()).replace(/\n/g, " | ") : "(none)";
export const settle = (page, ms = 700) => page.waitForTimeout(ms);
