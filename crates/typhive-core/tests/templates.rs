use std::io::Write;
use typhive_core::templates::*;

fn fake_repo_zip(path: &std::path::Path) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    let mut zw = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
    let o = zip::write::SimpleFileOptions::default();
    for (n, c) in [
        ("repo-abc/these/template.json", r#"{"name":"Thèse","description":"Pour une thèse"}"#),
        ("repo-abc/these/main.typ", "= {{name}}\n"),
        ("repo-abc/README.md", "ignoré"),
    ] {
        zw.start_file(n, o).unwrap();
        zw.write_all(c.as_bytes()).unwrap();
    }
    zw.finish().unwrap();
}

#[test]
fn lists_and_instantiates_bundled_repo_and_mine() {
    let data = tempfile::tempdir().unwrap();
    let out = tempfile::tempdir().unwrap();
    let l = list(data.path(), &[]);
    assert!(l.iter().any(|t| t.id == "bundled:report") && l.iter().any(|t| t.id == "bundled:letter"));

    let r = instantiate(data.path(), "bundled:report", out.path(), "Mon rapport").unwrap();
    let main = std::fs::read_to_string(r.join("main.typ")).unwrap();
    assert!(main.contains("Mon rapport") && !main.contains("{{name}}"));
    assert!(instantiate(data.path(), "bundled:report", out.path(), "Mon rapport").is_err());

    // cached repository
    let zip = data.path().join("templates/repos/org__tpl.zip");
    fake_repo_zip(&zip);
    let l = list(data.path(), &["org/tpl".to_string()]);
    let t = l.iter().find(|t| t.id == "repo:org/tpl:these").expect("modèle du dépôt");
    assert_eq!((t.name.as_str(), t.source.as_str()), ("Thèse", "org/tpl"));
    let r2 = instantiate(data.path(), &t.id, out.path(), "Ma thèse").unwrap();
    assert_eq!(std::fs::read_to_string(r2.join("main.typ")).unwrap(), "= Ma thèse\n");

    // personal template
    let id = save_mine(data.path(), &r2, "Ma base", "perso").unwrap();
    assert!(list(data.path(), &[]).iter().any(|t| t.id == id && t.source == "Mes modèles"));
    let r3 = instantiate(data.path(), &id, out.path(), "Copie").unwrap();
    assert!(r3.join("main.typ").exists());
    delete_mine(data.path(), &id).unwrap();
    assert!(!list(data.path(), &[]).iter().any(|t| t.id == id));
    assert!(delete_mine(data.path(), "mine:../x").is_err());
    assert!(!valid_repo("a/b/c") && valid_repo("a/b"));
}

/// Each bundled template must compile as is, offline: no error, no warning, no package.
#[test]
fn every_bundled_template_compiles_cleanly_offline() {
    use std::collections::HashMap;
    use typhive_core::engine::{CompileRequest, Engine};
    let data = tempfile::tempdir().unwrap();
    let out = tempfile::tempdir().unwrap();
    let engine = Engine::new();
    let all: Vec<_> = list(data.path(), &[]).into_iter().filter(|t| t.id.starts_with("bundled:")).collect();
    let ids: Vec<&str> = all.iter().map(|t| t.id.as_str()).collect();
    for want in ["bundled:report", "bundled:letter", "bundled:cv", "bundled:lab", "bundled:minutes", "bundled:slides", "bundled:demo", "bundled:semester"] {
        assert!(ids.contains(&want), "modèle manquant : {want} (présents : {ids:?})");
    }
    for t in &all {
        let name = format!("Essai {}", t.name);
        let root = instantiate(data.path(), &t.id, out.path(), &name).unwrap();
        let main = std::fs::read_to_string(root.join("main.typ")).unwrap();
        assert!(!main.contains("{{name}}"), "{} : {{{{name}}}} non remplacé", t.id);
        // The HES-SO report has its packages in the program (see `hes_report`).
        assert!(!main.contains("@preview"), "{} : un modèle inclus ne doit pas dépendre d'un paquet", t.id);
        assert!(!t.description.is_empty() && !t.name.is_empty());
        let res = engine.compile(&CompileRequest { root: root.to_string_lossy().into(), main: "main.typ".into(), overlay: HashMap::new() });
        assert!(res.ok, "{} ne compile pas : {:#?}", t.id, res.diagnostics);
        assert!(res.diagnostics.is_empty(), "{} : avertissements : {:#?}", t.id, res.diagnostics);
        assert!(!res.pages.is_empty(), "{} : aucune page", t.id);
        eprintln!("{:<18} {} page(s), {} mots", t.id, res.pages.len(), res.words);
    }
}

