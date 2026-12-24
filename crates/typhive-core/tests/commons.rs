// Fichiers communs d'une équipe, contre un GitHub imité (jamais contre le vrai), et leurs copies dans de vrais dossiers.
mod hub;

use hub::{start, Tree};
use std::path::{Path, PathBuf};
use typhive_core::commons::{self, LinkState};
use typhive_core::github::GitHub;
use typhive_core::project;
use typhive_core::team_templates::Place;

struct Pc {
    gh: GitHub,
    who: &'static str,
    data: tempfile::TempDir,
    files: tempfile::TempDir,
}
impl Pc {
    fn new(url: &str, who: &'static str) -> Self {
        Pc { gh: GitHub::new(who).with_api(url), who, data: tempfile::tempdir().unwrap(), files: tempfile::tempdir().unwrap() }
    }
    fn at<'a>(&'a self, sub: Option<&'a str>) -> Place<'a> {
        Place { org: "labo", sub, who: self.who }
    }
    fn file(&self, name: &str, bytes: &[u8]) -> PathBuf {
        let p = self.files.path().join(name);
        std::fs::write(&p, bytes).unwrap();
        p
    }
    async fn add(&self, sub: Option<&str>, list: &[(&str, &[u8])]) -> Result<(), String> {
        let paths: Vec<_> = list.iter().map(|(n, b)| self.file(n, b)).collect();
        commons::add(&self.gh, self.data.path(), &self.at(sub), &paths).await.map_err(|e| e.to_string())
    }
    async fn refresh(&self, sub: Option<&str>) {
        commons::refresh(&self.gh, self.data.path(), "labo", sub, None).await.unwrap()
    }
    fn names(&self, sub: Option<&str>) -> Vec<String> {
        commons::list(self.data.path(), "labo", sub).into_iter().map(|f| f.name).collect()
    }
    fn take(&self, root: &Path, names: &[&str]) -> Result<Vec<String>, String> {
        commons::use_in(self.data.path(), root, "labo", None, &names.iter().map(|n| n.to_string()).collect::<Vec<_>>()).map_err(|e| e.to_string())
    }
    fn states(&self, root: &Path) -> Vec<(String, LinkState)> {
        commons::status(self.data.path(), root).into_iter().map(|l| (l.path, l.state)).collect()
    }
}

const PNG: &[u8] = &[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0xfe, 0, 1];

fn project() -> tempfile::TempDir {
    let d = tempfile::tempdir().unwrap();
    std::fs::write(d.path().join("main.typ"), "#image(\"communs/logo.png\")").unwrap();
    d
}
fn read(root: &Path, rel: &str) -> Vec<u8> {
    std::fs::read(root.join(rel)).unwrap()
}

#[tokio::test]
async fn a_shared_logo_is_copied_then_updated_everywhere_when_the_original_changes() {
    let (url, _hub) = start();
    let (lea, malik, p) = (Pc::new(&url, "lea"), Pc::new(&url, "malik"), project());
    lea.add(None, &[("logo.png", PNG), ("biblio.bib", b"@book{a}\n")]).await.unwrap();
    assert_eq!(lea.names(None), ["biblio.bib", "logo.png"]);
    malik.refresh(None).await;
    assert_eq!(malik.take(p.path(), &["logo.png", "biblio.bib"]).unwrap(), ["communs/logo.png", "communs/biblio.bib"]);
    assert_eq!(read(p.path(), "communs/logo.png"), PNG, "une image arrive intacte");
    assert_eq!(malik.states(p.path()), [("communs/biblio.bib".into(), LinkState::Same), ("communs/logo.png".into(), LinkState::Same)]);

    let neuf = [PNG, b"neuf"].concat();
    lea.add(None, &[("logo.png", &neuf)]).await.unwrap();
    assert_eq!(malik.states(p.path())[1].1, LinkState::Same, "rien n'est annoncé avant d'avoir relu GitHub");
    malik.refresh(None).await;
    assert_eq!(malik.states(p.path())[1].1, LinkState::Outdated);
    assert_eq!(read(p.path(), "communs/logo.png"), PNG, "jamais changé tout seul");
    let after = commons::update(malik.data.path(), p.path(), &["communs/logo.png".into()]).unwrap();
    assert!(after.iter().all(|l| l.state == LinkState::Same));
    assert_eq!(read(p.path(), "communs/logo.png"), neuf);
    assert_eq!(std::fs::read_dir(p.path().join("communs")).unwrap().count(), 2, "aucune copie en trop");
}

