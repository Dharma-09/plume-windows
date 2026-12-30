// Builds a signed Plume installer and publishes it as a GitHub release, which installed copies pick up as an update.
//   node tools/release.mjs            build + sign + publish the version in src-tauri/tauri.conf.json
//   node tools/release.mjs --dry-run  build + sign + write latest.json, publish nothing
// The signing key stays outside the repo: %USERPROFILE%\.plume-signing\plume.key (set PLUME_SIGNING_KEY to use another).
// Before running: bump "version" in package.json, src-tauri/tauri.conf.json and src-tauri/Cargo.toml (all three the same).
import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const REPO = "Dharma-09/plume-windows";
const dry = process.argv.includes("--dry-run");
const run = (cmd, env = {}) => execSync(cmd, { stdio: "inherit", env: { ...process.env, ...env } });

const conf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const cargo = readFileSync("src-tauri/Cargo.toml", "utf8").match(/^version\s*=\s*"([^"]+)"/m)?.[1];
const version = conf.version;
if (pkg.version !== version || cargo !== version) throw new Error(`Versions differ: tauri.conf ${version}, package.json ${pkg.version}, Cargo.toml ${cargo}`);

const keyFile = process.env.PLUME_SIGNING_KEY || join(homedir(), ".plume-signing", "plume.key");
if (!existsSync(keyFile)) throw new Error(`Signing key not found at ${keyFile}`);

run("npm run tauri -- build --bundles nsis", { TAURI_SIGNING_PRIVATE_KEY: readFileSync(keyFile, "utf8"), TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "" });

const dir = "src-tauri/target/release/bundle/nsis";
const exe = `Plume_${version}_x64-setup.exe`;
if (!existsSync(join(dir, exe)) || !existsSync(join(dir, `${exe}.sig`))) throw new Error(`Missing ${exe} or its .sig in ${dir}`);

const notes = process.env.PLUME_NOTES || `Plume for Windows ${version}`;
const latest = {
  version,
  notes,
  pub_date: new Date().toISOString(),
  platforms: {
    "windows-x86_64": {
      signature: readFileSync(join(dir, `${exe}.sig`), "utf8").trim(),
      url: `https://github.com/${REPO}/releases/download/v${version}/${exe}`,
    },
  },
};
mkdirSync("release", { recursive: true });
writeFileSync("release/latest.json", JSON.stringify(latest, null, 2));
console.log(`\nlatest.json written for ${version}`);
if (dry) { console.log("Dry run: nothing published."); process.exit(0); }

run(`gh release create v${version} "${join(dir, exe)}" "${join(dir, exe + ".sig")}" release/latest.json --repo ${REPO} --title "Plume ${version}" --notes "${notes.replace(/"/g, "'")}"`);
console.log(`Published v${version}. Installed copies will offer it as an update.`);
