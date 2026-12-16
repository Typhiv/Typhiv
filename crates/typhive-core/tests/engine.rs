use std::collections::HashMap;
use typhive_core::engine::{CompileRequest, Engine};

fn req(root: &std::path::Path, main: &str, overlay: HashMap<String, String>) -> CompileRequest {
    CompileRequest { root: root.to_string_lossy().into(), main: main.into(), overlay }
}

fn project() -> tempfile::TempDir {
    let d = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(d.path().join("chapitres")).unwrap();
    std::fs::write(
        d.path().join("main.typ"),
        "#set page(width: 200pt, height: 200pt, margin: 10pt)\n= Titre principal\nBonjour le monde de la chaleur.\n#include \"chapitres/intro.typ\"\n",
    )
    .unwrap();
    std::fs::write(d.path().join("chapitres/intro.typ"), "== Intro\nTexte d'introduction.\n").unwrap();
    d
}

#[test]
fn compiles_and_renders_svg_on_demand() {
    let d = project();
    let e = Engine::new();
    let out = e.compile(&req(d.path(), "main.typ", HashMap::new()));
    assert!(out.ok, "{:?}", out.diagnostics);
    assert_eq!(out.pages.len(), 1);
    let p = &out.pages[0];
    assert!((p.width - 200.0).abs() < 0.01);
    let root = d.path().to_string_lossy().to_string();
    let h = u64::from_str_radix(&p.hash, 16).unwrap();
    let page = e.render_page(&root, 0, h, 800).unwrap();
    assert_eq!(page.kind, "svg");
    assert!(page.data.starts_with("<svg"));
    // Une empreinte périmée ne renvoie rien : l'interface redemandera après la compilation suivante
    assert!(e.render_page(&root, 0, h ^ 1, 800).is_none());
    assert!(e.render_page(&root, 5, h, 800).is_none());
    // Même contenu → même empreinte ; contenu modifié → empreinte différente
    let again = e.compile(&req(d.path(), "main.typ", HashMap::new()));
    assert_eq!(again.pages[0].hash, p.hash);
    let mut ov = HashMap::new();
    ov.insert("chapitres/intro.typ".to_string(), "== Autre\nAutre texte.\n".to_string());
    let changed = e.compile(&req(d.path(), "main.typ", ov));
    assert_ne!(changed.pages[0].hash, p.hash);
}

#[test]
fn large_document_is_fast_without_rendering_pages() {
    let d = tempfile::tempdir().unwrap();
    let mut src = String::from("#set page(width: 200pt, height: 200pt, margin: 10pt)\n");
    for i in 0..300 {
        src.push_str(&format!("= Section {i}\n#lorem(40)\n#pagebreak()\n"));
    }
    std::fs::write(d.path().join("main.typ"), src).unwrap();
    let e = Engine::new();
    let out = e.compile(&req(d.path(), "main.typ", HashMap::new()));
    assert!(out.ok, "{:?}", out.diagnostics);
    assert!(out.pages.len() >= 300);
    eprintln!("300 pages : {} ms", out.ms);
}

#[test]
fn reports_errors_with_position_in_the_right_file() {
    let d = project();
    let e = Engine::new();
    let mut ov = HashMap::new();
    ov.insert("chapitres/intro.typ".to_string(), "== Intro\n#unknownfn(1)\n".to_string());
    let out = e.compile(&req(d.path(), "main.typ", ov));
    assert!(!out.ok);
    let err = out.diagnostics.iter().find(|d| d.severity == "error").unwrap();
    assert_eq!(err.file.as_deref(), Some("chapitres/intro.typ"));
    assert_eq!(err.line, 2);
    assert!(err.message.contains("unknown variable"), "{}", err.message);
}

#[test]
fn unsaved_overlay_is_compiled_without_touching_disk() {
    let d = project();
    let e = Engine::new();
    let mut ov = HashMap::new();
    ov.insert("main.typ".to_string(), "#set page(width: 300pt, height: 100pt)\nSalut".to_string());
    let out = e.compile(&req(d.path(), "main.typ", ov));
    assert!(out.ok);
    assert!((out.pages[0].width - 300.0).abs() < 0.01);
    assert!(std::fs::read_to_string(d.path().join("main.typ")).unwrap().contains("Titre principal"));
}

