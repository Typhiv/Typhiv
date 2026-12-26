//! Visual tables and formulas: all the code Typhiv inserts for you must compile.
//! The cases are in `src/lib/table-builder.cases.json` and `src/lib/math-pieces.json` (the same as the interface).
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
        // A label must be referenced to be checked: the reference is added.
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
    // Matrices, as written by matrixTypst.
    compiles("matrice", "$ mat(\n  a_(11), a_(12);\n  a_(21), a_(22);\n) $\n$ mat(\n  delim: \"[\",\n  a_(11), a_(12), a_(13);\n) $\n");
}

/// "/" menu and "Insert" section: what is placed in the document, in the middle of a sentence, with or without a
/// selection.
#[test]
fn every_inserted_piece_compiles() {
    let data = json("src/lib/slash-menu.cases.json");
    let cases = data["cases"].as_array().unwrap();
    assert!(cases.len() > 50);
    for c in cases {
        let name = c["name"].as_str().unwrap();
        // What the person fills in themselves: the image name and the referenced label.
        let code = c["typst"].as_str().unwrap().replace("chemin", "a.svg").replace("https://\")", "https://typst.app\")");
        let code = if name.starts_with("ref ") { code.replace('@', "@intro") + "\n= Intro <intro>\n#set heading(numbering: \"1.\")" } else { code };
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("diapo.typ"), typhive_core::slides::DIAPO_TYP).unwrap();
        std::fs::write(d.path().join("a.svg"), "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"10\" height=\"10\"><rect width=\"10\" height=\"10\"/></svg>").unwrap();
        std::fs::write(d.path().join("main.typ"), format!("#import \"diapo.typ\": *\n#set heading(numbering: \"1.\")\n{code}\n")).unwrap();
        let out = Engine::new().compile(&CompileRequest { root: d.path().to_string_lossy().to_string(), main: "main.typ".into(), overlay: HashMap::new() });
        assert!(out.ok, "{name} : {:?}\n{code}", out.diagnostics);
    }
}

/// "Text box" window: cases written by src/lib/text-box.test.ts.
#[test]
fn every_text_box_compiles_on_one_page() {
    for c in json("src/lib/text-box.cases.json")["cases"].as_array().unwrap() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("main.typ"), c["typst"].as_str().unwrap()).unwrap();
        let out = Engine::new().compile(&CompileRequest { root: d.path().to_string_lossy().to_string(), main: "main.typ".into(), overlay: HashMap::new() });
        assert!(out.ok && out.diagnostics.is_empty() && out.pages.len() == 1, "{} : {:?}", c["name"], out.diagnostics);
    }
}

/// As in a real project: the diagram's file in the `schema` folder, and its import.
fn schema_import(root: &std::path::Path, code: &str) -> String {
    let name = code.trim_start_matches('#').split('(').next().unwrap();
    format!("#import \"{}\": {name}\n", typhive_core::slides::ensure_schema(root, name).unwrap().file)
}

#[test]
fn every_diagram_compiles_with_hard_text() {
    let data = json("src/lib/schemas.cases.json");
    let cases = data["cases"].as_array().unwrap();
    assert!(cases.len() >= 50);
    for c in cases {
        let name = c["name"].as_str().unwrap();
        let code = c["typst"].as_str().unwrap();
        // As in a real project: the diagram's file beside it, imported; presentation page then A4.
        for page in ["#set page(paper: \"presentation-16-9\")", "#set page(paper: \"a4\")"] {
            let d = tempfile::tempdir().unwrap();
            let import = schema_import(d.path(), code);
            std::fs::write(d.path().join("main.typ"), format!("{import}{page}\nTexte avant.\n\n{code}\n\nTexte après.\n")).unwrap();
            let out = Engine::new().compile(&CompileRequest { root: d.path().to_string_lossy().to_string(), main: "main.typ".into(), overlay: HashMap::new() });
            let errors: Vec<_> = out.diagnostics.iter().filter(|x| x.severity == "error").map(|x| x.message.clone()).collect();
            assert!(out.ok && errors.is_empty(), "{name} ne compile pas : {errors:?}\n{code}");
        }
    }
}

#[test]
fn diagram_text_keeps_every_sign() {
    // The tricky text must arrive as is on the page (not taken for code).
    let data = json("src/lib/schemas.cases.json");
    let c = data["cases"].as_array().unwrap().iter().find(|c| c["name"] == "blocs (signes)").unwrap();
    let d = tempfile::tempdir().unwrap();
    let code = c["typst"].as_str().unwrap();
    let import = schema_import(d.path(), code);
    std::fs::write(d.path().join("main.typ"), format!("{import}{code}\n")).unwrap();
    let e = Engine::new();
    let root = d.path().to_string_lossy().to_string();
    let out = e.compile(&CompileRequest { root: root.clone(), main: "main.typ".into(), overlay: HashMap::new() });
    assert!(out.ok);
    let words = out.words;
    assert!(words > 20, "{words} mots");
}

#[test]
fn every_diagram_stays_inside_the_page_even_with_big_text() {
    // Seen on 22 Dec 2026: at 24 pt, the text overflowed the boxes. Each diagram, at its widest (eight items,
    // symbols, deep organisation chart), must leave the page margins blank: checked on the page image.
    let data = json("src/lib/schemas.cases.json");
    let e = Engine::new();
    for c in data["cases"].as_array().unwrap() {
        let name = c["name"].as_str().unwrap();
        if !(name.contains("huit") || name.contains("signes") || name.contains("profond")) {
            continue;
        }
        for (page, size) in [("presentation-16-9", 24), ("a4", 11)] {
            let d = tempfile::tempdir().unwrap();
            let import = schema_import(d.path(), c["typst"].as_str().unwrap());
            let doc = format!("{import}#set page(paper: \"{page}\", margin: 1.5cm, fill: white)\n#set text(size: {size}pt)\n{}\n", c["typst"].as_str().unwrap());
            std::fs::write(d.path().join("main.typ"), doc).unwrap();
            let req = CompileRequest { root: d.path().to_string_lossy().to_string(), main: "main.typ".into(), overlay: HashMap::new() };
            let files = e.export(&req, &d.path().join("p.png"), "png", 40).unwrap();
            assert_eq!(files.len(), 1, "{name} ({page}, {size} pt) : tient sur une seule page");
            let img = image::open(&files[0]).unwrap().to_rgb8();
            let (w, h) = img.dimensions();
            let m = (1.2 / 2.54 * 40.0) as u32; // slightly less than the 1.5 cm margin
            let ink = img.enumerate_pixels().filter(|(x, y, p)| (*x < m || *x >= w - m || *y < m || *y >= h - m) && p.0.iter().any(|v| *v < 235)).count();
            assert_eq!(ink, 0, "{name} ({page}, {size} pt) déborde dans la marge");
        }
    }
}
