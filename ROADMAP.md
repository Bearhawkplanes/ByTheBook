# ByTheBook rebuild: what has to be redone

Everything the old Electron app (v1.1.1) did, sorted by how much the app needs it.
Nothing uses the old app, so the old `.bcl` format and old profiles are **not** carried over.

Legend: ✅ done in this rebuild · 🔨 partly done · ⬜ not started

## P0: the app is useless without these (build first)

All P0 items were built and tried in the running app on Dec 16, 2026 (import, check-offs, sign-off, autosave, reopen, pictures, PDF page jump, log).

| # | Feature | Notes | State |
|---|---|---|---|
| 1 | Project setup | Tauri 2 (Rust) + Svelte 5 + TypeScript, Vite | ✅ |
| 2 | Checklist file format | One SQLite file per checklist (`.btb`): the checklist, its pictures/PDFs and its log in one file. Crash-safe, a tick writes a few KB, no hand-made compaction | ✅ |
| 3 | Save folder | `Documents/ByTheBook/Checklists`; another folder can be picked in Settings (checklists copied over on request); `BTB_SAVES` overrides for testing | ✅ |
| 4 | Main menu | List checklists with progress and last change; create, open, rename, duplicate, delete (to Recycle Bin) | ✅ |
| 5 | Checklist structure | Sections > main items > steps; add, rename, delete, reorder (move up/down) | ✅ |
| 6 | Check off work | Tick steps with name + time stamp; a main item ticks when all its steps are done; progress per item, section and whole job | ✅ |
| 7 | Autosave | Debounced save after every change and when leaving a checklist | ✅ |
| 8 | Details panel | Notes, qty, size, values/spec, ref. page, which PDF, source (manual / custom) | ✅ |
| 9 | Pictures on items | Add images from disk, view large or as a grid, caption, remove | ✅ |
| 10 | PDF manual | Attach PDFs to the checklist; viewer with page nav and zoom; a step jumps to its ref. page | ✅ |
| 11 | Import from text | Outline format (`#`, `##`, `-`, `>`, `\| qty:` …) and JSON, live preview, "Copy instructions for an AI" | ✅ |
| 12 | Activity log | Every check, uncheck, sign-off and work photo recorded in the checklist file; filter by person, kind and words; save as CSV (opens in Excel) | ✅ |
| 13 | Section tabs + jump | Tabs along the top of the list that scroll to a section | ✅ |

## P1: needed for real shop use (next)

| # | Feature | Notes | State |
|---|---|---|---|
| 14 | Sign-offs | Sign-off sections; main item sign-off with a name (no PIN yet) | ✅ (names, no PIN) |
| 15 | Search in the checklist | Ctrl+F; hits highlighted, Enter / Shift+Enter steps through them, opens folded items | ✅ |
| 16 | Undo / redo for building | Ctrl+Z / Ctrl+Shift+Z and buttons in Edit mode; check-offs, sign-offs and work photos are never undone and clear the history | ✅ |
| 17 | Keyboard | ↑/↓, ←/→ fold, Space, Ctrl+E, Enter adds the next line, Delete; Ctrl+B section, Ctrl+N main item, Ctrl+M step, R rename; Tab / Shift+Tab switch the right-hand tabs; Ctrl+S save, Ctrl+P print; main menu: Ctrl+N, Ctrl+A, Shift+↑/↓, F2, Backspace (folder up). Not yet: changing the keys | ✅ |
| 18 | Work photos | Proof photos per line with who/when, a Work photos tab, a gallery page, full-screen viewer with Jump to; can't be removed after sign-off | ✅ |
| 19 | Start a new job / fresh copy | Copy content, clear progress | ✅ (main menu: Start a new job, Duplicate) |
| 20 | Folders on the main menu | Folders and sub-folders in the sidebar; drag checklists (or folders) onto a folder, or "Move to…"; a folder shows its sub-folders' checklists too; search box; deleting a folder keeps its checklists. Stored as names only (`.folders.json`), files never move | ✅ |
| 21 | PDF viewer, full | Search across every PDF (words read once and kept in the file), matches highlighted on the page, the PDF's own contents list, your own bookmarks, full PDF screen (top-bar PDF button): PDF list, every page listed under the PDF's own chapters with its first line or your name for it, name pages, search page numbers / names / words, and a step box to link the page (or a page range) to each step in turn (L, Shift+L, [ ]) | ✅ |
| 22 | Printable checklist (PDF export) | Print / export (Ctrl+P): blank or with check-offs, details, notes, pictures, work photos; name/date boxes; "Microsoft Print to PDF" makes the PDF. Also: full copy or blank copy of the .btb file | ✅ (not yet tried on real paper) |
| 23 | Backups | Every 10 min while changing, and on close, into `Backups/<checklist>/`; newest 3 kept; restore opens as a new checklist next to the original | ✅ |
| 24 | Shrink big photos | 2560 px, turned upright, 480 px previews for work photos; runs off the UI thread (Settings switch) | ✅ |
| 25 | Settings | Dark (default) / light / match Windows; every base colour editable per theme; size (Ctrl +/−/0); name; shrink switch; save folder | ✅ |
| 26 | Multi-select | Main menu: Ctrl/Shift click, move, delete. Checklist (Edit): Ctrl/Shift click, Ctrl+A; set PDF, set page, delete (one undo step) | ✅ |
| 27 | Drag & drop | Drop on the window: .btb / outline files import on the main menu; pictures go to the selected line (Edit) or as work photos (Work); PDFs add a manual (Edit) | ✅ |