#[test]
fn missing_include_is_an_error() {
    let d = project();
    std::fs::remove_file(d.path().join("chapitres/intro.typ")).unwrap();
    let out = Engine::new().compile(&req(d.path(), "main.typ", HashMap::new()));
    assert!(!out.ok);
    assert!(out.diagnostics.iter().any(|x| x.message.contains("file not found")), "{:?}", out.diagnostics);
}

#[test]
fn exports_pdf() {
    let d = project();
    let dest = d.path().join("build/out.pdf");
    let n = Engine::new().export_pdf(&req(d.path(), "main.typ", HashMap::new()), &dest).unwrap();
    assert!(n > 500);
    assert_eq!(&std::fs::read(&dest).unwrap()[..5], b"%PDF-");
}

/// Cherche un texte brut dans un PDF (métadonnées XMP et dictionnaire Info ne sont pas compressés).
fn pdf_has(bytes: &[u8], needle: &str) -> bool {
    bytes.windows(needle.len()).any(|w| w == needle.as_bytes())
}

#[test]
fn exports_standard_pdf_with_date_and_pdfa_on_request() {
    let d = project();
    let e = Engine::new();
    let r = req(d.path(), "main.typ", HashMap::new());
    // PDF normal : date de création renseignée, pas de déclaration PDF/A.
    let normal = d.path().join("build/normal.pdf");
    e.export(&r, &normal, "pdf", 150).unwrap();
    let b = std::fs::read(&normal).unwrap();
    assert!(pdf_has(&b, "CreationDate"), "date de création absente");
    assert!(!pdf_has(&b, "pdfaid:part"));
    // PDF/A-2b : déclaré dans les métadonnées, toujours un vrai PDF.
    let archive = d.path().join("build/archive.pdf");
    let files = e.export(&r, &archive, "pdfa", 150).unwrap();
    assert_eq!(files.len(), 1);
    let a = std::fs::read(&archive).unwrap();
    assert_eq!(&a[..5], b"%PDF-");
    assert!(pdf_has(&a, "pdfaid:part"), "déclaration PDF/A absente");
    assert!(pdf_has(&a, "2</pdfaid:part>") || pdf_has(&a, "pdfaid:part=\"2\""), "PDF/A partie 2 attendue");
}

#[test]
fn click_in_preview_jumps_to_source_and_back() {
    let d = project();
    let e = Engine::new();
    let r = req(d.path(), "main.typ", HashMap::new());
    assert!(e.compile(&r).ok);
    let root = r.root.clone();
    // Le titre est en haut à gauche de la page (marge 10pt)
    let mut found = None;
    'o: for y in (10..60).step_by(4) {
        for x in (12..80).step_by(4) {
            if let Some(j) = e.jump_from_click(&root, 1, x as f64, y as f64) {
                if j.kind == "file" {
                    found = Some(j);
                    break 'o;
                }
            }
        }
    }
    let j = found.expect("aucun saut trouvé");
    assert_eq!(j.file.as_deref(), Some("main.typ"));
    assert_eq!(j.line, 2, "le titre est à la ligne 2");
    let back = e.jump_to_preview(&root, "main.typ", 3, 3).expect("saut inverse");
    assert_eq!(back.page, 1);
}

#[test]
fn searches_text_in_rendered_preview() {
    let d = project();
    let e = Engine::new();
    let r = req(d.path(), "main.typ", HashMap::new());
    assert!(e.compile(&r).ok);
    let hits = e.search_preview(&r.root, "chaleur", false);
    assert_eq!(hits.len(), 1, "{hits:?}");
    assert!(hits[0].w > 10.0 && hits[0].w < 80.0, "{hits:?}");
    assert!(e.search_preview(&r.root, "absent", false).is_empty());
    assert_eq!(e.search_preview(&r.root, "CHALEUR", true).len(), 0);
    assert_eq!(e.search_preview(&r.root, "CHALEUR", false).len(), 1);
}

