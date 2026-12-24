// Modèles d'une équipe ou d'une sous-équipe, contre un GitHub imité qui garde vraiment ses fichiers et ses versions
// (jamais contre le vrai GitHub).
mod hub;

use hub::{start, Tree};
use typhive_core::github::GitHub;
use typhive_core::team_templates::{self, copy_to_mine, list, refresh, remove, save, Content, Place, MAX_FILE, MAX_FILES};
use typhive_core::templates::{self, Files};

fn files(list: &[(&str, &[u8])]) -> Files {
    list.iter().map(|(p, b)| (p.to_string(), b.to_vec())).collect()
}
fn content(list: &[(&str, &[u8])]) -> Option<Content> {
    Some(Content { files: files(list), preview: None })
}

/// Une personne et son ordinateur.
struct Pc {
    gh: GitHub,
    who: &'static str,
    data: tempfile::TempDir,
}
impl Pc {
    fn new(url: &str, who: &'static str) -> Self {
        Pc { gh: GitHub::new(who).with_api(url), who, data: tempfile::tempdir().unwrap() }
    }
    fn at<'a>(&'a self, sub: Option<&'a str>) -> Place<'a> {
        Place { org: "labo", sub, who: self.who }
    }
    async fn add(&self, sub: Option<&str>, name: &str, c: &[(&str, &[u8])]) -> Result<(), String> {
        save(&self.gh, self.data.path(), &self.at(sub), None, name, "desc", content(c)).await.map_err(|e| e.to_string())
    }
    async fn manages(&self, sub: Option<&str>) -> bool {
        team_templates::manages(&self.gh, "labo", sub, self.who).await.unwrap()
    }
    async fn refresh(&self, sub: Option<&str>) {
        refresh(&self.gh, self.data.path(), "labo", sub, None).await.unwrap()
    }
    fn names(&self, sub: Option<&str>) -> Vec<String> {
        list(self.data.path(), "labo", sub, "labo").into_iter().map(|t| t.name).collect()
    }
    fn id(&self, sub: Option<&str>, name: &str) -> String {
        list(self.data.path(), "labo", sub, "labo").into_iter().find(|t| t.name == name).unwrap().id
    }
    fn files(&self, id: &str) -> Files {
        team_templates::files(self.data.path(), id).unwrap()
    }
}

const PNG: &[u8] = &[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0xfe, 0, 1];

#[tokio::test]
async fn an_administrator_shares_a_template_and_a_colleague_creates_a_project_with_it() {
    let (url, _hub) = start();
    let (lea, malik) = (Pc::new(&url, "lea"), Pc::new(&url, "malik"));
    let c = Content { files: files(&[("main.typ", b"= {{name}}\n"), ("images/logo.png", PNG)]), preview: Some(PNG.to_vec()) };
    save(&lea.gh, lea.data.path(), &lea.at(None), None, "  Rapport de stage ", "Avec le logo", Some(c)).await.unwrap();
    assert_eq!(lea.names(None), ["Rapport de stage"], "visible tout de suite chez la personne qui l'ajoute");

    assert!(malik.names(None).is_empty());
    malik.refresh(None).await;
    let t = list(malik.data.path(), "labo", None, "labo").remove(0);
    assert_eq!((t.id.as_str(), t.description.as_str(), t.author.as_deref(), t.source.as_str()), ("team:labo/typhive-equipe:rapport-de-stage", "Avec le logo", Some("lea"), "labo"));
    assert!(t.preview.unwrap().starts_with("data:image/png;base64,"));

    // Créer un projet ne demande rien à GitHub : le modèle est sur l'ordinateur.
    let out = tempfile::tempdir().unwrap();
    let p = templates::instantiate(malik.data.path(), &t.id, out.path(), "Mon stage").unwrap();
    assert_eq!(std::fs::read_to_string(p.join("main.typ")).unwrap(), "= Mon stage\n");
    assert_eq!(std::fs::read(p.join("images/logo.png")).unwrap(), PNG, "une image arrive intacte");
    assert!(!p.join("template.json").exists() && !p.join("preview.png").exists());
}

