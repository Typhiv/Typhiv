//! Slides: speaker notes, step-by-step reveal (diapo.typ) and annotation layer (annotations.typ),
//! really compiled with Typst.
use std::collections::HashMap;
use typhive_core::engine::{CompileOutput, CompileRequest, Engine};
use typhive_core::slides::{self, PageMark};

fn compile(files: &[(&str, &str)]) -> (tempfile::TempDir, CompileOutput) {
    let d = tempfile::tempdir().unwrap();
    for (name, text) in files {
        let p = d.path().join(name);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, text).unwrap();
    }
    let out = Engine::new().compile(&CompileRequest { root: d.path().to_string_lossy().to_string(), main: "main.typ".into(), overlay: HashMap::new() });
    let errors: Vec<_> = out.diagnostics.iter().filter(|x| x.severity == "error").map(|x| x.message.clone()).collect();
    assert!(out.ok && errors.is_empty(), "ne compile pas : {errors:?}");
    (d, out)
}

fn marks(out: &CompileOutput) -> Vec<PageMark> {
    out.pages.iter().map(|p| p.mark.clone()).collect()
}

const SLIDES: &str = r#"#import "diapo.typ": *
#set page(paper: "presentation-16-9")
= Bonjour
#notes[Dire bonjour *lentement*.]

#pagebreak()
#pas-a-pas[
  = Trois points
  - un
  #apparait(2)[- deux]
  #apparait(3)[- trois]
  #notes[Une note sur la diapo en étapes]
]
#pagebreak()
= Fin
#notes[Première note]
#notes("Deuxième note")
"#;

#[test]
fn notes_et_etapes_sont_lues_page_par_page() {
    let (_d, out) = compile(&[("main.typ", SLIDES), ("diapo.typ", slides::DIAPO_TYP)]);
    let m = marks(&out);
    assert_eq!(m.len(), 5, "1 + 3 étapes + 1 : {m:?}");
    assert_eq!(m[0].notes.as_deref(), Some("Dire bonjour lentement."));
    assert_eq!(m[0].group, None);
    let g = m[1].group.expect("étape 1 repérée");
    assert_eq!((m[2].group, m[3].group), (Some(g), Some(g)), "les trois étapes forment une seule diapositive");
    for k in 1..=3 {
        assert_eq!(m[k].notes.as_deref(), Some("Une note sur la diapo en étapes"), "la note est sur chaque étape");
    }
    assert_eq!(m[4].notes.as_deref(), Some("Première note\n\nDeuxième note"));
    assert_eq!(m[4].group, None);
    // The steps really differ (the text appears), and nothing moves: same page size.
    assert_ne!(out.pages[1].hash, out.pages[2].hash);
    assert_ne!(out.pages[2].hash, out.pages[3].hash);
}

/// Seen on 26 Dec 2026: the bullet or number of an item not revealed yet stayed visible, alone on its line.
#[test]
fn la_puce_d_un_point_cache_est_cachee() {
    let head = "#import \"diapo.typ\": *\n#set page(width: 300pt, height: 200pt, margin: 20pt)\n";
    // The page images: the fingerprint also changes for what cannot be seen.
    let hashes = |body: &str| {
        let (d, out) = compile(&[("main.typ", &format!("{head}{body}")), ("diapo.typ", slides::DIAPO_TYP)]);
        assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
        let req = CompileRequest { root: d.path().to_string_lossy().to_string(), main: "main.typ".into(), overlay: HashMap::new() };
        (1..=out.pages.len()).map(|n| Engine::new().page_image(&req, n).unwrap().0).collect::<Vec<_>>()
    };
    for (set, list, seen) in [("", "- un\n#apparait(2)[- deux]\n#apparait(3)[- trois\n- quatre]", "- un"), ("", "+ un\n#apparait(2)[+ deux]\n#apparait(3)[+ trois]", "+ un"), ("#set list(marker: ([→], [–]))\n", "- un\n#apparait(2)[- deux]", "- un")] {
        let h = hashes(&format!("{set}#pas-a-pas[{list}]"));
        let alone = hashes(&format!("{set}{seen}"));
        assert!(h.len() >= 2);
        // The first step is exactly the page where only the first item is written.
        assert!(h[0] == alone[0], "{list}");
        // And the last one, the whole list written normally.
        let whole = list.replace("#apparait(2)[", "").replace("#apparait(3)[", "").replace(']', "");
        assert!(*h.last().unwrap() == hashes(&format!("{set}{whole}"))[0] && h[0] != h[1], "{list}");
    }
}

#[test]
fn deux_diapositives_en_etapes_ne_se_melangent_pas() {
    let src = "#import \"diapo.typ\": *\n#pas-a-pas[A #apparait(2)[B]]\n#pagebreak()\n#pas-a-pas[C #apparait(2)[D] #apparait(4)[E]]\n#pagebreak()\n#pas-a-pas[Sans étape]\n";
    let (_d, out) = compile(&[("main.typ", src), ("diapo.typ", slides::DIAPO_TYP)]);
    let g: Vec<_> = marks(&out).iter().map(|m| m.group).collect();
    assert_eq!(g.len(), 2 + 4 + 1, "{g:?}");
    assert!(g[0] == g[1] && g[2] == g[3] && g[3] == g[4] && g[4] == g[5] && g[0] != g[2] && g[6] != g[5], "{g:?}");
}

#[test]
fn les_noms_anglais_marchent_aussi() {
    let src = "#import \"diapo.typ\": *\n#step-by-step[A #appear(2)[B]]\n#speaker-notes[Hi]\n";
    let (_d, out) = compile(&[("main.typ", src), ("diapo.typ", slides::DIAPO_TYP)]);
    assert_eq!(out.pages.len(), 2);
    assert_eq!(out.pages[1].mark.notes.as_deref(), Some("Hi"));
}

