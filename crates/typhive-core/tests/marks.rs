//! Gras et italique au clavier (src/lib/marks.ts) : chaque texte obtenu est compilé, sans erreur ni avertissement.
use typhive_core::engine::{CompileRequest, Engine};

#[test]
fn every_bold_and_italic_result_compiles() {
    let cases: Vec<serde_json::Value> = serde_json::from_str(include_str!("../../../src/lib/marks.cases.json")).unwrap();
    assert!(cases.len() > 15);
    let engine = Engine::new();
    for c in cases {
        let s = c["after"].as_str().unwrap();
        let text = if s.contains('|') {
            s.replacen('|', "", 1)
        } else {
            let a = s.rfind('[').unwrap();
            let b = a + s[a..].find(']').unwrap();
            format!("{}{}{}", &s[..a], &s[a + 1..b], &s[b + 1..])
        };
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("main.typ"), &text).unwrap();
        let out = engine.compile(&CompileRequest { root: d.path().to_string_lossy().into(), main: "main.typ".into(), overlay: Default::default() });
        assert!(out.ok && out.diagnostics.is_empty(), "{} : {text}\n{:?}", c["why"], out.diagnostics);
    }
}