#[tokio::test]
async fn each_subteam_has_its_own_templates_in_its_own_private_repo() {
    let (url, hub) = start();
    let lea = Pc::new(&url, "lea");
    lea.add(None, "Pour tous", &[("main.typ", b"a")]).await.unwrap();
    lea.add(Some("redaction"), "Interne", &[("main.typ", b"b")]).await.unwrap();
    assert_eq!((lea.names(None), lea.names(Some("redaction"))), (vec!["Pour tous".to_string()], vec!["Interne".to_string()]));
    assert_eq!(lea.id(Some("redaction"), "Interne"), "team:labo/typhive-equipe-redaction:interne");
    let h = hub.lock().unwrap();
    assert!(h.log.iter().any(|l| l == "PUT /orgs/labo/teams/redaction/repos/labo/typhive-equipe-redaction"), "ses membres peuvent y écrire");
    assert!(!h.at("typhive-equipe", "main").unwrap().keys().any(|p| p.contains("interne")));
}

#[tokio::test]
async fn reminders_and_other_files_of_the_space_are_left_alone() {
    let (url, hub) = start();
    hub.lock().unwrap().commit("typhive-equipe", Tree::from([("rappels.json".into(), b"[1]".to_vec())]));
    let lea = Pc::new(&url, "lea");
    lea.refresh(None).await;
    assert!(lea.names(None).is_empty(), "un espace sans modèle");
    lea.add(None, "Lettre", &[("main.typ", b"x")]).await.unwrap();
    remove(&lea.gh, lea.data.path(), &lea.at(None), &lea.id(None, "Lettre")).await.unwrap();
    assert!(lea.names(None).is_empty());
    let h = hub.lock().unwrap();
    assert_eq!(h.at("typhive-equipe", "main").unwrap(), Tree::from([("rappels.json".into(), b"[1]".to_vec())]));
    assert!(!h.log.iter().any(|l| l.starts_with("POST /orgs/")), "le dépôt existait déjà");
}

#[tokio::test]
async fn only_administrators_manage_the_templates_of_the_whole_team() {
    let (url, hub) = start();
    let (lea, malik, chef) = (Pc::new(&url, "lea"), Pc::new(&url, "malik"), Pc::new(&url, "chef"));
    lea.add(None, "Lettre", &[("main.typ", b"v1"), ("vieux.typ", b"z")]).await.unwrap();
    let id = lea.id(None, "Lettre");

    // Un simple membre s'en sert, mais n'ajoute, ne change et ne supprime rien.
    let before = hub.lock().unwrap().heads.clone();
    malik.refresh(None).await;
    assert_eq!(malik.names(None), ["Lettre"]);
    let seuls = "Seuls les administrateurs de l'équipe gèrent ses modèles";
    let e = malik.add(None, "À moi", &[("main.typ", b"!")]).await.unwrap_err();
    assert!(e.contains(seuls), "{e}");
    let e = save(&malik.gh, malik.data.path(), &malik.at(None), Some(&id), "Pirate", "", content(&[("main.typ", b"!")])).await.unwrap_err().to_string();
    assert!(e.contains(seuls), "{e}");
    assert!(remove(&malik.gh, malik.data.path(), &malik.at(None), &id).await.is_err());
    assert_eq!(hub.lock().unwrap().heads, before, "rien n'a été envoyé");
    assert_eq!((malik.manages(None).await, lea.manages(None).await), (false, true));

    // Nouveau contenu : l'ancien fichier disparaît, le dossier reste le même.
    save(&lea.gh, lea.data.path(), &lea.at(None), Some(&id), "Lettre", "neuve", content(&[("main.typ", b"v2")])).await.unwrap();
    assert_eq!(lea.files(&id), files(&[("main.typ", b"v2")]));
    // Un autre administrateur change seulement le nom : les fichiers et l'auteur restent.
    save(&chef.gh, chef.data.path(), &chef.at(None), Some(&id), "Lettre officielle", "", None).await.unwrap();
    let t = list(chef.data.path(), "labo", None, "").remove(0);
    assert_eq!((t.id.as_str(), t.name.as_str(), t.author.as_deref()), (id.as_str(), "Lettre officielle", Some("lea")));
    assert_eq!(chef.files(&id), files(&[("main.typ", b"v2")]));
    // Un modèle d'un autre espace ne se change pas en passant par celui-ci.
    assert!(remove(&chef.gh, chef.data.path(), &chef.at(Some("redaction")), &id).await.is_err());
    remove(&chef.gh, chef.data.path(), &chef.at(None), &id).await.unwrap();
    lea.refresh(None).await;
    assert!(lea.names(None).is_empty(), "retiré aussi chez les autres");
    let e = templates::instantiate(lea.data.path(), &id, lea.data.path(), "x").unwrap_err().to_string();
    assert!(e.contains("n'est plus dans l'équipe"), "{e}");
}