#[test]
fn les_notes_au_format_pdfpc_sont_lues() {
    // Format written by touying / polylux according to their documentation (never tried with the real packages).
    let src = "Page 1 #metadata((t: \"Note\", v: \"Note pdfpc\")) <pdfpc>\n#pagebreak()\nPage 2 #metadata((t: \"LogicalSlide\", v: 1)) <pdfpc>\n#pagebreak()\nPage 3 #metadata((t: \"LogicalSlide\", v: 1)) <pdfpc>";
    let (_d, out) = compile(&[("main.typ", src)]);
    let m = marks(&out);
    assert_eq!(m[0].notes.as_deref(), Some("Note pdfpc"));
    assert!(m[1].group.is_some() && m[1].group == m[2].group);
}

#[test]
fn un_document_sans_rien_na_ni_note_ni_etape() {
    let (_d, out) = compile(&[("main.typ", "= Titre\nTexte\n#pagebreak()\nSuite")]);
    assert!(marks(&out).iter().all(|m| *m == PageMark::default()));
}

const CALQUE: &str = r##"{ "version": 1, "pages": {
  "1": [
    { "type": "trait", "points": [[10, 10], [40, 30], [80, 15]], "couleur": "#e11d48", "epaisseur": 3 },
    { "type": "trait", "points": [[100, 100]], "couleur": "#facc15", "epaisseur": 14, "opacite": 0.35 },
    { "type": "fleche", "de": [20, 200], "a": [150, 120], "couleur": "#2563eb", "epaisseur": 4 },
    { "type": "fleche", "de": [50, 50], "a": [50, 50] },
    { "type": "cadre", "x": 30, "y": 60, "l": 120, "h": 40, "couleur": "#16a34a", "epaisseur": 2 },
    { "type": "texte", "x": 200, "y": 30, "texte": "Important", "taille": 16 },
    { "type": "typst", "x": 220, "y": 90, "l": 180, "code": "#important-box(title: \"À retenir\")[$a^2 + b^2 = c^2$]" },
    { "type": "typst", "x": 220, "y": 200, "code": "Texte *simple* et \"guillemets\"" },
    { "type": "fleche", "de": [300, 300], "a": [400, 260], "pointe": "double", "epaisseur": 3 },
    { "type": "fleche", "de": [300, 330], "a": [400, 330], "pointe": "aucune", "epaisseur": 3 },
    { "type": "forme", "forme": "etoile", "x": 10, "y": 300, "l": 40, "h": 40, "couleur": "#facc15", "epaisseur": 3 },
    { "type": "forme", "forme": "coche", "x": 60, "y": 300, "l": 40, "h": 40, "couleur": "#16a34a", "epaisseur": 3 },
    { "type": "forme", "forme": "croix", "x": 110, "y": 300, "l": 40, "h": 40, "epaisseur": 3 },
    { "type": "forme", "forme": "cercle", "x": 160, "y": 300, "l": 60, "h": 40, "epaisseur": 3 },
    { "type": "forme", "forme": "coeur", "x": 230, "y": 300, "l": 40, "h": 40, "epaisseur": 3 }
  ],
  "3": [ { "type": "inconnu" } ]
} }"##;

#[test]
fn le_calque_dessine_chaque_sorte_d_annotation() {
    let main = "#import \"annotations.typ\": annotations\n#set page(foreground: annotations)\nPage 1\n#pagebreak()\nPage 2\n#pagebreak()\nPage 3";
    let (_d, with) = compile(&[("main.typ", main), ("annotations.typ", slides::ANNOTATIONS_TYP), ("annotations.json", CALQUE)]);
    // Same document, empty layer: only the annotated pages change.
    let (_e, without) = compile(&[("main.typ", main), ("annotations.typ", slides::ANNOTATIONS_TYP), ("annotations.json", "{\"version\":1,\"pages\":{}}")]);
    assert_ne!(with.pages[0].hash, without.pages[0].hash, "page 1 annotée");
    assert_eq!(with.pages.len(), 3, "type inconnu (page 3) : ignoré, sans erreur");
    // Pages without annotations: same drawing (the fingerprint also follows Typst's internal marks).
    let e = Engine::new();
    let svg = |d: &tempfile::TempDir, i: usize| {
        let r = d.path().to_string_lossy().to_string();
        let out = e.compile(&CompileRequest { root: r.clone(), main: "main.typ".into(), overlay: HashMap::new() });
        e.render_page(&r, i, u64::from_str_radix(&out.pages[i].hash, 16).unwrap(), 800).unwrap().data
    };
    assert_eq!(svg(&_d, 1), svg(&_e, 1), "page 2 : rien de dessiné");
    assert_ne!(svg(&_d, 0), svg(&_e, 0), "page 1 : annotée");
}

#[test]
fn le_calque_marche_avec_des_annotations_vides_et_avec_le_modele_de_diapositives() {
    let (_d, out) = compile(&[
        ("main.typ", "#import \"annotations.typ\": annotations\n#set page(foreground: annotations)\nRien"),
        ("annotations.typ", slides::ANNOTATIONS_TYP),
        ("annotations.json", "{ \"version\": 1, \"pages\": {} }"),
    ]);
    assert_eq!(out.pages.len(), 1);
}

#[test]
fn ecrire_les_annotations() {
    let d = tempfile::tempdir().unwrap();
    slides::write_annotations(d.path(), CALQUE).unwrap();
    assert_eq!(std::fs::read_to_string(d.path().join(slides::ANNOTATIONS_FILE)).unwrap(), slides::ANNOTATIONS_TYP);
    let back: serde_json::Value = serde_json::from_str(&slides::read_annotations(d.path()).unwrap().unwrap()).unwrap();
    assert_eq!(back["pages"]["1"].as_array().unwrap().len(), 15);
    // annotations.typ modified by hand: never overwritten.
    std::fs::write(d.path().join(slides::ANNOTATIONS_FILE), "// à moi\n").unwrap();
    slides::write_annotations(d.path(), "{\"version\":1,\"pages\":{}}").unwrap();
    assert_eq!(std::fs::read_to_string(d.path().join(slides::ANNOTATIONS_FILE)).unwrap(), "// à moi\n");
    assert!(slides::write_annotations(d.path(), "pas du json").is_err());
    assert!(slides::write_annotations(d.path(), "{\"version\":1}").is_err());
    assert!(slides::read_annotations(&d.path().join("absent")).unwrap().is_none());
}

