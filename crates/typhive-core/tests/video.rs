//! Vidéos d'une présentation : marque lue dans le document, recherche du fichier, accords, lecture par morceaux.
use std::collections::HashMap;
use std::path::{Path, PathBuf};

use typhive_core::engine::{CompileOutput, CompileRequest, Engine};
use typhive_core::slides;
use typhive_core::video::*;

fn compile(files: &[(&str, &str)]) -> (tempfile::TempDir, CompileOutput) {
    let d = tempfile::tempdir().unwrap();
    for (f, s) in files.iter().chain(&[("video.typ", slides::VIDEO_TYP), ("diapo.typ", slides::DIAPO_TYP)]) {
        let p = d.path().join(f);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        if !p.exists() {
            std::fs::write(p, s).unwrap();
        }
    }
    let out = Engine::new().compile(&CompileRequest { root: d.path().to_string_lossy().into(), main: "main.typ".into(), overlay: HashMap::new() });
    assert!(out.ok, "{:?}", out.diagnostics);
    (d, out)
}

fn near(a: f64, b: f64) -> bool {
    (a - b).abs() < 0.6
}

const PAGE: &str = "#import \"video.typ\": video\n#import \"diapo.typ\": *\n#set page(width: 400pt, height: 300pt, margin: 20pt)\n";

#[test]
fn place_et_options_viennent_du_document() {
    let (_d, out) = compile(&[("main.typ", &format!(
        "{PAGE}#video(\"a.mp4\")\n#pagebreak()\nRien\n#pagebreak()\n#place(top + left, dx: 10pt, dy: 30pt, video(\"bureau:PDGS/b.mp4\", width: 160pt, height: 50pt, automatique: true, boucle: true, muet: true, debut: 2, fin: 7.5))\n#place(bottom + right, video(\"c.webm\", width: 50%))"
    ))]);
    assert_eq!(out.pages.len(), 3);
    let a = &out.pages[0].mark.videos;
    assert_eq!(a.len(), 1);
    // Toute la largeur (400 − 2 × 20), en 16:9.
    assert!(near(a[0].x, 20.0) && near(a[0].y, 20.0) && near(a[0].width, 360.0) && near(a[0].height, 202.5), "{a:?}");
    assert!(!a[0].autoplay && !a[0].muted && !a[0].looped && a[0].start == 0.0 && a[0].end.is_none(), "rien ne démarre tout seul par défaut");
    assert!(out.pages[1].mark.videos.is_empty());
    let c = &out.pages[2].mark.videos;
    assert_eq!(c.iter().map(|v| v.source.as_str()).collect::<Vec<_>>(), ["bureau:PDGS/b.mp4", "c.webm"]);
    assert!(near(c[0].x, 30.0) && near(c[0].y, 50.0) && near(c[0].width, 160.0) && near(c[0].height, 50.0), "{c:?}");
    assert!(c[0].autoplay && c[0].looped && c[0].muted && c[0].start == 2.0 && c[0].end == Some(7.5));
    assert!(near(c[1].x + c[1].width, 380.0) && near(c[1].y + c[1].height, 280.0) && near(c[1].width, 180.0), "{c:?}");
}

#[test]
fn la_place_suit_un_agrandissement_et_l_image_d_apercu() {
    let svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"400\" height=\"100\"><rect width=\"400\" height=\"100\" fill=\"red\"/></svg>";
    let (_d, out) = compile(&[
        ("main.typ", &format!("{PAGE}#video(\"a.mp4\", apercu: \"img/a.svg\", width: 200pt)\n#pagebreak()\n#place(top + left, scale(50%, origin: top + left, video(\"b.mp4\", width: 200pt)))")),
        ("img/a.svg", svg),
    ]);
    let a = &out.pages[0].mark.videos[0];
    assert!(near(a.width, 200.0) && near(a.height, 50.0), "proportions de l'image : {a:?}");
    let b = &out.pages[1].mark.videos[0];
    assert!(near(b.width, 100.0) && near(b.height, 56.25), "agrandissement compris : {b:?}");
}

