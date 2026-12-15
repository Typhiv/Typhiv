//! Corrections en un clic (src/lib/quick-fix.ts, src/lib/latex-math.ts) : les cas partagés avec l'interface sont compilés ici
//! par le vrai Typst. « avant » doit donner exactement l'erreur notée, « après » doit compiler.
use std::collections::HashMap;
use typhive_core::engine::{CompileRequest, Engine};

fn shared(name: &str) -> serde_json::Value {
    let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../src/lib").join(name);
    serde_json::from_str(&std::fs::read_to_string(p).unwrap()).unwrap()
}

/// Erreurs de `src` (sans les avertissements), au format des cas partagés.
fn errors(e: &Engine, root: &std::path::Path, src: &str) -> Vec<serde_json::Value> {
    std::fs::write(root.join("main.typ"), src).unwrap();
    let r = e.compile(&CompileRequest { root: root.to_string_lossy().into_owned(), main: "main.typ".into(), overlay: HashMap::new() });
    r.diagnostics
        .iter()
        .filter(|d| d.severity == "error")
        .map(|d| {
            // Le dossier temporaire change à chaque fois.
            let message = d.message.split(" (searched at").next().unwrap();
            serde_json::json!({ "line": d.line, "column": d.column, "end_line": d.end_line, "end_column": d.end_column, "message": message, "hints": d.hints })
        })
        .collect()
}

fn project() -> tempfile::TempDir {
    let d = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(d.path().join("img")).unwrap();
    std::fs::write(d.path().join("img/logo.svg"), "<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'/>").unwrap();
    d
}

#[test]
fn every_quick_fix_turns_a_real_error_into_a_document_that_compiles() {
    let (d, e) = (project(), Engine::new());
    let mut wrong = vec![];
    for c in shared("quick-fix.cases.json").as_array().unwrap() {
        let before = errors(&e, d.path(), c["before"].as_str().unwrap());
        if before.first() != Some(&c["diag"]) {
            wrong.push(format!("AVANT {} => {}", c["before"], before.first().map(|v| v.to_string()).unwrap_or("compile".into())));
        }
        let after = errors(&e, d.path(), c["after"].as_str().unwrap());
        // « partial » : le document avait une deuxième erreur du même genre, corrigée par un deuxième clic.
        let same = before.first().is_some() && after.contains(&before[0]);
        if same || (!after.is_empty() && c["partial"] != true) {
            wrong.push(format!("APRÈS {} => {}", c["after"], after[0]));
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn translated_latex_formulas_compile() {
    let (d, e) = (project(), Engine::new());
    let wrong: Vec<String> = shared("latex-math.cases.json")
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|c| errors(&e, d.path(), &format!("$ {} $", c["typst"].as_str().unwrap())).first().map(|x| format!("{} => {x}", c["typst"])))
        .collect();
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

/// Les mots que l'interface propose (noms de fonctions et couleurs, symboles de maths) existent vraiment dans Typst.
#[test]
fn suggested_names_exist_in_typst() {
    let (d, e) = (project(), Engine::new());
    let read = |f: &str| std::fs::read_to_string(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../src/lib").join(f)).unwrap();
    let block = |src: &str, start: &str| src.split(start).nth(1).unwrap().split("\n};").next().unwrap().split("\n];").next().unwrap().to_string();
    let quoted = |s: &str| s.split('"').skip(1).step_by(2).map(String::from).collect::<Vec<_>>();
    let (fix, math) = (read("quick-fix.ts"), read("latex-math.ts"));
    let names = [quoted(&block(&fix, "TYPST_NAMES = [")), quoted(&block(&fix, "FRENCH: Record<string, string> = {"))].concat();
    let symbols = [quoted(&block(&math, "SYMBOLS: Record<string, string> = {")), quoted(&block(&math, "OPERATORS = [").split(']').next().unwrap().to_string())].concat();
    assert!(names.len() > 80 && symbols.len() > 100, "{} {}", names.len(), symbols.len());
    let code: String = names.iter().map(|n| format!("#let _ = type({n})\n")).collect();
    assert_eq!(errors(&e, d.path(), &code), Vec::<serde_json::Value>::new());
    let wrong: Vec<_> = symbols.iter().filter(|s| !matches!(s.as_str(), "{" | "}")).filter(|s| !errors(&e, d.path(), &format!("$ a {s} b $")).is_empty()).collect();
    assert!(wrong.is_empty(), "{wrong:?}");
    for f in quoted(&block(&math, "WRAP: Record<string, string> = {")) {
        assert_eq!(errors(&e, d.path(), &format!("$ {f}(x) $")), Vec::<serde_json::Value>::new(), "{f}");
    }
}