#[test]
fn diapo_typ_n_est_jamais_ecrase() {
    let d = tempfile::tempdir().unwrap();
    assert!(slides::ensure_diapo(d.path()).unwrap());
    std::fs::write(d.path().join("diapo.typ"), "// modifié").unwrap();
    assert!(!slides::ensure_diapo(d.path()).unwrap());
    assert_eq!(std::fs::read_to_string(d.path().join("diapo.typ")).unwrap(), "// modifié");
}

#[test]
fn apercu_d_une_annotation_typst() {
    let d = tempfile::tempdir().unwrap();
    let e = Engine::new();
    let root = d.path().to_string_lossy().to_string();
    let (svg, w, h, _) = e.sticker_svg(&root, "#warning-box[Attention \"ici\" \\ $x^2$]", Some(150.0), None).unwrap();
    assert!(svg.starts_with("<svg") && (w - 150.0).abs() < 0.5 && h > 10.0, "{w} × {h}");
    let (_, w2, _, _) = e.sticker_svg(&root, "Court", None, None).unwrap();
    assert!(w2 < 100.0, "largeur du texte seulement : {w2}");
    let err = e.sticker_svg(&root, "#fonction-inconnue[x]", None, None).unwrap_err().to_string();
    assert!(err.contains("unknown variable"), "{err}");
    assert!(!d.path().join(".typhive").exists(), "rien n'est écrit dans le projet");
}

#[test]
fn chaque_forme_et_chaque_pointe_est_dessinee() {
    let main = "#import \"annotations.typ\": annotations\n#set page(width: 300pt, height: 200pt, foreground: annotations)\nTexte";
    let vide = "{\"version\":1,\"pages\":{}}";
    let (_v, sans) = compile(&[("main.typ", main), ("annotations.typ", slides::ANNOTATIONS_TYP), ("annotations.json", vide)]);
    let une = |a: &str| {
        let json = format!("{{\"version\":1,\"pages\":{{\"1\":[{a}]}}}}");
        let (_d, out) = compile(&[("main.typ", main), ("annotations.typ", slides::ANNOTATIONS_TYP), ("annotations.json", &json)]);
        assert!(out.ok, "{a} : {:?}", out.diagnostics);
        out.pages[0].hash.clone()
    };
    let mut vus = std::collections::HashSet::new();
    for a in [
        r#"{"type":"forme","forme":"etoile","x":10,"y":10,"l":50,"h":50}"#,
        r#"{"type":"forme","forme":"coche","x":10,"y":10,"l":50,"h":50}"#,
        r#"{"type":"forme","forme":"croix","x":10,"y":10,"l":50,"h":50}"#,
        r#"{"type":"forme","forme":"cercle","x":10,"y":10,"l":50,"h":50}"#,
        r#"{"type":"forme","forme":"coeur","x":10,"y":10,"l":50,"h":50}"#,
        r#"{"type":"fleche","de":[10,10],"a":[200,100]}"#,
        r#"{"type":"fleche","de":[10,10],"a":[200,100],"pointe":"double"}"#,
        r#"{"type":"fleche","de":[10,10],"a":[200,100],"pointe":"aucune"}"#,
    ] {
        let h = une(a);
        assert_ne!(h, sans.pages[0].hash, "{a} : rien de dessiné");
        assert!(vus.insert(h), "{a} : même dessin qu'une autre annotation");
    }
}

#[test]
fn l_endroit_de_chaque_note_est_retrouve_pour_la_retoucher() {
    // Accents and emoji before the note: positions in UTF-16 units, like JavaScript strings.
    let src = "#import \"diapo.typ\": *\n= Été 🌞\n#notes[Dire *bonjour* à tous]\n#pagebreak()\n= Deux\n#notes[A]\n#notes[B]\n#pagebreak()\n#notes(\"texte\")\n= Trois";
    let (_d, out) = compile(&[("main.typ", src), ("diapo.typ", slides::DIAPO_TYP)]);
    assert!(out.ok, "{:?}", out.diagnostics);
    let m = marks(&out);
    let p = m[0].note_at.as_ref().expect("note de la page 1 retrouvée");
    assert_eq!(p.file, "main.typ");
    assert_eq!(p.text, "Dire *bonjour* à tous");
    let u: Vec<u16> = src.encode_utf16().collect();
    assert_eq!(String::from_utf16(&u[p.from..p.to]).unwrap(), p.text);
    // Two notes on a page: we do not know which one to edit, so none.
    assert_eq!(m[1].notes.as_deref(), Some("A\n\nB"));
    assert!(m[1].note_at.is_none());
    // Note given as quoted text: no [ … ] to edit.
    assert!(m[2].note_at.is_none());
}

#[test]
fn une_note_dans_un_autre_fichier_donne_ce_fichier() {
    let (_d, out) = compile(&[
        ("main.typ", "#import \"diapo.typ\": *\n#include \"parties/un.typ\""),
        ("parties/un.typ", "#import \"../diapo.typ\": *\n= Un\n#notes[Note de la partie]"),
        ("diapo.typ", slides::DIAPO_TYP),
    ]);
    assert!(out.ok, "{:?}", out.diagnostics);
    let p = marks(&out)[0].note_at.clone().expect("note retrouvée");
    assert_eq!((p.file.as_str(), p.text.as_str()), ("parties/un.typ", "Note de la partie"));
}

