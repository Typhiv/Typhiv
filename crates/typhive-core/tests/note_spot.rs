//! Note ajoutée depuis l'écran du présentateur : elle tombe sur la bonne diapositive et ne déplace rien,
//! quelle que soit la façon dont les diapositives sont faites.
use std::collections::HashMap;

use typhive_core::engine::{CompileRequest, Engine};
use typhive_core::note_spot::{note_fits, note_spots};

struct Project(tempfile::TempDir, CompileRequest);

fn project(files: &[(&str, &str)]) -> Project {
    let d = tempfile::tempdir().unwrap();
    for (name, text) in files {
        let p = d.path().join(name);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, text).unwrap();
    }
    let req = CompileRequest { root: d.path().to_string_lossy().into_owned(), main: "main.typ".into(), overlay: HashMap::new() };
    Project(d, req)
}

impl Project {
    fn read(&self, file: &str) -> String {
        std::fs::read_to_string(self.0.path().join(file)).unwrap()
    }

    /// Comme l'interface (src/actions/notes.ts) : le premier endroit qui convient. Renvoie le fichier et son nouveau texte.
    fn add(&self, first: usize, last: usize, note: &str) -> Option<(String, String)> {
        for s in note_spots(&self.1, first, last).unwrap().spots {
            let old = self.read(&s.file);
            let units: Vec<u16> = old.encode_utf16().collect();
            let half = |r: &[u16]| String::from_utf16(r).unwrap();
            let mut next = format!("{}{}#notes[{note}]{}{}", half(&units[..s.at]), s.before, s.after, half(&units[s.at..]));
            if !next.contains("diapo.typ") {
                next = format!("#import \"/diapo.typ\": *\n{next}");
            }
            if note_fits(&self.1, HashMap::from([(s.file.clone(), next.clone())]), first, last, true).unwrap() == "ok" {
                return Some((s.file, next));
            }
        }
        None
    }

    /// Ajoute la note, l'écrit pour de vrai, puis vérifie dans une vraie compilation : `seen` = pages qui la montrent.
    fn check(&self, first: usize, last: usize, seen: &[usize]) -> String {
        let engine = Engine::new();
        let before = engine.compile(&self.1);
        assert!(before.ok, "{:?}", before.diagnostics);
        let (file, text) = self.add(first, last, "Dire bonjour").unwrap_or_else(|| panic!("aucun endroit pour {first}..{last}"));
        std::fs::write(self.0.path().join(&file), &text).unwrap();
        if !self.0.path().join("diapo.typ").exists() {
            std::fs::write(self.0.path().join("diapo.typ"), typhive_core::slides::DIAPO_TYP).unwrap();
        }
        let after = engine.compile(&self.1);
        assert!(after.ok, "{:?}\n{text}", after.diagnostics);
        assert_eq!(before.pages.len(), after.pages.len(), "{text}");
        let got: Vec<usize> = after.pages.iter().filter(|p| p.mark.notes.as_deref() == Some("Dire bonjour")).map(|p| p.index).collect();
        assert_eq!(got, seen, "{text}");
        // Elle peut ensuite être retouchée depuis l'écran du présentateur.
        let note = note_spots(&self.1, first, last).unwrap().note.expect("endroit de la note");
        assert_eq!((note.file.as_str(), note.text.as_str()), (file.as_str(), "Dire bonjour"));
        text
    }
}

const SHOW: &str = "#set page(paper: \"presentation-16-9\")\n#show heading.where(level: 1): it => { pagebreak(weak: true); it }\n";

#[test]
fn titres_qui_changent_de_page() {
    let src = format!("{SHOW}= Été\nUn *mot* important, et un autre.\n\n= Liste\n- un\n- deux\n\n= Fin\n");
    for (page, wanted) in [(0, "et un autre.\n#notes[Dire bonjour]\n\n= Liste"), (1, "- deux\n#notes[Dire bonjour]\n\n= Fin"), (2, "= Fin\n#notes[Dire bonjour]\n")] {
        let text = project(&[("main.typ", &src)]).check(page, page, &[page]);
        assert!(text.contains(wanted), "{text}");
    }
}

