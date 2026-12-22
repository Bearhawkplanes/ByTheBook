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
| 8 | Details panel | Notes, qty, size, values/spec, PDF pages (a list like `3, 7-9`), which PDF, source (manual / custom) | ✅ |
| 9 | Pictures on items | Add images from disk; Fit, Stack and Grid views (remembered); double-click to zoom in Fit view, drag to move around; caption, remove | ✅ |
| 10 | PDF manual | Attach PDFs to the checklist; viewer with page nav and zoom; a step jumps to its ref. page | ✅ |
| 11 | Import from text | Outline format (`#`, `##`, `-`, `>`, `\| qty:` …) and JSON, live preview, "Copy instructions for an AI" | ✅ |
| 12 | Activity log | Every check, uncheck, sign-off and work photo recorded in the checklist file; filter by person, kind and words; save as CSV (opens in Excel). Also from the main menu (⋯ > Activity log) without opening the checklist | ✅ |
| 13 | Section tabs + jump | Boxed tabs with a visible scroll bar; the bar follows as you scroll and slides when you jump; a done section's tab turns green with a tick, and the section gets a green edge on the left. Centred section titles, each main item in its own box with its steps inside | ✅ |

## P1: needed for real shop use (next)

| # | Feature | Notes | State |
|---|---|---|---|
| 14 | Sign-offs | Sign-off sections; main item sign-off with a name (no PIN yet) | ✅ (names, no PIN) |
| 15 | Search in the checklist | Ctrl+F; hits highlighted, Enter / Shift+Enter steps through them, opens folded items | ✅ |
| 16 | Undo / redo for building | Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y (no buttons: owner's choice); check-offs, sign-offs and work photos are never undone and clear the history | ✅ |
| 17 | Keyboard | Fixed: Tab switches between the checklist and the right side (orange line; on the right ↑/↓ change tabs), ↑/↓ line, Shift+↑/↓ section, Ctrl+↑/↓ main item, ←/→ pictures (Pictures tab) or fold, Delete, Enter adds the next line. **Changeable** (Menu > Shortcuts…, or Settings): save, undo/redo, Edit, search, check, fold, new section / main item / step, rename, select all, add pictures / work photos, each right-hand tab, next/previous tab, hide drawings, PDF screen, work photos, log, print, settings, menu, back to checklists, go to section 1-10. A key given to one action is taken from another; Reset puts them back. Main menu: Ctrl+N, Ctrl+A, Shift+↑/↓, F2, Backspace (folder up) | ✅ |
| 18 | Work photos | Proof photos per line with who/when, a Work photos tab, a gallery page, full-screen viewer with Jump to; can't be removed after sign-off | ✅ |
| 19 | Start a new job / fresh copy | Copy content, clear progress | ✅ (main menu: Start a new job, Duplicate) |
| 20 | Folders on the main menu | Folders and sub-folders in the sidebar; drag checklists (or folders) onto a folder, or "Move to…"; a folder shows its sub-folders' checklists too; search box; deleting a folder keeps its checklists. Stored as names only (`.folders.json`), files never move | ✅ |
| 21 | PDF viewer, full | PDF tab: "This step" stacks every page on the selected line (Remove from step), "Whole PDF" shows one whole page at a time (◀ ▶, ←/→, page box) with **Add to step**. PDF screen (top-bar PDF button): every page in one scrolling stack, **Add to step** (or A) goes back to the checklist where the next line clicked gets the page (banner, Esc cancels); green chips show the steps on each page. A line can have several pages. Highlighter: drag over text on any page (works on scanned pages too), click a highlight to remove it. Search across every PDF (page numbers, printed page numbers like "p.ii", page names, chapters, bookmarks, words); "7 of 23" steps through each match (Enter / Shift+Enter), the current one in orange; Only matches. Page list: the PDF's own page numbers (Both / Book / File), your own chapters (Options > Add chapter; right-click to rename, move or delete) which replace the PDF's bookmarks, coloured page rows | ✅ |
| 22 | Printable checklist (PDF export) | Print / export (Ctrl+P): **Save as PDF…** writes the file straight away (no printer dialog), or Print…. Cover page (project, serial no., technician, inspector, dates, progress, section summary), each section on a new page, items 1.1 with steps a, b, c, qty/size/spec/manual page, notes, pictures, done by and when or blank initials lines, grey inspector sign-off bars, Remarks and final signature, page X of Y. Letter or A4; blank or with check-offs. Samples in `samples/` | ✅ |
| 23 | Backups | Every 10 min while changing, and on close, into `Backups/<checklist>/`; newest 3 kept; restore opens as a new checklist next to the original | ✅ |
| 24 | Shrink big photos | 2560 px, turned upright, 480 px previews for work photos; runs off the UI thread (Settings switch) | ✅ |
| 25 | Settings | Tabs down the left: Appearance (dark default / light / match Windows, size Ctrl +/−/0, every colour per theme), You and people, Shortcuts, Pictures (shrink switch), This checklist (storage used, mechanical wording), Save folder | ✅ |
| 26 | Multi-select | Main menu: Ctrl/Shift click, move, delete. Checklist (Edit): Ctrl/Shift click, Ctrl+A; set PDF, set pages, delete (one undo step). Menu > Set PDF for lines without one… | ✅ |
| 27 | Drag & drop | Drop on the window: .btb / outline files import on the main menu; pictures go to the selected line (Edit) or as work photos (Work); PDFs add a manual (Edit) | ✅ |

## P2: valuable, can wait

| # | Feature | Notes | State |
|---|---|---|---|
| 28 | Video player + clips | Top bar > Video. Add a video: import it into the file (up to 300 MB) or call to the file on disk. Play, ±5 s, speed, a time bar to click or drag. Select Timestamps: two green handles and Start / End boxes (I / O keys), Play selection. Assign to…: Install selection (the part is recorded into the file at Native / 720p / 480p, with or without sound, pick by size) or Call to timestamps (plays from the video), then pick the step (search, section tabs, Assign here, ↑/↓ Enter). Clips show on the Pictures tab as a still until clicked, then loop their part. Videos picked or dropped on a line go to the player. Videos are read a piece at a time (no ffmpeg needed) | ✅ |
| 29 | Drawing and text on pictures | Edit mode, Fit view: Draw (8 colours, size) and Text (click to place; drag to move, click to change or remove); undo the last mark, clear all. Stored as data over the picture, the picture itself is never changed. The eye hides them all without deleting. Text: 7 fonts every Windows computer has, bold, 8 colours or any colour | ✅ |
| 30 | Right-click a picture | Copy (with drawings unless hidden), Download with drawings, Download without drawings (pictures and work photos everywhere) | ✅ |
| 31 | Mechanical wording switch | In Print / export, saved per checklist: Project / Serial no. / Technician / Inspector boxes, "inspector sign-off", "Torque / spec" label | ✅ |
| 32 | Update notice | The main menu says when a newer release is published on GitHub and opens its download page (Settings > Updates to turn off). The installer replaces the old version in place and deletes nothing (`src-tauri/installer/hooks.nsh`). Installing by itself is not planned | ✅ |
| 33 | Portable mode | A `Checklists` folder next to ByTheBook.exe is used automatically | ✅ |
| 34 | Loading screen | Shown while opening, closing, printing and saving big checklists (card fades in after 0.15 s) | ✅ |
| 35 | Tutorial | Was a placeholder; decide what it should be | ⬜ |
| 36 | Visual redesign | Owner picked option A (refined current dark look). Done: undo/redo buttons removed from the top bar (keys only); boxed main items and centred section titles;  top bar is Edit / Menu / Settings (Photos, Log, Print, Import, Backups, Save a copy moved into Menu), name badge, draggable divider between list and right side (remembered; double-click resets). Main menu and pop-ups carried over (shared window style, outlined buttons, name badge + gear in the sidebar). Demo engine checklist added (button on main menu; pictures + 9-page PDF built into the app, sources in scripts/) | 🔨 |

## Added Dec 17, 2026 (owner's picks from the suggestions)

| # | Feature | Notes | State |
|---|---|---|---|
| 37 | Problem flags | Details tab, any mode: Report a problem (who and when), Mark fixed with a note. Red flag with the count on the row; Problems in the Menu and in the top bar list them all with a jump to each. Logged, not undoable (a record, like check-offs). Printed on a filled copy; cleared on "start a new job" | ✅ |
| 38 | Estimated time | Details tab, Edit mode: 45m, 1h 30m, 1:30, 2h, 1 day (8 h). Shown on the row; time left per section, in the top bar and on the main menu; on the printed cover and section table | ✅ |
| 39 | Parts list | Menu > Parts list: every line with a quantity or size; combine the same parts (numbers added up); only lines not done; Save for Excel (CSV) or Print | ✅ |
| 39b | Parts list section | Edit mode: **More… → Parts list** (next to "+ Section") adds it at the very top; one per checklist, can't be moved below other sections. Works like a section: parts are main items with steps, checked off; Qty and Size boxes right on the row while editing. Minimize with the arrow on its heading (remembered). Numbered P1, P2… and the sections after it still count from 1 | ✅ |
| 40 | Webcam photos | Camera button for work photos (Details) and pictures (Pictures tab, Edit mode). Choose the camera, Space takes a photo, take several, Add. Shrunk like other work photos | ✅ |
| 41 | Shop-floor mode | Settings > Appearance, or Menu: bigger check boxes, rows, tabs and buttons for a touch screen or gloves | ✅ |
| 42 | Search every checklist | Main menu search also looks inside every checklist (lines, notes, details, problems); click a result to open at that line. 0.37 s over 301 files incl. a 2 GB one | ✅ |
| 43 | Job overview | Main menu table: Progress, open Problems, Time left, Last changed (older files show them after their next save) | ✅ |
| 44 | Import from Excel | Import a file… or drop: .xlsx / .xls / .ods / .csv. Choose each column's job (guessed from the headings), preview, Create checklist or Add to this checklist. Example: `samples/import-example.xlsx` | ✅ |

## P3: skipped for now (owner's decision)

| # | Feature | Notes |
|---|---|---|
| 37 | PINs, Boss role, recovery code | The People list (names only) is done: Menu > People…, the name badge, or Settings; pick who is working, add or take off names |
| 38 | Tamper detection, error codes, recovery codes | |
| 39 | Worker mode, master file lock | |
| 40 | PIN-protected log, edit unlock | |

## Found in the old app (checked Dec 16, 2026)

Everything found is now in the rebuild except what the owner skipped (P3: PINs, tamper detection, worker mode, master file).
Not carried over on purpose: the 5,000-entry log cap and the 2 GB file limit (the SQLite file needs neither), the loading screen and its custom animation.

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

## Save and export test (Dec 21, 2026)

`src/lib/savetest.ts` makes checklists inside the real app, uses every way of saving, exporting and importing, closes and
opens them again and compares. To run it: a folder with `in` (test files), `out` and `saves`, then start the app with
`BTB_RUN=save`, `BTB_SAVES=<folder>/saves` and `BTB_STRESS=<report file>`. Set `WEBVIEW2_USER_DATA_FOLDER` to a folder of
its own too, or the test changes your own name, colours and zoom.

## Stress test (Dec 17, 2026)

A 2 GB checklist: 60 sections, 3,600 main items, 28,800 steps, 1,200 pictures (some 4000×3000), work photos,
50,000 log entries and a 1,500-page, 249 MB manual; plus 300 other checklists on the main menu.
Measured inside the real app on a Ryzen 7 7800X3D (slower PCs will take longer, in proportion).

| What | Before | After | Fix |
|---|---|---|---|
| Open the checklist | 2.3 s, 680 MB, 252,000 page elements | 0.3 s, 50 MB, 4,800 | Main items drawn only near the screen (`Lazy.svelte`, `lazy.ts`) |
| Scroll, worst frame | 242 ms | 27 ms | same |
| Edit mode on / off | 1.5 s / 1.3 s | 0.17 s / 0.03 s | same |
| Undo | 1.7 s | 0.3 s | same; undo keeps at most ~150 MB |
| Every save | 0.5 s freeze | no freeze (0.1 s of work in slices) | `serial.ts`: checklist text written field by field, a slice per frame |
| Activity log, 50,000 entries | never opened | 0.3 s | 300 rows at a time, Show more |
| Close after removing 300 pictures | 17–19 s | 0.4–0.7 s | one transaction; space given back with incremental vacuum |
| Export a copy | 23 s | 5 s | no second compaction; reads on its own connection |
| Backup (every 10 min) | saves and pictures waited ~5 s | no waiting | WAL mode while open; closing never waits for a backup |
| Open the 1,500-page PDF | 2.2 s, whole file loaded | 0.4 s | read a piece at a time (Range) |
| 60 picture previews | full-size pictures | 0.03 s (0.2 s the first time) | `media://id?t`: small preview made once, kept in the file |
| Video step picker, 32,000 lines | all drawn | only the visible lines | fixed-height lines |
| New checklist | 30 ms | 11 ms | one write |

Loading screen (`Busy.svelte`) while a checklist opens or closes, a PDF is made, a copy is saved.

To run it again: `STRESS_DIR=<empty folder>`, then in `src-tauri`
`cargo test --release stress_images -- --ignored --nocapture`, print `big.html` to `big.pdf` with Edge, and
`cargo test --release stress_build -- --ignored --nocapture`. Then start the app with `BTB_SAVES=<folder>\saves`
and `BTB_STRESS=<report file>`: it runs `src/lib/stress.ts`, writes the timings and closes itself.