#[test]
fn la_taille_du_texte_d_un_encadre_change_son_apercu_et_le_calque() {
    let d = tempfile::tempdir().unwrap();
    let root = d.path().to_string_lossy().to_string();
    let e = Engine::new();
    let (_, w14, h14, _) = e.sticker_svg(&root, "Texte assez long pour la mesure", None, None).unwrap();
    let (_, w28, h28, _) = e.sticker_svg(&root, "Texte assez long pour la mesure", None, Some(28.0)).unwrap();
    assert!((w28 / w14 - 2.0).abs() < 0.05, "deux fois plus grand en largeur : {w14} → {w28}");
    assert!((h28 / h14 - 2.0).abs() < 0.1, "et en hauteur : {h14} → {h28}");
    // Fixed width: the text wraps, taller, not wider.
    let (_, wl, hl, _) = e.sticker_svg(&root, "Texte assez long pour la mesure", Some(80.0), Some(14.0)).unwrap();
    assert!(wl <= 80.5 && hl > h14 * 1.5, "{wl} × {hl}");
    // Absurd size: the default one.
    let (_, wx, _, _) = e.sticker_svg(&root, "Texte assez long pour la mesure", None, Some(f64::NAN)).unwrap();
    assert!((wx - w14).abs() < 0.5);

    // Layer: same size as the preview.
    let main = "#import \"annotations.typ\": annotations\n#set page(width: 400pt, height: 300pt, foreground: annotations)\n";
    let one = |taille: &str| {
        let json = format!(r#"{{"version":1,"pages":{{"1":[{{"type":"typst","x":10,"y":10,"code":"Mot","taille":{taille}}}]}}}}"#);
        let (_d, out) = compile(&[("main.typ", main), ("annotations.typ", slides::ANNOTATIONS_TYP), ("annotations.json", &json)]);
        assert!(out.ok, "{:?}", out.diagnostics);
        out.pages[0].hash.clone()
    };
    assert_ne!(one("14"), one("30"));
}

#[test]
fn export_pdf_d_une_presentation_ajoute_les_notes_pour_pdfpc() {
    let (d, _) = compile(&[("main.typ", SLIDES), ("diapo.typ", slides::DIAPO_TYP)]);
    let root = d.path().to_string_lossy().to_string();
    let dest = d.path().join("build").join("expose.pdf");
    let req = CompileRequest { root: root.clone(), main: "main.typ".into(), overlay: HashMap::new() };
    let files = Engine::new().export(&req, &dest, "pdf", 150).unwrap();
    assert_eq!(files.len(), 2, "{files:?}");
    let v: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(d.path().join("build").join("expose.pdfpc")).unwrap()).unwrap();
    assert_eq!(v["pdfpcFormat"], 2);
    let pages = v["pages"].as_array().unwrap();
    assert_eq!(pages.len(), 3, "une entrée par page du PDF : chaque diapositive une fois");
    assert_eq!(pages[0]["note"], "Dire bonjour lentement.");
    assert_eq!(pages[0]["label"], "1");
    assert_eq!((pages[1]["label"].as_str(), pages[1]["overlay"].as_u64(), pages[1]["idx"].as_u64()), (Some("2"), Some(0), Some(1)));
    assert_eq!((pages[1]["note"].as_str(), pages[2]["label"].as_str()), (Some("Une note sur la diapo en étapes"), Some("3")));

    // Ordinary document: no extra file.
    let (e, _) = compile(&[("main.typ", "= Rapport\nTexte")]);
    let dest = e.path().join("rapport.pdf");
    let req = CompileRequest { root: e.path().to_string_lossy().to_string(), main: "main.typ".into(), overlay: HashMap::new() };
    assert_eq!(Engine::new().export(&req, &dest, "pdf", 150).unwrap().len(), 1);
    assert!(!e.path().join("rapport.pdfpc").exists());
}

#[test]
fn polycopie_une_image_par_diapositive_avec_ou_sans_notes() {
    let (d, out) = compile(&[("main.typ", SLIDES), ("diapo.typ", slides::DIAPO_TYP)]);
    let m = marks(&out);
    let ranges = slides::slide_ranges(&m);
    assert!(ranges.len() < m.len(), "les étapes comptent pour une diapositive");
    let req = CompileRequest { root: d.path().to_string_lossy().to_string(), main: "main.typ".into(), overlay: HashMap::new() };
    let e = Engine::new();
    for (format, per) in [("handout", 2usize), ("handout-notes", 3)] {
        let dest = d.path().join(format!("{format}.pdf"));
        e.export(&req, &dest, format, 150).unwrap();
        let bytes = std::fs::read(&dest).unwrap();
        assert!(bytes.starts_with(b"%PDF"), "{format}");
        let n = hayro::hayro_syntax::Pdf::new(bytes).map(|p| p.pages().len()).unwrap_or(0);
        let want = ranges.len().div_ceil(per);
        assert_eq!(n, want, "{format} : {n} pages pour {want} attendues");
    }
    // The source does contain the last step of each slide, and the text of the notes.
    let sizes = vec![(800.0, 450.0); m.len()];
    let (src, pages) = slides::handout_source(&m, &sizes, "Exposé", true);
    assert!(src.contains("width: 10.00cm"), "16:9 avec notes : toute la largeur de la colonne");
    let (haute, _) = slides::handout_source(&m, &vec![(400.0, 400.0); m.len()], "Carré", false);
    assert!(haute.contains("width: 11.40cm"), "diapositive carrée : limitée par la hauteur");
    assert_eq!(pages, ranges.iter().map(|r| *r.end()).collect::<Vec<_>>());
    assert!(src.contains("Dire bonjour lentement."));
    // Nothing is written in the project.
    assert!(!d.path().join(".typhive").join("polycopie").exists());
}