#[tokio::test]
async fn a_copy_changed_in_the_project_is_never_lost() {
    let (url, _hub) = start();
    let (lea, p) = (Pc::new(&url, "lea"), project());
    lea.add(None, &[("couleurs.typ", b"#let bleu = blue\n")]).await.unwrap();
    lea.take(p.path(), &["couleurs.typ"]).unwrap();
    // Git sous Windows change les fins de ligne : ce n'est pas une retouche.
    std::fs::write(p.path().join("communs/couleurs.typ"), "#let bleu = blue\r\n").unwrap();
    assert_eq!(lea.states(p.path())[0].1, LinkState::Same);
    std::fs::write(p.path().join("communs/couleurs.typ"), "#let bleu = navy\n").unwrap();
    assert_eq!(lea.states(p.path())[0].1, LinkState::Edited, "l'original n'a pas changé : rien à proposer");
    lea.add(None, &[("couleurs.typ", b"#let bleu = aqua\n")]).await.unwrap();
    assert_eq!(lea.states(p.path())[0].1, LinkState::Clash);
    commons::update(lea.data.path(), p.path(), &["communs/couleurs.typ".into()]).unwrap();
    assert_eq!(read(p.path(), "communs/couleurs.typ"), b"#let bleu = aqua\n");
    assert_eq!(read(p.path(), "communs/couleurs (ma version).typ"), b"#let bleu = navy\n");
    // Un collègue avait déjà mis la même chose à la main : rien à garder à côté.
    std::fs::write(p.path().join("communs/couleurs.typ"), "#let bleu = teal\n").unwrap();
    lea.add(None, &[("couleurs.typ", b"#let bleu = teal\n")]).await.unwrap();
    assert_eq!(lea.states(p.path())[0].1, LinkState::Same);
}

#[tokio::test]
async fn an_existing_file_of_the_project_is_never_replaced_silently() {
    let (url, _hub) = start();
    let (lea, p) = (Pc::new(&url, "lea"), project());
    lea.add(None, &[("a.typ", b"commun"), ("logo.png", PNG)]).await.unwrap();
    std::fs::create_dir_all(p.path().join("communs")).unwrap();
    std::fs::write(p.path().join("communs/logo.png"), "le mien").unwrap();
    let e = lea.take(p.path(), &["a.typ", "logo.png"]).unwrap_err();
    assert!(e.contains("existe déjà"), "{e}");
    assert_eq!(read(p.path(), "communs/logo.png"), b"le mien");
    assert!(!p.path().join("communs/a.typ").exists(), "tout ou rien");
    assert!(lea.take(p.path(), &["absent.png"]).is_err());
}

#[tokio::test]
async fn copies_follow_renames_can_be_released_and_are_not_doubled() {
    let (url, _hub) = start();
    let (lea, p) = (Pc::new(&url, "lea"), project());
    lea.add(None, &[("logo.png", PNG)]).await.unwrap();
    lea.take(p.path(), &["logo.png"]).unwrap();
    project::rename(p.path(), "communs", "images").unwrap();
    assert_eq!(lea.states(p.path()), [("images/logo.png".into(), LinkState::Same)]);
    assert_eq!(lea.take(p.path(), &["logo.png"]).unwrap(), ["images/logo.png"]);
    assert!(!p.path().join("communs").exists());
    // Supprimée du projet : elle n'est plus suivie, et peut être remise.
    std::fs::remove_file(p.path().join("images/logo.png")).unwrap();
    assert!(lea.states(p.path()).is_empty());
    assert_eq!(lea.take(p.path(), &["logo.png"]).unwrap(), ["communs/logo.png"]);
    assert_eq!(commons::spaces(p.path()), [("labo".to_string(), None)]);
    assert!(commons::unlink(lea.data.path(), p.path(), "communs/logo.png").unwrap().is_empty());
    assert!(p.path().join("communs/logo.png").exists(), "le fichier reste");
}