#[test]
fn trop_haute_pour_la_page_elle_est_reduite() {
    let (_d, out) = compile(&[("main.typ", "#import \"video.typ\": video\n#set page(width: 600pt, height: 200pt, margin: 10pt)\n#video(\"a.mp4\")")]);
    assert_eq!(out.pages.len(), 1);
    let a = &out.pages[0].mark.videos[0];
    assert!(near(a.height, 180.0) && near(a.width, 320.0), "{a:?}");
}

#[test]
fn pas_de_lecteur_avant_l_etape_ou_la_video_apparait() {
    let doc = format!("{PAGE}#pas-a-pas[\n  Un\n  #apparait(2)[#video(\"a.mp4\", height: 90pt)]\n  #apparait(3)[Trois]\n]\n#pagebreak()\n#video(\"b.mp4\", height: 50pt)");
    let sources = |out: &CompileOutput| out.pages.iter().map(|p| p.mark.videos.iter().map(|v| v.source.clone()).collect::<Vec<_>>().join(",")).collect::<Vec<_>>();
    let (_d, out) = compile(&[("main.typ", &doc)]);
    assert_eq!(sources(&out), ["", "a.mp4", "a.mp4", "b.mp4"]);
    assert_eq!(out.pages[1].mark.videos, out.pages[2].mark.videos, "même place à chaque étape : la lecture continue");
}

#[test]
fn un_ancien_projet_recoit_video_sans_perdre_ses_retouches() {
    // `diapo.typ` tel qu'il était dans la 0.5.6, retouché par l'utilisateur.
    let new_line = slides::DIAPO_TYP.lines().find(|l| l.contains("typhiv-cache")).expect("ligne qui cache une étape");
    let old = slides::DIAPO_TYP.replace(new_line.trim_end(), "    if e.montre >= k { corps } else { hide(corps) }") + "\n#let a-moi = 1\n";
    assert!(!old.contains("typhiv-cache"));
    let doc = format!("{PAGE}#pas-a-pas[Un #apparait(2)[#video(\"a.mp4\", height: 90pt)] #a-moi]");
    let (d, _) = compile(&[("main.typ", &format!("{PAGE}#a-moi")), ("diapo.typ", &old)]);
    std::fs::remove_file(d.path().join("video.typ")).unwrap();
    std::fs::write(d.path().join("main.typ"), doc).unwrap();
    assert!(slides::ensure_video(d.path()).unwrap());
    assert!(!slides::ensure_video(d.path()).unwrap(), "la deuxième fois, rien à faire");
    let text = std::fs::read_to_string(d.path().join("diapo.typ")).unwrap();
    assert!(text.contains("#let a-moi = 1") && text.contains("typhiv-cache"));
    let out = Engine::new().compile(&CompileRequest { root: d.path().to_string_lossy().into(), main: "main.typ".into(), overlay: HashMap::new() });
    assert!(out.ok, "{:?}", out.diagnostics);
    assert_eq!(out.pages.iter().map(|p| p.mark.videos.len()).collect::<Vec<_>>(), [0, 1]);
    // Un `video.typ` retouché n'est jamais écrasé.
    std::fs::write(d.path().join("video.typ"), "// à moi").unwrap();
    assert!(!slides::ensure_video(d.path()).unwrap());
    assert_eq!(std::fs::read_to_string(d.path().join("video.typ")).unwrap(), "// à moi");
}

#[test]
fn le_document_compile_et_s_exporte_sans_la_video() {
    let (d, _) = compile(&[("main.typ", &format!("{PAGE}#video(\"pas-la.mp4\")\n#video(\"https://exemple.org/v\", height: 40pt)"))]);
    let pdf = d.path().join("x.pdf");
    let req = CompileRequest { root: d.path().to_string_lossy().into(), main: "main.typ".into(), overlay: HashMap::new() };
    Engine::new().export_pdf(&req, &pdf).unwrap();
    let bytes = std::fs::read(&pdf).unwrap();
    assert!(bytes.windows(21).any(|w| w == b"https://exemple.org/v"), "le lien internet est dans le PDF");
}

// ───────────────────────── fichiers ─────────────────────────