#[test]
fn un_indice_n_est_plus_coupe_par_l_image_d_un_encadre() {
    // Seen by the user: "$x_2$" in a box, the 2 cut at the bottom. The image now has a margin around the text.
    let d = tempfile::tempdir().unwrap();
    let e = Engine::new();
    let (svg, w, h, pad) = e.sticker_svg(&d.path().to_string_lossy(), "$x_2$", None, Some(40.0)).unwrap();
    assert!(pad >= 20.0, "marge {pad}");
    assert!(w > 0.0 && h > 0.0);
    // Image size = box + margin on each side.
    let vb = svg.split("viewBox=\"").nth(1).unwrap().split('"').next().unwrap();
    let n: Vec<f64> = vb.split_whitespace().map(|x| x.parse().unwrap()).collect();
    assert!((n[2] - (w + 2.0 * pad)).abs() < 0.5 && (n[3] - (h + 2.0 * pad)).abs() < 0.5, "{vb} / {w} × {h} + {pad}");
}

#[test]
fn dossier_schema_ajoute_une_fois_et_apercu_sans_rien_ecrire() {
    let d = tempfile::tempdir().unwrap();
    let root = d.path().to_string_lossy().to_string();
    let e = Engine::new();
    let svg = |code: &str| e.schema_svg(&root, code).unwrap();
    // Preview with nothing in the project: Typhiv's diagram, in memory; nothing is written.
    let cycle = "#schema-cycle(([Un], [Deux], [Trois]))";
    let (first, w, h) = svg(cycle);
    assert!(first.contains("<svg") && w > 600.0 && h > 100.0, "{w} × {h}");
    assert_eq!(std::fs::read_dir(d.path()).unwrap().count(), 0, "l'aperçu n'écrit rien");
    assert!(e.schema_svg(&root, "#schema-inconnu(())").is_err());
    assert!(slides::ensure_schema(d.path(), "schema-../x").is_err());
    // Only the chosen diagram, and what it shares with the others.
    let made = slides::ensure_schema(d.path(), "schema-cycle").unwrap();
    assert_eq!((made.file.as_str(), made.added), ("schema/cycle.typ", true));
    let mut names: Vec<_> = std::fs::read_dir(d.path().join("schema")).unwrap().map(|f| f.unwrap().file_name().into_string().unwrap()).collect();
    names.sort();
    assert_eq!(names, ["commun.typ", "cycle.typ"]);
    assert_eq!(svg(cycle).0, first, "même dessin une fois écrit");
    // A colour changed at the top of the file shows, in the preview too, and is never overwritten.
    let file = d.path().join("schema/cycle.typ");
    let mine = std::fs::read_to_string(&file).unwrap().replacen("rgb(\"#e46c0a\")", "rgb(\"#123456\")", 1);
    std::fs::write(&file, &mine).unwrap();
    assert!(svg(cycle).0.contains("#123456") && !svg(cycle).0.contains("#e46c0a"));
    assert!(!slides::ensure_schema(d.path(), "schema-cycle").unwrap().added);
    assert_eq!(std::fs::read_to_string(&file).unwrap(), mine);
    assert!(!svg("#schema-blocs(([Un],))").0.contains("#123456"), "les autres schémas ne changent pas");
    // A colour of commun.typ changes the "bleu" set.
    let common = d.path().join("schema/commun.typ");
    std::fs::write(&common, std::fs::read_to_string(&common).unwrap().replace("#1f4e79", "#abcdef")).unwrap();
    assert!(svg("#schema-cycle(([Un],), couleurs: \"bleu\")").0.contains("#abcdef"));
}

#[test]
fn ancien_schemas_typ_retouche_continue_de_servir() {
    let d = tempfile::tempdir().unwrap();
    let old = d.path().join("schemas.typ");
    // Not edited: the new diagram goes into the folder, and the old import stays without getting in the way.
    std::fs::write(&old, slides::SCHEMAS_TYP.replace("\r\n", "\n").replace('\n', "\r\n")).unwrap();
    assert_eq!(slides::ensure_schema(d.path(), "schema-cycle").unwrap().file, "schema/cycle.typ");
    std::fs::write(d.path().join("main.typ"), "#import \"schemas.typ\": *\n#import \"schema/cycle.typ\": schema-cycle\n#schema-cycle(([A], [B]))\n#schema-blocs(([A], [B]))").unwrap();
    assert!(go(d.path()).ok);
    // Edited: it is the one that draws, everywhere.
    std::fs::write(&old, "#let schema-cycle(x) = [MODIFIE]").unwrap();
    let made = slides::ensure_schema(d.path(), "schema-cycle").unwrap();
    assert_eq!((made.file.as_str(), made.added), ("schemas.typ", false));
    let (_, _, h) = Engine::new().schema_svg(&d.path().to_string_lossy(), "#schema-cycle(([Un],))").unwrap();
    assert!(h < 100.0, "{h}");
}

/// Cases written by src/lib/steps.test.ts: each step keeps the heading and the text of the slide.
#[test]
fn une_etape_ajoutee_reste_dans_sa_diapositive() {
    let data: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../../src/lib/steps.cases.json")).unwrap()).unwrap();
    let head = "#import \"diapo.typ\": *\n#set page(width: 400pt, height: 300pt, margin: 20pt)\n";
    let shows = "#show heading.where(level: 1): it => { pagebreak(weak: true); it }\n";
    let images = |src: &str| {
        let (d, out) = compile(&[("main.typ", src), ("diapo.typ", slides::DIAPO_TYP)]);
        assert!(out.ok && out.diagnostics.is_empty(), "{:?}\n{src}", out.diagnostics);
        let req = CompileRequest { root: d.path().to_string_lossy().to_string(), main: "main.typ".into(), overlay: HashMap::new() };
        (1..=out.pages.len()).map(|n| Engine::new().page_image(&req, n).unwrap().0).collect::<Vec<_>>()
    };
    for c in data["cases"].as_array().unwrap() {
        let (name, body) = (c["name"].as_str().unwrap(), c["typst"].as_str().unwrap());
        let head = if name.contains("à la main") { head.to_string() } else { format!("{head}{shows}") };
        // The same slide, without steps: a single page, with everything.
        let mut plain = body.replace("#pas-a-pas[", "#[");
        let mut steps = 1;
        for k in 2..5 {
            if plain.contains(&format!("#apparait({k})[")) {
                steps = k;
                plain = plain.replace(&format!("#apparait({k})["), "#apparait(1)[");
            }
        }
        let (full, got) = (images(&format!("{head}{plain}")), images(&format!("{head}{body}")));
        assert_eq!(got.len(), full.len() + (steps - 1) * body.matches("#pas-a-pas[").count(), "{name}");
        let at = full.iter().zip(&got).position(|(a, b)| a != b).unwrap_or_else(|| panic!("{name} : rien n'est caché"));
        assert!(got[at + steps - 1] == full[at], "{name} : la dernière étape montre toute la diapositive");
    }
}

