//! Corbeille d'un projet. Sous Windows, l'essai se fait avec la VRAIE corbeille, sur des fichiers créés ici (et retirés à la fin).
use std::path::Path;
use typhive_core::recycle::*;

#[test]
fn only_what_was_in_the_project_is_seen() {
    let r = Path::new("/a/Projet");
    assert_eq!(inside(r, Path::new("/a/Projet/ch/x.typ")).as_deref(), Some("ch/x.typ"));
    for other in ["/a/Projet", "/a/Projet2/x.typ", "/a/x.typ", "/a/Projet/../x.typ"] {
        assert_eq!(inside(r, Path::new(other)), None, "{other}");
    }
    assert_eq!(inside(Path::new(""), Path::new("/a/x")), None);
    if cfg!(windows) {
        assert_eq!(inside(Path::new(r"\\?\C:\Docs\É"), Path::new(r"c:\docs\é\X.typ")).as_deref(), Some("X.typ"));
    }
}

#[cfg(windows)]
#[test]
fn real_windows_bin_gives_files_back() {
    let d = tempfile::tempdir().unwrap();
    let (a, b) = (d.path().join("Projet été"), d.path().join("Autre"));
    std::fs::create_dir_all(a.join("ch")).unwrap();
    std::fs::create_dir_all(&b).unwrap();
    for (f, t) in [(a.join("ch/intro.typ"), "= Intro"), (a.join("main.typ"), "un"), (b.join("autre.typ"), "x")] {
        std::fs::write(&f, t).unwrap();
        delete(&f).unwrap();
        assert!(!f.exists());
    }
    let names = |l: &[Trashed]| { let mut v: Vec<_> = l.iter().map(|t| t.rel.clone()).collect(); v.sort(); v };
    let l = list(&a).unwrap();
    assert_eq!(names(&l), ["ch/intro.typ", "main.typ"], "rien d'un autre dossier");
    assert!(l.iter().all(|t| t.deleted > 1_700_000_000));
    let id = |rel: &str| l.iter().find(|t| t.rel == rel).unwrap().id.clone();
    let other = list(&b).unwrap()[0].id.clone();

    // Page Corbeille : plusieurs projets d'un coup ; un projet rangé dans un autre garde les siens, un dossier disparu ne donne rien.
    let many = lists(&[a.clone(), a.join("ch"), b.clone(), d.path().join("absent")]).unwrap();
    assert_eq!(many.iter().map(|l| names(l)).collect::<Vec<_>>(), [vec!["main.typ"], vec!["intro.typ"], vec!["autre.typ"], vec![]]);

    // Le dossier d'origine n'existe plus : il est refait.
    std::fs::remove_dir_all(a.join("ch")).unwrap();
    assert_eq!(restore(&a, &id("ch/intro.typ")).unwrap(), "ch/intro.typ");
    assert_eq!(std::fs::read_to_string(a.join("ch/intro.typ")).unwrap(), "= Intro");
    // Un fichier du même nom est revenu entre-temps : jamais écrasé.
    std::fs::write(a.join("main.typ"), "nouveau").unwrap();
    assert!(restore(&a, &id("main.typ")).unwrap_err().to_string().contains("existe déjà"));
    assert_eq!(std::fs::read_to_string(a.join("main.typ")).unwrap(), "nouveau");
    // Un élément d'un autre dossier : ni remis, ni supprimé.
    assert!(restore(&a, &other).is_err());
    assert_eq!(purge(&a, &[other.clone()]).unwrap(), 0);
    assert_eq!(list(&b).unwrap().len(), 1);

    assert_eq!(purge(&a, &[id("main.typ")]).unwrap(), 1);
    assert!(list(&a).unwrap().is_empty());
    assert_eq!(purge(&b, &[other]).unwrap(), 1);
}