## P2: valuable, can wait

| # | Feature | Notes | State |
|---|---|---|---|
| 28 | Video player + clips | Link or import videos, mark start/end, attach clips to steps; ffmpeg as a Tauri sidecar | ⬜ |
| 29 | Drawing and text on pictures | Strokes and text stored as data over the image | ⬜ |
| 30 | Right-click a picture | Save as, copy, open in another program (pictures and work photos everywhere) | ✅ |
| 31 | Mechanical wording switch | In Print / export, saved per checklist: Project / Serial no. / Technician / Inspector boxes, "inspector sign-off", "Torque / spec" label | ✅ |
| 32 | Auto-update | `tauri-plugin-updater` + GitHub release workflow | ⬜ |
| 33 | Portable mode | A `Checklists` folder next to ByTheBook.exe is used automatically | ✅ |
| 34 | Loading screen | Probably unnecessary: Tauri starts fast | ⬜ |
| 35 | Tutorial | Was a placeholder; decide what it should be | ⬜ |
| 36 | Visual redesign | Owner picked option A (refined current dark look). Done: top bar is Edit / Menu / Settings (Photos, Log, Print, Import, Backups, Save a copy moved into Menu), name badge, draggable divider between list and right side (remembered; double-click resets). Main menu and pop-ups carried over (shared window style, outlined buttons, name badge + gear in the sidebar). Demo engine checklist added (button on main menu; pictures + 9-page PDF built into the app, sources in scripts/) | 🔨 |

## P3: skipped for now (owner's decision)

| # | Feature | Notes |
|---|---|---|
| 37 | Profile, PINs, roster, Boss role | Names are typed for now |
| 38 | Tamper detection, error codes, recovery codes | |
| 39 | Worker mode, master file lock | |
| 40 | PIN-protected log, edit unlock | |

## Later (from the old notes)

- Host computer that mirrors every laptop's checklists and keeps history.
- Phone version served by the host on the shop Wi-Fi (camera → work photo). The web-based screens are kept for this reason.

## How to run it

```
cd rebuild
npm install
npm run tauri dev      # run while developing
npx tauri build        # make ByTheBook.exe and an installer (src-tauri/target/release)
```

Checklists are saved in `Documents/ByTheBook/Checklists` (`BTB_SAVES` overrides it).
`BTB_WINDOW_AT=x,y` opens the window at a screen position (testing on a second monitor).
Tests: `npm test` (screen logic) and `cd src-tauri && cargo test` (files, folders, backups, export). `npm run check` checks the types.