const MP4: &[u8] = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00isommp42suite de la video";
const WEBM: &[u8] = b"\x1A\x45\xDF\xA3\x9F\x42\x86\x81\x01\x42\xF7\x81\x01\x42\x82\x84webm\x42\x87\x81\x04";

struct Pc {
    d: tempfile::TempDir,
    places: Places,
    perms: Permissions,
}

impl Pc {
    fn new() -> Self {
        let d = tempfile::tempdir().unwrap();
        let at = |s: &str| {
            let p = d.path().join(s);
            std::fs::create_dir_all(&p).unwrap();
            p
        };
        at("projet");
        let places = Places {
            desktop: Some(at("moi/OneDrive/Bureau")),
            documents: Some(at("moi/Documents")),
            videos: Some(at("moi/Vidéos")),
            downloads: Some(at("moi/Téléchargements")),
            onedrive: onedrive_folders(Some(&d.path().join("moi")), &[at("moi/OneDrive - École"), d.path().join("moi/OneDrive")]),
        };
        let perms = Permissions::new(&at("reglages"));
        Pc { d, places, perms }
    }
    fn p(&self, s: &str) -> PathBuf {
        self.d.path().join(s)
    }
    fn put(&self, s: &str, bytes: &[u8]) -> String {
        let p = self.p(s);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(&p, bytes).unwrap();
        p.to_string_lossy().replace('\\', "/")
    }
    fn on<R>(&self, f: impl FnOnce(&Videos) -> R) -> R {
        let root = self.p("projet");
        f(&Videos { root: &root, places: &self.places, permissions: &self.perms })
    }
    fn state(&self, s: &str) -> State {
        self.on(|v| v.status(s).state)
    }
}

#[test]
fn dans_le_projet_rien_a_demander() {
    let pc = Pc::new();
    pc.put("projet/videos/été à la mer.mp4", MP4);
    pc.put("projet/b.webm", WEBM);
    for s in ["videos/été à la mer.mp4", "/videos/été à la mer.mp4", "videos\\été à la mer.mp4", "b.webm"] {
        assert_eq!(pc.state(s), State::Ready, "{s}");
    }
    assert_eq!(pc.state("videos/absente.mp4"), State::Missing);
    assert!(!pc.p("reglages/videos.json").exists());
}

#[test]
fn hors_du_projet_accord_pour_ce_fichier_et_ce_projet_seulement() {
    let pc = Pc::new();
    let a = pc.put("moi/OneDrive/Bureau/PDGS/sur vol é.mp4", MP4);
    pc.put("moi/OneDrive/Bureau/PDGS/autre.mp4", MP4);
    let src = "bureau:PDGS/sur vol é.mp4";
    let st = pc.on(|v| v.status(src));
    assert_eq!(st.state, State::Ask);
    let path = st.path.unwrap();
    assert!(path.ends_with("PDGS/sur vol é.mp4"), "chemin entier montré : {path}");
    assert!(pc.on(|v| v.open(src)).is_err(), "pas ouvert sans accord");
    // Non : retenu, et toujours pas ouvert.
    assert_eq!(pc.on(|v| v.decide(src, &path, false)).unwrap().state, State::Denied);
    assert_eq!(pc.state(src), State::Denied);
    assert!(pc.on(|v| v.open(src)).is_err());
    // Oui, mais pour un autre chemin que celui qui était montré : refusé.
    assert!(pc.on(|v| v.decide(src, "C:/autre.mp4", true)).is_err());
    assert_eq!(pc.on(|v| v.decide(src, &path, true)).unwrap().state, State::Ready);
    assert!(pc.on(|v| v.open(src)).is_ok());
    assert_eq!(pc.state(&a), if cfg!(windows) || a.starts_with('/') { State::Ready } else { State::Missing }, "même fichier, écrit autrement");
    // Ni le voisin, ni un autre projet.
    assert_eq!(pc.state("bureau:PDGS/autre.mp4"), State::Ask);
    std::fs::create_dir_all(pc.p("projet2")).unwrap();
    let other = pc.p("projet2");
    assert_eq!(Videos { root: &other, places: &pc.places, permissions: &pc.perms }.status(src).state, State::Ask);
    assert_eq!(std::fs::read_dir(pc.p("projet")).unwrap().count(), 0, "rien n'est écrit dans le projet");
}

