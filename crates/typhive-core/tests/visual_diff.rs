//! Two versions compared in pictures: real Git, real backups, real pages.
use std::collections::HashMap;
use typhive_core::engine::{CompileRequest, Engine};
use typhive_core::git::Git;
use typhive_core::visual_diff::{checkout, VisualDiff};

const HEAD: &str = "#set page(width: 300pt, height: 260pt, margin: 40pt, header: [Rapport de stage], footer: context counter(page).display(\"1 / 1\", both: true))\n#set text(font: \"Libertinus Serif\", size: 11pt, lang: \"fr\", hyphenate: true)\n#set par(justify: true)\n";

struct Project { dir: tempfile::TempDir, git: Git }

impl Project {
    fn new(main: &str) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let git = Git::new(dir.path().join("projet"));
        std::fs::create_dir_all(dir.path().join("projet")).unwrap();
        git.init().unwrap();
        git.set_identity("Essai", "essai@example.org").unwrap();
        let p = Self { dir, git };
        p.write("main.typ", main);
        p
    }
    fn root(&self) -> std::path::PathBuf { self.dir.path().join("projet") }
    fn write(&self, name: &str, text: impl AsRef<[u8]>) {
        let to = self.root().join(name);
        std::fs::create_dir_all(to.parent().unwrap()).unwrap();
        std::fs::write(to, text).unwrap();
    }
    fn commit(&self, title: &str) -> String {
        self.git.stage_all().unwrap();
        self.git.commit(title, "").unwrap();
        format!("git:{}", self.git.log(1).unwrap()[0].hash)
    }
    fn req(&self) -> CompileRequest { CompileRequest { root: self.root().to_string_lossy().into(), main: "main.typ".into(), overlay: HashMap::new() } }
    fn compare(&self, e: &Engine, old: &str, new: &str) -> VisualDiff { e.compare_versions(&self.dir.path().join("reglages"), &self.req(), old, new).unwrap() }
}

fn paragraphs(n: usize) -> String {
    (0..n).map(|k| format!("Paragraphe numéro {k} : les mesures du capteur {k} montrent une augmentation considérable de la température extérieure pendant la journée.\n\n")).collect()
}

/// The point of it all: only what was rewritten is coloured, although all the lines below moved and changed page.
#[test]
fn seuls_les_mots_ecrits_sont_colores_meme_si_tout_se_decale() {
    let text = paragraphs(24);
    let p = Project::new(&format!("{HEAD}{text}"));
    let old = p.commit("Première");
    let more: String = (0..60).map(|k| format!("ajout{k} ")).collect();
    let new = text.replacen("Paragraphe numéro 3 ", &format!("{more}\n\nParagraphe numéro 3 "), 1).replace("capteur 15 montrent", "capteur 15 indiquent");
    p.write("main.typ", format!("{HEAD}{new}"));
    let e = Engine::new();
    let d = p.compare(&e, &old, "");
    assert!(d.broken.is_none() && d.old_ratios.len() > 4, "{d:?}");
    assert_eq!((d.added, d.removed), (61, 1), "{d:?}");
    let text_rows: Vec<_> = d.rows.iter().filter(|r| r.kind == "text" && r.old.is_some() && r.new.is_some()).collect();
    assert!((1..=3).contains(&text_rows.len()), "{:?}", d.rows);
    // The text below slid from page to page: said, never coloured as rewritten.
    assert!(d.rows.iter().any(|r| r.kind == "look"), "{:?}", d.rows);
    for a in d.rows.iter().flat_map(|r| r.old_areas.iter().chain(&r.new_areas)) { assert!(a.iter().all(|x| (0.0..=1.0).contains(x)) && a[0] + a[2] <= 1.001 && a[1] + a[3] <= 1.001, "{a:?}") }
    // The pages asked for afterwards are those of the comparison; closed, they are gone.
    let root = p.req().root;
    assert!(e.compared_page(&root, true, 0, 600).unwrap().data.contains("<svg"));
    assert!(e.compared_page(&root, false, 99, 600).is_none() && e.compared_page("ailleurs", false, 0, 600).is_none());
    e.compare_close();
    assert!(e.compared_page(&root, true, 0, 600).is_none());
}