/// PNG non compressé 600x500 (~900 Ko) : une « photo » plus lourde que le seuil des pages lourdes.
fn big_png() -> Vec<u8> {
    let (w, h) = (600usize, 500usize);
    let mut data = Vec::new();
    for row in 0..h {
        data.push(0u8);
        for col in 0..w * 3 {
            data.push(((row / 8 + col / 24) % 256) as u8); // dégradé : se compresse bien, comme une vraie photo
        }
    }
    let mut z = vec![0x78, 0x01];
    let mut i = 0;
    while i < data.len() {
        let n = (data.len() - i).min(65535);
        z.push(if i + n == data.len() { 1 } else { 0 });
        z.extend_from_slice(&(n as u16).to_le_bytes());
        z.extend_from_slice(&(!(n as u16)).to_le_bytes());
        z.extend_from_slice(&data[i..i + n]);
        i += n;
    }
    let (mut a, mut b) = (1u32, 0u32);
    for &d in &data {
        a = (a + d as u32) % 65521;
        b = (b + a) % 65521;
    }
    z.extend_from_slice(&((b << 16) | a).to_be_bytes());
    let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
    let mut chunk = |ty: &[u8], body: &[u8]| {
        out.extend_from_slice(&(body.len() as u32).to_be_bytes());
        out.extend_from_slice(ty);
        out.extend_from_slice(body);
        let mut c = 0xFFFF_FFFFu32;
        for &byte in ty.iter().chain(body) {
            c ^= byte as u32;
            for _ in 0..8 {
                c = if c & 1 != 0 { (c >> 1) ^ 0xEDB8_8320 } else { c >> 1 };
            }
        }
        out.extend_from_slice(&(!c).to_be_bytes());
    };
    let mut ihdr = Vec::new();
    ihdr.extend_from_slice(&(w as u32).to_be_bytes());
    ihdr.extend_from_slice(&(h as u32).to_be_bytes());
    ihdr.extend_from_slice(&[8, 2, 0, 0, 0]);
    chunk(b"IHDR", &ihdr);
    chunk(b"IDAT", &z);
    chunk(b"IEND", &[]);
    out
}

#[test]
fn pages_with_heavy_photos_are_rendered_as_light_images() {
    let d = tempfile::tempdir().unwrap();
    std::fs::write(d.path().join("photo.png"), big_png()).unwrap();
    std::fs::write(
        d.path().join("main.typ"),
        "#set page(width: 300pt, height: 300pt)\nTexte.\n#image(\"photo.png\", width: 200pt)\n#pagebreak()\nPage légère.\n",
    )
    .unwrap();
    let e = Engine::new();
    let out = e.compile(&req(d.path(), "main.typ", HashMap::new()));
    assert!(out.ok, "{:?}", out.diagnostics);
    let root = d.path().to_string_lossy().to_string();
    let heavy = e.render_page(&root, 0, u64::from_str_radix(&out.pages[0].hash, 16).unwrap(), 600).unwrap();
    assert_eq!(heavy.kind, "png");
    assert!(heavy.data.starts_with("data:image/png;base64,"));
    assert!(heavy.bytes < 400_000, "l'aperçu doit être bien plus léger que la photo d'origine : {}", heavy.bytes);
    let light = e.render_page(&root, 1, u64::from_str_radix(&out.pages[1].hash, 16).unwrap(), 600).unwrap();
    assert_eq!(light.kind, "svg");
}