#[tokio::test]
async fn the_person_in_charge_of_a_subteam_manages_its_templates_and_only_those() {
    let (url, hub) = start();
    let (lea, nora, malik) = (Pc::new(&url, "lea"), Pc::new(&url, "nora"), Pc::new(&url, "malik"));
    let sub = Some("redaction");
    lea.add(sub, "Interne", &[("main.typ", b"a")]).await.unwrap();
    // Nora est responsable de la sous-équipe (pas administratrice), Malik n'en est que membre.
    nora.add(sub, "Article", &[("main.typ", b"b")]).await.unwrap();
    assert_eq!(nora.names(sub), ["Article", "Interne"]);
    remove(&nora.gh, nora.data.path(), &nora.at(sub), &nora.id(sub, "Interne")).await.unwrap();
    assert_eq!(nora.names(sub), ["Article"]);
    let e = malik.add(sub, "B", &[("main.typ", b"c")]).await.unwrap_err();
    assert!(e.contains("les responsables de la sous-équipe"), "{e}");
    assert_eq!((nora.manages(sub).await, nora.manages(None).await, nora.manages(Some("compta")).await, malik.manages(sub).await), (true, false, false, false));
    // Plus responsable : plus le droit, aussitôt.
    hub.lock().unwrap().managers.clear();
    assert!(nora.add(sub, "C", &[("main.typ", b"c")]).await.is_err());
}

#[tokio::test]
async fn a_colleague_writing_at_the_same_time_loses_nothing_and_names_never_clash() {
    let (url, hub) = start();
    let lea = Pc::new(&url, "lea");
    lea.add(None, "Lettre", &[("main.typ", b"1")]).await.unwrap();
    hub.lock().unwrap().rival = Some(("rappels.json", "[42]"));
    lea.add(None, "Lettre", &[("main.typ", b"2")]).await.unwrap();
    let t = hub.lock().unwrap().at("typhive-equipe", "main").unwrap();
    assert_eq!(t["rappels.json"], b"[42]", "le rappel du collègue est gardé");
    assert_eq!((t["modeles/lettre/main.typ"].as_slice(), t["modeles/lettre-2/main.typ"].as_slice()), (&b"1"[..], &b"2"[..]));
    assert_eq!(lea.names(None).len(), 2);
}

#[tokio::test]
async fn nothing_is_downloaded_again_when_only_reminders_changed() {
    let (url, hub) = start();
    let lea = Pc::new(&url, "lea");
    lea.add(None, "Lettre", &[("main.typ", b"1")]).await.unwrap();
    let zips = || hub.lock().unwrap().log.iter().filter(|l| l.contains("zipball")).count();
    let n = zips();
    let mut t = hub.lock().unwrap().at("typhive-equipe", "main").unwrap();
    t.insert("rappels.json".into(), b"[]".to_vec());
    hub.lock().unwrap().commit("typhive-equipe", t.clone());
    lea.refresh(None).await;
    assert_eq!(zips(), n);
    t.insert("modeles/lettre/main.typ".into(), b"change".to_vec());
    hub.lock().unwrap().commit("typhive-equipe", t);
    lea.refresh(None).await;
    assert_eq!(zips(), n + 1);
    assert_eq!(lea.files("team:labo/typhive-equipe:lettre")["main.typ"], b"change");
    // Panne de réseau : la copie reste. Plus d'accès à l'espace : elle s'en va.
    let offline = GitHub::new("lea").with_api("http://127.0.0.1:9");
    assert!(refresh(&offline, lea.data.path(), "labo", None, None).await.is_err());
    assert_eq!(lea.names(None), ["Lettre"]);
    hub.lock().unwrap().heads.clear();
    lea.refresh(None).await;
    assert!(lea.names(None).is_empty());
}

