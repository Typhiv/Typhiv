//! Preview kept on the computer (instant opening, home page covers) and .typ file opened with a double-click.
use std::path::{Path, PathBuf};
use typhive_core::engine::{CompileRequest, Engine};
use typhive_core::{preview_cache as cache, project};

const DOC: &str = "#set page(width: 200pt, height: 300pt)\n#for i in range(9) [= Page #i\n #pagebreak(weak: true)]\n";

fn compile(e: &Engine, root: &Path, main: &str) -> bool {
    e.compile(&CompileRequest { root: root.to_string_lossy().into(), main: main.into(), overlay: Default::default() }).ok
}
fn files(data: &Path) -> usize {
    walkdir(&data.join("apercus"))
}
fn walkdir(d: &Path) -> usize {
    std::fs::read_dir(d).map(|l| l.flatten().map(|e| if e.path().is_dir() { walkdir(&e.path()) } else { 1 }).sum()).unwrap_or(0)
}

#[test]
fn kept_preview_comes_back_and_never_touches_the_project() {
    let (d, data) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let root = d.path();
    let name = root.to_string_lossy().to_string();
    std::fs::write(root.join("main.typ"), DOC).unwrap();
    let e = Engine::new();
    assert!(!cache::save(data.path(), &e, &name, "main.typ").unwrap(), "rien n'est compilé : rien à garder");
    assert!(compile(&e, root, "main.typ"));
    assert!(!cache::save(data.path(), &e, &name, "autre.typ").unwrap(), "ce n'est pas ce fichier qui a été compilé");
    assert!(cache::save(data.path(), &e, &name, "main.typ").unwrap());
    let c = cache::load(data.path(), root, "main.typ").unwrap();
    assert_eq!(c.pages.len(), 9);
    assert!(c.pages[..cache::PAGES].iter().all(|p| p.kind.as_deref() == Some("svg") && p.data.as_ref().unwrap().starts_with("<svg")));
    assert!(c.pages[cache::PAGES..].iter().all(|p| p.data.is_none() && p.height > 299.0));
    assert!(c.words > 0);
    assert!(cache::load(data.path(), root, "autre.typ").is_none());
    // Only main.typ in the project.
    assert_eq!(std::fs::read_dir(root).unwrap().count(), 1);

    // Document modified: the old images go, there are never more than needed.
    let before = files(data.path());
    std::fs::write(root.join("main.typ"), DOC.replace("Page", "Feuille")).unwrap();
    assert!(compile(&e, root, "main.typ") && cache::save(data.path(), &e, &name, "main.typ").unwrap());
    assert_eq!(files(data.path()), before);

    let card = &cache::cards(data.path(), &[root.to_path_buf(), root.join("inconnu")]);
    assert!(card[0].cover.as_ref().unwrap().starts_with("data:image/png;base64,"));
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() as i64;
    assert!((now - card[0].modified).abs() < 60);
    assert_eq!((card[1].cover.clone(), card[1].modified), (None, 0));

    // Project renamed: the cover follows.
    let moved = d.path().join("ailleurs");
    cache::follow(data.path(), root, &moved);
    assert!(cache::load(data.path(), root, "main.typ").is_none());
    assert!(cache::load(data.path(), &moved, "main.typ").is_some());
}

#[test]
fn damaged_cache_is_ignored() {
    let (d, data) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    std::fs::write(d.path().join("main.typ"), DOC).unwrap();
    std::fs::write(data.path().join("secret.txt"), "secret").unwrap();
    let e = Engine::new();
    let name = d.path().to_string_lossy().to_string();
    assert!(compile(&e, d.path(), "main.typ") && cache::save(data.path(), &e, &name, "main.typ").unwrap());
    let dir = std::fs::read_dir(data.path().join("apercus")).unwrap().next().unwrap().unwrap().path();
    let index = dir.join("index.json");
    let text = std::fs::read_to_string(&index).unwrap();
    let first = text.split("\"data\":\"").nth(1).unwrap().split('"').next().unwrap().to_string();
    std::fs::write(&index, text.replace(&first, "../../secret.txt")).unwrap();
    let c = cache::load(data.path(), d.path(), "main.typ").unwrap();
    assert_eq!(c.pages[0].data, None, "un nom abîmé ne fait jamais lire un autre fichier");
    assert!(c.pages[1].data.is_some());
    std::fs::write(&index, &text[..40]).unwrap();
    assert!(cache::load(data.path(), d.path(), "main.typ").is_none());
}