fn go(d: &std::path::Path) -> CompileOutput {
    Engine::new().compile(&CompileRequest { root: d.to_string_lossy().to_string(), main: "main.typ".into(), overlay: HashMap::new() })
}

fn drawn(d: &std::path::Path) -> String {
    let req = CompileRequest { root: d.to_string_lossy().to_string(), main: "main.typ".into(), overlay: HashMap::new() };
    Engine::new().pages_svg(&req).unwrap().remove(0).svg
}

const MAIN: &str = "#import \"annotations/annotations.typ\": annotations\n#set page(width: 400pt, height: 300pt, foreground: annotations)\nTexte\n";

#[test]
fn ancien_calque_a_la_racine_range_dans_le_dossier() {
    let d = tempfile::tempdir().unwrap();
    let p = d.path();
    std::fs::create_dir_all(p.join("cours")).unwrap();
    std::fs::write(p.join("main.typ"), MAIN.replace("annotations/annotations.typ", "annotations.typ")).unwrap();
    std::fs::write(p.join("cours/autre.typ"), "#import \"/annotations.typ\": annotations\nSuite").unwrap();
    std::fs::write(p.join("annotations.typ"), slides::ANNOTATIONS_TYP).unwrap();
    std::fs::write(p.join("annotations.json"), CALQUE).unwrap();
    // Not moved yet: read and compiled where it is.
    assert_eq!(slides::read_annotations(p).unwrap().unwrap(), CALQUE);
    let before = go(p);
    assert!(before.ok && before.diagnostics.is_empty(), "{:?}", before.diagnostics);
    let drawing = drawn(p);
    assert!(slides::tidy_annotations(p).unwrap());
    assert!(!p.join("annotations.typ").exists() && !p.join("annotations.json").exists());
    assert_eq!(std::fs::read_to_string(p.join(slides::ANNOTATIONS_FILE)).unwrap(), slides::ANNOTATIONS_TYP);
    assert_eq!(slides::read_annotations(p).unwrap().unwrap(), CALQUE);
    assert_eq!(std::fs::read_to_string(p.join("main.typ")).unwrap(), MAIN);
    assert!(std::fs::read_to_string(p.join("cours/autre.typ")).unwrap().contains("annotations/annotations.typ\""));
    let after = go(p);
    assert!(after.ok && after.diagnostics.is_empty(), "{:?}", after.diagnostics);
    assert_eq!(drawn(p), drawing, "même dessin");
    assert!(!slides::tidy_annotations(p).unwrap(), "déjà rangé");
}

#[test]
fn calque_change_a_la_main_reste_a_sa_place() {
    let d = tempfile::tempdir().unwrap();
    std::fs::write(d.path().join("annotations.typ"), "// à moi\n#let annotations = [x]\n").unwrap();
    std::fs::write(d.path().join("annotations.json"), CALQUE).unwrap();
    assert!(!slides::tidy_annotations(d.path()).unwrap());
    slides::write_annotations(d.path(), "{\"version\":1,\"pages\":{}}").unwrap();
    assert!(d.path().join("annotations.typ").exists() && !d.path().join("annotations").join("annotations.json").exists());
    assert!(std::fs::read_to_string(d.path().join("annotations.json")).unwrap().contains("pages"));
}

#[test]
fn calque_abime_le_document_se_compile_quand_meme() {
    let bad_code = CALQUE.replace("Texte *simple*", "#fonction-inconnue() Texte");
    assert_ne!(bad_code, CALQUE);
    let cases: [(&str, Option<&str>, Option<&str>); 6] = [
        ("données illisibles", Some(slides::ANNOTATIONS_TYP), Some("<<<<<<< HEAD {")),
        ("données manquantes", Some(slides::ANNOTATIONS_TYP), None),
        ("code manquant", None, Some(CALQUE)),
        ("code faux", Some("#let annotations = (\n"), Some(CALQUE)),
        ("encadré Typst faux", Some(slides::ANNOTATIONS_TYP), Some(&bad_code)),
        ("annotation bancale", Some(slides::ANNOTATIONS_TYP), Some("{\"version\":1,\"pages\":{\"1\":[{\"type\":\"fleche\"}]}}")),
    ];
    for (name, code, data) in cases {
        for (folder, main) in [("annotations/", MAIN.to_string()), ("", MAIN.replace("annotations/annotations.typ", "annotations.typ"))] {
            let d = tempfile::tempdir().unwrap();
            let p = d.path();
            std::fs::create_dir_all(p.join("annotations")).unwrap();
            std::fs::write(p.join("main.typ"), &main).unwrap();
            if let Some(c) = code { std::fs::write(p.join(format!("{folder}annotations.typ")), c).unwrap(); }
            if let Some(c) = data { std::fs::write(p.join(format!("{folder}annotations.json")), c).unwrap(); }
            let out = go(p);
            assert!(out.ok && out.pages.len() == 1, "{name} : {:?}", out.diagnostics);
            assert!(out.diagnostics.iter().all(|x| x.severity == "warning"), "{name} : {:?}", out.diagnostics);
            assert!(out.diagnostics[0].message.starts_with(typhive_core::engine::LAYER_IGNORED), "{name} : {:?}", out.diagnostics);
            let req = CompileRequest { root: p.to_string_lossy().to_string(), main: "main.typ".into(), overlay: HashMap::new() };
            assert!(Engine::new().export_pdf(&req, &p.join("x.pdf")).unwrap() > 500, "{name} : export");
            assert!(Engine::new().check(&req).ok, "{name} : essai");
        }
    }
}

