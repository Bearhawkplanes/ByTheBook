<img src="src-tauri/icons/128x128.png" width="72" align="right" alt="">

# ByTheBook

**Step-by-step checklists for shop work, done by the manual.** Build a checklist once, with its manual pages, pictures, parts and times, then check off each job as it's done. Every check-off records who did it and when. It works fully offline on Windows.

**[Download the latest version](https://github.com/Bearhawkplanes/ByTheBook/releases/latest)**: the installer, or the portable .exe that runs without installing (it can even run from a USB stick).

## What it does

- **Checklists:** sections, main items and steps, with notes, quantity, size, torque or spec, and manual pages on every line. Sign-off sections need an inspector's sign-off.
- **Parts list** at the top of a checklist. Combine identical parts and save the list for Excel, or print it.
- **Estimated time** on any line, with time left per section and per job.
- **Problem flags:** report a problem on a line; it stays flagged until someone marks it fixed, with a note.
- **The manual inside the checklist:** PDF pages linked to steps, highlights, page names, and searching every page.
- **Pictures and video:** drawings and text on pictures, a video player with clips on steps, and work photos taken from files or a webcam.
- **Every job at a glance:** folders, search inside every checklist, and each job's progress, open problems and time left.
- **Records:** an activity log, automatic saving and backups, and printed or PDF copies with a cover page and signature lines.
- **Importing:** from Excel or CSV, or from a text outline (written by hand or by an AI chatbot).
- **On the shop floor:** dark and light themes, adjustable colours and size, and a shop-floor mode with big buttons for touchscreens and gloves.

There's a demo checklist (an engine build) to try it all: main menu → *Add the demo checklist*.

## Versions

Version 2 is a complete rebuild on Tauri (a Rust core with the screens in Svelte), in place of the original Electron app. It's much smaller and faster, and it stays quick with checklists of thousands of steps and pictures. It doesn't open the 1.x `.bcl` files.

The original Electron app (versions 1.0 to 1.1) is kept on the [`electron` branch](https://github.com/Bearhawkplanes/ByTheBook/tree/electron), labelled `electron-final`.

## For developers

```
npm install
npm run tauri dev      # run while developing
npx tauri build        # make ByTheBook.exe and an installer (src-tauri/target/release)
npm test               # screen logic tests;  cd src-tauri && cargo test  for the file side
```

- `src-tauri/src/store.rs`: checklist files (one SQLite database per checklist, `.btb`), media, log, search.
- `src-tauri/src/lib.rs`: the commands the screens call, and the `media://` protocol for pictures.
- `src/lib/app.svelte.ts`: app state and every action (check off, sign off, build, autosave).
- `src/lib/*.svelte`: the screens. `src/app.css`: colours, type and shared styles.
- `src/lib/model.ts`: the checklist data, progress, times. `src/lib/serial.ts`: fast saving.
- `src-tauri/icons/source/icon.svg`: the icon. Run `npx tauri icon src-tauri/icons/source/icon.svg` after changing it.

**Making a release:** set `version` in `package.json`, write `docs/releases/v<version>.md`, then push a tag `v<version>`. GitHub builds the installer and the portable .exe and puts them on a draft release, ready to read through and publish (`.github/workflows/release.yml`).

See [ROADMAP.md](ROADMAP.md) for what's done, what's next, and the stress-test results.