#[test]
fn raccourcis_de_l_ordinateur() {
    let pc = Pc::new();
    pc.put("moi/Documents/d.mp4", MP4);
    pc.put("moi/Vidéos/v.mp4", MP4);
    pc.put("moi/Téléchargements/t.webm", WEBM);
    pc.put("moi/OneDrive - École/Scouts/s.mp4", MP4);
    for s in ["documents:d.mp4", "Documents:/d.mp4", "videos:v.mp4", "vidéos:v.mp4", "telechargements:t.webm", "téléchargements:t.webm", "onedrive:Scouts/s.mp4", "ONEDRIVE:Scouts\\s.mp4"] {
        assert_eq!(pc.state(s), State::Ask, "{s}");
    }
    let st = pc.on(|v| v.status("onedrive:Scouts/absente.mp4"));
    assert_eq!(st.state, State::Missing);
    assert_eq!(pc.places.onedrive.len(), 2, "annoncés et trouvés, sans doublon : {:?}", pc.places.onedrive);
}

#[test]
fn meme_fichier_dans_deux_onedrive_on_demande_lequel() {
    let pc = Pc::new();
    pc.put("moi/OneDrive/Scouts/s.mp4", MP4);
    let ecole = pc.put("moi/OneDrive - École/Scouts/s.mp4", MP4);
    let st = pc.on(|v| v.status("onedrive:Scouts/s.mp4"));
    assert_eq!((st.state, st.choices.len()), (State::Choose, 2));
    assert!(pc.on(|v| v.open("onedrive:Scouts/s.mp4")).is_err());
    let st = pc.on(|v| v.link("onedrive:Scouts/s.mp4", &ecole)).unwrap();
    assert_eq!(st.state, State::Ready);
    assert!(st.path.unwrap().contains("École"));
    assert_eq!(pc.state("onedrive:Scouts/s.mp4"), State::Ready, "réponse retenue");
}

#[test]
fn faux_mp4_et_formats_refuses() {
    let pc = Pc::new();
    pc.put("projet/faux.mp4", b"MZ\x90\x00 un programme renomme en mp4, assez long");
    pc.put("projet/vide.mp4", b"");
    pc.put("projet/photo.mp4", b"\x00\x00\x00\x18ftypheic\x00\x00\x00\x00mif1heic");
    pc.put("projet/mkv.webm", b"\x1A\x45\xDF\xA3\x9F\x42\x82\x88matroska....");
    pc.put("projet/film.mov", b"\x00\x00\x00\x14ftypqt  \x00\x00\x00\x00qt  ");
    pc.put("projet/secret.txt", MP4);
    for s in ["faux.mp4", "vide.mp4", "photo.mp4", "mkv.webm", "film.mov", "secret.txt", "absent.avi", ""] {
        let st = pc.on(|v| v.status(s));
        assert_eq!(st.state, State::Refused, "{s}");
        assert!(st.message.is_some(), "{s}");
        assert!(pc.on(|v| v.open(s)).is_err(), "{s}");
    }
    // Hors du projet, un faux est refusé même autorisé, et ne peut pas être choisi.
    let f = pc.put("moi/OneDrive/Bureau/faux.mp4", b"pas une video du tout, vraiment pas");
    assert_eq!(pc.on(|v| v.decide("bureau:faux.mp4", &v.status("bureau:faux.mp4").path.unwrap(), true)).unwrap().state, State::Refused);
    assert!(pc.on(|v| v.link("bureau:faux.mp4", &f)).is_err());
    assert!(pc.on(|v| v.open_picked(&f)).is_err());
}

