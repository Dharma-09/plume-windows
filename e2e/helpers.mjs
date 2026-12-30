// Shared e2e helpers. Browser mode: vite dev server on http://localhost:1420 (already running via `npm run tauri dev`, or `npm run web`),
// storage falls back to localStorage, so each test context starts clean. Native mode: connect to the real app over WebView2 CDP.
import { chromium } from "playwright-core";
export const URL = process.env.PLUME_URL || "http://localhost:1420";
export async function launch({ headless = true } = {}) {
  const browser = await chromium.launch({ channel: "msedge", headless });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  return { browser, ctx, page, errors };
}
/** Real Tauri app: start plume.exe with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222, then connect. */
export async function connectNative(port = 9222) {
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  return { browser, pages: browser.contexts().flatMap((c) => c.pages()) };
}