#[test]
fn only_the_latest_queued_compile_runs() {
    let d = tempfile::tempdir().unwrap();
    let mut src = String::from("#set page(width: 200pt, height: 200pt)\n");
    for i in 0..120 {
        src.push_str(&format!("= S{i}\n#lorem(80)\n#pagebreak()\n"));
    }
    std::fs::write(d.path().join("main.typ"), &src).unwrap();
    let e = std::sync::Arc::new(Engine::new());
    let root = d.path().to_string_lossy().to_string();
    let handles: Vec<_> = (0..5)
        .map(|i| {
            let (e, root) = (e.clone(), root.clone());
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(i * 5));
                let mut ov = HashMap::new();
                ov.insert("main.typ".to_string(), format!("{}\nversion {i}\n", std::fs::read_to_string(std::path::Path::new(&root).join("main.typ")).unwrap()));
                e.compile(&CompileRequest { root, main: "main.typ".into(), overlay: ov })
            })
        })
        .collect();
    let outs: Vec<_> = handles.into_iter().map(|h| h.join().unwrap()).collect();
    assert!(outs.iter().any(|o| !o.superseded && o.ok), "la dernière demande doit être compilée");
    assert!(outs.iter().filter(|o| o.superseded).count() >= 1, "les demandes intermédiaires sont abandonnées");
}

#[test]
fn counts_words_and_exports_png_svg() {
    let d = project();
    let e = Engine::new();
    let out = e.compile(&req(d.path(), "main.typ", HashMap::new()));
    // « Titre principal » + « Bonjour le monde de la chaleur. » + « Intro » + « Texte d'introduction. »
    assert!(out.words >= 11 && out.words <= 13, "mots = {}", out.words);
    let png = d.path().join("out/doc.png");
    let files = e.export(&req(d.path(), "main.typ", HashMap::new()), &png, "png", 100).unwrap();
    assert_eq!(files.len(), 1);
    assert!(std::fs::read(&png).unwrap().starts_with(&[0x89, b'P', b'N', b'G']));
    let svg = d.path().join("out/doc.svg");
    e.export(&req(d.path(), "main.typ", HashMap::new()), &svg, "svg", 100).unwrap();
    assert!(std::fs::read_to_string(&svg).unwrap().contains("<svg"));
}

#[test]
fn finds_packages_in_source() {
    let t = "#import \"@preview/cetz:0.3.0\": *\n#include \"a.typ\"\n#let x = \"@not a package\"\n#import \"@preview/fletcher:0.5.1\"";
    let p: Vec<String> = typhive_core::world::packages_in(t).iter().map(|s| s.to_string()).collect();
    assert_eq!(p, vec!["@preview/cetz:0.3.0", "@preview/fletcher:0.5.1"]);
}

#[test]
fn trial_compile_finds_broken_references_and_imports_without_touching_the_preview() {
    let d = project();
    let e = Engine::new();
    let root = d.path().to_string_lossy().to_string();
    let first = e.compile(&req(d.path(), "main.typ", HashMap::new()));
    assert!(first.ok);
    let h = u64::from_str_radix(&first.pages[0].hash, 16).unwrap();
    // Une modification d'essai qui cite un tableau inexistant et importe un fichier absent : erreurs trouvées…
    let mut ov = HashMap::new();
    ov.insert("chapitres/intro.typ".to_string(), "#import \"outils.typ\": joli\n== Intro\nVoir @tab:absent.\n".to_string());
    let bad = e.check(&req(d.path(), "main.typ", ov));
    assert!(!bad.ok);
    let msgs: Vec<_> = bad.diagnostics.iter().filter(|d| d.severity == "error").map(|d| (d.file.clone(), d.message.clone())).collect();
    assert!(msgs.iter().any(|(f, m)| f.as_deref() == Some("chapitres/intro.typ") && m.contains("outils.typ")), "{msgs:?}");
    // … et l'aperçu garde la dernière vraie compilation.
    assert!(e.render_page(&root, 0, h, 400).is_some());
    // Un tableau qui existe vraiment dans le projet : l'essai passe.
    let mut ov = HashMap::new();
    ov.insert(
        "chapitres/intro.typ".to_string(),
        "== Intro\n#figure(table(columns: 2, [a], [b]), caption: [Mesures]) <tab:mesures>\nVoir @tab:mesures.\n".to_string(),
    );
    let good = e.check(&req(d.path(), "main.typ", ov));
    assert!(good.ok, "{:?}", good.diagnostics);
    // Une référence à une étiquette absente est aussi une erreur.
    let mut ov = HashMap::new();
    ov.insert("chapitres/intro.typ".to_string(), "== Intro\nVoir @tab:absent.\n".to_string());
    let missing = e.check(&req(d.path(), "main.typ", ov));
    assert!(!missing.ok);
    assert!(missing.diagnostics.iter().any(|d| d.message.contains("tab:absent")), "{:?}", missing.diagnostics);
}