fn make_mine(data: &std::path::Path, name: &str, desc: &str, body: &str) -> String {
    let proj = tempfile::tempdir().unwrap();
    std::fs::write(proj.path().join("main.typ"), body).unwrap();
    std::fs::create_dir_all(proj.path().join("img")).unwrap();
    std::fs::write(proj.path().join("img/a.txt"), "x").unwrap();
    save_mine(data, proj.path(), name, desc).unwrap()
}

#[test]
fn manage_my_templates_rename_duplicate_delete() {
    let data = tempfile::tempdir().unwrap();
    let a = make_mine(data.path(), "Mon rapport", "Ma description", "= {{name}}\n");
    let b = make_mine(data.path(), "Autre", "", "= Autre\n");
    assert_eq!((a.as_str(), b.as_str()), ("mine:mon-rapport", "mine:autre"));

    // description only: the identifier does not change
    let same = rename_mine(data.path(), &a, "Mon rapport", "Nouvelle description").unwrap();
    assert_eq!(same, a);
    let t = list(data.path(), &[]).into_iter().find(|t| t.id == a).unwrap();
    assert_eq!((t.name.as_str(), t.description.as_str()), ("Mon rapport", "Nouvelle description"));

    // renaming: new identifier, the old one disappears, the content follows
    let renamed = rename_mine(data.path(), &a, "Rapport de stage", "").unwrap();
    assert_eq!(renamed, "mine:rapport-de-stage");
    let l = list(data.path(), &[]);
    assert!(l.iter().any(|t| t.id == renamed && t.name == "Rapport de stage"));
    assert!(!l.iter().any(|t| t.id == a));
    let out = tempfile::tempdir().unwrap();
    let p = instantiate(data.path(), &renamed, out.path(), "Projet").unwrap();
    assert_eq!(std::fs::read_to_string(p.join("main.typ")).unwrap(), "= Projet\n");
    assert!(p.join("img/a.txt").is_file());

    // refusals: empty name, name already taken, tricky identifiers, bundled template
    assert!(rename_mine(data.path(), &renamed, "  ", "").is_err());
    assert!(rename_mine(data.path(), &renamed, "Autre", "").is_err(), "nom déjà pris");
    assert!(rename_mine(data.path(), "mine:../x", "Z", "").is_err());
    assert!(rename_mine(data.path(), "bundled:report", "Z", "").is_err());
    assert!(duplicate_mine(data.path(), "bundled:report").is_err());

    // duplication: "(copie)", then "(copie)" again without overwriting
    let c1 = duplicate_mine(data.path(), &renamed).unwrap();
    let c2 = duplicate_mine(data.path(), &renamed).unwrap();
    assert_ne!(c1, c2);
    let l = list(data.path(), &[]);
    assert_eq!(l.iter().find(|t| t.id == c1).unwrap().name, "Rapport de stage (copie)");
    assert!(l.iter().any(|t| t.id == c2 && t.name == "Rapport de stage (copie)"));
    let q = instantiate(data.path(), &c1, out.path(), "DepuisCopie").unwrap();
    assert!(q.join("img/a.txt").is_file() && q.join("main.typ").is_file());
    assert!(!q.join("template.json").exists(), "template.json n'est pas copié dans le projet");

    delete_mine(data.path(), &c1).unwrap();
    delete_mine(data.path(), &c2).unwrap();
    assert!(list(data.path(), &[]).iter().any(|t| t.id == renamed), "les autres modèles restent");
}

#[test]
fn edited_template_files_and_workfiles() {
    let data = tempfile::tempdir().unwrap();
    let id = make_mine(data.path(), "Base", "", "= v1\n");
    let d = mine_dir(data.path(), &id).unwrap();
    // "In place" editing adds work files: they must not end up in created projects.
    std::fs::create_dir_all(d.join(".typhive")).unwrap();
    std::fs::write(d.join(".typhive/etat.json"), "{}").unwrap();
    std::fs::create_dir_all(d.join("build")).unwrap();
    std::fs::write(d.join("build/out.pdf"), "x").unwrap();
    std::fs::write(d.join("main.typ"), "= v2\n").unwrap();
    let out = tempfile::tempdir().unwrap();
    let p = instantiate(data.path(), &id, out.path(), "P").unwrap();
    assert_eq!(std::fs::read_to_string(p.join("main.typ")).unwrap(), "= v2\n");
    assert!(!p.join(".typhive/etat.json").exists() && !p.join("build/out.pdf").exists());
}

