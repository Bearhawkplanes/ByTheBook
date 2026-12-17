mod photos;
mod store;

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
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
    let mut c = read_config(&app);
    c.saves = path;
    write_config(&app, &c)?;
    let (new, _) = saves_dir(&app);
    std::fs::create_dir_all(&new).map_err(|e| e.to_string())?;
    if copy && new != old {
        for e in std::fs::read_dir(&old).map_err(|e| e.to_string())?.flatten() {
            let p = e.path();
            let name = e.file_name();
            let is_btb = p.extension().and_then(|x| x.to_str()) == Some(store::EXT);
            if (is_btb || name == ".folders.json") && !new.join(&name).exists() {
                std::fs::copy(&p, new.join(&name)).map_err(|e| format!("{}: {e}", p.display()))?;
            }
        }
    }
    s.set_dir(new)?;
    Ok(saves_info(app, s))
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
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(e) = app.state::<Store>().backup(&id) {
            eprintln!("backup of {id} failed: {e}");
        }
    });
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
fn rename_checklist(s: State<Store>, id: String, name: String) -> Res<Summary> {
    s.rename(&id, &name)
}

#[tauri::command]
fn duplicate_checklist(s: State<Store>, id: String, name: String) -> Res<Summary> {
    s.duplicate(&id, &name)
}

#[tauri::command]
fn delete_checklist(s: State<Store>, id: String) -> Res<()> {
    s.delete(&id)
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

/// Writes bytes made by the page (a picture with its drawing, say) to a file.
#[tauri::command]
async fn write_file(dest: String, data: Vec<u8>) -> Res<()> {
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
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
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
            std::thread::spawn(move || {
                let res = match app.state::<Store>().media(&id) {
                    Ok((mime, data)) => Response::builder()
                        .header("Content-Type", mime)
                        .header("Access-Control-Allow-Origin", "*")
                        .header("Cache-Control", "max-age=31536000, immutable")
                        .body(data),
                    Err(e) => Response::builder().status(StatusCode::NOT_FOUND).body(e.into_bytes()),
                };
                responder.respond(res.unwrap());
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
            pdf_text_get,
            pdf_text_set,
            log_add,
            log_list,
            read_text_file,
            open_saves_folder,
            open_path,
        ])
        .run(tauri::generate_context!())
        .expect("error while running ByTheBook");
}
