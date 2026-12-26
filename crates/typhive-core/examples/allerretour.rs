//! Round trip of an Office file: `cargo run -p typhive-core --example allerretour -- file folder [propre]`.
//! File → Typst → same format → Typst → same format: reports what changed from one round to the next.
use std::path::Path;

use typhive_core::convert::{export_docx, export_pptx, export_xlsx, import, Slides};
use typhive_core::engine::CompileRequest;
use typhive_core::video::{Permissions, Places, Videos};

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let (mut file, out, clean) = (Path::new(&a[0]).to_path_buf(), Path::new(&a[1]), a.get(2).is_some());
    let ext = file.extension().unwrap().to_string_lossy().to_lowercase();
    let to = if ["tex", "pdf"].contains(&ext.as_str()) { "docx".to_string() } else { ext };
    std::fs::create_dir_all(out).unwrap();
    let mut before: Option<String> = None;
    for turn in 1..=3 {
        let r = match import(&file, out, &format!("tour{turn}"), clean, "fr") { Ok(r) => r, Err(e) => return println!("tour {turn} : IMPORT RATÉ {e}") };
        println!("tour {turn} : pages {} ok {} {:?} {:?}", r.pages, r.ok, r.error, r.notes);
        let root = Path::new(&r.root);
        let text = std::fs::read_to_string(root.join(&r.main)).unwrap();
        if let Some(b) = &before {
            let (x, y): (Vec<&str>, Vec<&str>) = (b.lines().collect(), text.lines().collect());
            let gone: Vec<_> = x.iter().filter(|l| !y.contains(l)).take(12).collect();
            let new: Vec<_> = y.iter().filter(|l| !x.contains(l)).take(12).collect();
            println!("  lignes {} → {}", x.len(), y.len());
            for l in gone { println!("  - {}", l.chars().take(170).collect::<String>()) }
            for l in new { println!("  + {}", l.chars().take(170).collect::<String>()) }
        }
        before = Some(text);
        let req = CompileRequest { root: r.root.clone(), main: r.main.clone(), overlay: Default::default() };
        let _ = typhive_core::engine::Engine::new().export_pdf(&req, &out.join(format!("tour{turn}.pdf")));
        file = out.join(format!("retour{turn}.{to}"));
        let (places, permissions) = (Places::default(), Permissions::new(root));
        let done = match to.as_str() {
            "docx" => export_docx(&req, &file, "fr", None),
            "xlsx" => export_xlsx(&req, &file, "fr"),
            _ => export_pptx(&req, &file, Slides::Editable, true, &Videos { root, places: &places, permissions: &permissions }),
        };
        match done { Ok(e) => println!("  exporté {} {:?}", e.count, e.notes), Err(e) => return println!("  EXPORT RATÉ {e}") }
    }
}
