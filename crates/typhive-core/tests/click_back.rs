//! Clic dans l'aperçu : on arrive là où le texte est écrit, pas dans la fonction qui le met en page (demandé par
//! l'utilisateur pour son carnet de chants, 23.12.2026).
use std::collections::HashMap;
use std::path::Path;
use typhive_core::engine::{CompileRequest, Engine, JumpTarget};

const STYLE: &str = r##"#let bloc(numero, lignes) = grid(columns: (20pt, auto), [#numero.], lignes.map(l => text(l)).join(linebreak()))
#let chant(titre, corps) = {
  block(text(size: 14pt, upper(titre)))
  bloc(1, corps.text.split("\n"))
}
#let logo = [Logo maison]
#let photo(nom) = image("img/" + nom, width: 80pt)
#let total() = [Somme #(40 + 2)]
"##;
const MAIN: &str = r##"#import "style.typ": *
#set page(width: 300pt, height: 500pt, margin: 10pt)
#photo("rond.svg")
Texte écrit directement ici.
#include "chants/a.typ"
#include "chants/b.typ"
#total()
"##;
const A: &str = "#import \"../style.typ\": *\n// Première ligne du chant, en commentaire\n#chant(\"Les amis\", ```\nPremière ligne du chant\nRefrain que tous reprennent\nDernière ligne des amis\n```)\n";
const B: &str = "#import \"../style.typ\": *\n#chant(\"La route\", ```\nMarchons sur la route\nRefrain que tous reprennent\nArrivée au village\n```)\n";
const ROND: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><circle cx="40" cy="40" r="38" fill="red"/></svg>"##;

struct Doc {
    _dir: tempfile::TempDir,
    engine: Engine,
    root: String,
}

fn write(root: &Path, name: &str, text: &str) {
    let p = root.join(name);
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, text).unwrap();
}

fn doc(files: &[(&str, &str)]) -> Doc {
    let dir = tempfile::tempdir().unwrap();
    for (name, text) in files {
        write(dir.path(), name, text);
    }
    let root = dir.path().to_string_lossy().to_string();
    let engine = Engine::new();
    let out = engine.compile(&CompileRequest { root: root.clone(), main: "main.typ".into(), overlay: HashMap::new() });
    assert!(out.ok, "{:?}", out.diagnostics);
    Doc { _dir: dir, engine, root }
}

fn carnet() -> Doc {
    doc(&[("main.typ", MAIN), ("style.typ", STYLE), ("chants/a.typ", A), ("chants/b.typ", B), ("img/rond.svg", ROND)])
}

impl Doc {
    /// Clic au milieu de la n-ième apparition de ce texte dans l'aperçu.
    fn click(&self, text: &str, nth: usize) -> JumpTarget {
        let hits = self.engine.search_preview(&self.root, text, true);
        let h = hits.get(nth).unwrap_or_else(|| panic!("« {text} » n° {nth} absent de l'aperçu ({} trouvés)", hits.len()));
        self.engine.jump_to_written(&self.root, h.page, h.x + h.w / 2.0, h.y + h.h / 2.0).unwrap_or_else(|| panic!("clic sur « {text} » sans réponse"))
    }
    fn at(&self, text: &str, nth: usize) -> (String, usize) {
        let t = self.click(text, nth);
        assert!(t.choices.is_empty(), "« {text} » : plusieurs endroits {:?}", t.choices);
        (t.file.unwrap(), t.line)
    }
}

fn place(file: &str, line: usize) -> (String, usize) {
    (file.to_string(), line)
}

#[test]
fn les_paroles_menent_au_fichier_du_chant() {
    let d = carnet();
    assert_eq!(d.at("Première ligne du chant", 0), place("chants/a.typ", 4)); // pas la même phrase en commentaire
    assert_eq!(d.at("Arrivée au village", 0), place("chants/b.typ", 5));
    // Une fonction de mise en page écrit le titre en majuscules.
    assert_eq!(d.at("LES AMIS", 0), place("chants/a.typ", 3));
    // Le curseur va au mot cliqué, pas au début de la ligne.
    assert!(d.click("Arrivée au village", 0).column > 4);
}

#[test]
fn le_meme_refrain_mene_au_bon_chant() {
    let d = carnet();
    assert_eq!(d.at("Refrain que tous reprennent", 0), place("chants/a.typ", 5));
    assert_eq!(d.at("Refrain que tous reprennent", 1), place("chants/b.typ", 4));
}

