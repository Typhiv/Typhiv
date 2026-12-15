//! Le guide « comment coder en Typst » donné à l'IA : chaque exemple est compilé avec le Typst embarqué.
use std::collections::HashMap;

use typhive_core::ai::{build_system, build_agent_system, Scope, Where};
use typhive_core::engine::{CompileRequest, Engine};
use typhive_core::typst_guide::{chapter, pitfalls_text, CHAPTERS, PITFALLS};

struct Bench { dir: tempfile::TempDir, engine: Engine }
impl Bench {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("images")).unwrap();
        std::fs::write(dir.path().join("images/schema.svg"), r#"<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="teal"/></svg>"#).unwrap();
        std::fs::write(dir.path().join("mesures.csv"), "essai,masse\nA,2.5\nB,3.5\n").unwrap();
        std::fs::write(dir.path().join("refs.bib"), "@book{dupont2024, title={Un livre}, author={Dupont, Anne}, year={2024}, publisher={Presses}}").unwrap();
        Bench { dir, engine: Engine::new() }
    }
    /// Messages d'erreur (puis d'avertissement) de ce document.
    fn run(&self, src: &str) -> (Vec<String>, Vec<String>) {
        let overlay = HashMap::from([("main.typ".to_string(), format!("{src}\n"))]);
        let out = self.engine.check(&CompileRequest { root: self.dir.path().to_string_lossy().into(), main: "main.typ".into(), overlay });
        let of = |s: &str| out.diagnostics.iter().filter(|d| d.severity == s).map(|d| d.message.clone()).collect();
        (of("error"), of("warning"))
    }
}

#[test]
fn every_example_of_the_guide_compiles_without_any_warning() {
    let b = Bench::new();
    let mut wrong = vec![];
    for c in CHAPTERS {
        for e in c.examples {
            let (errs, warns) = b.run(e);
            if !errs.is_empty() || !warns.is_empty() { wrong.push(format!("[{}] {errs:?} {warns:?}\n{e}", c.id)); }
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n\n"));
}

#[test]
fn every_pitfall_is_real_and_its_good_version_compiles() {
    let b = Bench::new();
    let mut wrong = vec![];
    for p in PITFALLS {
        let (errs, _) = b.run(p.wrong);
        if errs.is_empty() == p.fails { wrong.push(format!("piège « {} » : {errs:?}", p.wrong)); }
        let (errs, warns) = b.run(p.right);
        if !errs.is_empty() || !warns.is_empty() { wrong.push(format!("bonne version « {} » : {errs:?} {warns:?}", p.right)); }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn the_ai_gets_the_pitfalls_in_both_modes_and_chapters_on_demand() {
    let d = tempfile::tempdir().unwrap();
    std::fs::write(d.path().join("main.typ"), "Texte.").unwrap();
    let w = Where { main: Some("main.typ".into()), active: Some("main.typ".into()), ..Default::default() };
    let none = HashMap::new();
    let quick = build_system(Some(d.path()), "fr", Scope::File, &w, &none);
    let agent = build_agent_system(d.path(), "fr", &w, &["main.typ".into()], &none);
    for p in [&quick, &agent] {
        assert!(p.contains("- `#set text(size: 12)` → `#set text(size: 12pt)`"), "{p}");
    }
    assert!(agent.contains("typst_guide"), "l'outil est annoncé");
    assert!(!quick.contains("typst_guide"), "sans outils, on n'en parle pas");
    // Court : il part avec chaque question.
    assert!(pitfalls_text().chars().count() < 3000, "{}", pitfalls_text().chars().count());
    assert!(chapter(" Tableaux ").contains("table.header"));
    assert!(chapter("inconnu").contains("tableaux (Tableaux)"));
    for c in CHAPTERS { assert!(chapter(c.id).chars().count() < 4000, "{}", c.id); }
}