#[test]
fn une_erreur_du_document_reste_une_erreur() {
    let d = tempfile::tempdir().unwrap();
    let p = d.path();
    slides::write_annotations(p, CALQUE).unwrap();
    std::fs::write(p.join("main.typ"), format!("{MAIN}#inconnue()\n")).unwrap();
    let out = go(p);
    assert!(!out.ok && out.diagnostics.iter().any(|x| x.severity == "error" && x.message.contains("inconnue")));
    // Both at once: the document's error in red, the layer's in orange.
    std::fs::write(p.join(slides::ANNOTATIONS_DATA), "{").unwrap();
    let out = go(p);
    assert!(!out.ok);
    assert!(out.diagnostics.iter().any(|x| x.severity == "error" && x.message.contains("inconnue")), "{:?}", out.diagnostics);
    assert!(out.diagnostics.iter().any(|x| x.severity == "warning" && x.message.starts_with(typhive_core::engine::LAYER_IGNORED)));
    // An AI trial that damages the layer is refused.
    std::fs::write(p.join("main.typ"), MAIN).unwrap();
    slides::write_annotations(p, CALQUE).unwrap();
    assert_eq!(std::fs::read_to_string(p.join("annotations/annotations-abimees.json")).unwrap(), "{", "données abîmées gardées");
    let overlay = HashMap::from([(slides::ANNOTATIONS_FILE.to_string(), "#let annotations = (".to_string())]);
    assert!(!Engine::new().check(&CompileRequest { root: p.to_string_lossy().to_string(), main: "main.typ".into(), overlay }).ok);
}

fn folded(main: &str) -> Vec<bool> {
    let (_d, out) = compile(&[("main.typ", &format!("#import \"diapo.typ\": *\n#set page(width: 300pt, height: 200pt, margin: 20pt)\n{main}")), ("diapo.typ", slides::DIAPO_TYP)]);
    marks(&out).iter().map(|m| m.folded).collect()
}

/// The preview shows a slide in steps once, complete: only what the last step shows entirely is folded.
#[test]
fn l_apercu_ne_garde_que_la_diapositive_complete() {
    let steps = "- un\n#apparait(2)[- deux]\n#apparait(3)[- trois]";
    assert_eq!(folded(&format!("= A\n#pagebreak()\n#pas-a-pas[= T\n{steps}]\n#pagebreak()\n= Fin")), [false, true, true, false, false]);
    // Page number, in the middle of a sentence, shapes and several slides.
    assert_eq!(folded(&format!("#set page(numbering: \"1 / 1\")\n#pas-a-pas[= T\n{steps}]\n#pagebreak()\n#pas-a-pas[Un mot #apparait(2)[caché] ici. #apparait(2)[#rect[x]]]")), [true, true, false, true, false]);
    // Title above the block: repeated, so a single slide. Any other text is only on the first step, and it is said.
    assert_eq!(folded(&format!("= Titre dehors\n#pas-a-pas[{steps}]")), [true, true, false]);
    assert_eq!(folded(&format!("= Titre dehors\nPhrase\n#pas-a-pas[{steps}]")), [false, true, false]);
    // Shape found on the first step only.
    assert_eq!(folded("#rect(width: 50pt)\n#pas-a-pas[a #apparait(2)[b]]"), [false, false]);
    // Steps longer than a page: nothing is lost.
    assert!(folded("#pas-a-pas[#for i in range(30) [ligne \\ ] #apparait(2)[fin]]").iter().all(|f| !f));
    assert_eq!(folded("= A\n#pagebreak()\n= A"), [false, false]);
}

/// Compiles `main` with today's `diapo.typ` and says on which pages each text is.
fn pages_with(main: &str, words: &[&str]) -> Vec<Vec<usize>> {
    let d = tempfile::tempdir().unwrap();
    std::fs::write(d.path().join("main.typ"), format!("#import \"diapo.typ\": *\n#set page(width: 300pt, height: 200pt, margin: 20pt)\n{main}")).unwrap();
    std::fs::write(d.path().join("diapo.typ"), slides::DIAPO_TYP).unwrap();
    let root = d.path().to_string_lossy().to_string();
    let engine = Engine::new();
    let out = engine.compile(&CompileRequest { root: root.clone(), main: "main.typ".into(), overlay: HashMap::new() });
    assert!(out.ok && out.diagnostics.is_empty(), "{:?}", out.diagnostics);
    words.iter().map(|w| engine.search_preview(&root, w, true).iter().map(|h| h.page).collect()).collect()
}