#[test]
fn chemins_reseau_et_adresses_refuses() {
    let pc = Pc::new();
    for s in [r"\\serveur\partage\a.mp4", "//serveur/partage/a.mp4", r"\\?\UNC\serveur\a.mp4", r"\\.\C:\a.mp4", "../dehors.mp4", "videos/../../x.mp4", "bureau:../x.mp4", "file:///C:/a.mp4", "smb://serveur/a.mp4", "ftp:a.mp4", "C:a.mp4", "a.mp4:cache", "C:/a.mp4:cache", "C://serveur/a.mp4"] {
        let st = pc.on(|v| v.status(s));
        assert_eq!(st.state, State::Refused, "{s} : {st:?}");
    }
    assert!(pc.on(|v| v.link("a.mp4", r"\\serveur\partage\a.mp4")).is_err());
    assert!(pc.on(|v| v.copy("//serveur/partage/a.mp4")).is_err());
    assert!(pc.on(|v| v.describe(r#""\\serveur\partage\a.mp4""#)).is_err());
    // Un dossier du système déplacé sur le réseau (entreprise) : refusé aussi.
    let places = Places { desktop: Some(PathBuf::from(r"\\serveur\moi\Bureau")), ..Default::default() };
    let root = pc.p("projet");
    assert_eq!(Videos { root: &root, places: &places, permissions: &pc.perms }.status("bureau:a.mp4").state, State::Refused);
}

#[test]
fn liens_internet_dont_partage_onedrive() {
    let share = |s: &str| match classify(s) { Source::Web { share } => Some(share), _ => None };
    for s in ["https://1drv.ms/v/s!abc", "https://onedrive.live.com/?id=1", "https://hesso-my.sharepoint.com/:v:/g/x", "HTTPS://1DRV.MS/x"] {
        assert_eq!(share(s), Some(true), "{s}");
    }
    for s in ["https://www.youtube.com/watch?v=x", "https://1drv.ms.exemple.net/x", "https://exemple.net/1drv.ms", "https://1drv.ms@exemple.net/x"] {
        assert_eq!(share(s), Some(false), "{s}");
    }
    assert_eq!(Pc::new().state("https://1drv.ms/v/s!abc"), State::Web);
}

/// Lien vers un dossier : jonction sous Windows (sans droit particulier), lien symbolique ailleurs.
fn link_dir(target: &Path, link: &Path) -> bool {
    #[cfg(windows)]
    {
        let w = |p: &Path| p.to_string_lossy().replace('/', "\\");
        std::process::Command::new("cmd").args(["/C", "mklink", "/J", &w(link), &w(target)]).output().is_ok_and(|o| o.status.success())
    }
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(target, link).is_ok()
    }
}

#[test]
fn un_lien_du_projet_vers_l_exterieur_montre_le_vrai_fichier() {
    let pc = Pc::new();
    pc.put("moi/prive/journal.mp4", MP4);
    assert!(link_dir(&pc.p("moi/prive"), &pc.p("projet/videos")));
    let st = pc.on(|v| v.status("videos/journal.mp4"));
    assert_eq!(st.state, State::Ask, "dans le projet en apparence seulement : {st:?}");
    assert!(st.path.unwrap().ends_with("moi/prive/journal.mp4"));
    // Et un lien vers un autre dossier du projet reste dans le projet.
    pc.put("projet/films/a.mp4", MP4);
    assert!(link_dir(&pc.p("projet/films"), &pc.p("projet/raccourci")));
    assert_eq!(pc.state("raccourci/a.mp4"), State::Ready);
}

#[test]
fn accord_perdu_si_le_lien_montre_un_autre_fichier() {
    let pc = Pc::new();
    pc.put("moi/un/a.mp4", MP4);
    pc.put("moi/deux/a.mp4", MP4);
    let link = pc.p("projet/v");
    assert!(link_dir(&pc.p("moi/un"), &link));
    let p = pc.on(|v| v.status("v/a.mp4")).path.unwrap();
    assert_eq!(pc.on(|v| v.decide("v/a.mp4", &p, true)).unwrap().state, State::Ready);
    std::fs::remove_dir(&link).or_else(|_| std::fs::remove_file(&link)).unwrap();
    assert!(link_dir(&pc.p("moi/deux"), &link));
    assert_eq!(pc.state("v/a.mp4"), State::Ask);
}

#[test]
fn video_deplacee_puis_retrouvee() {
    let pc = Pc::new();
    let old = pc.put("moi/OneDrive/Bureau/a.mp4", MP4);
    let src = "bureau:a.mp4";
    pc.on(|v| v.decide(src, &v.status(src).path.unwrap(), true)).unwrap();
    std::fs::create_dir_all(pc.p("moi/Documents/rangé")).unwrap();
    std::fs::rename(&old, pc.p("moi/Documents/rangé/a.mp4")).unwrap();
    let st = pc.on(|v| v.status(src));
    assert_eq!(st.state, State::Missing);
    assert!(st.path.unwrap().ends_with("Bureau/a.mp4"), "où elle était attendue");
    let new = pc.p("moi/Documents/rangé/a.mp4").to_string_lossy().to_string();
    assert_eq!(pc.on(|v| v.link(src, &new)).unwrap().state, State::Ready);
    // De nouveau déplacée : le document ne plante pas, elle est à retrouver.
    std::fs::remove_file(&new).unwrap();
    assert_eq!(pc.state(src), State::Missing);
}

#[test]
fn chemin_colle_depuis_windows() {
    assert_eq!(clean_input("  \"C:\\Users\\moi\\Desktop\\été 1.mp4\"  "), r"C:\Users\moi\Desktop\été 1.mp4");
    assert_eq!(clean_input("https://a.b/c"), "https://a.b/c");
    if cfg!(windows) {
        assert_eq!(clean_input("file:///C:/Users/moi/%C3%A9t%C3%A9%201.mp4"), "C:/Users/moi/été 1.mp4");
    }
    let pc = Pc::new();
    pc.put("projet/videos/dedans.mp4", MP4);
    let desk = pc.put("moi/OneDrive/Bureau/PDGS/sur vol é.mp4", MP4);
    let far = pc.put("ailleurs/x.mp4", MP4);
    let paste = |p: &str| format!("\"{}\"", if cfg!(windows) { p.replace('/', "\\") } else { p.to_string() });
    let got = pc.on(|v| v.describe(&paste(&desk))).unwrap();
    assert_eq!(got.source, "bureau:PDGS/sur vol é.mp4", "le dossier le plus proche, pas onedrive:");
    assert!(!got.inside && got.size == MP4.len() as u64);
    assert_eq!(pc.on(|v| v.describe(&paste(&pc.p("projet/videos/dedans.mp4").to_string_lossy()))).unwrap().source, "videos/dedans.mp4");
    let f = pc.on(|v| v.describe(&paste(&far))).unwrap();
    assert!(f.source.ends_with("ailleurs/x.mp4") && !f.source.contains('\\'), "{}", f.source);
    let od = pc.put("moi/OneDrive - École/o.mp4", MP4);
    assert_eq!(pc.on(|v| v.describe(&paste(&od))).unwrap().source, "onedrive:o.mp4");
    assert!(pc.on(|v| v.describe("https://youtu.be/x")).unwrap().web);
    let err = pc.on(|v| v.describe(&paste(&(far + "2.mp4")))).unwrap_err().to_string();
    assert!(err.contains("introuvable"), "{err}");
}

#[test]
fn copier_dans_le_projet() {
    let pc = Pc::new();
    let a = pc.put("moi/OneDrive/Bureau/a b.mp4", MP4);
    assert_eq!(pc.on(|v| v.copy(&a)).unwrap(), "videos/a b.mp4");
    assert_eq!(pc.state("videos/a b.mp4"), State::Ready);
    assert_eq!(pc.on(|v| v.copy(&a)).unwrap(), "videos/a b.mp4", "déjà copiée : pas deux fois");
    // Même nom, autre vidéo : rien n'est écrasé.
    let mut other = MP4.to_vec();
    other.extend_from_slice(b"fin differente");
    let b = pc.put("moi/Documents/a b.mp4", &other);
    assert_eq!(pc.on(|v| v.copy(&b)).unwrap(), "videos/a b (1).mp4");
    assert_eq!(std::fs::read(pc.p("projet/videos/a b.mp4")).unwrap(), MP4);
    // Déjà dans le projet : son chemin, sans copie.
    let inside = pc.put("projet/Films/C.mp4", MP4);
    assert_eq!(pc.on(|v| v.copy(&inside)).unwrap(), "Films/C.mp4");
    assert!(!pc.p("projet/videos/C.mp4").exists());
}

#[test]
fn onedrive_en_ligne_seulement() {
    // Valeurs lues sur de vrais fichiers OneDrive (23.12.2026).
    assert!(online_attributes(0x401620), "nuage bleu");
    for local in [0x420, 0x80420, 0x180020, 0x20] {
        assert!(!online_attributes(local), "{local:x} : sur l'ordinateur");
    }
    #[cfg(windows)]
    {
        // L'attribut « hors ligne » posé sur un fichier ordinaire le fait passer pour un fichier en ligne.
        let pc = Pc::new();
        let p = pc.put("projet/a.mp4", MP4).replace('/', "\\");
        let set = |a: &str| assert!(std::process::Command::new("attrib").args([a, &p]).status().unwrap().success());
        set("+O");
        assert_eq!(pc.state("a.mp4"), State::Online);
        assert!(pc.on(|v| v.open("a.mp4")).is_err(), "jamais ouvert : cela le téléchargerait");
        pc.on(|v| v.keep_offline("a.mp4")).unwrap();
        set("-O");
        assert_eq!(pc.state("a.mp4"), State::Ready);
    }
}

#[test]
fn morceaux_demandes_par_le_lecteur() {
    use Range::*;
    for (h, len, want) in [
        ("bytes=0-", 100, Bytes(0, 99)), ("bytes=10-19", 100, Bytes(10, 19)), ("bytes=90-500", 100, Bytes(90, 99)), ("bytes=-10", 100, Bytes(90, 99)),
        ("bytes=-500", 100, Bytes(0, 99)), ("bytes=100-", 100, Outside), ("bytes=0-", 0, Outside), ("bytes=-0", 100, Outside), ("bytes=20-10", 100, Ignored),
        ("bytes=0-1,5-6", 100, Ignored), ("octets=0-", 100, Ignored), ("bytes=a-b", 100, Ignored), ("bytes=99999999999999999999-", 100, Ignored),
    ] {
        assert_eq!(byte_range(h, len), want, "{h}");
    }
    let pc = Pc::new();
    let mut big = MP4.to_vec();
    big.extend((0..CHUNK * 2 + 1000).map(|i| (i % 251) as u8));
    pc.put("projet/gros.mp4", &big);
    let s = pc.on(|v| v.open("gros.mp4")).unwrap();
    // Relu par morceaux comme le fait le lecteur : le fichier entier, jamais plus d'un morceau à la fois.
    let mut all = vec![];
    while all.len() < big.len() {
        let p = s.read(Some(&format!("bytes={}-", all.len()))).unwrap();
        assert!(p.status == 206 && p.body.len() as u64 <= CHUNK && !p.body.is_empty());
        assert_eq!(p.range.unwrap(), format!("bytes {}-{}/{}", all.len(), all.len() + p.body.len() - 1, big.len()));
        all.extend(p.body);
    }
    assert!(all == big);
    assert_eq!(s.read(Some(&format!("bytes={}-", big.len()))).unwrap().status, 416);
    assert_eq!(s.read(None).unwrap().body.len() as u64, CHUNK, "sans plage : jamais tout en mémoire");
    pc.put("projet/petit.webm", WEBM);
    let p = pc.on(|v| v.open("petit.webm")).unwrap().read(None).unwrap();
    assert_eq!((p.status, p.mime, p.body.as_slice()), (200, "video/webm", WEBM));
}

#[test]
fn adresses_au_hasard_et_fermees() {
    let pc = Pc::new();
    pc.put("projet/a.mp4", MP4);
    let all = Streams::default();
    let (a, b) = (all.add(pc.on(|v| v.open("a.mp4")).unwrap()), all.add(pc.on(|v| v.open("a.mp4")).unwrap()));
    assert!(a != b && a.len() == 32);
    assert!(all.get(&a).is_some() && all.get("a.mp4").is_none());
    all.close(&a);
    assert!(all.get(&a).is_none() && all.get(&b).is_some());
}