#[test]
fn old_previews_leave_when_there_are_too_many() {
    let data = tempfile::tempdir().unwrap();
    for i in 0..120 {
        let p = data.path().join("apercus").join(format!("vieux{i}"));
        std::fs::create_dir_all(&p).unwrap();
        std::fs::write(p.join("index.json"), "{}").unwrap();
    }
    let d = tempfile::tempdir().unwrap();
    std::fs::write(d.path().join("main.typ"), "= A").unwrap();
    let e = Engine::new();
    assert!(compile(&e, d.path(), "main.typ") && cache::save(data.path(), &e, &d.path().to_string_lossy(), "main.typ").unwrap());
    assert_eq!(std::fs::read_dir(data.path().join("apercus")).unwrap().count(), 80);
    assert!(cache::load(data.path(), d.path(), "main.typ").is_some());
}

#[test]
fn double_click_finds_the_project_of_a_file() {
    let t = tempfile::tempdir().unwrap();
    let home = t.path().join("maison");
    let (docs, these, seul) = (home.join("Documents"), home.join("Documents/these"), home.join("Documents/notes"));
    std::fs::create_dir_all(these.join("chapitres")).unwrap();
    std::fs::create_dir_all(these.join(".git")).unwrap();
    std::fs::create_dir_all(home.join(".git")).unwrap(); // a home folder tracked by Git is not a project
    std::fs::create_dir_all(&seul).unwrap();
    let (chap, note, loose) = (these.join("chapitres/un.typ"), seul.join("a.typ"), docs.join("lettre.typ"));
    for f in [&chap, &note, &loose] {
        std::fs::write(f, "= Salut").unwrap();
    }
    let wide = [home.clone(), docs.clone()];
    let of = |f: &PathBuf, known: &[PathBuf]| project::project_of(f, known, &wide).unwrap();
    assert_eq!(of(&chap, &[]), (these.clone(), "chapitres/un.typ".to_string()));
    assert_eq!(of(&note, &[]), (seul.clone(), "a.typ".to_string()));
    // Project already known: the one closest to the file wins.
    assert_eq!(of(&note, &[docs.clone(), seul.clone()]), (seul.clone(), "a.typ".to_string()));
    assert_eq!(of(&note, std::slice::from_ref(&docs)), (docs.clone(), "notes/a.typ".to_string()));
    let (root, _) = of(&loose, &[]);
    assert!(project::too_wide(&root, &wide), "posé dans Documents : l'interface demande");
    assert!(!project::too_wide(&these, &wide));
    assert!(project::project_of(&docs.join("absent.typ"), &[], &wide).is_none());

    let parent = t.path().join("Typhiv");
    let a = project::project_from_file(&parent, &loose).unwrap();
    let b = project::project_from_file(&parent, &loose).unwrap();
    assert_eq!((a.file_name().unwrap().to_str(), b.file_name().unwrap().to_str()), (Some("lettre"), Some("lettre 2")));
    assert_eq!(std::fs::read_to_string(b.join("main.typ")).unwrap(), "= Salut");
    assert!(loose.is_file());
}

/// First slide in steps: the kept preview and the cover show the complete slide.
#[test]
fn kept_preview_of_a_slide_in_steps_is_complete() {
    let (d, data) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let body = |first: &str| format!("#import \"diapo.typ\": *\n#set page(width: 200pt, height: 150pt)\n{first}");
    std::fs::write(d.path().join("diapo.typ"), typhive_core::slides::DIAPO_TYP).unwrap();
    let root = d.path().to_string_lossy().to_string();
    let cover = |text: String| {
        std::fs::write(d.path().join("main.typ"), text).unwrap();
        let e = Engine::new();
        assert!(compile(&e, d.path(), "main.typ") && cache::save(data.path(), &e, &root, "main.typ").unwrap());
        cache::cards(data.path(), &[d.path().to_path_buf()])[0].cover.clone().unwrap()
    };
    let whole = cover(body("- un\n- deux"));
    assert_eq!(cover(body("#pas-a-pas[- un\n#apparait(2)[- deux]]")), whole);
    let c = cache::load(data.path(), d.path(), "main.typ").unwrap();
    assert_eq!(c.pages.iter().map(|p| (p.folded, p.data.is_some())).collect::<Vec<_>>(), [(true, false), (false, true)]);
}