/// Seen by the user on 31 Dec 2026: the title written above the block was only on the first step. Each step must look
/// exactly as if the title were inside, whatever the look of the titles.
#[test]
fn le_titre_au_dessus_du_bloc_reste_a_chaque_etape() {
    let steps = "- un\n#apparait(2)[- deux]\n#apparait(3)[- trois]\n";
    let shots = |body: &str| {
        let (_d, out) = compile(&[("main.typ", &format!("#import \"diapo.typ\": *\n#set page(width: 300pt, height: 200pt, margin: 20pt, footer: numero-diapo())\n{body}")), ("diapo.typ", slides::DIAPO_TYP)]);
        assert!(out.ok && out.diagnostics.is_empty(), "{:?}", out.diagnostics);
        let req = CompileRequest { root: _d.path().to_string_lossy().to_string(), main: "main.typ".into(), overlay: HashMap::new() };
        (1..=out.pages.len()).map(|n| Engine::new().page_image(&req, n).unwrap().0).collect::<Vec<_>>()
    };
    let band = "#show heading.where(level: 1): it => { pagebreak(weak: true); block(width: 100%, fill: green, inset: 5pt, it.body) }\n";
    for set in ["", band, "#show heading: set text(red)\n"] {
        let (above, inside) = (shots(&format!("{set}= A\n#pagebreak(weak: true)\n= T\n#pas-a-pas[\n{steps}]\n")), shots(&format!("{set}= A\n#pagebreak(weak: true)\n#pas-a-pas[\n= T\n{steps}]\n")));
        assert!(above.len() == 4 && above == inside, "{set}");
    }
    // Two titles; a title inside takes the place of its level; numbers and the outline count the title once.
    let doc = "#set heading(numbering: \"1.1\")\n= A\n#pagebreak()\n= Titre\n== Sous\n#pas-a-pas[\n- un\n#apparait(2)[- deux]]\n#pagebreak()\n= Fin\n#context [total#query(heading.where(outlined: true)).len()]";
    let seen = pages_with(doc, &["Titre", "Sous", "2.1", "Fin", "total4"]);
    assert_eq!(seen, [vec![2, 3], vec![2, 3], vec![2, 3], vec![4], vec![4]]);
    // The number of the next title has not moved: 3, not 4.
    assert_eq!(pages_with(&format!("{doc}\n#context [fin#counter(heading).display()]"), &["fin3"]), [vec![4]]);
    assert_eq!(pages_with("= Avant\n#pas-a-pas[\n= Dedans\n- un\n#apparait(2)[- deux]]", &["Avant", "Dedans"]), [vec![1], vec![1, 2]], "un titre dans le bloc remplace celui du dessus");
}

/// Asked by the user on 31 Dec 2026: as in the preview, an export has each slide once, complete.
#[test]
fn chaque_export_a_une_seule_page_par_diapositive() {
    let doc = "#import \"diapo.typ\": *\n#set document(title: \"Essai\")\n#set text(lang: \"fr\")\n#set page(width: 300pt, height: 200pt, margin: 20pt, footer: numero-diapo())\n= Un\n#pagebreak()\n= Points\n#pas-a-pas[\n- alpha\n#apparait(2)[- beta]\n#apparait(3)[- gamma]\n]\n#pagebreak()\n= Fin\n";
    let (d, out) = compile(&[("main.typ", doc), ("diapo.typ", slides::DIAPO_TYP)]);
    assert_eq!(out.pages.len(), 5, "la présentation garde ses étapes");
    let req = CompileRequest { root: d.path().to_string_lossy().to_string(), main: "main.typ".into(), overlay: HashMap::new() };
    for format in ["pdf", "pdfa", "pdfua"] {
        let to = d.path().join(format!("{format}.pdf"));
        Engine::new().export(&req, &to, format, 100).unwrap();
        let pdf = hayro::hayro_syntax::Pdf::new(std::fs::read(&to).unwrap()).unwrap();
        assert_eq!(pdf.pages().len(), 3, "{format}");
    }
    // The image of the slide is that of its last step, footer included.
    let images = Engine::new().export(&req, &d.path().join("p.png"), "png", 72).unwrap();
    let shown = slides::kept(&marks(&out)).iter().map(|(i, _)| *i).collect::<Vec<_>>();
    assert_eq!((images.len(), shown), (3, vec![0, 3, 4]));
    let word = d.path().join("a.docx");
    typhive_core::convert::export_docx(&req, &word, "fr", None).unwrap();
    let mut zip = zip::ZipArchive::new(std::fs::File::open(&word).unwrap()).unwrap();
    let mut xml = String::new();
    std::io::Read::read_to_string(&mut zip.by_name("word/document.xml").unwrap(), &mut xml).unwrap();
    for w in ["Points", "alpha", "beta", "gamma"] { assert_eq!(xml.matches(w).count(), 1, "{w}"); }
}

/// A note written on a step that is not kept follows the slide, never the next one.
#[test]
fn la_note_d_une_etape_suit_la_diapositive() {
    let m = |folded, note: Option<&str>| PageMark { folded, notes: note.map(Into::into), ..Default::default() };
    let kept = slides::kept(&[m(true, Some("a")), m(true, Some("b")), m(false, None), m(false, None), m(true, Some("x")), m(false, Some("y")), m(false, None)]);
    assert_eq!(kept.iter().map(|(i, m)| (*i, m.notes.as_deref())).collect::<Vec<_>>(), [(2, Some("a")), (3, None), (5, Some("y")), (6, None)]);
}

/// Files Typhiv wrote are brought up to date when the project opens, edited ones never.
#[test]
fn les_anciens_fichiers_non_modifies_sont_mis_a_jour() {
    let d = tempfile::tempdir().unwrap();
    assert!(!slides::renew(d.path()).unwrap());
    assert!(std::fs::read_dir(d.path()).unwrap().next().is_none(), "rien n'est ajouté");
    slides::ensure_diapo(d.path()).unwrap();
    assert!(!slides::renew(d.path()).unwrap());
    for old in [include_str!("anciens/diapo-0.6.4.typ"), include_str!("anciens/diapo-0.6.5.typ")] {
        std::fs::write(d.path().join("diapo.typ"), old).unwrap();
        assert!(slides::renew(d.path()).unwrap());
        assert_eq!(std::fs::read_to_string(d.path().join("diapo.typ")).unwrap(), slides::DIAPO_TYP);
        std::fs::write(d.path().join("diapo.typ"), format!("{old}\n// à moi\n")).unwrap();
        assert!(!slides::renew(d.path()).unwrap());
    }
}

#[test]
fn les_mots_d_une_diapositive_en_etapes_comptent_une_fois() {
    let (_d, out) = compile(&[("main.typ", "#import \"diapo.typ\": *\n#pas-a-pas[un #apparait(2)[deux] #apparait(3)[trois]]"), ("diapo.typ", slides::DIAPO_TYP)]);
    assert_eq!((out.pages.len(), out.words), (3, 3));
}
