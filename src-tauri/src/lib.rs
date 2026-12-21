mod photos;
mod store;
#[cfg(test)]
mod stress;

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use store::{Backup, Folders, LogEntry, MediaInfo, Opened, Progress, Res, Store, Summary};
use tauri::http::{Response, StatusCode};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

// ---------- where checklists live ----------

#[derive(Serialize, Deserialize, Default)]
struct Config {
    /// A save folder chosen in Settings.
    #[serde(default)]
    saves: Option<String>,
}

fn config_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("config.json"))
}

fn read_config(app: &AppHandle) -> Config {
    config_path(app)
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn write_config(app: &AppHandle, c: &Config) -> Res<()> {
    let p = config_path(app).ok_or("No settings folder")?;
    std::fs::create_dir_all(p.parent().unwrap()).map_err(|e| e.to_string())?;
    std::fs::write(&p, serde_json::to_vec_pretty(c).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

/// A `Checklists` folder next to the program makes it portable (a USB drive, say).
fn portable_dir() -> Option<PathBuf> {
    let d = std::env::current_exe().ok()?.parent()?.join("Checklists");
    d.is_dir().then_some(d)
}

/// Save folder, in order: `BTB_SAVES` (tests), Settings, portable folder, Documents/ByTheBook/Checklists.
fn saves_dir(app: &AppHandle) -> (PathBuf, &'static str) {
    if let Ok(p) = std::env::var("BTB_SAVES") {
        return (PathBuf::from(p), "test");
    }
    if let Some(p) = read_config(app).saves {
        return (PathBuf::from(p), "custom");
    }
    if let Some(p) = portable_dir() {
        return (p, "portable");
    }
    let docs = dirs::document_dir().unwrap_or_else(|| PathBuf::from("."));
    (docs.join("ByTheBook").join("Checklists"), "default")
}

#[derive(Serialize)]
struct SavesInfo {
    path: String,
    kind: &'static str,
    default: String,
}

#[tauri::command]
fn saves_info(app: AppHandle, s: State<Store>) -> SavesInfo {
    let (_, kind) = saves_dir(&app);
    let default = dirs::document_dir().unwrap_or_default().join("ByTheBook").join("Checklists");
    SavesInfo { path: s.dir().to_string_lossy().into_owned(), kind, default: default.to_string_lossy().into_owned() }
}

/// Uses another save folder from now on; `copy` copies the checklists and folder list over
/// (files already there are left alone). `path` None goes back to the usual folder.
#[tauri::command]
fn set_saves_dir(app: AppHandle, s: State<Store>, path: Option<String>, copy: bool) -> Res<SavesInfo> {
    let old = s.dir();
    let was = read_config(&app).saves;
    write_config(&app, &Config { saves: path })?;
    let (new, _) = saves_dir(&app);
    let r = use_saves_dir(&s, &old, new, copy);
    if let Err(e) = r {
        // Not usable (or not everything copied): stay with the folder that works.
        write_config(&app, &Config { saves: was })?;
        return Err(e);
    }
    Ok(saves_info(app, s))
}

fn use_saves_dir(s: &Store, old: &Path, new: PathBuf, copy: bool) -> Res<()> {
    std::fs::create_dir_all(&new).map_err(|e| e.to_string())?;
    if copy && new != old {
        store::copy_checklists(&old, &new)?;
    }
    s.set_dir(new)
}

// ---------- checklists ----------

#[tauri::command]
fn list_checklists(s: State<Store>) -> Res<Vec<Summary>> {
    s.list()
}

#[tauri::command]
fn create_checklist(s: State<Store>, json: String, progress: Progress, folder: Option<String>) -> Res<Summary> {
    s.create(&json, &progress, folder.as_deref())
}

#[tauri::command]
fn open_checklist(s: State<Store>, id: String) -> Res<Opened> {
    s.open(&id)
}

/// Backups run on their own thread: the page never waits for one.
fn backup_later(app: &AppHandle, id: String) {
    BACKING_UP.fetch_add(1, Ordering::SeqCst);
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(e) = app.state::<Store>().backup(&id) {
            eprintln!("backup of {id} failed: {e}");
        }
        BACKING_UP.fetch_sub(1, Ordering::SeqCst);
    });
}

static BACKING_UP: AtomicUsize = AtomicUsize::new(0);

/// Closing the window closes the checklist, which starts a backup: the program stays (without a window)
/// until that is written, at most two minutes.
fn finish_backups() {
    let t = std::time::Instant::now();
    while BACKING_UP.load(Ordering::SeqCst) > 0 && t.elapsed().as_secs() < 120 {
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
}

#[tauri::command]
fn save_checklist(app: AppHandle, s: State<Store>, json: String, progress: Progress) -> Res<()> {
    if let Some(id) = s.save(&json, &progress)? {
        backup_later(&app, id);
    }
    Ok(())
}

#[tauri::command]
fn close_checklist(app: AppHandle, s: State<Store>, keep: Option<Vec<String>>) -> Res<()> {
    if let Some(id) = s.close(keep)? {
        backup_later(&app, id);
    }
    Ok(())
}

#[tauri::command]
async fn rename_checklist(app: AppHandle, id: String, name: String) -> Res<Summary> {
    // On another thread: it may have to wait for a backup that is reading the file.
    tauri::async_runtime::spawn_blocking(move || app.state::<Store>().rename(&id, &name)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn duplicate_checklist(app: AppHandle, id: String, name: String, fresh: bool) -> Res<Summary> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Store>().duplicate(&id, &name, fresh)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn delete_checklist(app: AppHandle, id: String) -> Res<()> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Store>().delete(&id)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
fn folders_get(s: State<Store>) -> Res<Folders> {
    s.folders()
}

#[tauri::command]
fn folders_set(s: State<Store>, folders: Folders) -> Res<Folders> {
    s.set_folders(&folders)
}

#[tauri::command]
async fn backups_list(app: AppHandle, id: String) -> Res<Vec<Backup>> {
    app.state::<Store>().backups(&id)
}

#[tauri::command]
async fn backup_now(app: AppHandle, id: String) -> Res<Backup> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Store>().backup(&id)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn backup_restore(app: AppHandle, path: String) -> Res<Summary> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Store>().restore(&path)).await.map_err(|e| e.to_string())?
}

/// Save a copy of the open checklist elsewhere. A fresh copy passes the cleared checklist as
/// `json` and the media it still uses as `keep`.
// ---------- stress runs (only when started with BTB_STRESS=<report file>; see stress.ts) ----------
#[tauri::command]
fn stress_info() -> Option<String> {
    // BTB_RUN picks the run: "stress" (stress.ts) or "save" (savetest.ts).
    std::env::var("BTB_STRESS").ok().map(|_| std::env::var("BTB_RUN").unwrap_or_else(|_| "stress".into()))
}

#[tauri::command]
fn stress_note(line: String) {
    use std::io::Write;
    if let Ok(p) = std::env::var("BTB_STRESS") {
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(p) {
            let _ = writeln!(f, "{line}");
        }
    }
}

#[tauri::command]
fn stress_quit(app: AppHandle) {
    if std::env::var("BTB_STRESS").is_ok() {
        app.exit(0);
    }
}

/// Writes the window, as laid out for paper, to a PDF file. The page has to be in its print layout first.
#[tauri::command]
async fn save_pdf(window: tauri::WebviewWindow, path: String, a4: bool) -> Res<()> {
    #[cfg(windows)]
    {
        use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2Environment6, ICoreWebView2_7};
        use webview2_com::PrintToPdfCompletedHandler;
        use windows_core::{Interface, HSTRING};
        let (tx, rx) = std::sync::mpsc::channel::<Res<()>>();
        let fail = tx.clone();
        window
            .with_webview(move |wv| {
                let started = (|| -> windows_core::Result<()> {
                    unsafe {
                        let core: ICoreWebView2_7 = wv.controller().CoreWebView2()?.cast()?;
                        let env: ICoreWebView2Environment6 = wv.environment().cast()?;
                        let set = env.CreatePrintSettings()?;
                        let (w, h) = if a4 { (8.27, 11.69) } else { (8.5, 11.0) };
                        set.SetPageWidth(w)?;
                        set.SetPageHeight(h)?;
                        // Same margins as the page's own @page rule (16 mm top and bottom, 14 mm sides).
                        set.SetMarginTop(16.0 / 25.4)?;
                        set.SetMarginBottom(16.0 / 25.4)?;
                        set.SetMarginLeft(14.0 / 25.4)?;
                        set.SetMarginRight(14.0 / 25.4)?;
                        set.SetShouldPrintBackgrounds(true)?;
                        set.SetShouldPrintHeaderAndFooter(false)?;
                        let done = tx.clone();
                        let handler = PrintToPdfCompletedHandler::create(Box::new(move |hr, ok| {
                            let good = hr.is_ok() && ok;
                            let _ = done.send(if good { Ok(()) } else { Err("The PDF could not be written. Is the file open in another program?".into()) });
                            Ok(())
                        }));
                        core.PrintToPdf(&HSTRING::from(path.as_str()), &set, &handler)?;
                    }
                    Ok(())
                })();
                if let Err(e) = started {
                    let _ = fail.send(Err(format!("Could not make the PDF: {e}")));
                }
            })
            .map_err(|e| e.to_string())?;
        tauri::async_runtime::spawn_blocking(move || rx.recv().unwrap_or_else(|_| Err("The PDF was not made.".into())))
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = (window, path, a4);
        Err("Saving a PDF directly works on Windows only. Use Print instead.".into())
    }
}

#[tauri::command]
async fn export_copy(
    app: AppHandle,
    id: Option<String>,
    dest: String,
    json: Option<String>,
    progress: Option<Progress>,
    keep: Option<Vec<String>>,
    clear_log: bool,
) -> Res<()> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<Store>().export_copy(id.as_deref(), Path::new(&dest), json.as_deref(), progress.as_ref(), keep.as_deref(), clear_log)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn import_checklist_file(app: AppHandle, path: String, folder: Option<String>) -> Res<Summary> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Store>().import_file(Path::new(&path), folder.as_deref()))
        .await
        .map_err(|e| e.to_string())?
}

