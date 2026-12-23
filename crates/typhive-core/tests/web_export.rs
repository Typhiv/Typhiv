//! Export « Présentation web » : contenu du dossier, taille annoncée, vidéos absentes, rien de remplacé.
use std::collections::HashMap;
use std::path::Path;

use typhive_core::engine::{CompileRequest, Engine};
use typhive_core::slides;
use typhive_core::video::*;
use typhive_core::web_export::{export, WebExport};

const DOC: &str = r#"#import "video.typ": video
#import "diapo.typ": *
#set page(width: 400pt, height: 225pt, margin: 20pt)
#notes[Note secrète]
= Survol </script><b>
#pas-a-pas[
  #video("Vidéo d'été.mp4", height: 90pt)
  #apparait(2)[Deux]
]
#pagebreak()
#video("https://youtu.be/dQw4w9WgXcQ", height: 90pt)
#pagebreak()
#video("perdue.mp4", height: 90pt)
"#;

struct Pc {
    d: tempfile::TempDir,
}
impl Pc {
    fn new(doc: &str) -> Self {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("projet");
        std::fs::create_dir_all(&p).unwrap();
        std::fs::create_dir_all(d.path().join("cle usb")).unwrap();
        for (f, s) in [("main.typ", doc), ("video.typ", slides::VIDEO_TYP), ("diapo.typ", slides::DIAPO_TYP)] {
            std::fs::write(p.join(f), s).unwrap();
        }
        // Début d'un vrai MP4, puis plus d'un morceau de lecture : la copie se fait en plusieurs fois.
        let mut v = b"\0\0\0\x18ftypisom\0\0\0\0isommp42".to_vec();
        v.extend((0..5_000_000u32).map(|i| (i % 251) as u8));
        std::fs::write(p.join("Vidéo d'été.mp4"), v).unwrap();
        Self { d }
    }
    fn run(&self, into: Option<&Path>, name: &str) -> typhive_core::Result<WebExport> {
        let root = self.d.path().join("projet");
        let req = CompileRequest { root: root.to_string_lossy().into(), main: "main.typ".into(), overlay: HashMap::new() };
        let places = Places { desktop: None, documents: None, videos: None, downloads: None, onedrive: vec![] };
        let perms = Permissions::new(&self.d.path().join("reglages"));
        let texts = HashMap::from([("open".to_string(), "Ouvrir </script>".to_string())]);
        export(&Engine::new(), &req, &Videos { root: &root, places: &places, permissions: &perms }, into, name, "fr", &texts)
    }
}

fn size(dir: &Path) -> u64 {
    std::fs::read_dir(dir).unwrap().map(|e| { let e = e.unwrap(); if e.path().is_dir() { size(&e.path()) } else { e.metadata().unwrap().len() } }).sum()
}

#[test]
fn dossier_complet_et_taille_annoncee_exacte() {
    let pc = Pc::new(DOC);
    let plan = pc.run(None, "Ma présentation").unwrap();
    let usb = pc.d.path().join("cle usb");
    assert_eq!(std::fs::read_dir(&usb).unwrap().count(), 0, "le calcul de la taille n'écrit rien");
    let done = pc.run(Some(&usb), "Ma présentation").unwrap();
    let dir = usb.join("Ma présentation");
    assert_eq!(done.file.as_deref(), dir.join("presentation.html").to_str());
    assert_eq!((plan.bytes, done.bytes), (size(&dir), size(&dir)));
    assert_eq!(done.pages, 4);
    assert_eq!(done.videos.iter().map(|v| v.state).collect::<Vec<_>>(), [State::Ready, State::Web, State::Missing]);
    let copy = std::fs::read(dir.join("videos/1-Video-d-ete.mp4")).unwrap();
    assert!(copy == std::fs::read(pc.d.path().join("projet/Vidéo d'été.mp4")).unwrap(), "copie identique");
    for k in 1..=4 {
        assert!(std::fs::read_to_string(dir.join(format!("pages/{k}.svg"))).unwrap().starts_with("<svg"));
    }
}

#[test]
fn la_page_se_suffit_a_elle_meme_et_ne_dit_pas_les_notes() {
    let pc = Pc::new(DOC);
    let usb = pc.d.path().join("cle usb");
    let html = std::fs::read_to_string(pc.run(Some(&usb), "A <b> & B").unwrap().file.unwrap()).unwrap();
    assert!(!html.contains("Note secrète"));
    assert_eq!(html.matches("</script>").count(), 2, "un texte ne ferme pas la balise");
    assert!(html.contains("<title>A &lt;b&gt; &amp; B</title>") && html.contains("<html lang=\"fr\">"));
    assert!(!html.contains("src=\"http") && !html.contains("__"), "rien ne vient d'internet, tout est rempli");
    let a = html.find("id=\"data\">").unwrap() + 10;
    let data: serde_json::Value = serde_json::from_str(&html[a..a + html[a..].find("</script>").unwrap()]).unwrap();
    let p = data["pages"].as_array().unwrap();
    assert_eq!(p[0]["group"], p[1]["group"]);
    assert!(p[0]["group"].is_string() && p[2]["group"].is_null());
    assert_eq!(p[1]["videos"][0]["file"], "videos/1-Video-d-ete.mp4");
    assert!(p[2]["videos"][0]["file"].is_null() && p[2]["videos"][0]["web"] == true);
    assert!(p[3]["videos"][0]["file"].is_null() && p[3]["videos"][0]["web"] == false);
}

#[test]
fn un_dossier_existant_n_est_jamais_touche() {
    let pc = Pc::new(DOC);
    let usb = pc.d.path().join("cle usb");
    std::fs::create_dir(usb.join("Exposé")).unwrap();
    std::fs::write(usb.join("Exposé/a moi.txt"), "x").unwrap();
    let f = pc.run(Some(&usb), "Exposé").unwrap().file.unwrap();
    assert!(Path::new(&f).starts_with(usb.join("Exposé (2)")));
    assert_eq!(std::fs::read_dir(usb.join("Exposé")).unwrap().count(), 1);
    assert!(pc.run(Some(&usb), "../..\\x").unwrap().file.unwrap().contains("cle usb"), "le nom ne fait pas sortir du dossier choisi");
}

#[test]
fn document_en_erreur_rien_n_est_ecrit() {
    let pc = Pc::new("#inconnu()");
    let usb = pc.d.path().join("cle usb");
    assert!(pc.run(Some(&usb), "x").is_err());
    assert_eq!(std::fs::read_dir(&usb).unwrap().count(), 0);
}