/// L'essai dit quels fichiers Typst a lus : l'interface n'a plus besoin d'une compilation de plus pour savoir si le fichier
/// modifié sert vraiment au document.
#[test]
fn trial_compile_says_which_files_were_read() {
    let d = tempfile::tempdir().unwrap();
    for (f, t) in [("main.typ", "#include \"a.typ\"\n#include \"b.typ\"\n"), ("a.typ", "#import \"c.typ\": x\n#x"), ("b.typ", "B"), ("c.typ", "#let x = [C]"), ("seul.typ", "S")] {
        std::fs::write(d.path().join(f), t).unwrap();
    }
    let e = Engine::new();
    let files = |ov: &[(&str, &str)]| e.check(&req(d.path(), "main.typ", ov.iter().map(|(f, t)| (f.to_string(), t.to_string())).collect())).files;
    assert_eq!(files(&[]), ["a.typ", "b.typ", "c.typ", "main.typ"]);
    // Deuxième fois (résultats gardés en mémoire par Typst) : même réponse.
    assert_eq!(files(&[]), ["a.typ", "b.typ", "c.typ", "main.typ"]);
    // Un fichier qui n'est plus inclus n'est plus annoncé, même si les essais d'avant le lisaient.
    assert_eq!(files(&[("main.typ", "#include \"b.typ\"\n")]), ["b.typ", "main.typ"]);
    assert_eq!(files(&[("a.typ", "sans import"), ("seul.typ", "changé")]), ["a.typ", "b.typ", "main.typ"]);
    // Bibliographies et données aussi, même la deuxième fois : sinon une modification de ces fichiers ne serait jamais prouvée.
    std::fs::write(d.path().join("refs.bib"), "@book{a, title={T}, author={A}, year={2020}}").unwrap();
    std::fs::write(d.path().join("seul.csv"), "1,2").unwrap();
    for _ in 0..2 {
        assert_eq!(files(&[("main.typ", "@a\n#bibliography(\"refs.bib\")\n")]), ["main.typ", "refs.bib"]);
    }
    assert!(e.compile(&req(d.path(), "main.typ", HashMap::new())).files.is_empty(), "rien de plus à envoyer à chaque lettre tapée");
}

// ───────────── mémoire des fichiers entre deux compilations (world.rs) ─────────────

fn hashes(out: &typhive_core::engine::CompileOutput) -> Vec<String> {
    out.pages.iter().map(|p| p.hash.clone()).collect()
}

