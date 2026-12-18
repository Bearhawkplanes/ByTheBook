# ByTheBook

Offline desktop app for shop work done step by step, by the manual. Built on Tauri: a Rust core with the
screens in Svelte.

The original Electron app (versions 1.0 to 1.1) is kept on the
[`electron` branch](https://github.com/Bearhawkplanes/ByTheBook/tree/electron), labelled `electron-final`.
This version replaced it on `main` on Dec 17, 2026. It does not open the old app's `.bcl` files.

- `src-tauri/src/store.rs`: checklist files (one SQLite database per checklist, `.btb`), media, log.
- `src-tauri/src/lib.rs`: the commands the screens call, and the `media://` protocol for pictures.
- `src/lib/app.svelte.ts`: app state and every action (check off, sign off, build, autosave).
- `src/lib/*.svelte`: the screens. `src/app.css`: colours, type and shared styles.
- `src/lib/outline.ts`: the "Import from text" outline reader and the AI instructions.

See [ROADMAP.md](ROADMAP.md) for what is done and what is next, and how to run it.