#[test]
fn sauts_de_page_et_pied_de_page() {
    let src = "#set page(width: 300pt, height: 200pt, footer: [Mon cours #h(1fr) #context counter(page).display()])\nUn\n#pagebreak()\nDeux\n#pagebreak()\n#rect(width: 40pt, height: 20pt)";
    for page in 0..3 {
        project(&[("main.typ", src)]).check(page, page, &[page]);
    }
}

#[test]
fn diapositives_faites_par_une_fonction() {
    let src = "#set page(width: 300pt, height: 200pt)\n#let diapo(titre, corps) = page[\n  = #titre\n  #corps\n]\n#diapo(\"Un\")[\n  Premier texte\n]\n#diapo(\"Deux\")[Tout court]\n#diapo(\"Trois\", none)\n";
    for page in 0..2 {
        let text = project(&[("main.typ", src)]).check(page, page, &[page]);
        assert!(text.contains(src.lines().nth(1).unwrap()), "la fonction ne change pas : {text}");
    }
}

#[test]
fn apparition_pas_a_pas() {
    let src = "#import \"diapo.typ\": *\n#set page(width: 300pt, height: 200pt)\n= Titre\n#pagebreak()\n#pas-a-pas[\n  = Étapes\n  - un\n  #apparait(2)[- deux]\n  #apparait(3)[- trois]\n]\n#pagebreak(weak: true)\n= Fin\n";
    let p = project(&[("main.typ", src), ("diapo.typ", typhive_core::slides::DIAPO_TYP)]);
    let n = Engine::new().compile(&p.1).pages.len();
    assert_eq!(n, 5);
    let (_, text) = p.add(1, 3, "Dire bonjour").expect("un endroit");
    std::fs::write(p.0.path().join("main.typ"), &text).unwrap();
    let out = Engine::new().compile(&p.1);
    assert_eq!(out.pages.len(), 5, "{text}");
    let seen: Vec<_> = out.pages.iter().filter(|p| p.mark.notes.is_some()).map(|p| p.index).collect();
    assert!(!seen.is_empty() && seen.iter().all(|i| (1..=3).contains(i)), "{seen:?} {text}");
}

#[test]
fn diapositive_dans_un_autre_fichier() {
    let p = project(&[("main.typ", &format!("{SHOW}= Titre\n#include \"parties/a.typ\"\n")), ("parties/a.typ", "= Dans la partie\nTexte é 😀\n")]);
    let text = p.check(1, 1, &[1]);
    assert!(text.starts_with("#import \"/diapo.typ\": *\n= Dans la partie\nTexte é 😀\n#notes["), "{text}");
}

#[test]
fn un_texte_qui_ne_compile_pas_est_signale_sans_rien_changer() {
    let p = project(&[("main.typ", "= A\n")]);
    let try_with = |t: &str| note_fits(&p.1, HashMap::from([("main.typ".to_string(), t.to_string())]), 0, 0, true).unwrap();
    assert_eq!(try_with("#import \"diapo.typ\": *\n= A\n#notes[50 $]\n"), "error");
    assert_eq!(try_with("#import \"diapo.typ\": *\n= A\nEn plus\n#notes[x]\n"), "moved");
    assert_eq!(try_with("= A\n"), "moved"); // aucune note
    assert_eq!(try_with("#import \"diapo.typ\": *\n= A\n#notes[x]\n"), "ok");
    assert_eq!(p.read("main.typ"), "= A\n");
    assert!(!p.0.path().join("diapo.typ").exists());
}

#[test]
fn page_blanche_ou_document_en_erreur() {
    let p = project(&[("main.typ", "#set page(height: 100pt)\n")]);
    assert!(note_spots(&p.1, 0, 0).unwrap().spots.is_empty());
    assert!(note_spots(&p.1, 4, 4).is_err());
    assert!(note_spots(&project(&[("main.typ", "#rien-du-tout")]).1, 0, 0).is_err());
}
