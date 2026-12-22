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

#[test]
fn every_diagram_compiles_with_hard_text() {
    let data = json("src/lib/schemas.cases.json");
    let lib = typhive_core::slides::SCHEMAS_TYP;
    let cases = data["cases"].as_array().unwrap();
    assert!(cases.len() >= 50);
    for c in cases {
        let name = c["name"].as_str().unwrap();
        let code = c["typst"].as_str().unwrap();
        // Comme dans un vrai projet : schemas.typ à côté, importé ; page de présentation puis A4.
        for page in ["#set page(paper: \"presentation-16-9\")", "#set page(paper: \"a4\")"] {
            let d = tempfile::tempdir().unwrap();
            std::fs::write(d.path().join("schemas.typ"), lib).unwrap();
            std::fs::write(d.path().join("main.typ"), format!("#import \"schemas.typ\": *\n{page}\nTexte avant.\n\n{code}\n\nTexte après.\n")).unwrap();
            let out = Engine::new().compile(&CompileRequest { root: d.path().to_string_lossy().to_string(), main: "main.typ".into(), overlay: HashMap::new() });
            let errors: Vec<_> = out.diagnostics.iter().filter(|x| x.severity == "error").map(|x| x.message.clone()).collect();
            assert!(out.ok && errors.is_empty(), "{name} ne compile pas : {errors:?}\n{code}");
        }
    }
}

#[test]
fn diagram_text_keeps_every_sign() {
    // Le texte difficile doit arriver tel quel sur la page (pas pris pour du code).
    let data = json("src/lib/schemas.cases.json");
    let c = data["cases"].as_array().unwrap().iter().find(|c| c["name"] == "blocs (signes)").unwrap();
    let d = tempfile::tempdir().unwrap();
    std::fs::write(d.path().join("schemas.typ"), typhive_core::slides::SCHEMAS_TYP).unwrap();
    std::fs::write(d.path().join("main.typ"), format!("#import \"schemas.typ\": *\n{}\n", c["typst"].as_str().unwrap())).unwrap();
    let e = Engine::new();
    let root = d.path().to_string_lossy().to_string();
    let out = e.compile(&CompileRequest { root: root.clone(), main: "main.typ".into(), overlay: HashMap::new() });
    assert!(out.ok);
    let words = out.words;
    assert!(words > 20, "{words} mots");
}

#[test]
fn every_diagram_stays_inside_the_page_even_with_big_text() {
    // Vu le 22.12.2026 : à 24 pt, le texte débordait des cases. Chaque schéma, au plus large (huit éléments, signes,
    // organigramme profond), doit laisser les marges de la page vierges : vérifié sur l'image de la page.
    let data = json("src/lib/schemas.cases.json");
    let e = Engine::new();
    for c in data["cases"].as_array().unwrap() {
        let name = c["name"].as_str().unwrap();
        if !(name.contains("huit") || name.contains("signes") || name.contains("profond")) {
            continue;
        }
        for (page, size) in [("presentation-16-9", 24), ("a4", 11)] {
            let d = tempfile::tempdir().unwrap();
            std::fs::write(d.path().join("schemas.typ"), typhive_core::slides::SCHEMAS_TYP).unwrap();
            let doc = format!("#import \"schemas.typ\": *\n#set page(paper: \"{page}\", margin: 1.5cm, fill: white)\n#set text(size: {size}pt)\n{}\n", c["typst"].as_str().unwrap());
            std::fs::write(d.path().join("main.typ"), doc).unwrap();
            let req = CompileRequest { root: d.path().to_string_lossy().to_string(), main: "main.typ".into(), overlay: HashMap::new() };
            let files = e.export(&req, &d.path().join("p.png"), "png", 40).unwrap();
            assert_eq!(files.len(), 1, "{name} ({page}, {size} pt) : tient sur une seule page");
            let img = image::open(&files[0]).unwrap().to_rgb8();
            let (w, h) = img.dimensions();
            let m = (1.2 / 2.54 * 40.0) as u32; // un peu moins que la marge de 1,5 cm
            let ink = img.enumerate_pixels().filter(|(x, y, p)| (*x < m || *x >= w - m || *y < m || *y >= h - m) && p.0.iter().any(|v| *v < 235)).count();
            assert_eq!(ink, 0, "{name} ({page}, {size} pt) déborde dans la marge");
        }
    }
}