#[cfg(windows)]
#[test]
fn a_deleted_folder_comes_back_with_everything_inside() {
    let d = tempfile::tempdir().unwrap();
    let p = d.path().join("Projet");
    std::fs::create_dir_all(p.join("images/été")).unwrap();
    std::fs::write(p.join("images/a.txt"), "a").unwrap();
    std::fs::write(p.join("images/été/b.txt"), "b").unwrap();
    delete(&p.join("images")).unwrap();
    assert!(!p.join("images").exists());
    let l = lists(&[p.clone()]).unwrap().remove(0);
    // Une seule ligne pour le dossier, pas une par fichier.
    assert_eq!(l.iter().map(|t| t.rel.as_str()).collect::<Vec<_>>(), ["images"]);
    assert_eq!(restore(&p, &l[0].id).unwrap(), "images");
    assert_eq!(std::fs::read_to_string(p.join("images/a.txt")).unwrap(), "a");
    assert_eq!(std::fs::read_to_string(p.join("images/été/b.txt")).unwrap(), "b");
    delete(&p.join("images")).unwrap();
    let id = list(&p).unwrap()[0].id.clone();
    assert_eq!(purge(&p, &[id]).unwrap(), 1);
    assert!(list(&p).unwrap().is_empty());
}

/// Le souci vu par l'utilisateur en décembre 2026 : un projet supprimé en entier n'apparaissait nulle part dans Typhiv.
#[cfg(windows)]
#[test]
fn a_whole_deleted_project_is_seen_and_comes_back() {
    let d = tempfile::tempdir().unwrap();
    let base = std::fs::canonicalize(d.path()).unwrap();
    let base = std::path::PathBuf::from(base.to_string_lossy().trim_start_matches(r"\\?\"));
    let (p, photos, known) = (base.join("Thèse été"), base.join("Photos"), base.join("Connu"));
    std::fs::create_dir_all(p.join("chapitres")).unwrap();
    std::fs::write(p.join("rapport.typ"), "= Rapport").unwrap();
    std::fs::write(p.join("chapitres/un.typ"), "= Un").unwrap();
    // Avec un vrai historique Git : ses fichiers sont en lecture seule, ce qui pourrait bloquer la suppression.
    std::fs::create_dir_all(p.join(".git/objects/ab")).unwrap();
    let ro = p.join(".git/objects/ab/cd");
    std::fs::write(&ro, "x").unwrap();
    let mut perm = std::fs::metadata(&ro).unwrap().permissions();
    perm.set_readonly(true);
    std::fs::set_permissions(&ro, perm).unwrap();
    std::fs::create_dir_all(&photos).unwrap();
    std::fs::write(photos.join("a.jpg"), "x").unwrap();
    std::fs::create_dir_all(known.join("ch")).unwrap();
    std::fs::write(known.join("ch/x.typ"), "x").unwrap();

    delete_project(&p).unwrap();
    delete(&photos).unwrap();
    delete(&known.join("ch")).unwrap();
    assert!(!p.exists());

    // Seulement ce qui vient d'ici : la vraie corbeille de l'ordinateur peut contenir autre chose.
    let mine = |k: &[std::path::PathBuf]| projects(k).unwrap().into_iter().filter(|t| inside(&base, Path::new(&t.rel)).is_some()).collect::<Vec<_>>();
    let l = mine(&[known.clone()]);
    assert_eq!(l.iter().map(|t| t.rel.clone()).collect::<Vec<_>>(), [p.to_string_lossy()], "ni les photos, ni le dossier d'un projet connu");
    assert!(l[0].deleted > 1_700_000_000);

    // Un dossier du même nom existe : jamais écrasé.
    std::fs::create_dir_all(&p).unwrap();
    assert!(restore_project(&l[0].id).unwrap_err().to_string().contains("existe déjà"));
    std::fs::remove_dir(&p).unwrap();
    assert_eq!(restore_project(&l[0].id).unwrap(), p.to_string_lossy());
    assert_eq!(std::fs::read_to_string(p.join("rapport.typ")).unwrap(), "= Rapport");
    assert_eq!(std::fs::read_to_string(p.join("chapitres/un.typ")).unwrap(), "= Un");
    assert!(ro.exists());
    assert!(restore_project(&l[0].id).is_err(), "déjà remis");

    // Un dossier de la corbeille qui n'est pas un projet ne peut pas être effacé par là.
    let pid = list(&base).unwrap().into_iter().find(|t| t.rel == "Photos").unwrap().id;
    assert!(purge_project(&pid).is_err());
    assert_eq!(purge(&base, &[pid]).unwrap(), 1);

    delete_project(&p).unwrap();
    for t in mine(&[]) { purge_project(&t.id).unwrap(); }
    assert!(mine(&[]).is_empty());
}