#[tokio::test]
async fn bad_content_is_refused_before_anything_is_sent_and_read_only_changes_nothing() {
    let (url, hub) = start();
    let lea = Pc::new(&url, "lea");
    for (name, c, want) in [
        ("", vec![("main.typ", &b"x"[..])], "Donnez un nom"),
        ("A", vec![], "aucun fichier"),
        ("A", vec![("../evil.typ", &b"x"[..])], "refusé"),
        ("A", vec![(".git/config", &b"x"[..])], "refusé"),
        ("A", vec![("C:/x.typ", &b"x"[..])], "refusé"),
    ] {
        let e = lea.add(None, name, &c).await.unwrap_err();
        assert!(e.contains(want), "{e}");
    }
    let big = vec![0u8; MAX_FILE + 1];
    assert!(lea.add(None, "A", &[("gros.png", &big)]).await.unwrap_err().contains("trop lourd"));
    let many: Files = (0..=MAX_FILES).map(|i| (format!("{i}.typ"), vec![])).collect();
    let e = save(&lea.gh, lea.data.path(), &lea.at(None), None, "A", "", Some(Content { files: many, preview: None })).await.unwrap_err().to_string();
    assert!(e.contains("trop de fichiers"), "{e}");
    assert!(hub.lock().unwrap().log.is_empty(), "GitHub n'a même pas été interrogé");

    hub.lock().unwrap().commit("typhive-equipe", Tree::new());
    hub.lock().unwrap().read_only = true;
    let e = lea.add(None, "A", &[("main.typ", b"x")]).await.unwrap_err();
    assert!(!e.is_empty());
    assert!(lea.names(None).is_empty());
    // Identifiants fabriqués : jamais un chemin hors du dossier des modèles.
    for id in ["team:../x:y", "team:labo/..:y", "team:labo/typhive-equipe:../y", "team:", "team:labo/typhive-equipe:absent"] {
        assert!(team_templates::files(lea.data.path(), id).is_err(), "{id}");
    }
}

#[tokio::test]
async fn a_project_becomes_a_template_without_its_history_and_a_copy_goes_to_my_templates() {
    let (url, _hub) = start();
    let lea = Pc::new(&url, "lea");
    let p = tempfile::tempdir().unwrap();
    for (f, t) in [("main.typ", "= Titre\n"), ("chapitres/un.typ", "un"), (".git/config", "secret"), (".typhive/etat.json", "{}"), ("build/a.pdf", "pdf")] {
        std::fs::create_dir_all(p.path().join(f).parent().unwrap()).unwrap();
        std::fs::write(p.path().join(f), t).unwrap();
    }
    let f = templates::project_files(p.path()).unwrap();
    assert_eq!(f.keys().map(String::as_str).collect::<Vec<_>>(), ["chapitres/un.typ", "main.typ"]);
    let image = templates::first_page(&f, &typhive_core::engine::Engine::new()).unwrap();
    assert!(image.starts_with(&PNG[..8]), "image de la première page");
    save(&lea.gh, lea.data.path(), &lea.at(None), None, "Thèse", "", Some(Content { files: f.clone(), preview: Some(image) })).await.unwrap();
    let id = lea.id(None, "Thèse");
    let a = copy_to_mine(lea.data.path(), &id).unwrap();
    let b = copy_to_mine(lea.data.path(), &id).unwrap();
    assert_ne!(a, b, "une deuxième copie ne remplace pas la première");
    assert_eq!(templates::mine_files(lea.data.path(), &a).unwrap(), f);
    assert_eq!(templates::list(lea.data.path(), &[]).iter().filter(|t| t.name == "Thèse").count(), 2);
}