#[test]
fn preview_is_cached_and_invalidated_by_edits() {
    use typhive_core::engine::Engine;
    let data = tempfile::tempdir().unwrap();
    let engine = Engine::new();
    let id = make_mine(data.path(), "Joli", "", "#set page(width: 100pt, height: 100pt)\n= {{name}}\n");
    let d = mine_dir(data.path(), &id).unwrap();
    assert!(!d.join("preview.png").exists());
    let u1 = preview_of(data.path(), &id, &engine).unwrap();
    assert!(u1.starts_with("data:image/png;base64,"));
    assert!(d.join("preview.png").is_file(), "aperçu mis en cache");
    // the cache serves the preview as is…
    std::fs::write(d.join("main.typ"), "#set page(width: 100pt, height: 100pt, fill: red)\n= Rouge\n").unwrap();
    assert_eq!(preview_of(data.path(), &id, &engine).unwrap(), u1);
    // …until the change is reported
    touch_mine(data.path(), &id).unwrap();
    assert!(!d.join("preview.png").exists());
    let u2 = preview_of(data.path(), &id, &engine).unwrap();
    assert_ne!(u1, u2);
    // bundled templates have a preview too, without a disk cache
    let u3 = preview_of(data.path(), "bundled:cv", &engine).unwrap();
    assert!(u3.starts_with("data:image/png;base64,"));
    // a template that does not compile: error message, no panic
    let bad = make_mine(data.path(), "Cassé", "", "#undefined-function()\n");
    assert!(preview_of(data.path(), &bad, &engine).is_err());
    // no temporary folder left behind
    let leftovers = std::fs::read_dir(std::env::temp_dir()).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().starts_with(&format!("typhive-apercu-{}-", std::process::id()))).count();
    assert_eq!(leftovers, 0);
}

/// English and German: same files, same layout, no warning, and not a word of French left.
#[test]
fn bundled_templates_exist_in_english_and_german() {
    use std::collections::HashMap;
    use typhive_core::engine::{CompileRequest, Engine};
    let data = tempfile::tempdir().unwrap();
    let engine = Engine::new();
    let run = |root: &std::path::Path| {
        let r = engine.compile(&CompileRequest { root: root.to_string_lossy().into(), main: "main.typ".into(), overlay: HashMap::new() });
        assert!(r.ok && r.diagnostics.is_empty(), "{} : {:#?}", root.display(), r.diagnostics);
        r.pages.len()
    };
    // In the code, only the function names of diapo.typ and the font name stay the same everywhere.
    let french = ["Prénom", "Nom ", "Résum", "Méthode", "Résultats", "Titre", "Bibliographie", "exemple", "Exemple", "Conclusion :", " vous ", " votre ", " vos ", " les ", " une ", " pour ", " avec ", "fond", "gris", "quand", "chapitres", "Étape", "Éditeur"];
    // "hes" keeps its language in settings/name.typ: see `hes_report`.
    for t in list(data.path(), &[]).into_iter().filter(|t| t.id.starts_with("bundled:") && t.id != "bundled:hes") {
        let out = tempfile::tempdir().unwrap();
        let make = |lang: &str| typhive_core::templates::instantiate_in(data.path(), &t.id, out.path(), &format!("Zq {lang}"), lang).unwrap();
        let fr = make("fr");
        assert!(std::fs::read_to_string(fr.join("main.typ")).unwrap().contains("lang: \"fr\""));
        let pages = run(&fr);
        for lang in ["en", "de"] {
            let root = make(lang);
            let mut text = std::fs::read_to_string(root.join("main.typ")).unwrap();
            assert!(text.contains(&format!("lang: \"{lang}\"")), "{} {lang}", t.id);
            text.push_str(&std::fs::read_to_string(root.join("references.bib")).unwrap_or_default());
            for w in french {
                assert!(!text.contains(w), "{} {lang} : « {w} » est resté en français", t.id);
            }
            let same = |s: &str| s.lines().filter(|l| l.starts_with('=')).count();
            assert_eq!(same(&text), same(&std::fs::read_to_string(fr.join("main.typ")).unwrap()), "{} {lang} : titres", t.id);
            assert_eq!(run(&root), pages, "{} {lang} : nombre de pages", t.id);
        }
    }
    // Unknown language: French. New empty project: same rule.
    let out = tempfile::tempdir().unwrap();
    for (lang, word) in [("en", "Start writing here."), ("de", "Beginnen Sie hier"), ("xx", "Commencez à écrire")] {
        let p = typhive_core::project::create_project_in(out.path(), &format!("Vide {lang}"), lang).unwrap();
        assert!(std::fs::read_to_string(p.join("main.typ")).unwrap().contains(word));
        run(&p);
    }
}

