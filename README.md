# Plume for Windows

Calendar, tasks and notes in one place. A Windows port of [Plume for Mac](https://github.com/Dharma-09/plume), built with Tauri 2 (Rust) and React + TypeScript. Workspace files are interchangeable with the Mac app.

## Install

Download `Plume_<version>_x64-setup.exe` from [Releases](https://github.com/Dharma-09/plume-windows/releases/latest) and run it. Installed copies check for updates by themselves and ask before installing one (Settings › About › Check for updates).

## Develop

```
npm install
npm run typecheck && npm test      # TypeScript checks and unit tests
npm run dev                        # the app with hot reload (tauri dev)
cd src-tauri && cargo test --lib   # Rust tests
```

`SPEC.md` explains the layout and the Windows substitutions for Mac features.

## Release a new version

1. Bump `version` in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` (all the same).
2. `PLUME_NOTES="What changed" node tools/release.mjs` builds a signed installer and publishes it as a GitHub release with `latest.json`.

Updates are signed. The private key lives outside the repo (`%USERPROFILE%\.plume-signing\plume.key`); the matching public key is in `src-tauri/tauri.conf.json`. Losing the key means installed copies can no longer be updated.