#[tokio::test]
async fn sharing_and_changing_a_template_sends_only_what_changed_and_downloads_nothing_back() {
    let (url, hub) = start();
    let (lea, malik) = (Pc::new(&url, "lea"), Pc::new(&url, "malik"));
    let count = |what: &str| hub.lock().unwrap().log.iter().filter(|l| l.contains(what)).count();
    let fonts: Vec<(String, Vec<u8>)> = (0..12u8).map(|k| (format!("polices/{k}.ttf"), [PNG, &[k, 0xff]].concat())).collect();
    let mut c: Vec<(&str, &[u8])> = fonts.iter().map(|(p, b)| (p.as_str(), b.as_slice())).collect();
    c.push(("main.typ", b"= Un"));
    c.push(("vieux.typ", b"x"));
    lea.add(None, "Rapport", &c).await.unwrap();
    assert_eq!((count("/git/blobs"), count("zipball")), (12, 0), "douze polices, et rien à retélécharger");
    let id = lea.id(None, "Rapport");
    // Chaque police est arrivée avec son propre contenu (envois en parallèle).
    malik.refresh(None).await;
    assert_eq!(malik.files(&id), lea.files(&id));
    for (p, b) in &fonts {
        assert_eq!(&malik.files(&id)[p], b);
    }

    // Un texte et une police changés, un fichier enlevé, un nouveau nom : seule la police change est envoyée à part.
    let other = [PNG, &[99]].concat();
    c[3].1 = &other;
    c.retain(|(p, _)| *p != "vieux.typ");
    c.iter_mut().find(|(p, _)| *p == "main.typ").unwrap().1 = b"= Deux";
    save(&lea.gh, lea.data.path(), &lea.at(None), Some(&id), "Rapport 2026", "neuf", content(&c)).await.unwrap();
    assert_eq!(count("/git/blobs"), 13);
    assert_eq!(lea.names(None), ["Rapport 2026"]);
    malik.refresh(None).await;
    assert_eq!(malik.names(None), ["Rapport 2026"]);
    assert_eq!(malik.files(&id), lea.files(&id));
    assert_eq!((malik.files(&id)["main.typ"].as_slice(), malik.files(&id).contains_key("vieux.typ"), &malik.files(&id)["polices/3.ttf"]), (&b"= Deux"[..], false, &other));
    // La copie locale est reconnue à jour ; un collègue a changé un modèle entre-temps : elle est relue.
    let n = count("zipball");
    lea.refresh(None).await;
    assert_eq!(count("zipball"), n);
    save(&Pc::new(&url, "chef").gh, malik.data.path(), &Place { org: "labo", sub: None, who: "chef" }, None, "Lettre", "", content(&[("main.typ", b"l")])).await.unwrap();
    lea.add(None, "Affiche", &[("main.typ", b"a")]).await.unwrap();
    assert_eq!(lea.names(None), ["Affiche", "Lettre", "Rapport 2026"]);
    remove(&lea.gh, lea.data.path(), &lea.at(None), &id).await.unwrap();
    assert_eq!(lea.names(None), ["Affiche", "Lettre"]);
}

#[tokio::test]
async fn the_files_of_a_team_template_are_changed_in_a_work_folder_then_shared() {
    let (url, _hub) = start();
    let lea = Pc::new(&url, "lea");
    lea.add(None, "Rapport", &[("main.typ", b"= Un"), ("img/logo.png", PNG)]).await.unwrap();
    let (id, data) = (lea.id(None, "Rapport"), lea.data.path());
    assert!(!team_templates::started(data, &id));
    let dir = team_templates::open_work(data, &id, true).unwrap();
    assert_eq!(std::fs::read(dir.join("img/logo.png")).unwrap(), PNG);
    std::fs::write(dir.join("main.typ"), "= Deux").unwrap();
    assert!(team_templates::started(data, &id));
    assert_eq!(lea.files(&id)["main.typ"], b"= Un", "rien n'est partagé avant l'accord");
    team_templates::open_work(data, &id, true).unwrap();
    assert_eq!(std::fs::read(dir.join("main.typ")).unwrap(), b"= Deux", "reprise");
    let c = Content { files: templates::project_files(&dir).unwrap(), preview: None };
    save(&lea.gh, data, &lea.at(None), Some(&id), "Rapport", "desc", Some(c)).await.unwrap();
    assert_eq!(lea.files(&id)["main.typ"], b"= Deux");
    std::fs::write(dir.join("main.typ"), "raté").unwrap();
    team_templates::open_work(data, &id, false).unwrap();
    assert_eq!(std::fs::read(dir.join("main.typ")).unwrap(), b"= Deux", "on repart du modèle partagé");
    team_templates::drop_work(data, &id).unwrap();
    assert!(!team_templates::started(data, &id) && data.join("templates").is_dir());
    for bad in ["team:../x:y", "team:labo/r:..", "mine:x"] {
        assert!(team_templates::drop_work(data, bad).is_err() && team_templates::open_work(data, bad, true).is_err());
    }
}