#[tokio::test]
async fn only_managers_change_them_and_a_removed_original_leaves_the_copies() {
    let (url, hub) = start();
    let (lea, malik, nora, p) = (Pc::new(&url, "lea"), Pc::new(&url, "malik"), Pc::new(&url, "nora"), project());
    lea.add(None, &[("logo.png", PNG)]).await.unwrap();
    malik.refresh(None).await;
    malik.take(p.path(), &["logo.png"]).unwrap();
    let before = hub.lock().unwrap().heads.clone();
    let e = malik.add(None, &[("logo.png", b"!")]).await.unwrap_err();
    assert!(e.contains("Seuls les administrateurs"), "{e}");
    assert!(commons::remove(&malik.gh, malik.data.path(), &malik.at(None), "logo.png").await.is_err());
    assert_eq!(hub.lock().unwrap().heads, before);
    nora.add(Some("redaction"), &[("signature.svg", b"<svg/>")]).await.unwrap();
    assert_eq!((nora.names(Some("redaction")), nora.names(None).len()), (vec!["signature.svg".to_string()], 0));

    commons::remove(&lea.gh, lea.data.path(), &lea.at(None), "logo.png").await.unwrap();
    malik.refresh(None).await;
    assert!(malik.names(None).is_empty());
    assert_eq!(malik.states(p.path())[0].1, LinkState::Gone);
    assert_eq!(read(p.path(), "communs/logo.png"), PNG);
    assert!(commons::update(malik.data.path(), p.path(), &["communs/logo.png".into()]).is_err());
}

#[tokio::test]
async fn the_rest_of_the_space_is_untouched_and_case_never_makes_two_files() {
    let (url, hub) = start();
    hub.lock().unwrap().commit("typhive-equipe", Tree::from([("rappels.json".into(), b"[1]".to_vec()), ("modeles/a/main.typ".into(), b"m".to_vec()), ("communs/dossier/x.png".into(), b"x".to_vec())]));
    let lea = Pc::new(&url, "lea");
    lea.add(None, &[("Logo.png", PNG)]).await.unwrap();
    assert_eq!(lea.names(None), ["Logo.png"], "un sous-dossier fait à la main est ignoré");
    hub.lock().unwrap().rival = Some(("rappels.json", "[42]"));
    lea.add(None, &[("logo.png", b"v2")]).await.unwrap();
    assert_eq!(lea.names(None), ["logo.png"]);
    let t = hub.lock().unwrap().at("typhive-equipe", "main").unwrap();
    assert_eq!((t["rappels.json"].as_slice(), t["modeles/a/main.typ"].as_slice()), (&b"[42]"[..], &b"m"[..]));
}

#[tokio::test]
async fn bad_files_are_refused_before_anything_is_sent_and_offline_keeps_the_last_copy() {
    let (url, hub) = start();
    let (lea, p) = (Pc::new(&url, "lea"), project());
    let big = lea.file("gros.png", &vec![0u8; commons::MAX_FILE + 1]);
    for (src, want) in [(vec![], "Aucun fichier"), (vec![big], "trop lourd"), (vec![PathBuf::from("/absent/x.png")], "n'existe pas"), (vec![lea.files.path().to_path_buf()], "")] {
        let e = commons::add(&lea.gh, lea.data.path(), &lea.at(None), &src).await.unwrap_err().to_string();
        assert!(e.contains(want), "{e}");
    }
    assert!(hub.lock().unwrap().log.is_empty(), "GitHub n'a même pas été interrogé");
    lea.add(None, &[("logo.png", PNG)]).await.unwrap();
    let offline = GitHub::new("lea").with_api("http://127.0.0.1:9");
    assert!(commons::refresh(&offline, lea.data.path(), "labo", None, None).await.is_err());
    assert_eq!(lea.take(p.path(), &["logo.png"]).unwrap().len(), 1, "utilisable hors ligne");
    // Un collègue sans accès à l'équipe : rien d'alarmant.
    let other = Pc::new(&url, "zoe");
    assert_eq!(other.states(p.path())[0].1, LinkState::Unknown);
}
