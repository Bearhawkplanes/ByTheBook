//! Checklist files: one SQLite database per checklist (`<name>.btb`) in the save folder.
//!
//! Tables:
//! - `meta`    key/value summary (name, done, total, updated) so the main menu can list files
//!             without reading the whole checklist.
//! - `doc`     one row: the checklist itself as JSON (sections > main items > steps).
//! - `media`   pictures and PDFs, stored once as raw bytes and referenced from the JSON by id.
//! - `log`     the activity log, append-only.
//! - `pdftext` the words of each PDF page, read once so searching is instant next time.
//!
//! Next to the checklists: `.folders.json` (folders on the main menu, names only) and
//! `Backups/<checklist>/<date>.btb` (automatic copies, newest few kept).

use rusqlite::{Connection, OpenFlags, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, RwLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const EXT: &str = "btb";
const FORMAT: &str = "1";
const FOLDERS: &str = ".folders.json";
const BACKUPS: &str = "Backups";
pub const BACKUP_EVERY_MS: i64 = 10 * 60 * 1000;
const BACKUPS_KEPT: usize = 3;

pub type Res<T> = Result<T, String>;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

pub fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn ms_of(t: SystemTime) -> i64 {
    t.duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Summary {
    pub id: String,
    pub name: String,
    pub done: i64,
    pub total: i64,
    pub updated: i64,
    pub size: u64,
    /// Problems not fixed yet.
    #[serde(default)]
    pub problems: i64,
    /// Estimated minutes of work not done yet.
    #[serde(default)]
    pub left: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct MediaInfo {
    pub id: String,
    pub name: String,
    pub mime: String,
    pub size: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct LogEntry {
    #[serde(default)]
    pub at: i64,
    pub who: String,
    pub event: String,
    pub item: String,
    #[serde(default)]
    pub detail: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Progress {
    pub name: String,
    pub done: i64,
    pub total: i64,
    #[serde(default)]
    pub problems: i64,
    #[serde(default)]
    pub left: i64,
}

#[derive(Serialize, Debug)]
pub struct Opened {
    pub id: String,
    /// The checklist's name. Renaming on the main menu changes only this, not the name in `json`.
    pub name: String,
    pub json: String,
    pub media: Vec<MediaInfo>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Folder {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub parent: Option<String>,
}

/// Folders on the main menu. Only names: checklist files never move.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Folders {
    #[serde(default)]
    pub f: Vec<Folder>,
    /// checklist id > folder id
    #[serde(default)]
    pub m: HashMap<String, String>,
}

/// A line found by searching inside every checklist (main menu).
#[derive(Serialize, Debug, Clone)]
pub struct Hit {
    pub id: String,
    pub name: String,
    /// The line's id inside the checklist.
    pub item: String,
    /// "1.2.3" and "Section › Main item › Step".
    pub num: String,
    pub path: String,
    /// line, notes, details or problem
    pub field: String,
    pub text: String,
}

#[derive(Serialize, Debug)]
pub struct Backup {
    pub path: String,
    pub at: i64,
    pub size: u64,
}

pub struct OpenFile {
    pub id: String,
    pub conn: Connection,
    /// Saved since the last backup.
    pub changed: bool,
}

pub struct Store {
    dir: RwLock<PathBuf>,
    pub open: Mutex<Option<OpenFile>>,
    last_backup: Mutex<HashMap<String, i64>>,
    /// Held while a backup reads a checklist, and while one is renamed or deleted: Windows refuses both
    /// for a file somebody is reading, and two backups at once would write to the same place.
    files: Mutex<()>,
    /// Renamed this session, old id > new id: a backup asked for just before still finds its checklist.
    moved: Mutex<HashMap<String, String>>,
}

fn schema(conn: &Connection) -> Res<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS doc(id INTEGER PRIMARY KEY CHECK(id=1), json TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL,
             size INTEGER NOT NULL, added INTEGER NOT NULL, data BLOB NOT NULL);
         CREATE TABLE IF NOT EXISTS log(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL,
             who TEXT NOT NULL, event TEXT NOT NULL, item TEXT NOT NULL, detail TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS pdftext(pdf TEXT NOT NULL, page INTEGER NOT NULL, text TEXT NOT NULL,
             PRIMARY KEY(pdf, page));
         CREATE TABLE IF NOT EXISTS thumbs(id TEXT PRIMARY KEY, data BLOB NOT NULL);",
    )
    .map_err(err)
}

/// Opens a checklist file for writing. Waits (instead of failing) while a backup is reading it.
fn open_rw(path: &Path) -> Res<Connection> {
    let conn = Connection::open(path).map_err(err)?;
    conn.busy_timeout(Duration::from_secs(60)).map_err(err)?;
    Ok(conn)
}

/// Puts everything into the one .btb file (no -wal or -shm next to it), so it can be copied or moved.
/// Does nothing when the file is in use.
fn settle(path: &Path) {
    if !path.exists() {
        return;
    }
    if let Ok(c) = Connection::open(path) {
        let _ = c.busy_timeout(Duration::from_millis(200));
        let _ = c.execute_batch("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE;");
    }
}

/// Makes `dest` with `make`, which gets a name next to it to write to. Only a finished file takes the place
/// of an older `dest`; when something goes wrong, the older one is still there and no half file is left.
fn write_whole(dest: &Path, make: impl FnOnce(&Path) -> Res<()>) -> Res<()> {
    let mut part = dest.as_os_str().to_owned();
    part.push(".part");
    let part = PathBuf::from(part);
    let _ = std::fs::remove_file(&part);
    let r = make(&part).and_then(|_| std::fs::rename(&part, dest).map_err(err));
    if r.is_err() {
        let _ = std::fs::remove_file(&part);
    }
    r
}

/// Copies the checklists and the folder list to another save folder; files already there are left alone.
pub fn copy_checklists(old: &Path, new: &Path) -> Res<()> {
    for e in std::fs::read_dir(old).map_err(err)?.flatten() {
        let (p, to) = (e.path(), new.join(e.file_name()));
        let is_btb = p.extension().and_then(|x| x.to_str()) == Some(EXT);
        if (is_btb || e.file_name() == FOLDERS) && !to.exists() {
            if is_btb {
                // After a power cut the newest changes can still be in the -wal file next to it.
                settle(&p);
            }
            write_whole(&to, |part| std::fs::copy(&p, part).map(|_| ()).map_err(|e| format!("{}: {e}", p.display())))?;
        }
    }
    Ok(())
}

fn open_ro(path: &Path) -> Res<Connection> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(err)?;
    conn.busy_timeout(Duration::from_secs(60)).map_err(err)?;
    Ok(conn)
}

fn set_meta(conn: &Connection, k: &str, v: &str) -> Res<()> {
    conn.execute("INSERT INTO meta(k,v) VALUES(?1,?2) ON CONFLICT(k) DO UPDATE SET v=excluded.v", params![k, v])
        .map(|_| ())
        .map_err(err)
}

fn get_meta(conn: &Connection, k: &str) -> Option<String> {
    conn.query_row("SELECT v FROM meta WHERE k=?1", [k], |r| r.get(0)).optional().ok().flatten()
}

fn write_progress(conn: &Connection, p: &Progress) -> Res<()> {
    set_meta(conn, "name", &p.name)?;
    set_meta(conn, "done", &p.done.to_string())?;
    set_meta(conn, "total", &p.total.to_string())?;
    set_meta(conn, "problems", &p.problems.to_string())?;
    set_meta(conn, "left", &p.left.to_string())?;
    set_meta(conn, "updated", &now_ms().to_string())
}

pub fn mime_of(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref() {
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("bmp") => "image/bmp",
        Some("svg") => "image/svg+xml",
        Some("avif") => "image/avif",
        Some("pdf") => "application/pdf",
        // MOV and M4V from phones and cameras are mostly the same as MP4 inside; MKV often plays as WebM.
        Some("mp4" | "m4v" | "mov") => "video/mp4",
        Some("webm" | "mkv") => "video/webm",
        Some("ogv") => "video/ogg",
        _ => "application/octet-stream",
    }
}

/// A file name for a checklist name: no characters Windows refuses, never empty.
pub fn safe_stem(name: &str) -> String {
    let s: String = name
        .chars()
        .map(|c| if "<>:\"/\\|?*".contains(c) || c.is_control() { '_' } else { c })
        .collect();
    let s = s.trim().trim_end_matches('.').trim().to_string();
    // Names Windows keeps for itself (older versions refuse them with an ending too).
    let first = s.split('.').next().unwrap_or("").trim().to_ascii_uppercase();
    let port = |p: &str| first.strip_prefix(p).is_some_and(|n| n.len() == 1 && n.chars().all(|c| c.is_ascii_digit()));
    let taken = matches!(first.as_str(), "CON" | "PRN" | "AUX" | "NUL") || port("COM") || port("LPT");
    let s = if taken { format!("_{s}") } else { s };
    if s.is_empty() { "Untitled".into() } else { s.chars().take(120).collect() }
}

fn stamp(ms: i64) -> String {
    // yyyy-mm-dd hh-mm-ss (UTC), sortable and safe in file names.
    let s = ms / 1000;
    let (days, rem) = (s.div_euclid(86400), s.rem_euclid(86400));
    let (h, m, sec) = (rem / 3600, (rem % 3600) / 60, rem % 60);
    // civil-from-days (Howard Hinnant)
    let z = days + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let mo = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if mo <= 2 { y + 1 } else { y };
    format!("{y:04}-{mo:02}-{d:02} {h:02}-{m:02}-{sec:02}")
}

impl Store {
    pub fn new(dir: PathBuf) -> Res<Self> {
        std::fs::create_dir_all(&dir).map_err(err)?;
        Ok(Store { dir: RwLock::new(dir), open: Mutex::new(None), last_backup: Mutex::new(HashMap::new()), files: Mutex::new(()), moved: Mutex::new(HashMap::new()) })
    }

    pub fn dir(&self) -> PathBuf {
        self.dir.read().unwrap().clone()
    }

    /// Switches to another save folder (the open checklist is closed first by the page).
    pub fn set_dir(&self, dir: PathBuf) -> Res<()> {
        std::fs::create_dir_all(&dir).map_err(err)?;
        *self.open.lock().unwrap() = None;
        *self.dir.write().unwrap() = dir;
        Ok(())
    }

    pub fn path_of(&self, id: &str) -> Res<PathBuf> {
        if id.is_empty() || id.contains(['/', '\\', ':']) {
            return Err("Bad checklist id".into());
        }
        Ok(self.dir().join(format!("{id}.{EXT}")))
    }

    fn unique_id(&self, name: &str) -> String {
        let base = safe_stem(name);
        let dir = self.dir();
        let mut id = base.clone();
        let mut n = 2;
        while dir.join(format!("{id}.{EXT}")).exists() {
            id = format!("{base} ({n})");
            n += 1;
        }
        id
    }

    fn summary_of(&self, path: &Path) -> Res<Summary> {
        // A file left in WAL mode (the app was stopped while it was open) may need write access just to read.
        let conn = open_ro(path).and_then(|c| c.query_row("SELECT 1 FROM meta LIMIT 1", [], |_| Ok(())).map(|_| c).map_err(err))
            .or_else(|_| open_rw(path))?;
        let num = |k: &str| get_meta(&conn, k).and_then(|v| v.parse().ok()).unwrap_or(0);
        let id = path.file_stem().and_then(|s| s.to_str()).unwrap_or_default().to_string();
        Ok(Summary {
            name: get_meta(&conn, "name").unwrap_or_else(|| id.clone()),
            done: num("done"),
            total: num("total"),
            updated: num("updated"),
            problems: num("problems"),
            left: num("left"),
            size: std::fs::metadata(path).map(|m| m.len()).unwrap_or(0),
            id,
        })
    }

    pub fn list(&self) -> Res<Vec<Summary>> {
        let mut out = vec![];
        for e in std::fs::read_dir(self.dir()).map_err(err)?.flatten() {
            let p = e.path();
            if p.extension().and_then(|x| x.to_str()) == Some(EXT) {
                if let Ok(s) = self.summary_of(&p) {
                    // Working files left next to a closed checklist (the app was stopped, or something was reading
                    // the file as it closed): put everything into the one file, unless a backup is reading it now.
                    if p.with_extension("btb-wal").exists() && self.open_id().as_deref() != Some(&s.id) {
                        if let Ok(_files) = self.files.try_lock() {
                            settle(&p);
                        }
                    }
                    out.push(s);
                }
            }
        }
        out.sort_by(|a, b| b.updated.cmp(&a.updated));
        Ok(out)
    }

    /// Lines in every checklist of the save folder whose words contain `q` (case ignored).
    pub fn search(&self, q: &str, max: usize) -> Res<Vec<Hit>> {
        let q = q.trim().to_lowercase();
        let mut out = vec![];
        if q.chars().count() < 2 {
            return Ok(out);
        }
        let mut files: Vec<PathBuf> = std::fs::read_dir(self.dir()).map_err(err)?.flatten().map(|e| e.path())
            .filter(|p| p.extension().and_then(|x| x.to_str()) == Some(EXT)).collect();
        files.sort();
        for p in files {
            if out.len() >= max {
                break;
            }
            let Ok(c) = open_ro(&p).or_else(|_| open_rw(&p)) else { continue };
            let Ok(raw) = c.query_row("SELECT json FROM doc WHERE id=1", [], |r| r.get::<_, String>(0)) else { continue };
            // Most checklists do not contain the words at all: skip them without reading them properly.
            if !raw.to_lowercase().contains(&q) {
                continue;
            }
            let Ok(doc) = serde_json::from_str::<serde_json::Value>(&raw) else { continue };
            let id = p.file_stem().and_then(|x| x.to_str()).unwrap_or_default().to_string();
            let name = get_meta(&c, "name").unwrap_or_else(|| id.clone());
            let mut found = 0;
            let st = |v: &serde_json::Value, k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
            let arr = |v: &serde_json::Value, k: &str| v.get(k).and_then(|x| x.as_array()).cloned().unwrap_or_default();
            let mut look = |line: &serde_json::Value, num: String, path: String| {
                let mut add = |field: &str, text: String| {
                    if found < 50 && out.len() < max {
                        out.push(Hit { id: id.clone(), name: name.clone(), item: st(line, "id"), num: num.clone(), path: path.clone(), field: field.into(), text });
                        found += 1;
                    }
                };
                let has = |t: &str| t.to_lowercase().contains(&q);
                let text = st(line, "text");
                if has(&text) {
                    add("line", text);
                    return;
                }
                let desc = st(line, "desc");
                if has(&desc) {
                    add("notes", desc);
                    return;
                }
                for k in ["qty", "size", "spec", "srcn"] {
                    let v = st(line, k);
                    if has(&v) {
                        add("details", v);
                        return;
                    }
                }
                for p in arr(line, "issues") {
                    let t = st(&p, "text");
                    if has(&t) {
                        add("problem", t);
                        return;
                    }
                }
            };
            // Numbered as on screen: the parts list (always first) is P1, P2…, the sections after it count from 1.
            let secs = arr(&doc, "sections");
            let parts_first = secs.first().map(|x| st(x, "kind") == "parts").unwrap_or(false);
            for (si, sec) in secs.iter().enumerate() {
                let stitle = st(sec, "title");
                let pre = if parts_first && si == 0 { "P".to_string() } else { format!("{}.", if parts_first { si } else { si + 1 }) };
                for (ii, it) in arr(sec, "items").iter().enumerate() {
                    let itext = st(it, "text");
                    look(it, format!("{pre}{}", ii + 1), stitle.clone());
                    for (k, step) in arr(it, "steps").iter().enumerate() {
                        look(step, format!("{pre}{}.{}", ii + 1, k + 1), format!("{stitle} › {itext}"));
                    }
                }
            }
        }
        Ok(out)
    }

    pub fn create(&self, json: &str, p: &Progress, folder: Option<&str>) -> Res<Summary> {
        let id = self.unique_id(&p.name);
        let path = self.path_of(&id)?;
        let conn = open_rw(&path)?;
        // Must come before the tables: lets close() give freed space back quickly (incremental_vacuum).
        conn.execute_batch("PRAGMA auto_vacuum=INCREMENTAL").map_err(err)?;
        // One write to the disk instead of one per line.
        let tx = conn.unchecked_transaction().map_err(err)?;
        schema(&tx)?;
        set_meta(&tx, "format", FORMAT)?;
        set_meta(&tx, "created", &now_ms().to_string())?;
        tx.execute("INSERT INTO doc(id,json) VALUES(1,?1)", [json]).map_err(err)?;
        write_progress(&tx, p)?;
        tx.commit().map_err(err)?;
        drop(conn);
        self.file_into(&id, folder)?;
        self.summary_of(&path)
    }

    pub fn open(&self, id: &str) -> Res<Opened> {
        let path = self.path_of(id)?;
        if !path.exists() {
            return Err(format!("Checklist \"{id}\" was not found"));
        }
        let conn = open_rw(&path)?;
        schema(&conn)?;
        // While open: write-ahead log, so a backup or copy reading the file never makes a save wait.
        // Switched back on close, so the file is a single plain file again.
        let _ = conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA journal_size_limit=67108864;");
        let json: String = conn.query_row("SELECT json FROM doc WHERE id=1", [], |r| r.get(0)).map_err(err)?;
        let media = media_list(&conn)?;
        let name = get_meta(&conn, "name").unwrap_or_else(|| id.to_string());
        *self.open.lock().unwrap() = Some(OpenFile { id: id.to_string(), conn, changed: false });
        Ok(Opened { id: id.to_string(), name, json, media })
    }

    pub fn with_open<T>(&self, f: impl FnOnce(&mut OpenFile) -> Res<T>) -> Res<T> {
        let mut g = self.open.lock().unwrap();
        match g.as_mut() {
            Some(o) => f(o),
            None => Err("No checklist is open".into()),
        }
    }

    pub fn open_id(&self) -> Option<String> {
        self.open.lock().unwrap().as_ref().map(|o| o.id.clone())
    }

    /// Saves; returns the checklist id when a backup is due (the caller makes it off-thread).
    pub fn save(&self, json: &str, p: &Progress) -> Res<Option<String>> {
        let id = self.with_open(|o| {
            let tx = o.conn.transaction().map_err(err)?;
            tx.execute("INSERT INTO doc(id,json) VALUES(1,?1) ON CONFLICT(id) DO UPDATE SET json=excluded.json", [json])
                .map_err(err)?;
            write_progress(&tx, p)?;
            tx.commit().map_err(err)?;
            o.changed = true;
            Ok(o.id.clone())
        })?;
        let mut lb = self.last_backup.lock().unwrap();
        let last = *lb.entry(id.clone()).or_insert_with(|| {
            // First save this session: count from the newest backup on disk.
            self.backups(&id).ok().and_then(|b| b.first().map(|x| x.at)).unwrap_or(0)
        });
        Ok(if now_ms() - last >= BACKUP_EVERY_MS { Some(id) } else { None })
    }

    /// Closes the open checklist, first removing media no longer referenced (`keep`).
    /// Returns its id when it was changed since the last backup.
    pub fn close(&self, keep: Option<Vec<String>>) -> Res<Option<String>> {
        let mut g = self.open.lock().unwrap();
        let mut changed = None;
        let mut compact = None;
        if let Some(o) = g.as_mut() {
            if o.changed {
                changed = Some(o.id.clone());
            }
            if let Some(keep) = keep {
                let keep: HashSet<String> = keep.into_iter().collect();
                let gone: Vec<String> = media_list(&o.conn)?.into_iter().map(|m| m.id).filter(|i| !keep.contains(i)).collect();
                if !gone.is_empty() {
                    let tx = o.conn.transaction().map_err(err)?;
                    for id in &gone {
                        tx.execute("DELETE FROM media WHERE id=?1", [id]).map_err(err)?;
                        tx.execute("DELETE FROM pdftext WHERE pdf=?1", [id]).map_err(err)?;
                        tx.execute("DELETE FROM thumbs WHERE id=?1", [id]).map_err(err)?;
                    }
                    tx.commit().map_err(err)?;
                }
                // Give the freed space back once it is worth it: quickly when the file allows it,
                // otherwise by rebuilding the file in the background after closing.
                let pages = |q: &str| o.conn.query_row(q, [], |r| r.get::<_, i64>(0)).unwrap_or(0);
                let (free, total) = (pages("PRAGMA freelist_count"), pages("PRAGMA page_count").max(1));
                if free > 2048 {
                    if pages("PRAGMA auto_vacuum") == 2 {
                        // Frees one page per row it returns: step through all of them.
                        if let Ok(mut st) = o.conn.prepare("PRAGMA incremental_vacuum") {
                            if let Ok(mut rows) = st.query([]) {
                                while let Ok(Some(_)) = rows.next() {}
                            }
                        }
                    } else if free * 4 > total {
                        compact = Some(self.path_of(&o.id)?);
                    }
                }
            }
            // Back to a single plain file, unless a backup is reading it right now: then don't wait, the file
            // stays in WAL mode (SQLite handles that) and is switched back the next time it is closed.
            let _ = o.conn.busy_timeout(Duration::from_millis(200));
            let _ = o.conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE;");
        }
        *g = None;
        drop(g);
        if let Some(p) = compact {
            std::thread::spawn(move || {
                if let Ok(c) = open_rw(&p) {
                    let _ = c.execute_batch("PRAGMA auto_vacuum=INCREMENTAL; VACUUM");
                }
            });
        }
        Ok(changed)
    }

    /// A small preview of a picture, made once and kept in the file.
    pub fn thumb(&self, id: &str) -> Res<(String, Vec<u8>)> {
        let found: Option<Vec<u8>> = self.with_open(|o| {
            o.conn.query_row("SELECT data FROM thumbs WHERE id=?1", [id], |r| r.get(0)).optional().map_err(err)
        })?;
        if let Some(d) = found {
            return Ok(("image/jpeg".into(), d));
        }
        let (mime, data) = self.media(id)?;
        // Made without holding the file, so other pictures keep loading meanwhile.
        match crate::photos::preview(&data) {
            Some(small) if small.len() < data.len() => {
                let _ = self.with_open(|o| {
                    o.conn.execute("INSERT OR REPLACE INTO thumbs(id,data) VALUES(?1,?2)", params![id, small]).map_err(err)
                });
                Ok(("image/jpeg".into(), small))
            }
            _ => Ok((mime, data)),
        }
    }

    pub fn add_media(&self, name: &str, mime: &str, data: &[u8]) -> Res<MediaInfo> {
        self.with_open(|o| {
            let id = uuid::Uuid::new_v4().simple().to_string();
            o.conn
                .execute(
                    "INSERT INTO media(id,name,mime,size,added,data) VALUES(?1,?2,?3,?4,?5,?6)",
                    params![id, name, mime, data.len() as i64, now_ms(), data],
                )
                .map_err(err)?;
            Ok(MediaInfo { id, name: name.into(), mime: mime.into(), size: data.len() as i64 })
        })
    }

    pub fn media(&self, id: &str) -> Res<(String, Vec<u8>)> {
        self.with_open(|o| {
            o.conn
                .query_row("SELECT mime,data FROM media WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))
                .map_err(err)
        })
    }

    /// A piece of a media record (videos are read a piece at a time while they play):
    /// its type, its whole size, and bytes `start..=end` (at most 4 MB).
    pub fn media_range(&self, id: &str, start: u64, end: Option<u64>) -> Res<(String, u64, Vec<u8>)> {
        const MOST: u64 = 4 << 20;
        self.with_open(|o| {
            let (rowid, mime, size): (i64, String, i64) = o
                .conn
                .query_row("SELECT rowid,mime,length(data) FROM media WHERE id=?1", [id], |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?))
                })
                .map_err(err)?;
            let total = size as u64;
            if total == 0 || start >= total {
                return Ok((mime, total, vec![]));
            }
            let end = end.unwrap_or(total - 1).min(total - 1).min(start + MOST - 1);
            let blob = o.conn.blob_open(rusqlite::MAIN_DB, "media", "data", rowid, true).map_err(err)?;
            let mut buf = vec![0u8; (end - start + 1) as usize];
            blob.read_at_exact(&mut buf, start as usize).map_err(err)?;
            Ok((mime, total, buf))
        })
    }

    pub fn pdf_text(&self, pdf: &str) -> Res<Vec<String>> {
        self.with_open(|o| {
            let mut st = o.conn.prepare("SELECT text FROM pdftext WHERE pdf=?1 ORDER BY page").map_err(err)?;
            let rows = st.query_map([pdf], |r| r.get(0)).map_err(err)?;
            rows.collect::<Result<Vec<String>, _>>().map_err(err)
        })
    }

    pub fn set_pdf_text(&self, pdf: &str, pages: &[String]) -> Res<()> {
        self.with_open(|o| {
            let tx = o.conn.transaction().map_err(err)?;
            tx.execute("DELETE FROM pdftext WHERE pdf=?1", [pdf]).map_err(err)?;
            for (i, t) in pages.iter().enumerate() {
                tx.execute("INSERT INTO pdftext(pdf,page,text) VALUES(?1,?2,?3)", params![pdf, i as i64 + 1, t])
                    .map_err(err)?;
            }
            tx.commit().map_err(err)
        })
    }

    pub fn log_add(&self, entries: &[LogEntry]) -> Res<()> {
        self.with_open(|o| {
            let tx = o.conn.transaction().map_err(err)?;
            for e in entries {
                let at = if e.at > 0 { e.at } else { now_ms() };
                tx.execute(
                    "INSERT INTO log(at,who,event,item,detail) VALUES(?1,?2,?3,?4,?5)",
                    params![at, e.who, e.event, e.item, e.detail],
                )
                .map_err(err)?;
            }
            tx.commit().map_err(err)
        })
    }

    pub fn log_list(&self) -> Res<Vec<LogEntry>> {
        self.with_open(|o| log_rows(&o.conn))
    }

    /// The log of any checklist, without opening it.
    pub fn log_of(&self, id: &str) -> Res<Vec<LogEntry>> {
        if self.open_id().as_deref() == Some(id) {
            return self.log_list();
        }
        log_rows(&open_ro(&self.path_of(id)?)?)
    }

    /// Renames a checklist: the file, the name inside it, its folder entry and its backups.
    pub fn rename(&self, id: &str, name: &str) -> Res<Summary> {
        let _files = self.files.lock().unwrap();
        let from = self.path_of(id)?;
        let is_open = self.open_id().as_deref() == Some(id);
        let new_id = if safe_stem(name) == id { id.to_string() } else { self.unique_id(name) };
        let mut changed = false;
        if is_open {
            changed = self.with_open(|o| {
                set_meta(&o.conn, "name", name)?;
                Ok(o.changed)
            })?;
            *self.open.lock().unwrap() = None;
        } else {
            let conn = open_rw(&from)?;
            set_meta(&conn, "name", name)?;
            drop(conn);
            settle(&from);
        }
        let to = self.path_of(&new_id)?;
        if to != from {
            if let Err(e) = std::fs::rename(&from, &to) {
                if is_open {
                    // Still the open checklist, under its old file name: later saves must keep working.
                    *self.open.lock().unwrap() = Some(OpenFile { id: id.to_string(), conn: open_rw(&from)?, changed });
                }
                return Err(err(e));
            }
            let mut moved = self.moved.lock().unwrap();
            moved.remove(&new_id);
            moved.insert(id.to_string(), new_id.clone());
            drop(moved);
            let bdir = self.dir().join(BACKUPS);
            if bdir.join(id).exists() && !bdir.join(&new_id).exists() {
                let _ = std::fs::rename(bdir.join(id), bdir.join(&new_id));
            }
            let mut f = self.folders()?;
            if let Some(fid) = f.m.remove(id) {
                f.m.insert(new_id.clone(), fid);
                self.set_folders(&f)?;
            }
        }
        if is_open {
            let conn = open_rw(&to)?;
            *self.open.lock().unwrap() = Some(OpenFile { id: new_id.clone(), conn, changed });
        }
        self.summary_of(&to)
    }

    /// A consistent copy of a checklist under a new name (works while it is open), in the same folder.
    /// Copies a checklist. `fresh` is for a new job: the copy starts with an empty activity log.
    pub fn duplicate(&self, id: &str, name: &str, fresh: bool) -> Res<Summary> {
        let from = self.path_of(id)?;
        let new_id = self.unique_id(name);
        let to = self.path_of(&new_id)?;
        write_whole(&to, |part| {
            open_ro(&from)?.execute("VACUUM INTO ?1", [part.to_string_lossy()]).map_err(err)?;
            let c = open_rw(part)?;
            set_meta(&c, "name", name)?;
            if fresh {
                c.execute("DELETE FROM log", []).map_err(err)?;
            }
            set_meta(&c, "updated", &now_ms().to_string())
        })?;
        let folder = self.folders()?.m.get(id).cloned();
        self.file_into(&new_id, folder.as_deref())?;
        self.summary_of(&to)
    }

    pub fn delete(&self, id: &str) -> Res<()> {
        let _files = self.files.lock().unwrap();
        let path = self.path_of(id)?;
        {
            let mut g = self.open.lock().unwrap();
            if g.as_ref().map(|o| o.id == id).unwrap_or(false) {
                *g = None;
            }
        }
        trash::delete(&path).map_err(err)?;
        let mut f = self.folders()?;
        if f.m.remove(id).is_some() {
            self.set_folders(&f)?;
        }
        Ok(())
    }

    // ---------- export / import ----------

    /// Writes a copy of the open checklist to `dest`. With `json`, the copy gets that checklist
    /// instead (a fresh copy with progress cleared) and keeps only the media in `keep`.
    /// `id` names a checklist that is not open (a plain copy from the main menu).
    pub fn export_copy(&self, id: Option<&str>, dest: &Path, json: Option<&str>, p: Option<&Progress>, keep: Option<&[String]>, clear_log: bool) -> Res<()> {
        // Read through a connection of its own: with the open file in WAL mode this never makes saves wait.
        let src = match id {
            Some(id) => self.path_of(id)?,
            None => self.path_of(&self.open_id().ok_or("No checklist is open")?)?,
        };
        if dest.canonicalize().ok().zip(src.canonicalize().ok()).is_some_and(|(a, b)| a == b) {
            return Err("That is the checklist's own file. Pick another name or another folder for the copy.".into());
        }
        write_whole(dest, |part| Self::copy_into(&src, part, json, p, keep, clear_log))
    }

    fn copy_into(src: &Path, dest: &Path, json: Option<&str>, p: Option<&Progress>, keep: Option<&[String]>, clear_log: bool) -> Res<()> {
        open_ro(src)?.execute("VACUUM INTO ?1", [dest.to_string_lossy()]).map_err(err)?;
        let c = open_rw(dest)?;
        if let Some(j) = json {
            c.execute("UPDATE doc SET json=?1 WHERE id=1", [j]).map_err(err)?;
        }
        if let Some(p) = p {
            write_progress(&c, p)?;
        }
        let mut removed = false;
        if let Some(keep) = keep {
            let keep: HashSet<&String> = keep.iter().collect();
            let ids: Vec<String> = media_list(&c)?.into_iter().map(|m| m.id).filter(|i| !keep.contains(i)).collect();
            let tx = c.unchecked_transaction().map_err(err)?;
            for id in &ids {
                tx.execute("DELETE FROM media WHERE id=?1", [id]).map_err(err)?;
                tx.execute("DELETE FROM thumbs WHERE id=?1", [id]).map_err(err)?;
                tx.execute("DELETE FROM pdftext WHERE pdf=?1", [id]).map_err(err)?;
            }
            tx.commit().map_err(err)?;
            removed = !ids.is_empty();
        }
        if clear_log {
            c.execute("DELETE FROM log", []).map_err(err)?;
            removed = true;
        }
        // Only worth rebuilding the copy when something was taken out of it.
        if removed {
            c.execute_batch("VACUUM").map_err(err)?;
        }
        Ok(())
    }

    /// Copies a .btb file into the save folder (into `folder`) and returns it.
    pub fn import_file(&self, src: &Path, folder: Option<&str>) -> Res<Summary> {
        let c = open_ro(src).map_err(|_| "That file is not a ByTheBook checklist".to_string())?;
        let name: Option<String> = get_meta(&c, "name");
        let ok: bool = c.query_row("SELECT count(*) FROM doc", [], |r| r.get::<_, i64>(0)).map(|n| n == 1).unwrap_or(false);
        if !ok {
            return Err("That file is not a ByTheBook checklist".into());
        }
        let name = name.unwrap_or_else(|| src.file_stem().and_then(|s| s.to_str()).unwrap_or("Imported").to_string());
        let id = self.unique_id(&name);
        let to = self.path_of(&id)?;
        write_whole(&to, |part| {
            c.execute("VACUUM INTO ?1", [part.to_string_lossy()]).map_err(err)?;
            let c2 = open_rw(part)?;
            schema(&c2)?;
            set_meta(&c2, "name", &name)?;
            set_meta(&c2, "updated", &now_ms().to_string())
        })?;
        self.file_into(&id, folder)?;
        self.summary_of(&to)
    }

    // ---------- folders ----------

    pub fn folders(&self) -> Res<Folders> {
        match std::fs::read_to_string(self.dir().join(FOLDERS)) {
            Ok(s) => Ok(serde_json::from_str(&s).unwrap_or_default()),
            Err(_) => Ok(Folders::default()),
        }
    }

    /// Saves the folder list, dropping entries for folders or checklists that no longer exist.
    pub fn set_folders(&self, f: &Folders) -> Res<Folders> {
        let mut f = f.clone();
        let ids: Vec<String> = f.f.iter().map(|x| x.id.clone()).collect();
        for x in f.f.iter_mut() {
            if x.parent.as_ref().is_some_and(|p| !ids.contains(p) || *p == x.id) {
                x.parent = None;
            }
        }
        let dir = self.dir();
        f.m.retain(|k, v| ids.contains(v) && dir.join(format!("{k}.{EXT}")).exists());
        let tmp = dir.join(format!("{FOLDERS}.tmp"));
        std::fs::write(&tmp, serde_json::to_vec_pretty(&f).map_err(err)?).map_err(err)?;
        std::fs::rename(&tmp, dir.join(FOLDERS)).map_err(err)?;
        Ok(f)
    }

    fn file_into(&self, id: &str, folder: Option<&str>) -> Res<()> {
        let Some(fid) = folder else { return Ok(()) };
        let mut f = self.folders()?;
        if f.f.iter().any(|x| x.id == fid) {
            f.m.insert(id.to_string(), fid.to_string());
            self.set_folders(&f)?;
        }
        Ok(())
    }

    // ---------- backups ----------

    fn backup_dir(&self, id: &str) -> PathBuf {
        self.dir().join(BACKUPS).join(id)
    }

    /// Copies a checklist into Backups/<id>/ and keeps the newest few. Safe while it is open
    /// (SQLite copies a consistent state; saves wait for it).
    pub fn backup(&self, id: &str) -> Res<Backup> {
        let _files = self.files.lock().unwrap();
        let mut id = id.to_string();
        while !self.path_of(&id)?.exists() {
            let Some(new) = self.moved.lock().unwrap().remove(&id) else { break };
            id = new;
        }
        let id = id.as_str();
        let r = self.backup_now(id);
        // The checklist may have been closed while this was reading it, leaving its -wal file behind.
        if self.open_id().as_deref() != Some(id) {
            if let Ok(p) = self.path_of(id) {
                settle(&p);
                // The main menu may have been reading it at that moment.
                for _ in 0..5 {
                    if !p.with_extension("btb-wal").exists() || self.open_id().as_deref() == Some(id) {
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(100));
                    settle(&p);
                }
            }
        }
        r
    }

    fn backup_now(&self, id: &str) -> Res<Backup> {
        let src = self.path_of(id)?;
        let dir = self.backup_dir(id);
        std::fs::create_dir_all(&dir).map_err(err)?;
        let now = now_ms();
        let dest = dir.join(format!("{}.{EXT}", stamp(now)));
        let tmp = dir.join("in progress.tmp");
        let _ = std::fs::remove_file(&tmp);
        open_ro(&src)?.execute("VACUUM INTO ?1", [tmp.to_string_lossy()]).map_err(err)?;
        std::fs::rename(&tmp, &dest).map_err(err)?;
        self.last_backup.lock().unwrap().insert(id.to_string(), now);
        for old in self.backups(id)?.into_iter().skip(BACKUPS_KEPT) {
            let _ = std::fs::remove_file(old.path);
        }
        Ok(Backup { path: dest.to_string_lossy().into_owned(), at: now, size: std::fs::metadata(&dest).map(|m| m.len()).unwrap_or(0) })
    }

    /// Backups of a checklist, newest first.
    pub fn backups(&self, id: &str) -> Res<Vec<Backup>> {
        let mut out = vec![];
        if let Ok(rd) = std::fs::read_dir(self.backup_dir(id)) {
            for e in rd.flatten() {
                let p = e.path();
                if p.extension().and_then(|x| x.to_str()) == Some(EXT) {
                    let md = e.metadata().map_err(err)?;
                    out.push(Backup { path: p.to_string_lossy().into_owned(), at: md.modified().map(ms_of).unwrap_or(0), size: md.len() });
                }
            }
        }
        out.sort_by(|a, b| b.path.cmp(&a.path));
        Ok(out)
    }

    /// Restores a backup as a new checklist next to the original, which is never overwritten.
    pub fn restore(&self, backup: &str) -> Res<Summary> {
        let p = PathBuf::from(backup);
        let inside = p.canonicalize().ok().zip(self.dir().join(BACKUPS).canonicalize().ok()).is_some_and(|(a, b)| a.starts_with(b));
        if !inside {
            return Err("That is not one of this app's backups".into());
        }
        let c = open_ro(&p)?;
        let name = get_meta(&c, "name").unwrap_or_else(|| "Checklist".into());
        drop(c);
        let s = self.import_file(&p, None)?;
        let when = p.file_stem().and_then(|x| x.to_str()).unwrap_or("").get(..10).unwrap_or("").to_string();
        self.rename(&s.id, &format!("{name} (restored {when})"))
    }
}

fn media_list(conn: &Connection) -> Res<Vec<MediaInfo>> {
    let mut st = conn.prepare("SELECT id,name,mime,size FROM media ORDER BY added").map_err(err)?;
    let rows = st
        .query_map([], |r| Ok(MediaInfo { id: r.get(0)?, name: r.get(1)?, mime: r.get(2)?, size: r.get(3)? }))
        .map_err(err)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(err)
}

fn log_rows(conn: &Connection) -> Res<Vec<LogEntry>> {
    let mut st = conn.prepare("SELECT at,who,event,item,detail FROM log ORDER BY id DESC").map_err(err)?;
    let rows = st
        .query_map([], |r| Ok(LogEntry { at: r.get(0)?, who: r.get(1)?, event: r.get(2)?, item: r.get(3)?, detail: r.get(4)? }))
        .map_err(err)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn prog(name: &str, done: i64) -> Progress {
        Progress { name: name.into(), done, total: 3, problems: 0, left: 0 }
    }

    fn store() -> (tempfile::TempDir, Store) {
        let dir = tempfile::tempdir().unwrap();
        let s = Store::new(dir.path().to_path_buf()).unwrap();
        (dir, s)
    }

    #[test]
    fn search_finds_lines_in_every_checklist_and_problems_show_in_the_list() {
        let (_d, s) = store();
        let doc = r#"{"sections":[{"title":"Engine","items":[{"id":"m1","text":"Drain the oil","desc":"","steps":[
            {"id":"s1","text":"Torque the plug","desc":""},{"id":"s2","text":"Look","desc":"check TORQUE stripe","issues":[]}]}]}]}"#;
        let mut p = prog("Job A", 0);
        p.problems = 2;
        p.left = 95;
        s.create(doc, &p, None).unwrap();
        s.create(r#"{"sections":[{"title":"Wings","items":[{"id":"x","text":"Spar","desc":"","steps":[],"issues":[{"text":"torque seal broken"}]}]}]}"#, &prog("Job B", 0), None).unwrap();
        s.create(r#"{"sections":[{"title":"Parts list","kind":"parts","items":[{"id":"p","text":"Torque seal tube","steps":[]}]},
            {"title":"Wings","items":[{"id":"w","text":"x","steps":[{"id":"w1","text":"torque it"}]}]}]}"#, &prog("Job C", 0), None).unwrap();
        let h = s.search("torque", 100).unwrap();
        let got: Vec<_> = h.iter().map(|x| (x.name.as_str(), x.num.as_str(), x.field.as_str(), x.item.as_str())).collect();
        assert_eq!(got, vec![("Job A", "1.1.1", "line", "s1"), ("Job A", "1.1.2", "notes", "s2"), ("Job B", "1.1", "problem", "x"), ("Job C", "P1", "line", "p"), ("Job C", "1.1.1", "line", "w1")]);
        assert_eq!(h[0].path, "Engine › Drain the oil");
        assert!(s.search("t", 100).unwrap().is_empty());
        let a = s.list().unwrap().into_iter().find(|x| x.name == "Job A").unwrap();
        assert_eq!((a.problems, a.left), (2, 95));
    }

    #[test]
    fn create_open_save_list_rename_duplicate() {
        let (_d, s) = store();
        let a = s.create(r#"{"v":1}"#, &prog("Engine: build/1", 0), None).unwrap();
        assert_eq!(a.id, "Engine_ build_1");
        assert_eq!(a.name, "Engine: build/1");
        let b = s.create("{}", &prog("Engine: build/1", 0), None).unwrap();
        assert_eq!(b.id, "Engine_ build_1 (2)");

        let o = s.open(&a.id).unwrap();
        assert_eq!(o.json, r#"{"v":1}"#);
        s.save(r#"{"v":2}"#, &prog("Engine: build/1", 2)).unwrap();
        let m = s.add_media("a.png", "image/png", &[1, 2, 3]).unwrap();
        assert_eq!(s.media(&m.id).unwrap().1, vec![1, 2, 3]);
        s.log_add(&[LogEntry { at: 0, who: "Sam".into(), event: "check".into(), item: "x".into(), detail: "".into() }])
            .unwrap();
        assert_eq!(s.log_list().unwrap().len(), 1);

        let l = s.list().unwrap();
        assert_eq!(l.len(), 2);
        let first = l.iter().find(|x| x.id == a.id).unwrap();
        assert_eq!((first.done, first.total), (2, 3));

        let r = s.rename(&a.id, "Gearbox").unwrap();
        assert_eq!(r.id, "Gearbox");
        assert_eq!(s.media(&m.id).unwrap().0, "image/png", "still open after rename");

        let d = s.duplicate("Gearbox", "Gearbox job 2", false).unwrap();
        assert_eq!(d.name, "Gearbox job 2");
        s.close(Some(vec![])).unwrap();
        let o2 = s.open(&d.id).unwrap();
        assert_eq!(o2.json, r#"{"v":2}"#);
        assert_eq!(o2.media.len(), 1, "copy keeps media");
        assert_eq!(s.log_of("Gearbox").unwrap().len(), 1, "log of a closed checklist");
        s.close(None).unwrap();
        let o3 = s.open("Gearbox").unwrap();
        assert_eq!(o3.media.len(), 0, "close(keep=[]) removed unused media");
    }

    #[test]
    fn close_cleans_up_quickly_and_leaves_one_plain_file() {
        let (d, s) = store();
        let a = s.create("{}", &prog("Big", 0), None).unwrap();
        s.open(&a.id).unwrap();
        let mut img = vec![];
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut img, 90)
            .encode_image(&image::RgbImage::from_fn(1200, 900, |x, y| image::Rgb([(x % 256) as u8, (y % 256) as u8, 90])))
            .unwrap();
        let keep = s.add_media("keep.jpg", "image/jpeg", &img).unwrap();
        let blob = vec![7u8; 30_000_000];
        let gone: Vec<_> = (0..3).map(|_| s.add_media("old.bin", "application/octet-stream", &blob).unwrap()).collect();
        // A small preview is made once and kept.
        let (mime, small) = s.thumb(&keep.id).unwrap();
        assert_eq!(mime, "image/jpeg");
        assert!(small.len() < img.len());
        assert_eq!(s.thumb(&keep.id).unwrap().1, small);
        // While open, the file is in WAL mode: a reader (backup) does not block a save.
        let path = s.path_of(&a.id).unwrap();
        let reader = open_ro(&path).unwrap();
        let _n: i64 = reader.query_row("SELECT count(*) FROM media", [], |r| r.get(0)).unwrap();
        s.save("{}", &prog("Big", 1)).unwrap();
        drop(reader);
        let before = std::fs::metadata(&path).unwrap().len();
        s.close(Some(vec![keep.id.clone()])).unwrap();
        let after = std::fs::metadata(&path).unwrap().len();
        assert!(after < before - 80_000_000, "space given back: {before} -> {after}");
        assert!(!d.path().join(format!("{}.{EXT}-wal", a.id)).exists(), "no WAL file left");
        let o = s.open(&a.id).unwrap();
        assert_eq!(o.media.iter().map(|m| m.id.clone()).collect::<Vec<_>>(), vec![keep.id.clone()]);
        assert!(gone.iter().all(|g| s.media(&g.id).is_err()));
        s.close(None).unwrap();
        assert_eq!(s.list().unwrap().len(), 1);
    }

    #[test]
    fn media_is_read_in_pieces() {
        let (_d, s) = store();
        let a = s.create("{}", &prog("Video", 0), None).unwrap();
        s.open(&a.id).unwrap();
        let data: Vec<u8> = (0..10_000u32).map(|i| (i % 251) as u8).collect();
        let m = s.add_media("v.mp4", "video/mp4", &data).unwrap();
        let (mime, total, part) = s.media_range(&m.id, 100, Some(199)).unwrap();
        assert_eq!((mime.as_str(), total), ("video/mp4", 10_000));
        assert_eq!(part, data[100..200].to_vec());
        let (_, _, rest) = s.media_range(&m.id, 9_990, None).unwrap();
        assert_eq!(rest, data[9_990..].to_vec());
        assert!(s.media_range(&m.id, 20_000, None).unwrap().2.is_empty());
    }

    #[test]
    fn bad_ids_are_refused() {
        let (_d, s) = store();
        assert!(s.path_of("../x").is_err());
        assert!(s.path_of("a\\b").is_err());
        assert!(s.open("missing").is_err());
    }

    #[test]
    fn odd_names_get_a_file() {
        let (_d, s) = store();
        for n in ["Wait... what", "a..b", "...", "CON", "nul.txt", "com1", "Computer", "1.5 engine", "a:b", "Größe 日本"] {
            let a = s.create("{}", &prog(n, 0), None).unwrap();
            assert_eq!(s.open(&a.id).unwrap().name, n);
            s.close(None).unwrap();
        }
        assert_eq!(safe_stem("CON"), "_CON");
        assert_eq!(safe_stem("Computer"), "Computer");
        assert_eq!(s.list().unwrap().len(), 10);
    }

    #[test]
    fn a_copy_never_destroys_the_checklist_or_an_older_copy() {
        let (d, s) = store();
        let a = s.create(r#"{"n":1}"#, &prog("Job", 1), None).unwrap();
        let own = d.path().join("Job.btb");
        assert!(s.export_copy(Some(&a.id), &own, None, None, None, false).is_err());
        s.open(&a.id).unwrap();
        assert!(s.export_copy(None, &own, Some("{}"), None, Some(&[]), true).is_err());
        s.close(None).unwrap();
        assert_eq!(s.open(&a.id).unwrap().json, r#"{"n":1}"#);
        s.close(None).unwrap();
        // A copy that fails leaves the older one alone, and nothing half written.
        let out = d.path().join("out");
        std::fs::create_dir(&out).unwrap();
        let old = out.join("Copy.btb");
        std::fs::write(&old, b"older copy").unwrap();
        assert!(s.export_copy(Some("missing"), &old, None, None, None, false).is_err());
        assert_eq!(std::fs::read(&old).unwrap(), b"older copy");
        s.export_copy(Some(&a.id), &old, None, None, None, false).unwrap();
        assert_eq!(s.import_file(&old, None).unwrap().name, "Job");
        assert_eq!(std::fs::read_dir(&out).unwrap().count(), 1);
    }

    #[test]
    fn a_new_job_starts_with_an_empty_log() {
        let (_d, s) = store();
        let a = s.create("{}", &prog("Job", 1), None).unwrap();
        s.open(&a.id).unwrap();
        s.log_add(&[LogEntry { at: 0, who: "P".into(), event: "checked".into(), item: "x".into(), detail: "".into() }]).unwrap();
        s.close(None).unwrap();
        let (copy, fresh) = (s.duplicate(&a.id, "Copy", false).unwrap(), s.duplicate(&a.id, "Fresh", true).unwrap());
        assert_eq!(s.log_of(&copy.id).unwrap().len(), 1);
        assert_eq!(s.log_of(&fresh.id).unwrap().len(), 0);
        assert_eq!(s.open(&fresh.id).unwrap().name, "Fresh");
    }

    #[test]
    fn backups_at_the_same_time_as_closing_renaming_and_deleting() {
        let (d, s) = store();
        let s = std::sync::Arc::new(s);
        let mut id = s.create(r#"{"n":0}"#, &prog("Job", 0), None).unwrap().id;
        s.open(&id).unwrap();
        s.add_media("big", "image/jpeg", &vec![7u8; 20 << 20]).unwrap();
        s.close(None).unwrap();
        for k in 0..4 {
            s.open(&id).unwrap();
            s.save(&format!("{{\"n\":{k}}}"), &prog("Job", k)).unwrap();
            let jobs: Vec<_> = (0..2)
                .map(|_| { let (s, id) = (s.clone(), id.clone()); std::thread::spawn(move || s.backup(&id).map(|_| ())) })
                .collect();
            std::thread::sleep(Duration::from_millis(5));
            s.close(None).unwrap();
            for j in jobs { j.join().unwrap().unwrap(); }
            assert!(!d.path().join(format!("{id}.btb-wal")).exists(), "one plain file after closing during a backup");
            let (s2, i2) = (s.clone(), id.clone());
            let j = std::thread::spawn(move || s2.backup(&i2));
            std::thread::sleep(Duration::from_millis(5));
            id = s.rename(&id, &format!("Job {k}")).unwrap().id;
            j.join().unwrap().unwrap();
        }
        assert_eq!(s.open(&id).unwrap().json, r#"{"n":3}"#);
    }

    #[test]
    fn renaming_right_after_closing_keeps_one_plain_file_and_its_backup() {
        let (d, s) = store();
        let a = s.create(r#"{"n":1}"#, &prog("Job", 0), None).unwrap();
        s.open(&a.id).unwrap();
        s.save(r#"{"n":2}"#, &prog("Job", 0)).unwrap();
        // Something else is reading the file while it closes, so it cannot be tidied up then.
        let reader = open_ro(&d.path().join("Job.btb")).unwrap();
        reader.execute_batch("BEGIN; SELECT * FROM meta;").unwrap();
        s.close(None).unwrap();
        drop(reader);
        let r = s.rename(&a.id, "Job B").unwrap();
        s.list().unwrap();
        assert!(!d.path().join("Job B.btb-wal").exists() && !d.path().join("Job B.btb-shm").exists());
        // The backup asked for on closing comes after the rename.
        s.backup(&a.id).unwrap();
        assert_eq!(s.backups(&r.id).unwrap().len(), 1);
        assert!(s.backup("never was").is_err());
        // Left behind the same way, then only looked at from the main menu.
        s.open(&r.id).unwrap();
        s.save(r#"{"n":3}"#, &prog("Job B", 1)).unwrap();
        let file = d.path().join("Job B.btb");
        let reader = open_ro(&file).unwrap();
        reader.execute_batch("BEGIN; SELECT * FROM meta;").unwrap();
        s.close(None).unwrap();
        drop(reader);
        assert_eq!(s.list().unwrap()[0].done, 1);
        assert!(!file.with_extension("btb-wal").exists() && !file.with_extension("btb-shm").exists());
        assert_eq!(s.open(&r.id).unwrap().json, r#"{"n":3}"#);
    }

    #[test]
    fn changes_survive_the_app_being_stopped_and_moving_folders() {
        let (d, s) = store();
        let a = s.create(r#"{"n":1}"#, &prog("Job", 0), None).unwrap();
        s.open(&a.id).unwrap();
        s.save(r#"{"n":2}"#, &prog("Job", 2)).unwrap();
        // As if the power went off: the files as they are now, the newest change still in the -wal file.
        let cut = d.path().join("cut");
        std::fs::create_dir(&cut).unwrap();
        for f in ["Job.btb", "Job.btb-wal"] { std::fs::copy(d.path().join(f), cut.join(f)).unwrap(); }
        let new = d.path().join("new");
        std::fs::create_dir(&new).unwrap();
        copy_checklists(&cut, &new).unwrap();
        for dir in [new, cut] {
            let t = Store::new(dir).unwrap();
            assert_eq!(t.list().unwrap()[0].done, 2);
            assert_eq!(t.open("Job").unwrap().json, r#"{"n":2}"#);
        }
    }

    #[test]
    fn folders_follow_rename_duplicate_delete() {
        let (_d, s) = store();
        let f = Folders {
            f: vec![
                Folder { id: "f1".into(), name: "Bicycle".into(), parent: None },
                Folder { id: "f2".into(), name: "Tires".into(), parent: Some("f1".into()) },
                Folder { id: "f3".into(), name: "Orphan".into(), parent: Some("gone".into()) },
            ],
            m: HashMap::new(),
        };
        let saved = s.set_folders(&f).unwrap();
        assert_eq!(saved.f[2].parent, None, "parent that does not exist is dropped");
        let a = s.create("{}", &prog("Front tire", 0), Some("f2")).unwrap();
        assert_eq!(s.folders().unwrap().m.get(&a.id).map(String::as_str), Some("f2"));
        let r = s.rename(&a.id, "Rear tire").unwrap();
        assert_eq!(s.folders().unwrap().m.get(&r.id).map(String::as_str), Some("f2"));
        let d = s.duplicate(&r.id, "Rear tire 2", false).unwrap();
        assert_eq!(s.folders().unwrap().m.get(&d.id).map(String::as_str), Some("f2"), "copy stays in the folder");
        s.delete(&r.id).ok(); // the Recycle Bin may be unavailable in test environments
        let mut f2 = s.folders().unwrap();
        f2.f.retain(|x| x.id != "f2");
        let saved = s.set_folders(&f2).unwrap();
        assert!(!saved.m.values().any(|v| v == "f2"), "entries of a deleted folder are dropped");
    }

    #[test]
    fn backups_restore_export_import() {
        let (d, s) = store();
        let a = s.create(r#"{"n":1}"#, &prog("Job", 1), None).unwrap();
        s.open(&a.id).unwrap();
        let due = s.save(r#"{"n":2}"#, &prog("Job", 2)).unwrap();
        assert_eq!(due.as_deref(), Some("Job"), "first save with no backup on disk is due");
        let b1 = s.backup(&a.id).unwrap();
        assert!(s.save(r#"{"n":3}"#, &prog("Job", 2)).unwrap().is_none(), "not due again right away");
        std::thread::sleep(Duration::from_millis(1100));
        for _ in 0..3 {
            s.backup(&a.id).unwrap();
            std::thread::sleep(Duration::from_millis(1100));
        }
        let list = s.backups(&a.id).unwrap();
        assert_eq!(list.len(), BACKUPS_KEPT);
        assert!(!list.iter().any(|x| x.path == b1.path), "oldest was removed");

        let m = s.add_media("p.jpg", "image/jpeg", &[9; 10]).unwrap();
        let dest = d.path().join("out").join("Shared.btb");
        std::fs::create_dir_all(dest.parent().unwrap()).unwrap();
        s.export_copy(None, &dest, Some(r#"{"fresh":true}"#), Some(&prog("Job", 0)), Some(&[]), true).unwrap();
        let imp = s.import_file(&dest, None).unwrap();
        assert_eq!(imp.name, "Job");
        assert_eq!(imp.done, 0);
        s.close(None).unwrap();
        let o = s.open(&imp.id).unwrap();
        assert_eq!(o.json, r#"{"fresh":true}"#);
        assert!(o.media.iter().all(|x| x.id != m.id), "media not kept was removed");
        assert!(s.log_list().unwrap().is_empty());
        s.close(None).unwrap();

        let r = s.restore(&list[0].path).unwrap();
        assert!(r.name.starts_with("Job (restored "), "{}", r.name);
        assert!(s.restore(dest.to_str().unwrap()).is_err(), "only files from the Backups folder");
        assert!(s.import_file(&d.path().join("nope.btb"), None).is_err());
        let plain = d.path().join("out").join("Plain.btb");
        s.export_copy(Some(&a.id), &plain, None, None, None, false).unwrap();
        assert_eq!(s.import_file(&plain, None).unwrap().done, 2, "plain copy of a closed checklist keeps progress");
    }

    #[test]
    fn stamps_are_dates() {
        assert_eq!(stamp(0), "1970-01-01 00-00-00");
        assert_eq!(stamp(1_797_465_809_000), "2026-12-17 00-03-29");
    }

    #[test]
    fn pdf_text_round_trip() {
        let (_d, s) = store();
        let a = s.create("{}", &prog("P", 0), None).unwrap();
        s.open(&a.id).unwrap();
        s.set_pdf_text("p1", &["one".into(), "two".into()]).unwrap();
        assert_eq!(s.pdf_text("p1").unwrap(), vec!["one", "two"]);
        assert!(s.pdf_text("p2").unwrap().is_empty());
    }
}