/// Updating a template: the old one only leaves once the new one is entirely written.
#[test]
fn updating_a_template_never_loses_the_old_one() {
    let (data, project) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    std::fs::write(project.path().join("main.typ"), "= Un\n").unwrap();
    save_mine(data.path(), project.path(), "Ma base", "").unwrap();
    let kept = data.path().join("templates/mine/ma-base/main.typ");
    assert_eq!(std::fs::read_to_string(&kept).unwrap(), "= Un\n");

    std::fs::write(project.path().join("main.typ"), "= Deux\n").unwrap();
    // Something prevents the writing.
    let blocked = data.path().join("templates/nouveau-ma-base");
    std::fs::write(&blocked, "").unwrap();
    assert!(save_mine(data.path(), project.path(), "Ma base", "").is_err());
    assert_eq!(std::fs::read_to_string(&kept).unwrap(), "= Un\n", "the old template is still there");

    std::fs::remove_file(&blocked).unwrap();
    save_mine(data.path(), project.path(), "Ma base", "").unwrap();
    assert_eq!(std::fs::read_to_string(&kept).unwrap(), "= Deux\n");
    let left: Vec<_> = std::fs::read_dir(data.path().join("templates")).unwrap().map(|e| e.unwrap().file_name()).collect();
    assert_eq!(left, ["mine"], "nothing left behind");
}

/// HES-SO report: both documents compile in the three languages, with nothing personal, no logo of the school, and its packages in the program.
#[test]
fn hes_report() {
    use std::collections::{HashMap, HashSet};
    use typhive_core::engine::{CompileRequest, Engine};
    let (data, out) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let engine = Engine::new();
    for lang in ["fr", "en", "de"] {
        let root = typhive_core::templates::instantiate_in(data.path(), "bundled:hes", out.path(), &format!("Essai \"{lang}\"").replace('"', "'"), lang).unwrap();
        let name = std::fs::read_to_string(root.join("settings/name.typ")).unwrap();
        assert!(name.contains(&format!("language: \"{lang}\", //")) && name.contains(&format!("title: \"Essai '{lang}'\"")), "{name}");
        for f in ["main.typ", "TEMPLATE_STARTER.typ"] {
            let r = engine.compile(&CompileRequest { root: root.to_string_lossy().into(), main: f.into(), overlay: HashMap::new() });
            assert!(r.ok && r.diagnostics.is_empty(), "{lang} {f} : {:#?}", r.diagnostics);
            assert!(r.pages.len() > 1, "{lang} {f}");
        }
        if lang != "fr" {
            for f in ["main.typ", "settings/name.typ", "references/acronymes.typ", "assets/appendices/example_tables.typ"] {
                let code: String = std::fs::read_to_string(root.join(f)).unwrap().lines().filter(|l| !l.trim_start().starts_with("//")).collect::<Vec<_>>().join("\n");
                for w in ["Prénom", "\"Nom\"", "exemple", "Exemple", "Tableaux", "titre", "Fréquence", "Technique qui", "nom_du_cours", "Systèmes", "Auteur"] { assert!(!code.contains(w), "{lang} {f} : {w}"); }
            }
        }
    }
    let files = typhive_core::template_hes::files("fr");
    for (f, bytes) in &files {
        let text = String::from_utf8_lossy(bytes).replace("amaurywailliez2005/hes-typst-report_Wailliez-Amaury", "").to_lowercase();
        assert!(!text.contains("wailliez") && !text.contains("amaury") && !f.contains("wailliez") && !f.contains("logo_hes"), "{f}");
    }
    // Packages: all those asked for, without the internet; one already there is not touched.
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir.path().join("lilaq/0.5.0")).unwrap();
    typhive_core::template_hes::unpack(typhive_core::template_hes::PACKAGES, dir.path()).unwrap();
    assert_eq!(std::fs::read_dir(dir.path().join("lilaq/0.5.0")).unwrap().count(), 0, "already there");
    std::fs::remove_dir(dir.path().join("lilaq/0.5.0")).unwrap();
    typhive_core::template_hes::unpack(typhive_core::template_hes::PACKAGES, dir.path()).unwrap();
    let wanted: HashSet<String> = walkdir::WalkDir::new(dir.path()).into_iter().flatten().filter(|e| e.path().extension().is_some_and(|x| x == "typ"))
        .flat_map(|e| std::fs::read_to_string(e.path()).unwrap().lines().filter(|l| !l.trim_start().starts_with("//")).filter_map(|l| Some(l.split_once("import \"@preview/")?.1.split('"').next()?.to_string())).collect::<Vec<_>>())
        .chain(files.values().flat_map(|b| String::from_utf8_lossy(b).lines().filter_map(|l| Some(l.split_once("import \"@preview/")?.1.split('"').next()?.to_string())).collect::<Vec<_>>())).collect();
    assert!(wanted.len() >= 6, "{wanted:?}");
    for w in wanted { assert!(dir.path().join(w.replace(':', "/")).join("typst.toml").is_file(), "{w}"); }
}
