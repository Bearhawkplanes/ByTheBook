//! Stress tests: builds very large checklists and times what the storage side does with them.
//! Not part of the normal test run. Run with (STRESS_DIR = an empty folder):
//!   cargo test --release stress_images -- --ignored --nocapture      (pictures for the big PDF and the checklists)
//!   cargo test --release stress_build  -- --ignored --nocapture      (the checklists; needs big.pdf from the pictures)
use crate::store::{LogEntry, Progress, Store};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::time::Instant;

fn dir() -> PathBuf {
    PathBuf::from(std::env::var("STRESS_DIR").expect("set STRESS_DIR"))
}

/// Small, repeatable random numbers.
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n.max(1)
    }
}

/// A photo-like JPEG: soft colour fields, shapes and grain, so it compresses like a real photo.
fn photo(w: u32, h: u32, seed: u64) -> Vec<u8> {
    let mut r = Rng(seed * 2654435761 + 1);
    let (a, b, c) = (r.below(255) as f32, r.below(255) as f32, r.below(255) as f32);
    let blobs: Vec<(f32, f32, f32, [f32; 3])> = (0..12)
        .map(|_| {
            (r.below(w as u64) as f32, r.below(h as u64) as f32, (w / 6 + r.below(w as u64 / 3) as u32) as f32,
             [r.below(255) as f32, r.below(255) as f32, r.below(255) as f32])
        })
        .collect();
    let mut img = image::RgbImage::new(w, h);
    for (x, y, px) in img.enumerate_pixels_mut() {
        let (fx, fy) = (x as f32 / w as f32, y as f32 / h as f32);
        let mut col = [a * (1.0 - fx) + b * fx, b * (1.0 - fy) + c * fy, c * (1.0 - fx * fy) + a * fx * fy];
        for (bx, by, br, bc) in &blobs {
            let d = ((x as f32 - bx).powi(2) + (y as f32 - by).powi(2)).sqrt();
            if d < *br {
                let t = 1.0 - d / br;
                for k in 0..3 {
                    col[k] = col[k] * (1.0 - t * 0.7) + bc[k] * t * 0.7;
                }
            }
        }
        let g = (r.below(40) as f32) - 20.0;
        *px = image::Rgb([(col[0] + g).clamp(0.0, 255.0) as u8, (col[1] + g).clamp(0.0, 255.0) as u8, (col[2] + g).clamp(0.0, 255.0) as u8]);
    }
    let mut out = vec![];
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 88).encode_image(&img).unwrap();
    out
}

fn timed<T>(what: &str, f: impl FnOnce() -> T) -> T {
    let t = Instant::now();
    let v = f();
    println!("{:>9.1} ms  {what}", t.elapsed().as_secs_f64() * 1000.0);
    v
}

#[test]
#[ignore]
fn stress_images() {
    let d = dir().join("img");
    std::fs::create_dir_all(&d).unwrap();
    std::thread::scope(|s| {
        for t in 0..8u64 {
            let d = d.clone();
            s.spawn(move || {
                // 40 phone-size photos (4000x3000) and 360 smaller ones (1600x1200).
                for i in (t..400).step_by(8) {
                    let (w, h) = if i < 40 { (4000, 3000) } else { (1600, 1200) };
                    std::fs::write(d.join(format!("p{i:03}.jpg")), photo(w, h, i)).unwrap();
                }
            });
        }
    });
    let total: u64 = std::fs::read_dir(&d).unwrap().flatten().map(|e| e.metadata().unwrap().len()).sum();
    println!("pictures: {} MB", total / 1_000_000);

    // The HTML for a 1,500-page manual (printed to PDF with Edge afterwards).
    let mut r = Rng(7);
    let words = ["torque", "bolt", "gasket", "inspect", "bearing", "clearance", "valve", "spring", "measure", "replace",
        "cylinder", "piston", "ring", "journal", "crank", "shaft", "seal", "flange", "washer", "thread", "the", "and", "to", "of", "with"];
    let mut html = String::from("<!DOCTYPE html><html><head><meta charset=utf-8><style>@page{size:letter;margin:18mm}body{font:10.5pt/1.45 Georgia,serif}section{break-after:page}h2{font:600 15pt 'Segoe UI'}img{width:100%;max-height:330px;object-fit:cover}</style></head><body>");
    for p in 1..=1500 {
        html.push_str(&format!("<section><h2>Chapter {} · Procedure {p}</h2>", p / 60 + 1));
        for _ in 0..3 {
            html.push_str("<p>");
            for _ in 0..90 {
                html.push_str(words[r.below(words.len() as u64) as usize]);
                html.push(' ');
            }
            html.push_str("</p>");
        }
        if p % 2 == 0 {
            html.push_str(&format!("<img src=\"img/p{:03}.jpg\">", 40 + (p / 2) % 360));
        }
        html.push_str("</section>");
    }
    html.push_str("</body></html>");
    std::fs::write(dir().join("big.html"), html).unwrap();
}