// ---------- media ----------

fn file_name(path: &Path) -> String {
    path.file_name().and_then(|n| n.to_str()).unwrap_or("file").to_string()
}

/// Name and type after shrinking: a picture re-encoded as JPEG gets a .jpg name.
fn renamed(path: &Path, converted: bool) -> (String, &'static str) {
    if converted {
        let stem = path.file_stem().and_then(|n| n.to_str()).unwrap_or("picture");
        (format!("{stem}.jpg"), "image/jpeg")
    } else {
        (file_name(path), store::mime_of(path))
    }
}

/// Copies picked files into the open checklist; pictures are shrunk when `shrink` is on.
/// The work runs on a background thread so the window stays responsive.
#[tauri::command]
async fn add_media_files(app: AppHandle, paths: Vec<String>, shrink: Option<bool>) -> Res<Vec<MediaInfo>> {
    let shrink = shrink.unwrap_or(true);
    tauri::async_runtime::spawn_blocking(move || {
        let s = app.state::<Store>();
        let mut out = vec![];
        for p in paths {
            let path = PathBuf::from(&p);
            let data = std::fs::read(&path).map_err(|e| format!("{p}: {e}"))?;
            let is_pic = store::mime_of(&path).starts_with("image/");
            let pr = photos::process(data, shrink && is_pic, false);
            let (name, mime) = renamed(&path, pr.converted);
            out.push(s.add_media(&name, mime, &pr.data)?);
        }
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize)]
struct Photo {
    id: String,
    tid: String,
    name: String,
}

/// Work photos: always shrunk, and stored with a small preview for the galleries.
#[tauri::command]
async fn add_photos(app: AppHandle, paths: Vec<String>) -> Res<Vec<Photo>> {
    tauri::async_runtime::spawn_blocking(move || {
        let s = app.state::<Store>();
        let mut out = vec![];
        for p in paths {
            let path = PathBuf::from(&p);
            let data = std::fs::read(&path).map_err(|e| format!("{p}: {e}"))?;
            let pr = photos::process(data, true, true);
            let (name, mime) = renamed(&path, pr.converted);
            let full = s.add_media(&name, mime, &pr.data)?;
            let tid = match pr.thumb {
                Some(t) => s.add_media(&format!("preview of {name}"), "image/jpeg", &t)?.id,
                None => full.id.clone(),
            };
            out.push(Photo { id: full.id, tid, name });
        }
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The demo checklist's files, built into the app. Same order as DEMO_FILES in src/lib/demo.ts.
const DEMO: [(&str, &str, &[u8]); 6] = [
    ("Demo engine service manual.pdf", "application/pdf", include_bytes!("../demo/manual.pdf")),
    ("Engine block deck.png", "image/png", include_bytes!("../demo/block.png")),
    ("Crankshaft journals.png", "image/png", include_bytes!("../demo/crank.png")),
    ("Piston ring gaps.png", "image/png", include_bytes!("../demo/piston.png")),
    ("Valve spring height.png", "image/png", include_bytes!("../demo/head.png")),
    ("Head bolt order.png", "image/png", include_bytes!("../demo/torque.png")),
];

/// Puts the demo files into the open checklist.
#[tauri::command]
fn add_demo_media(s: State<Store>) -> Res<Vec<MediaInfo>> {
    DEMO.iter().map(|(name, mime, data)| s.add_media(name, mime, data)).collect()
}

/// Raw bytes of a media record (used for PDFs, which pdf.js wants as data).
#[tauri::command]
async fn media_bytes(app: AppHandle, id: String) -> Res<tauri::ipc::Response> {
    let (_, data) = app.state::<Store>().media(&id)?;
    Ok(tauri::ipc::Response::new(data))
}

/// Writes a picture (or any media) of the open checklist to a file the person picked.
#[tauri::command]
async fn media_save(app: AppHandle, id: String, dest: String) -> Res<()> {
    let (_, data) = app.state::<Store>().media(&id)?;
    std::fs::write(&dest, data).map_err(|e| e.to_string())
}

/// Size of a checklist's file (Settings > This checklist).
#[tauri::command]
fn checklist_size(s: State<Store>, id: String) -> Res<u64> {
    let p = s.path_of(&id)?;
    std::fs::metadata(p).map(|m| m.len()).map_err(|e| e.to_string())
}

/// Size of a file on disk (a video, before asking how to add it).
#[tauri::command]
fn file_size(path: String) -> Res<u64> {
    std::fs::metadata(&path).map(|m| m.len()).map_err(|e| e.to_string())
}

const VIDEO_MOST: u64 = 300 << 20;

/// Copies a whole video into the open checklist.
#[tauri::command]
async fn add_video(app: AppHandle, path: String) -> Res<MediaInfo> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = PathBuf::from(&path);
        let len = std::fs::metadata(&p).map_err(|e| e.to_string())?.len();
        if len > VIDEO_MOST {
            return Err(format!("This video is {} MB. Videos over 300 MB can only be linked, not copied in.", len >> 20));
        }
        let data = std::fs::read(&p).map_err(|e| format!("{path}: {e}"))?;
        let name = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "video".into());
        app.state::<Store>().add_media(&name, store::mime_of(&p), &data)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Adds bytes made by the page (a cut video clip) to the open checklist. The bytes are the request body;
/// the name and type come in the x-name (URL-encoded) and x-mime headers.
#[tauri::command]
async fn add_media_data(app: AppHandle, request: tauri::ipc::Request<'_>) -> Res<MediaInfo> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else { return Err("No data".into()) };
    let h = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let name = pct_decode(&h("x-name"));
    let mime = h("x-mime");
    app.state::<Store>().add_media(if name.is_empty() { "clip" } else { &name }, if mime.is_empty() { "video/webm" } else { &mime }, data)
}

/// One sheet of a spreadsheet as plain text cells, for importing a checklist.
#[derive(serde::Serialize)]
struct Sheet {
    name: String,
    rows: Vec<Vec<String>>,
}

/// An Excel date number (days since 30 Dec 1899) as 2026-12-17.
fn excel_date(v: f64) -> String {
    // Days to a calendar date (Howard Hinnant's method), from 1970-01-01.
    let z = v.floor() as i64 - 25569 + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    format!("{y:04}-{m:02}-{d:02}")
}

/// Reads an Excel (or LibreOffice) workbook: every sheet, as text. At most 20,000 rows a sheet.
#[tauri::command]
async fn read_sheets(path: String) -> Res<Vec<Sheet>> {
    tauri::async_runtime::spawn_blocking(move || {
        use calamine::{open_workbook_auto, Data, Reader};
        let mut wb = open_workbook_auto(&path).map_err(|e| format!("Could not read the spreadsheet: {e}"))?;
        let mut out = vec![];
        for name in wb.sheet_names() {
            let Ok(range) = wb.worksheet_range(&name) else { continue };
            let rows: Vec<Vec<String>> = range
                .rows()
                .take(20_000)
                .map(|r| {
                    r.iter()
                        .map(|c| match c {
                            Data::Empty => String::new(),
                            Data::Float(f) if f.fract() == 0.0 && f.abs() < 1e15 => format!("{}", *f as i64),
                            Data::DateTime(d) if d.is_datetime() => excel_date(d.as_f64()),
                            Data::Error(_) => String::new(),
                            other => other.to_string().trim().to_string(),
                        })
                        .collect()
                })
                .collect();
            if rows.iter().any(|r| r.iter().any(|c| !c.is_empty())) {
                out.push(Sheet { name, rows });
            }
        }
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Searching inside every checklist (main menu).
#[tauri::command]
async fn search_all(app: AppHandle, q: String) -> Res<Vec<store::Hit>> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Store>().search(&q, 300)).await.map_err(|e| e.to_string())?
}

/// A work photo taken with the webcam (raw JPEG in the body): shrunk like any work photo, with its preview.
#[tauri::command]
async fn add_photo_data(app: AppHandle, request: tauri::ipc::Request<'_>) -> Res<Photo> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else { return Err("No data".into()) };
    let name = pct_decode(request.headers().get("x-name").and_then(|v| v.to_str().ok()).unwrap_or("camera.jpg"));
    let data = data.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let s = app.state::<Store>();
        let pr = photos::process(data, true, true);
        let full = s.add_media(&name, "image/jpeg", &pr.data)?;
        let tid = match pr.thumb {
            Some(t) => s.add_media(&format!("preview of {name}"), "image/jpeg", &t)?.id,
            None => full.id.clone(),
        };
        Ok(Photo { id: full.id, tid, name })
    })
    .await
    .map_err(|e| e.to_string())?
}

fn pct_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// "bytes=100-" or "bytes=100-200" → (100, None) / (100, Some(200)).
fn range_of(req: &tauri::http::Request<Vec<u8>>) -> Option<(u64, Option<u64>)> {
    let v = req.headers().get("range")?.to_str().ok()?;
    let (a, b) = v.strip_prefix("bytes=")?.split_once('-')?;
    Some((a.trim().parse().ok()?, b.trim().parse().ok()))
}

/// A whole or partial (206) answer for media and video files.
fn answer(mime: &str, total: u64, start: u64, data: Vec<u8>, partial: bool) -> Response<Vec<u8>> {
    let b = Response::builder()
        .header("Content-Type", mime)
        .header("Access-Control-Allow-Origin", "*")
        // Without this the page cannot read Content-Range, and PDFs could not be read a piece at a time.
        .header("Access-Control-Expose-Headers", "Content-Range, Content-Length, Accept-Ranges")
        .header("Accept-Ranges", "bytes");
    if partial {
        let end = start + (data.len() as u64).max(1) - 1;
        b.status(StatusCode::PARTIAL_CONTENT)
            .header("Content-Range", format!("bytes {start}-{end}/{total}"))
            .body(data)
            .unwrap()
    } else {
        b.header("Cache-Control", "max-age=31536000, immutable").body(data).unwrap()
    }
}

/// A piece of a linked video on disk. Only video files are served.
fn file_piece(path: &str, start: u64, end: Option<u64>) -> Res<(String, u64, Vec<u8>)> {
    use std::io::{Read, Seek, SeekFrom};
    let p = Path::new(path);
    let mime = store::mime_of(p).to_string();
    if !mime.starts_with("video/") {
        return Err("Not a video".into());
    }
    let mut f = std::fs::File::open(p).map_err(|e| e.to_string())?;
    let total = f.metadata().map_err(|e| e.to_string())?.len();
    if start >= total {
        return Ok((mime, total, vec![]));
    }
    let end = end.unwrap_or(total - 1).min(total - 1).min(start + (4 << 20) - 1);
    f.seek(SeekFrom::Start(start)).map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; (end - start + 1) as usize];
    f.read_exact(&mut buf).map_err(|e| e.to_string())?;
    Ok((mime, total, buf))
}

/// Writes bytes made by the page (a picture with its drawing, say) to a file. The bytes are the request body;
/// the path comes in the x-dest header (URL-encoded).
#[tauri::command]
async fn write_file(request: tauri::ipc::Request<'_>) -> Res<()> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else { return Err("No data".into()) };
    let dest = request.headers().get("x-dest").and_then(|v| v.to_str().ok()).map(pct_decode).ok_or("No file name")?;
    std::fs::write(&dest, data).map_err(|e| e.to_string())
}

#[tauri::command]
async fn pdf_text_get(app: AppHandle, pdf: String) -> Res<Vec<String>> {
    app.state::<Store>().pdf_text(&pdf)
}

#[tauri::command]
async fn pdf_text_set(app: AppHandle, pdf: String, pages: Vec<String>) -> Res<()> {
    app.state::<Store>().set_pdf_text(&pdf, &pages)
}

// ---------- log, files ----------

#[tauri::command]
fn log_add(s: State<Store>, entries: Vec<LogEntry>) -> Res<()> {
    s.log_add(&entries)
}

#[tauri::command]
fn log_list(s: State<Store>, id: Option<String>) -> Res<Vec<LogEntry>> {
    match id {
        Some(id) => s.log_of(&id),
        None => s.log_list(),
    }
}

#[tauri::command]
fn read_text_file(path: String) -> Res<String> {
    std::fs::read(&path).map(|b| text_of(&b)).map_err(|e| e.to_string())
}

/// Text from a file, whichever way it was saved: UTF-8, Excel's "Unicode Text" (UTF-16), or Excel's plain CSV,
/// which uses the old Windows letters (é, ß and so on would be lost if read as UTF-8).
fn text_of(b: &[u8]) -> String {
    if let Some((enc, skip)) = encoding_rs::Encoding::for_bom(b) {
        return enc.decode_without_bom_handling(&b[skip..]).0.into_owned();
    }
    match std::str::from_utf8(b) {
        Ok(s) => s.to_string(),
        Err(_) => encoding_rs::WINDOWS_1252.decode_without_bom_handling(b).0.into_owned(),
    }
}

#[tauri::command]
fn open_saves_folder(app: AppHandle, s: State<Store>) -> Res<()> {
    app.opener().open_path(s.dir().to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_path(app: AppHandle, path: String) -> Res<()> {
    app.opener().open_path(path, None::<&str>).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        // media://<id> serves pictures of the open checklist straight from its file.
        .register_asynchronous_uri_scheme_protocol("media", |ctx, req, responder| {
            let app = ctx.app_handle().clone();
            let id = req.uri().path().trim_start_matches('/').to_string();
            let range = range_of(&req);
            // media://<id>?t asks for a small preview (strips and grids).
            let small = req.uri().query().is_some_and(|q| q.split('&').any(|x| x == "t" || x.starts_with("t=")));
            std::thread::spawn(move || {
                let s = app.state::<Store>();
                // Videos and PDFs ask for pieces (Range); pictures come whole.
                let res = if small {
                    s.thumb(&id).map(|(mime, data)| { let n = data.len() as u64; answer(&mime, n, 0, data, false) })
                } else { match range {
                    Some((a, b)) => s.media_range(&id, a, b).map(|(mime, total, data)| answer(&mime, total, a, data, true)),
                    None => s.media(&id).map(|(mime, data)| { let n = data.len() as u64; answer(&mime, n, 0, data, false) }),
                } };
                responder.respond(res.unwrap_or_else(|e| Response::builder().status(StatusCode::NOT_FOUND).body(e.into_bytes()).unwrap()));
            });
        })
        // vfile://<path> plays a linked video straight from the disk, a piece at a time.
        .register_asynchronous_uri_scheme_protocol("vfile", |_ctx, req, responder| {
            let path = pct_decode(req.uri().path().trim_start_matches('/'));
            let (a, b) = range_of(&req).unwrap_or((0, None));
            std::thread::spawn(move || {
                let res = file_piece(&path, a, b).map(|(mime, total, data)| answer(&mime, total, a, data, true));
                responder.respond(res.unwrap_or_else(|e| Response::builder().status(StatusCode::NOT_FOUND).body(e.into_bytes()).unwrap()));
            });
        })
        .setup(|app| {
            let (dir, _) = saves_dir(app.handle());
            app.manage(Store::new(dir)?);
            let win = app.get_webview_window("main").expect("main window");
            // BTB_WINDOW_AT=x,y opens the window at that screen position (used while testing
            // so it opens on a second monitor).
            if let Ok(at) = std::env::var("BTB_WINDOW_AT") {
                let v: Vec<i32> = at.split(',').filter_map(|n| n.trim().parse().ok()).collect();
                if v.len() == 2 {
                    let _ = win.set_position(tauri::PhysicalPosition::new(v[0], v[1]));
                }
            }
            win.show()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            save_pdf,
            search_all,
            read_sheets,
            add_photo_data,
            stress_info,
            stress_note,
            stress_quit,
            saves_info,
            set_saves_dir,
            list_checklists,
            create_checklist,
            open_checklist,
            save_checklist,
            close_checklist,
            rename_checklist,
            duplicate_checklist,
            delete_checklist,
            folders_get,
            folders_set,
            backups_list,
            backup_now,
            backup_restore,
            export_copy,
            import_checklist_file,
            add_media_files,
            add_demo_media,
            add_photos,
            media_bytes,
            media_save,
            write_file,
            file_size,
            checklist_size,
            add_video,
            add_media_data,
            pdf_text_get,
            pdf_text_set,
            log_add,
            log_list,
            read_text_file,
            open_saves_folder,
            open_path,
        ])
        .build(tauri::generate_context!())
        .expect("error while running ByTheBook")
        .run(|_, e| {
            if let tauri::RunEvent::Exit = e {
                finish_backups();
            }
        });
}

#[cfg(test)]
mod sheet_tests {
    #[test]
    fn excel_dates_read_as_calendar_dates() {
        assert_eq!(super::excel_date(46373.0), "2026-12-17");
        assert_eq!(super::excel_date(1.0), "1899-12-31");
        assert_eq!(super::excel_date(25569.0), "1970-01-01");
    }
}

#[cfg(test)]
mod sheet_file_tests {
    #[test]
    fn reads_the_example_workbook() {
        let p = concat!(env!("CARGO_MANIFEST_DIR"), "/../samples/import-example.xlsx").to_string();
        let s = tauri::async_runtime::block_on(super::read_sheets(p)).unwrap();
        assert_eq!(s.iter().map(|x| x.name.as_str()).collect::<Vec<_>>(), vec!["Annual", "Parts"]);
        assert_eq!(s[0].rows[0][1], "Task");
        assert_eq!(s[0].rows[2][3], "12");
        assert_eq!(s[0].rows[9][7], "2026-12-17");
    }
}
