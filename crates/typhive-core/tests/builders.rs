//! Tableaux et formules visuels : tout le code que Typhiv insère pour vous doit compiler.
//! Les cas sont dans `src/lib/table-builder.cases.json` et `src/lib/math-pieces.json` (les mêmes que l'interface).
use std::collections::HashMap;
use typhive_core::engine::{CompileRequest, Engine};

fn compiles(name: &str, code: &str) {
    let d = tempfile::tempdir().unwrap();
    std::fs::write(d.path().join("main.typ"), code).unwrap();
    let out = Engine::new().compile(&CompileRequest { root: d.path().to_string_lossy().to_string(), main: "main.typ".into(), overlay: HashMap::new() });
    let errors: Vec<_> = out.diagnostics.iter().filter(|x| x.severity == "error").map(|x| x.message.clone()).collect();
    assert!(out.ok && errors.is_empty(), "{name} ne compile pas : {errors:?}\n{code}");
}

fn json(rel: &str) -> serde_json::Value {
    let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..").join(rel);
    serde_json::from_str(&std::fs::read_to_string(p).unwrap()).unwrap()
}

#[test]
fn every_visual_table_compiles() {
    let cases = json("src/lib/table-builder.cases.json");
    for c in cases["cases"].as_array().unwrap() {
        let code = c["typst"].as_str().unwrap();
        // Une étiquette doit être citée pour être vérifiée : on ajoute la référence.
        let label = code.rsplit_once(" <").map(|(_, l)| format!("\n@{}", l.trim_end_matches('>'))).unwrap_or_default();
        compiles(c["name"].as_str().unwrap(), &format!("{code}{label}\n"));
    }
}

#[test]
fn every_math_button_compiles_inline_and_centered() {
    let data = json("src/lib/math-pieces.json");
    let mut n = 0;
    for g in data["groups"].as_array().unwrap() {
        for p in g["pieces"].as_array().unwrap() {
            let code = p["code"].as_str().unwrap();
            compiles(p["label"].as_str().unwrap(), &format!("Dans le texte : ${code}$\n\n$ {code} $\n"));
            n += 1;
        }
    }
    assert!(n > 40);
    // Matrices, comme les écrit matrixTypst.
    compiles("matrice", "$ mat(\n  a_(11), a_(12);\n  a_(21), a_(22);\n) $\n$ mat(\n  delim: \"[\",\n  a_(11), a_(12), a_(13);\n) $\n");
}
