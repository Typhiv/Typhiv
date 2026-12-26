use typhive_core::backup::*;

#[test]
fn backs_up_only_changes_and_restores() {
    let data = tempfile::tempdir().unwrap();
    let proj = tempfile::tempdir().unwrap();
    let r = proj.path();
    std::fs::write(r.join("main.typ"), "v1").unwrap();
    assert!(create(data.path(), r).unwrap().is_some());
    assert!(create(data.path(), r).unwrap().is_none(), "rien n'a changé");
    std::fs::write(r.join("main.typ"), "version deux plus longue").unwrap();
    std::fs::write(r.join("extra.typ"), "x").unwrap();
    assert!(create(data.path(), r).unwrap().is_some());
    let l = list(data.path(), r);
    assert_eq!(l.len(), 2);
    let oldest = l.last().unwrap().id.clone();
    restore(data.path(), r, &oldest).unwrap();
    assert_eq!(std::fs::read_to_string(r.join("main.typ")).unwrap(), "v1");
    assert!(!r.join("extra.typ").exists());
    assert!(list(data.path(), r).len() >= 3, "l'état d'avant restauration est gardé");
    assert!(restore(data.path(), r, "../x").is_err());
}

/// Full list (20 backups): restoring the oldest works, even if the backup of the current state, made
/// just before, removes it from the list; and the state before the restore really is kept.
#[test]
fn restaurer_la_plus_ancienne_quand_la_liste_est_pleine() {
    let data = tempfile::tempdir().unwrap();
    let proj = tempfile::tempdir().unwrap();
    let r = proj.path();
    for i in 0..KEEP {
        std::fs::write(r.join("main.typ"), format!("état numéro {i} {}", "x".repeat(i))).unwrap();
        assert!(create(data.path(), r).unwrap().is_some());
    }
    let l = list(data.path(), r);
    assert_eq!(l.len(), KEEP);
    let oldest = l.last().unwrap().id.clone();
    std::fs::write(r.join("main.typ"), "travail du jour").unwrap();
    restore(data.path(), r, &oldest).unwrap();
    assert_eq!(std::fs::read_to_string(r.join("main.typ")).unwrap(), "état numéro 0 ");
    let after = list(data.path(), r);
    assert_eq!(after.len(), KEEP);
    // The most recent backup is the state before the restore: one can go back
    restore(data.path(), r, &after[0].id).unwrap();
    assert_eq!(std::fs::read_to_string(r.join("main.typ")).unwrap(), "travail du jour");
}

/// History of a file: one line per different text, at the date when this text appeared, without writing anything in the
/// project.
#[test]
fn versions_d_un_fichier_dans_les_sauvegardes() {
    let (data, dir) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let (data, root) = (data.path(), dir.path());
    let put = |name: &str, text: &str| {
        std::fs::create_dir_all(root.join(name).parent().unwrap()).unwrap();
        std::fs::write(root.join(name), text).unwrap();
        create(data, root).unwrap().expect("sauvegarde faite");
    };
    put("main.typ", "= Un");
    put("parties/a.typ", "Été 😀");
    put("main.typ", "= Deux");
    put("autre.typ", "x");
    let of = |p: &str| versions_of(data, root, p).unwrap().into_iter().map(|v| v.text).collect::<Vec<_>>();
    assert_eq!(of("main.typ"), ["= Deux", "= Un"]);
    assert_eq!(of("parties/a.typ"), ["Été 😀"]);
    assert_eq!(of("parties\\a.typ"), ["Été 😀"]);
    assert!(of("jamais.typ").is_empty());
    let all = list(data, root);
    assert_eq!(versions_of(data, root, "main.typ").unwrap()[0].id, all[1].id, "le texte est apparu avec la troisième sauvegarde");
    std::fs::write(data.join("backups").read_dir().unwrap().next().unwrap().unwrap().path().join("99-s000-abcd.zip"), b"abime").unwrap();
    assert_eq!(of("main.typ"), ["= Deux", "= Un"], "une archive illisible est ignorée");
}