/// Après beaucoup de petites modifications, le résultat est celui d'un moteur qui découvre le projet (contenu, erreurs, places).
#[test]
fn typing_many_edits_gives_the_same_document_as_a_fresh_start() {
    let d = project();
    let e = Engine::new();
    let mut text = std::fs::read_to_string(d.path().join("main.typ")).unwrap();
    let steps = [" é ", "*gras*\n", "= Titre 🎉\n", "$ x^2 $\n", "#let a = 3\n#a\n", "```\ncode\n```\n", "- liste\n"];
    let mut good = 0;
    for (i, s) in steps.iter().cycle().take(40).enumerate() {
        if i % 3 == 2 {
            let at = text.char_indices().map(|(p, _)| p).filter(|p| *p > 0 && text[..*p].ends_with('\n')).nth(1).unwrap_or(text.len());
            text.insert_str(at, s);
        } else {
            text.push_str(s);
        }
        let out = e.compile(&req(d.path(), "main.typ", HashMap::from([("main.typ".to_string(), text.clone())])));
        // Le même texte dans un dossier jamais vu : rien n'est repris de ce qui précède.
        let other = project();
        let fresh = Engine::new().compile(&req(other.path(), "main.typ", HashMap::from([("main.typ".to_string(), text.clone())])));
        let root = |p: &std::path::Path| p.to_string_lossy().to_string();
        let said = |o: &typhive_core::engine::CompileOutput| o.diagnostics.iter().map(|x| (x.message.clone(), x.line, x.column)).collect::<Vec<_>>();
        assert_eq!((out.ok, out.pages.len(), out.words, said(&out)), (fresh.ok, fresh.pages.len(), fresh.words, said(&fresh)), "étape {i}");
        good += out.ok as usize;
        for (a, b) in out.pages.iter().zip(&fresh.pages) {
            let h = |s: &str| u64::from_str_radix(s, 16).unwrap();
            assert!(e.render_page(&root(d.path()), a.index, h(&a.hash), 400).is_some());
            assert_eq!((a.width, a.height), (b.width, b.height));
        }
    }
    assert!(good > 5, "trop peu d'étapes compilent pour que l'essai compte : {good}");
    // Une erreur est signalée à la bonne ligne, même juste après une réparation
    let text = "= Fin\nTexte.\n".to_string();
    let bad = format!("{text}\n#inconnu\n");
    let line = bad.lines().position(|l| l == "#inconnu").unwrap() + 1;
    let out = e.compile(&req(d.path(), "main.typ", HashMap::from([("main.typ".to_string(), bad)])));
    assert!(!out.ok);
    assert_eq!(out.diagnostics[0].line, line);
    let out = e.compile(&req(d.path(), "main.typ", HashMap::from([("main.typ".to_string(), text)])));
    assert!(out.ok);
}

/// Un fichier changé en dehors de Typhive (image remplacée, chapitre récupéré d'un collègue) est vu, même à taille égale.
#[test]
fn files_changed_on_disk_are_always_seen() {
    let d = project();
    let e = Engine::new();
    let svg = |c: &str| format!("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"20\" height=\"20\"><rect width=\"20\" height=\"20\" fill=\"{c}\"/></svg>");
    let img = d.path().join("image.svg");
    std::fs::write(&img, svg("#ff0000")).unwrap();
    std::fs::write(d.path().join("main.typ"), "#image(\"image.svg\")\n#include \"chapitres/intro.typ\"\n").unwrap();
    let go = || { let o = e.compile(&req(d.path(), "main.typ", HashMap::new())); assert!(o.ok, "{:?}", o.diagnostics); hashes(&o) };
    let mut seen = vec![go()];
    for c in ["#00ff00", "#0000ff", "#00ffff"] {
        std::fs::write(&img, svg(c)).unwrap(); // même nombre d'octets, quelques millisecondes plus tard
        let h = go();
        assert!(!seen.contains(&h), "l'ancienne image est restée ({c})");
        seen.push(h);
    }
    std::fs::write(d.path().join("chapitres/intro.typ"), "== Intro\nTexte d'introductiom.\n").unwrap();
    assert!(!seen.contains(&go()));
    // Fichier supprimé, puis remis
    std::thread::sleep(std::time::Duration::from_millis(80));
    let h = go();
    std::fs::remove_file(&img).unwrap();
    assert!(!e.compile(&req(d.path(), "main.typ", HashMap::new())).ok);
    std::fs::write(&img, svg("#00ffff")).unwrap();
    assert_eq!(go(), h);
}

/// Deux projets qui ont des fichiers de même nom ne se mélangent pas.
#[test]
fn two_projects_with_the_same_file_names_stay_apart() {
    let (a, b) = (project(), project());
    std::fs::write(b.path().join("chapitres/intro.typ"), "== Autre chose\nUn tout autre texte, plus long.\n").unwrap();
    let e = Engine::new();
    let run = |p: &std::path::Path| hashes(&e.compile(&req(p, "main.typ", HashMap::new())));
    let (ha, hb) = (run(a.path()), run(b.path()));
    assert_ne!(ha, hb);
    for _ in 0..3 {
        assert_eq!(run(a.path()), ha);
        assert_eq!(run(b.path()), hb);
    }
}
