//! Les trois guides (docs/guide) compilent, avec les mêmes chapitres et les mêmes fonctions de schémas que l'application.
use std::collections::HashMap;
use std::path::PathBuf;
use typhive_core::engine::{CompileRequest, Engine};

fn dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../docs/guide")
}

fn compiles(main: &str) {
    let req = CompileRequest { root: dir().to_string_lossy().into_owned(), main: main.into(), overlay: HashMap::new() };
    let out = Engine::new().compile(&req);
    let errors: Vec<_> = out.diagnostics.iter().map(|d| format!("{:?}:{:?} {}", d.file, d.line, d.message)).collect();
    assert!(out.ok, "{main} : {errors:?}");
    assert!(out.pages.len() > 40, "{main} : {} pages", out.pages.len());
}

#[test]
fn french_guide_compiles() {
    compiles("guide.typ");
}

#[test]
fn english_guide_compiles() {
    compiles("guide-en.typ");
}

#[test]
fn german_guide_compiles() {
    compiles("guide-de.typ");
}

#[test]
fn the_guides_have_the_same_chapters_and_sections() {
    let sections = |sub: &str| {
        let mut files: Vec<_> = std::fs::read_dir(dir().join(sub)).unwrap().map(|e| e.unwrap().path()).collect();
        files.sort();
        files.iter().map(|f| std::fs::read_to_string(f).unwrap().lines().filter(|l| l.trim_start().starts_with("== ")).count()).collect::<Vec<_>>()
    };
    assert_eq!(sections("chapitres"), sections("chapters"));
    assert_eq!(sections("chapitres"), sections("kapitel"));
}

#[test]
fn diagrams_are_the_ones_of_the_application() {
    let clean = |s: String| s.replace("\r\n", "\n");
    assert_eq!(clean(std::fs::read_to_string(dir().join("schemas.typ")).unwrap()), clean(include_str!("../src/schemas.typ").into()));
}