#[test]
fn un_texte_calcule_mene_a_l_appel_de_la_fonction() {
    let d = carnet();
    // « 1. » n'est écrit nulle part : on va au chant affiché à cet endroit.
    assert_eq!(d.at("1.", 0), place("chants/a.typ", 3));
    assert_eq!(d.at("1.", 1), place("chants/b.typ", 2));
    assert_eq!(d.at("Somme", 0), place("main.typ", 7));
}

#[test]
fn une_image_mene_a_la_ligne_qui_donne_son_nom() {
    let d = carnet();
    let t = d.engine.jump_to_written(&d.root, 1, 40.0, 40.0).unwrap();
    assert_eq!((t.file.unwrap(), t.line, t.choices.len()), ("main.typ".into(), 3, 0));
}

#[test]
fn alt_clic_et_texte_ordinaire_font_comme_avant() {
    let d = carnet();
    let h = &d.engine.search_preview(&d.root, "Première ligne du chant", true)[0];
    let t = d.engine.jump_from_click(&d.root, h.page, h.x + 5.0, h.y + h.h / 2.0).unwrap();
    assert_eq!(t.file.unwrap(), "style.typ");
    let h = &d.engine.search_preview(&d.root, "Texte écrit directement ici", true)[0];
    let (x, y) = (h.x + h.w / 2.0, h.y + h.h / 2.0);
    let (one, two) = (d.engine.jump_from_click(&d.root, 1, x, y).unwrap(), d.engine.jump_to_written(&d.root, 1, x, y).unwrap());
    assert_eq!((one.file, one.line, one.column), (two.file, two.line, two.column));
}

#[test]
fn un_let_mene_a_l_endroit_ou_il_est_utilise() {
    let main = |body: &str| format!("#import \"style.typ\": *\n#set page(width: 300pt, height: 300pt)\n{body}");
    let once = main("Bonjour à tous.\n\n#logo\n");
    let d = doc(&[("main.typ", &once), ("style.typ", STYLE), ("img/rond.svg", ROND)]);
    assert_eq!(d.at("Logo maison", 0), place("main.typ", 5));
    // Deux fois : les voisins à l'écran disent lequel.
    let far = "Remplissage sans rapport avec le reste du document.\n\n".repeat(3);
    let twice = main(&format!("Voici le début.\n\n#logo\n\nSuite du début.\n\n{far}Voici la conclusion.\n\n#logo\n\nTout est dit.\n"));
    let d = doc(&[("main.typ", &twice), ("style.typ", STYLE), ("img/rond.svg", ROND)]);
    assert_eq!(d.at("Logo maison", 0), place("main.typ", 5));
    let last = twice.lines().enumerate().filter(|(_, l)| *l == "#logo").last().unwrap().0 + 1;
    assert_eq!(d.at("Logo maison", 1), place("main.typ", last));
}

#[test]
fn dans_le_doute_on_demande() {
    let d = doc(&[("main.typ", "#import \"style.typ\": *\n#logo\n\n#logo\n"), ("style.typ", STYLE), ("img/rond.svg", ROND)]);
    let t = d.click("Logo maison", 0);
    assert_eq!(t.choices.iter().map(|c| (c.file.as_str(), c.line, c.text.as_str())).collect::<Vec<_>>(), [("main.typ", 2, "#logo"), ("main.typ", 4, "#logo")]);
}

#[test]
fn un_vers_repete_deux_fois_de_suite_ne_demande_rien() {
    let d = doc(&[("main.typ", "#let vers(p) = for l in p.text.split(\"\\n\") [#l\\ ]\n#vers(```\nAu ciel montent plus joyeux\nAu ciel montent plus joyeux\nLes accents\n```)\n")]);
    for nth in 0..2 {
        let t = d.click("Au ciel montent", nth);
        assert!(t.choices.is_empty() && (3..=4).contains(&t.line), "{t:?}");
    }
}

#[test]
fn un_champ_ou_un_parametre_du_meme_nom_n_est_pas_un_appel() {
    let lib = "#let titre = [Grand titre]\n#let autre(titre: 1) = [Autre #titre]\n#let fiche = (titre: 3)\n#let boucle() = for titre in (1, 2) [B#titre ]\n#let bloc() = {\n  let titre = 5\n  [Bloc #titre]\n}\n";
    let d = doc(&[("main.typ", "#import \"lib.typ\"\n#lib.autre(titre: 2) #lib.fiche.titre #lib.boucle() #lib.bloc()\n\n#lib.titre\n"), ("lib.typ", lib)]);
    assert_eq!(d.at("Grand titre", 0), place("main.typ", 4));
}
