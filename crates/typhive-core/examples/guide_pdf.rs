//! Refait les trois PDF du guide (à lancer après chaque changement de docs/guide) :
//! `cargo run --release -p typhive-core --example guide_pdf`
use std::{collections::HashMap, path::PathBuf};
use typhive_core::engine::{CompileRequest, Engine};

fn main() {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../docs/guide");
    for (main, pdf) in [("guide.typ", "guide-typhiv.pdf"), ("guide-en.typ", "typhiv-guide-en.pdf"), ("guide-de.typ", "typhiv-handbuch-de.pdf")] {
        let req = CompileRequest { root: dir.to_string_lossy().into_owned(), main: main.into(), overlay: HashMap::new() };
        match Engine::new().export_pdf(&req, &dir.join(pdf)) {
            Ok(bytes) => println!("{pdf} : {} Ko", bytes / 1024),
            Err(e) => { eprintln!("{pdf} : {e}"); std::process::exit(1) }
        }
    }
}