#[test]
fn page_ajoutee_couleur_image_et_versions_identiques() {
    let png = |c: [u8; 3]| { let mut b = vec![]; image::RgbImage::from_pixel(8, 8, image::Rgb(c)).write_to(&mut std::io::Cursor::new(&mut b), image::ImageFormat::Png).unwrap(); b };
    let body = |middle: &str, red: &str| format!("{HEAD}Un début tranquille.\n#pagebreak()\n{middle}Le milieu #text(fill: {red})[coloré].\n#pagebreak()\n#image(\"photo.png\", width: 50pt)\nLa fin du rapport.");
    let p = Project::new(&body("", "red"));
    p.write("photo.png", png([255, 0, 0]));
    p.write("été/note à part.typ", "Accents et espaces");
    let one = p.commit("Une");
    let e = Engine::new();
    assert!(p.compare(&e, &one, "").rows.iter().all(|r| r.kind == "same" && r.old_areas.is_empty() && r.new_areas.is_empty()));
    // Only the colour of a word.
    p.write("main.typ", body("", "blue"));
    let two = p.commit("Deux");
    let d = p.compare(&e, &one, &two);
    assert_eq!(d.rows.iter().map(|r| r.kind).collect::<Vec<_>>(), ["same", "look", "same"]);
    assert!(d.rows[1].new_areas.len() == 1 && d.rows[1].new_areas[0][2] < 0.4, "{:?}", d.rows[1]);
    // An entire page, and another photo.
    p.write("main.typ", body("Une page entièrement nouvelle, avec ses propres mots.\n#pagebreak()\n", "blue"));
    p.write("photo.png", png([0, 0, 255]));
    let d = p.compare(&e, &two, "");
    assert_eq!(d.rows.iter().map(|r| (r.old, r.new)).collect::<Vec<_>>(), [(Some(0), Some(0)), (None, Some(1)), (Some(1), Some(2)), (Some(2), Some(3))]);
    assert_eq!((d.rows[1].kind, d.rows[3].kind, d.rows[3].old_areas.len(), d.rows[3].new_areas.len()), ("text", "text", 1, 1), "{:?}", d.rows);
    // An old version is read as it was: neither the folder nor the prepared files move.
    let status = p.git.status().unwrap().files.len();
    let copy = checkout(p.dir.path(), &p.root(), &one).unwrap();
    assert_eq!(std::fs::read(copy.path().join("photo.png")).unwrap(), png([255, 0, 0]));
    assert_eq!(std::fs::read_to_string(copy.path().join("été/note à part.typ")).unwrap(), "Accents et espaces");
    assert!(!copy.path().join(".git").exists() && p.git.status().unwrap().files.len() == status);
    let there = copy.path().to_path_buf();
    drop(copy);
    assert!(!there.exists());
}

#[test]
fn version_qui_ne_compile_pas_ou_introuvable() {
    let p = Project::new("= Titre\n#inconnu()");
    let bad = p.commit("Cassée");
    p.write("autre.typ", "= Autre");
    p.write("main.typ", "= Titre");
    let e = Engine::new();
    let d = p.compare(&e, &bad, "");
    assert_eq!((d.broken, d.rows.len()), (Some("old"), 0));
    let error = d.error.unwrap();
    assert!(error.line == 2 && error.message.contains("inconnu"), "{error:?}");
    let data = p.dir.path().join("reglages");
    let other = CompileRequest { main: "autre.typ".into(), ..p.req() };
    assert!(e.compare_versions(&data, &other, &bad, "").unwrap_err().to_string().contains("n'existait pas encore"));
    for key in ["git:--output=x", "git:ffffffffffffffffffffffffffffffffffffffff", "backup:../x.zip", "backup:rien.zip", "autre"] { assert!(e.compare_versions(&data, &p.req(), key, "").is_err(), "{key}") }
}

#[test]
fn sauvegardes_automatiques_et_texte_pas_encore_enregistre() {
    let p = Project::new("= Titre\nUn mot simple");
    let data = p.dir.path().join("reglages");
    let kept = typhive_core::backup::create(&data, &p.root()).unwrap().unwrap();
    let e = Engine::new();
    let req = CompileRequest { overlay: HashMap::from([("main.typ".into(), "= Titre\nUn mot compliqué".into())]), ..p.req() };
    let d = e.compare_versions(&data, &req, &format!("backup:{}", kept.id), "").unwrap();
    assert_eq!((d.added, d.removed, d.rows.len(), d.rows[0].kind), (1, 1, 1, "text"), "{d:?}");
}

/// A slide in several steps is compared once, complete, as in the preview.
#[test]
fn diapositive_en_etapes_une_seule_fois() {
    let doc = |w: &str| format!("#import \"diapo.typ\": *\n#set page(width: 300pt, height: 200pt)\n#pas-a-pas[\n= Points\n- un\n#apparait(2)[- {w}]\n#apparait(3)[- trois]\n]\n#pagebreak()\n= Fin");
    let p = Project::new(&doc("deux"));
    typhive_core::slides::ensure_diapo(&p.root()).unwrap();
    let old = p.commit("Une");
    p.write("main.typ", doc("second"));
    let d = p.compare(&Engine::new(), &old, "");
    assert_eq!(d.rows.iter().map(|r| (r.old, r.new, r.kind)).collect::<Vec<_>>(), [(Some(2), Some(2), "text"), (Some(3), Some(3), "same")]);
}

/// A long report must be compared in a few seconds.
#[test]
fn un_long_document_reste_rapide() {
    let text = paragraphs(900);
    let p = Project::new(&format!("{HEAD}{text}"));
    let old = p.commit("Longue");
    p.write("main.typ", format!("{HEAD}{}", text.replacen("Paragraphe numéro 400", "Le paragraphe numéro 400", 1)));
    let t = std::time::Instant::now();
    let d = p.compare(&Engine::new(), &old, "");
    println!("{} pages comparées en {:?}", d.new_ratios.len(), t.elapsed());
    assert!(d.new_ratios.len() > 150 && (d.added, d.removed) == (2, 1), "{} {} {}", d.new_ratios.len(), d.added, d.removed);
    assert!(t.elapsed().as_secs() < 60);
}