fn item(r: &mut Rng, n: &str, main: bool, pdf: &str, done: bool) -> Value {
    let desc = if main {
        "Check the part for wear, cracks and corrosion before fitting. Clean the mating faces, apply a thin film of assembly lube and torque in three stages. Record the readings in the notes and initial the step."
    } else {
        ""
    };
    json!({
        "id": format!("i{n}"), "text": format!("{} {n}", if main { "Inspect and fit assembly" } else { "Step" }),
        "qty": if r.below(3) == 0 { "4" } else { "" }, "size": if r.below(4) == 0 { "13 mm" } else { "" },
        "spec": if r.below(3) == 0 { "45 ft-lb" } else { "" }, "desc": desc,
        "page": if main { (1 + r.below(1500)).to_string() } else { String::new() }, "pdf": pdf, "pdfn": "",
        "src": "manual", "srcn": "", "media": [], "wp": [],
        "done": done, "by": if done { "Stress Tester" } else { "" }, "at": if done { 1_765_000_000_000i64 + r.below(9_000_000) as i64 } else { 0 },
        "steps": [], "open": true, "sign": null
    })
}

#[test]
#[ignore]
fn stress_build() {
    let base = dir();
    let saves = base.join("saves");
    let _ = std::fs::remove_dir_all(&saves);
    let s = Store::new(saves.clone()).unwrap();
    let mut r = Rng(42);

    // ----- the huge checklist -----
    let (n_sec, n_main, n_step) = (60, 60, 8);
    let empty = json!({"v":1,"name":"Stress: huge","manual":"","mech":true,"pdfs":[],"videos":[],"sections":[]}).to_string();
    let p0 = Progress { name: "Stress: huge".into(), done: 0, total: 0, problems: 0, left: 0 };
    let sum = timed("create", || s.create(&empty, &p0, None).unwrap());
    timed("open (empty)", || s.open(&sum.id).unwrap());

    let pdf_bytes = std::fs::read(base.join("big.pdf")).expect("make big.pdf first");
    let pdf = timed(&format!("add the {} MB manual", pdf_bytes.len() / 1_000_000), || s.add_media("Big manual.pdf", "application/pdf", &pdf_bytes).unwrap());

    let pics: Vec<PathBuf> = {
        let mut v: Vec<_> = std::fs::read_dir(base.join("img")).unwrap().flatten().map(|e| e.path()).collect();
        v.sort();
        v
    };
    let bytes: Vec<Vec<u8>> = pics.iter().map(|p| std::fs::read(p).unwrap()).collect();
    let t = Instant::now();
    let mut media = vec![];
    let mut total = 0usize;
    for k in 0..1200 {
        let b = &bytes[if k % 10 == 0 { k / 10 % 40 } else { 40 + k % 360 }];
        total += b.len();
        media.push(s.add_media(&format!("photo {k}.jpg"), "image/jpeg", b).unwrap());
    }
    println!("{:>9.1} ms  add 1,200 pictures ({} MB), {:.1} ms each", t.elapsed().as_secs_f64() * 1000.0, total / 1_000_000, t.elapsed().as_secs_f64() * 1000.0 / 1200.0);
    let wp: Vec<_> = (0..300).map(|k| (s.add_media(&format!("wp {k}.jpg"), "image/jpeg", &bytes[40 + k % 360]).unwrap(), s.add_media("t.jpg", "image/jpeg", &bytes[40]).unwrap())).collect();

    let mut sections = vec![];
    let mut mi = 0usize;
    let (mut done_n, mut total_n) = (0i64, 0i64);
    for si in 0..n_sec {
        let mut items = vec![];
        for ii in 0..n_main {
            let done = si < 20;
            let mut it = item(&mut r, &format!("{si}.{ii}"), true, &pdf.id, done);
            let steps: Vec<Value> = (0..n_step).map(|k| item(&mut r, &format!("{si}.{ii}.{k}"), false, "", done)).collect();
            it["steps"] = json!(steps);
            // A third of the main items get a picture; one item gets 60 (a big gallery).
            let count = if si == 1 && ii == 0 { 60 } else if ii % 3 == 0 { 1 } else { 0 };
            let mut m = vec![];
            for _ in 0..count {
                let x = &media[mi % media.len()];
                mi += 1;
                m.push(json!({"id": x.id, "name": x.name, "mime": "image/jpeg", "cap": "Stress picture",
                    "ann": if mi % 7 == 0 { json!([{"k":"l","c":"#e53935","w":0.006,"p":[0.1,0.1,0.5,0.5,0.9,0.2]}]) } else { Value::Null }}));
            }
            it["media"] = json!(m);
            if done && ii % 12 == 0 {
                let (a, b) = &wp[(si * n_main + ii) % wp.len()];
                it["wp"] = json!([{"id": a.id, "tid": b.id, "name": "wp.jpg", "by": "Stress Tester", "at": 1_765_000_000_000i64}]);
            }
            total_n += 1;
            if done {
                done_n += 1;
            }
            items.push(it);
        }
        sections.push(json!({"id": format!("s{si}"), "title": format!("Section {} of the big build", si + 1), "sign": si % 3 == 0, "items": items}));
    }
    let doc = json!({"v":1,"name":"Stress: huge","manual":"Big manual","mech":true,
        "pdfs":[{"id": pdf.id, "name": "Big manual"}],"videos":[],"sections": sections});
    let text = doc.to_string();
    println!("checklist text: {:.1} MB, {} main items, {} steps", text.len() as f64 / 1e6, n_sec * n_main, n_sec * n_main * n_step);
    let p = Progress { name: "Stress: huge".into(), done: done_n, total: total_n, problems: 0, left: 0 };
    for k in 0..3 {
        timed(&format!("save #{}", k + 1), || s.save(&text, &p).unwrap());
    }

    let log: Vec<LogEntry> = (0..50_000)
        .map(|k| LogEntry { at: 1_765_000_000_000 + k, who: "Stress Tester".into(), event: "check".into(), item: format!("Step {k}"), detail: String::new() })
        .collect();
    timed("log: add 50,000 entries", || s.log_add(&log).unwrap());
    let n = timed("log: read all", || s.log_list().unwrap().len());
    println!("            ({n} entries)");

    timed("close (nothing to clean)", || s.close(Some(media.iter().map(|m| m.id.clone()).chain(wp.iter().flat_map(|(a, b)| [a.id.clone(), b.id.clone()])).chain([pdf.id.clone()]).collect())).unwrap());
    let size = std::fs::metadata(s.path_of(&sum.id).unwrap()).unwrap().len();
    println!("file: {} MB", size / 1_000_000);

    let o = timed("open (huge)", || s.open(&sum.id).unwrap());
    println!("            ({} MB text, {} media records)", o.json.len() / 1_000_000, o.media.len());
    timed("read one 1600px picture", || s.media(&media[5].id).unwrap());
    timed("read the whole manual", || s.media(&pdf.id).unwrap());
    timed("read 4 MB of the manual", || s.media_range(&pdf.id, 50_000_000, None).unwrap());
    timed("backup (huge)", || s.backup(&sum.id).unwrap());
    timed("save while open", || s.save(&text, &p).unwrap());
    // Close with 300 pictures no longer used (added just for this).
    for k in 0..300 {
        s.add_media("unused.jpg", "image/jpeg", &bytes[40 + k % 360]).unwrap();
    }
    let keep: Vec<String> = media.iter().map(|m| m.id.clone()).chain(wp.iter().flat_map(|(a, b)| [a.id.clone(), b.id.clone()])).chain([pdf.id.clone()]).collect();
    timed("close, removing 300 unused pictures", || s.close(Some(keep)).unwrap());
    timed("export a copy (huge)", || s.export_copy(Some(&sum.id), &base.join("copy.btb"), None, None, None, false).unwrap());

    // ----- many checklists on the main menu -----
    let small = json!({"v":1,"name":"x","manual":"","mech":false,"pdfs":[],"videos":[],"sections":[]}).to_string();
    timed("create 300 small checklists", || {
        for k in 0..300 {
            s.create(&small, &Progress { name: format!("Job {k:03}"), done: k % 7, total: 7, problems: 0, left: 0 }, None).unwrap();
        }
    });
    let n = timed("main menu list (301 files)", || s.list().unwrap().len());
    println!("            ({n} listed)");
    std::fs::write(base.join("huge.json"), text).unwrap();
}
