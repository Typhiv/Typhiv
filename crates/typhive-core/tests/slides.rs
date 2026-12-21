//! Diapositives : notes du présentateur, apparition pas à pas (diapo.typ) et calque d'annotations (annotations.typ),
//! compilés pour de vrai avec Typst.
use std::collections::HashMap;
use typhive_core::engine::{CompileOutput, CompileRequest, Engine};
use typhive_core::slides::{self, PageMark};

fn compile(files: &[(&str, &str)]) -> (tempfile::TempDir, CompileOutput) {
    let d = tempfile::tempdir().unwrap();
    for (name, text) in files {
        std::fs::write(d.path().join(name), text).unwrap();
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
    // Les étapes sont vraiment différentes (le texte apparaît), et rien ne bouge : même taille de page.
    assert_ne!(out.pages[1].hash, out.pages[2].hash);
    assert_ne!(out.pages[2].hash, out.pages[3].hash);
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
    // Format écrit par touying / polylux d'après leur documentation (jamais essayé avec les vrais paquets).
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
    { "type": "typst", "x": 220, "y": 200, "code": "Texte *simple* et \"guillemets\"" }
  ],
  "3": [ { "type": "inconnu" } ]
} }"##;

#[test]
fn le_calque_dessine_chaque_sorte_d_annotation() {
    let main = "#import \"annotations.typ\": annotations\n#set page(foreground: annotations)\nPage 1\n#pagebreak()\nPage 2\n#pagebreak()\nPage 3";
    let (_d, with) = compile(&[("main.typ", main), ("annotations.typ", slides::ANNOTATIONS_TYP), ("annotations.json", CALQUE)]);
    // Même document, calque vide : seules les pages annotées changent.
    let (_e, without) = compile(&[("main.typ", main), ("annotations.typ", slides::ANNOTATIONS_TYP), ("annotations.json", "{\"version\":1,\"pages\":{}}")]);
    assert_ne!(with.pages[0].hash, without.pages[0].hash, "page 1 annotée");
    assert_eq!(with.pages.len(), 3, "type inconnu (page 3) : ignoré, sans erreur");
    // Pages sans annotation : même dessin (l'empreinte, elle, suit aussi les repères internes de Typst).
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
    assert_eq!(std::fs::read_to_string(d.path().join("annotations.typ")).unwrap(), slides::ANNOTATIONS_TYP);
    let back: serde_json::Value = serde_json::from_str(&slides::read_annotations(d.path()).unwrap().unwrap()).unwrap();
    assert_eq!(back["pages"]["1"].as_array().unwrap().len(), 8);
    // annotations.typ modifié à la main : jamais écrasé.
    std::fs::write(d.path().join("annotations.typ"), "// à moi\n").unwrap();
    slides::write_annotations(d.path(), "{\"version\":1,\"pages\":{}}").unwrap();
    assert_eq!(std::fs::read_to_string(d.path().join("annotations.typ")).unwrap(), "// à moi\n");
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
    let (svg, w, h) = e.sticker_svg(&root, "#warning-box[Attention \"ici\" \\ $x^2$]", Some(150.0)).unwrap();
    assert!(svg.starts_with("<svg") && (w - 150.0).abs() < 0.5 && h > 10.0, "{w} × {h}");
    let (_, w2, _) = e.sticker_svg(&root, "Court", None).unwrap();
    assert!(w2 < 100.0, "largeur du texte seulement : {w2}");
    let err = e.sticker_svg(&root, "#fonction-inconnue[x]", None).unwrap_err().to_string();
    assert!(err.contains("unknown variable"), "{err}");
    assert!(!d.path().join(".typhive").exists(), "rien n'est écrit dans le projet");
}
