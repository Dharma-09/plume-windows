import { launch, URL } from "../helpers.mjs";
import { install } from "./mock.mjs";
const { browser, ctx, page, errors } = await launch(); page.setDefaultTimeout(8000);
const log = (k, v) => console.log(k.padEnd(34), v);
const shot = (n) => page.screenshot({ path: `e2e/area-db/${n}.png` });
process.once("uncaughtException", async (e) => { console.log("FAIL", String(e).slice(0,300)); await page.screenshot({ path: "e2e/area-db/p2-fail.png" }).catch(()=>{}); process.exit(1); });
const mock = await install(ctx);
await page.goto(URL); await page.waitForTimeout(1500);
// signed out account menu
await page.locator(".sb-foot, footer").first().getByText("Plume").click().catch(async()=>{ await page.getByText("Plume", {exact:true}).last().click(); });
await page.waitForTimeout(300); await shot("pr-menu");
await page.getByText("Sign in…").click(); await page.waitForTimeout(500); await shot("pr-signedout");
log("settings profile signed-out", (await page.locator("body").innerText()).includes("Email me a code") ? "sign-in form shown" : "NO FORM");
const email = page.locator('.pp-signin input[type=email]');
await email.fill("me@example.com"); await page.getByRole("button", { name: "Email me a code" }).click(); await page.waitForTimeout(500);
await page.locator('.pp-signin input[placeholder="123456"]').fill("123456"); await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForTimeout(1500);
await shot("pr-profile");
log("profile shown", (await page.locator(".pp-pane").innerText()).replace(/\s+/g," ").slice(0,200));
// edit
const nameInput = page.locator(".pp-field", { hasText: "Name" }).locator("input").first();
await nameInput.fill("Me Renamed");
await page.locator(".pp-field", { hasText: "Title or position" }).locator("input").fill("Lead");
log("save enabled", await page.getByRole("button", { name: "Save profile" }).isEnabled());
await page.getByText("Discard changes").click(); log("discard -> name", await nameInput.inputValue());
await nameInput.fill("Me Renamed"); await page.getByRole("button", { name: "Orange colour" }).click().catch(()=>page.locator('[aria-label="orange colour"]').click());
await page.locator('.pp-pane textarea').fill("Hello bio"); await page.getByRole("button", { name: "Use this PC's" }).click();
await page.getByRole("button", { name: "Save profile" }).click(); await page.waitForTimeout(700);
log("saved msg", (await page.locator(".pp-pane").innerText()).includes("Saved") ? "Saved." : "no msg");
log("mock me", JSON.stringify({ n: mock.me.name, t: mock.me.title, c: mock.me.color, tz: mock.me.timezone, b: mock.me.bio }));
await shot("pr-saved");
// preset avatar picture
await page.locator('[aria-label="Use picture 1"]').click().catch(e=>log("avatar btn", "missing")); await page.waitForTimeout(800);
log("photo reqs", mock.reqs.filter(r=>/photo/.test(r)).join(",") || "none");
// reload -> persisted signed in
await page.reload(); await page.waitForTimeout(1800);
await page.getByText("People", { exact: true }).first().click(); await page.waitForTimeout(800);
log("after reload signed in", (await page.locator(".pp-page").innerText()).replace(/\s+/g," ").slice(0,120));
// teamspace: new page in sidebar
await page.locator('[aria-label="New page in Launch team"]').click({ force: true }); await page.waitForTimeout(1500);
await shot("pr-teampage");
log("sidebar team", (await page.locator(".pp-side").innerText()).replace(/\s+/g," "));
log("team reqs", mock.reqs.filter(r=>/pages/.test(r)).slice(-4).join(" | "));
// Private page share via context? skip. Sign out
await page.locator('button:has-text("Me Renam")').last().click();
await page.waitForTimeout(300);
await page.getByText("Profile", { exact: true }).click(); await page.waitForTimeout(500);
await page.getByRole("button", { name: "Sign out" }).click(); await page.waitForTimeout(800);
log("after sign out", (await page.locator("body").innerText()).includes("Email me a code") ? "form shown" : "??");
log("signout req", mock.reqs.filter(r=>/signout/.test(r)).join(","));
await page.reload(); await page.waitForTimeout(1500);
await page.getByText("People", { exact: true }).first().click(); await page.waitForTimeout(500);
log("reload after signout", (await page.locator(".pp-center").innerText()).slice(0,40));
log("errors", JSON.stringify(errors.filter(e=>!/ERR_FAILED|40\d|429/.test(e))));
await browser.close();
