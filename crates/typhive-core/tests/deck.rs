//! Slides: overflow found, slide split in two, order changed, theme. Everything is really compiled with Typst.
use std::collections::HashMap;
use std::path::Path;
use typhive_core::deck::{cut, Makers, Slot};
use typhive_core::deck_look::{prepare, Change};
use typhive_core::engine::{CompileOutput, CompileRequest, Engine};
use typhive_core::slides::DIAPO_TYP;
use typhive_core::theme::{plan, Choice};

const HEAD: &str = "#import \"diapo.typ\": *\n#set page(paper: \"presentation-16-9\", margin: 2cm, footer: context [Pied #counter(page).display()])\n#set text(size: 22pt)\n#show heading.where(level: 1): it => { pagebreak(weak: true); block(text(size: 36pt, it.body)) }\n\n";

fn arrange(text: &str, order: &[Slot], lang: &str) -> typhive_core::error::Result<String> { typhive_core::deck::arrange(text, order, &Makers::new(), lang) }

struct Project { dir: tempfile::TempDir, engine: Engine }

impl Project {
    fn new(main: &str) -> Self {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("diapo.typ"), DIAPO_TYP).unwrap();
        std::fs::write(dir.path().join("main.typ"), main).unwrap();
        Project { dir, engine: Engine::new() }
    }
    fn root(&self) -> String { self.dir.path().to_string_lossy().to_string() }
    fn req(&self) -> CompileRequest { CompileRequest { root: self.root(), main: "main.typ".into(), overlay: HashMap::new() } }
    fn compile(&self) -> CompileOutput {
        let out = self.engine.compile(&self.req());
        assert!(out.ok, "ne compile pas : {:?}\n{}", out.diagnostics, std::fs::read_to_string(self.dir.path().join("main.typ")).unwrap());
        out
    }
    fn write(&self, file: &str, text: &str) { std::fs::write(self.dir.path().join(file), text).unwrap(); }
    fn full(&self) -> Vec<(usize, &'static str)> { self.compile().pages.iter().enumerate().filter_map(|(i, p)| Some((i, p.mark.full?))).collect() }
    fn titles(&self) -> Vec<String> { self.engine.deck(&self.root()).unwrap().slides.iter().map(|s| s.title.clone()).collect() }
}

fn points(n: usize) -> String { (1..=n).map(|k| format!("- Point numéro {k}\n")).collect() }
fn show(order: &[usize]) -> Vec<Slot> { order.iter().map(|&piece| Slot { piece, hidden: false }).collect() }

#[test]
fn an_overflowing_slide_is_reported_then_split() {
    let p = Project::new(&format!("{HEAD}= Courte\n\n{}\n= Longue <longue>\n\n{}\n#notes[Ma note]\n\n= Fin\n\nMerci\n", points(3), points(14)));
    assert_eq!(p.full(), vec![(2, "overflow")]);
    let r = cut(&p.req(), 2, "fr").unwrap();
    assert!(r.after.contains("= Longue (suite)\n\n- Point"), "{}", r.after);
    assert_eq!(r.after.matches("Point numéro").count(), 17);
    p.write("main.typ", &r.after);
    let out = p.compile();
    assert_eq!(out.pages.len(), 4);
    assert!(out.pages.iter().all(|p| p.mark.full.is_none()));
    assert!(cut(&p.req(), 2, "fr").is_err(), "plus rien à couper");
}

#[test]
fn a_very_long_slide_is_split_as_many_times_as_needed_without_a_double_suffix() {
    let p = Project::new(&format!("{HEAD}= Longue\n\n{}", points(36)));
    for _ in 0..6 {
        let Some((page, _)) = p.full().first().copied() else { break };
        let r = cut(&p.req(), page, "en").unwrap();
        p.write("main.typ", &r.after);
    }
    assert!(p.full().is_empty());
    let text = std::fs::read_to_string(p.dir.path().join("main.typ")).unwrap();
    assert!(text.contains("= Longue (continued)") && !text.contains("(continued) (continued)"));
    assert_eq!(text.matches("Point numéro").count(), 36);
}

#[test]
fn numbered_lists_keep_counting() {
    let list: String = (1..=14).map(|k| format!("+ Étape {k}\n")).collect();
    let p = Project::new(&format!("{HEAD}= Longue\n\n{list}"));
    let page = p.full()[0].0;
    let r = cut(&p.req(), page, "fr").unwrap();
    let after = r.after.split("(suite)").nth(1).unwrap().trim().to_string();
    let (number, rest) = after.split_once(". Étape ").unwrap();
    assert_eq!(number, rest.lines().next().unwrap(), "{after}");
}

#[test]
fn a_slide_in_steps_is_split_and_its_steps_start_again() {
    let steps: String = (2..=14).map(|k| format!("  #apparait({k})[- Point numéro {k}]\n")).collect();
    let p = Project::new(&format!("{HEAD}#pas-a-pas[\n  = Étapes\n\n  - Point numéro 1\n{steps}]\n\n= Fin\n\nMerci\n"));
    let page = p.full()[0].0;
    let r = cut(&p.req(), page, "fr").unwrap();
    assert_eq!(r.after.matches("#pas-a-pas[").count(), 2, "{}", r.after);
    assert!(r.after.contains("= Étapes (suite)") && r.after.split("(suite)").nth(1).unwrap().trim().starts_with("#apparait(1)["), "{}", r.after);
    p.write("main.typ", &r.after);
    assert!(p.full().is_empty(), "{:?}\n{}", p.full(), r.after);
}

#[test]
fn what_cannot_be_split_is_refused_with_a_reason() {
    let p = Project::new(&format!("{HEAD}= Un tableau\n\n#table({})\n", "[a], ".repeat(60)));
    let page = p.full()[0].0;
    assert!(cut(&p.req(), page, "fr").is_err());
    let one = Project::new(&format!("{HEAD}= Un bloc\n\n{}", "Une très longue phrase sans fin. ".repeat(60)));
    let page = one.full()[0].0;
    assert!(cut(&one.req(), page, "fr").unwrap_err().to_string().contains("un seul bloc"));
}

#[test]
fn ordinary_documents_and_functions_that_make_pages_are_left_alone() {
    let landscape = Project::new(&format!("#set page(flipped: true)\n= Rapport\n\n{}", "Un paragraphe de texte. ".repeat(900)));
    assert!(landscape.full().is_empty());
    let own = Project::new("#set page(paper: \"presentation-16-9\")\n#let ma-diapo(corps) = { pagebreak(weak: true); corps }\n#page[Titre]\n#ma-diapo[Un]\n#ma-diapo[Deux]\n#for x in range(3) { page[Boucle #x] }\n");
    assert!(own.full().is_empty(), "{:?}", own.full());
    let breaks = Project::new("#set page(paper: \"presentation-16-9\")\nUn\n#pagebreak()\nDeux\n#pagebreak()\nTrois\n");
    assert!(breaks.full().is_empty());
}

#[test]
fn text_too_small_is_reported_but_not_a_source_line() {
    let small = "Un texte beaucoup trop petit pour la salle. ".repeat(6);
    let p = Project::new(&format!("{HEAD}= Petit\n\n#text(size: 11pt)[{small}]\n\n= Normal\n\n{}\n#text(size: 11pt)[Source : rapport annuel]\n", points(4)));
    assert_eq!(p.full(), vec![(0, "small")]);
}

#[test]
fn included_templates_have_no_false_alert() {
    for lang in ["", "en/", "de/"] {
        for name in ["slides", "demo"] {
            let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("templates").join(lang).join(name);
            let text = std::fs::read_to_string(dir.join("main.typ")).unwrap();
            // Media are not needed to read the slides.
            let p = Project::new(&text);
            for f in std::fs::read_dir(&dir).unwrap().flatten() {
                if f.file_name() != "main.typ" && f.path().is_file() { std::fs::copy(f.path(), p.dir.path().join(f.file_name())).unwrap(); }
            }
            for (file, code) in [("video.typ", typhive_core::slides::VIDEO_TYP), ("schemas.typ", typhive_core::slides::SCHEMAS_TYP), ("graphiques.typ", typhive_core::slides::CHARTS_TYP)] {
                if !p.dir.path().join(file).exists() { p.write(file, code); }
            }
            let out = p.engine.compile(&p.req());
            if !out.ok { assert_eq!(name, "demo", "{:?}", out.diagnostics); continue; }
            let full: Vec<_> = out.pages.iter().enumerate().filter_map(|(i, x)| Some((i, x.mark.full?))).collect();
            assert!(full.is_empty(), "{lang}{name} : {full:?}");
        }
    }
}

const FOUR: &str = "// ── Couverture ──\n#page(fill: blue)[Bienvenue]\n\n= Un\n\nTexte un <u>\n\n// Remarque sur deux\n= Deux\n\n```typ\n= Pas un titre\n```\n/* = Non plus */\n\n#pas-a-pas[\n  = Trois\n  #apparait(2)[- x]\n]\n";

#[test]
fn slides_are_listed_moved_hidden_and_repeated() {
    let text = format!("{HEAD}{FOUR}");
    let p = Project::new(&text);
    p.compile();
    assert_eq!(p.titles(), ["Bienvenue", "Un", "Deux", "Trois"]);
    let pages: Vec<_> = p.engine.deck(&p.root()).unwrap().slides.iter().map(|s| (s.page, s.pages)).collect();
    assert_eq!(pages, [(Some(0), 1), (Some(1), 1), (Some(2), 1), (Some(4), 2)]);

    assert_eq!(arrange(&text, &show(&[0, 1, 2, 3]), "fr").unwrap(), text, "rien de changé : pas une lettre");
    let moved = arrange(&text, &show(&[2, 0, 3, 1]), "fr").unwrap();
    assert!(moved.starts_with(HEAD) && moved.contains("// Remarque sur deux\n= Deux") && moved.contains("// ── Couverture ──\n#page"), "{moved}");
    p.write("main.typ", &moved);
    assert_eq!(p.compile().pages.len(), 5);
    assert_eq!(p.titles(), ["Deux", "Bienvenue", "Trois", "Un"]);

    let twice = arrange(&text, &show(&[0, 1, 1, 2, 3]), "fr").unwrap();
    assert_eq!(twice.matches("<u>").count(), 1);
    p.write("main.typ", &twice);
    assert_eq!(p.compile().pages.len(), 6);

    for (lang, word) in [("fr", "[diapositive cachée]"), ("en", "[hidden slide]"), ("de", "[ausgeblendete Folie]")] {
        let mut order = show(&[0, 1, 2, 3]);
        order[1].hidden = true;
        order[2].hidden = true; // it contains a comment of its own
        let hidden = arrange(&text, &order, lang).unwrap();
        assert_eq!(hidden.matches(word).count(), 2);
        p.write("main.typ", &hidden);
        assert_eq!(p.compile().pages.len(), 3);
        let slides = p.engine.deck(&p.root()).unwrap().slides;
        assert_eq!(slides.iter().map(|s| (s.title.as_str(), s.hidden)).collect::<Vec<_>>(), [("Bienvenue", false), ("Un", true), ("Deux", true), ("Trois", false)]);
        let back = arrange(&hidden, &show(&[0, 1, 2, 3]), lang).unwrap();
        assert_eq!(back.split_whitespace().collect::<Vec<_>>(), text.split_whitespace().collect::<Vec<_>>(), "montrée de nouveau : comme avant");
    }
}

#[test]
fn documents_with_hand_made_page_breaks_keep_one_break_between_slides() {
    let text = "#set page(paper: \"presentation-16-9\")\n\nUn\n\n#pagebreak()\n\nDeux\n\n#pagebreak()\n= Trois\n= Encore trois\n";
    let p = Project::new(text);
    p.compile();
    assert_eq!(p.titles(), ["Un", "Deux", "Trois"]);
    for order in [[2, 1, 0], [1, 0, 2], [2, 0, 1]] {
        let t = arrange(text, &show(&order), "fr").unwrap();
        assert_eq!(t.matches("#pagebreak()").count(), 2, "{t}");
        p.write("main.typ", &t);
        assert_eq!(p.compile().pages.len(), 3, "{t}");
        let names = ["Un", "Deux", "Trois"];
        assert_eq!(p.titles(), order.map(|k| names[k]));
    }
}

#[test]
fn a_setting_between_slides_is_a_wall() {
    let text = format!("{HEAD}= Un\n\na\n\n= Deux\n\n#set text(fill: red)\nb\n\n= Trois\n\nc\n\n= Quatre\n\nd\n");
    for order in [[1, 0, 2, 3], [0, 2, 1, 3], [2, 1, 0, 3]] {
        assert!(arrange(&text, &show(&order), "fr").unwrap_err().to_string().contains("« Deux »"));
    }
    assert!(arrange(&text, &show(&[0, 1, 3, 2]), "fr").is_ok());
    let mut hide = show(&[0, 1, 2, 3]);
    hide[1].hidden = true;
    assert!(arrange(&text, &hide, "fr").is_err());
    assert!(arrange(&text, &show(&[0, 1, 2]), "fr").is_err(), "une diapositive ne disparaît jamais");
}

#[test]
fn a_slide_that_would_break_the_comment_cannot_be_hidden() {
    let text = format!("{HEAD}= Un\n\n`*/` seul\n\n= Deux\n");
    let mut order = show(&[0, 1]);
    order[0].hidden = true;
    assert!(arrange(&text, &order, "fr").is_err());
}

fn choice(titles: &str, footer: &str) -> Choice {
    Choice { accent: "#1f5f8b".into(), background: "#10151f".into(), ink: "#f2f4f8".into(), font: Some("DejaVu Sans Mono".into()), size: None, title_size: 34.0, titles: titles.into(), footer: footer.into() }
}

fn apply(p: &Project, c: Option<&Choice>, lang: &str) -> usize {
    let all = plan(&p.req(), c, lang).unwrap();
    for r in &all { p.write(&r.file, &r.after); }
    all.len()
}

#[test]
fn a_theme_is_given_changed_and_taken_away() {
    for lang in ["fr", "en", "de"] {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("templates").join(if lang == "fr" { "" } else { lang }).join("slides/main.typ");
        let text = std::fs::read_to_string(dir).unwrap().replace("\r\n", "\n");
        let p = Project::new(&text);
        let before = p.compile().pages.len();
        for titles in ["simple", "trait", "bandeau", "centre"] {
            for footer in ["document", "titre-numero", "numero", "aucun"] {
                apply(&p, Some(&choice(titles, footer)), lang);
                let out = p.compile();
                assert_eq!(out.pages.len(), before, "{lang} {titles} {footer}");
                assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
                assert!(out.pages.iter().all(|p| p.mark.full.is_none()));
            }
        }
        let main = std::fs::read_to_string(p.dir.path().join("main.typ")).unwrap();
        assert_eq!(main.matches("#show: theme").count(), 1);
        assert!(main.contains(match lang { "en" => "theme, accent, fond as backdrop", "de" => "theme, accent, fond as hintergrund", _ => "theme, accent, fond\n" }), "{main}");
        assert_eq!(apply(&p, Some(&choice("centre", "aucun")), lang), 0, "déjà fait : rien à écrire");
        // The user's own edits of theme.typ are kept.
        let own = std::fs::read_to_string(p.dir.path().join("theme.typ")).unwrap().replace("radius: 5pt", "radius: 9pt");
        p.write("theme.typ", &own);
        apply(&p, Some(&choice("bandeau", "numero")), lang);
        assert!(std::fs::read_to_string(p.dir.path().join("theme.typ")).unwrap().contains("radius: 9pt"));
        apply(&p, None, lang);
        let back = std::fs::read_to_string(p.dir.path().join("main.typ")).unwrap();
        assert_eq!(back.split_whitespace().collect::<Vec<_>>(), text.split_whitespace().collect::<Vec<_>>());
    }
}

#[test]
fn a_theme_never_replaces_a_file_of_the_user_nor_the_place_of_page_breaks() {
    let p = Project::new("#set page(paper: \"presentation-16-9\")\n= Un\n= Encore un\n#pagebreak()\n= Deux\n");
    p.write("theme.typ", "#let a-moi = 1\n");
    apply(&p, Some(&choice("trait", "numero")), "fr");
    assert_eq!(std::fs::read_to_string(p.dir.path().join("theme.typ")).unwrap(), "#let a-moi = 1\n");
    assert!(p.dir.path().join("theme-presentation.typ").exists());
    assert_eq!(p.compile().pages.len(), 2);
    let bad = Choice { accent: "red); #panic(".into(), ..choice("trait", "numero") };
    assert!(plan(&p.req(), Some(&bad), "fr").is_err());
    let touying = Project::new("#import \"@preview/touying:0.6.1\": *\n= Un\n");
    assert!(plan(&touying.req(), Some(&choice("trait", "numero")), "fr").is_err());
}

/// "2 / 3" written at the bottom of each page.
fn numbers(p: &Project) -> Vec<String> {
    let out = p.compile();
    assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
    let n = out.pages.len();
    (0..n).map(|k| (1..=n).flat_map(|a| (1..=n).map(move |b| format!("{a} / {b}"))).find(|t| p.engine.search_preview(&p.root(), t, true).iter().any(|h| h.page == k + 1)).unwrap_or_default()).collect()
}

#[test]
fn the_number_at_the_bottom_counts_slides_not_steps() {
    let main = "#import \"diapo.typ\": *\n#set page(paper: \"presentation-16-9\")\n\n= Un\n\n#pas-a-pas[\n  = Deux\n  - a\n  #apparait(2)[- b]\n  #apparait(3)[- c]\n]\n\n= Trois\n\n#pas-a-pas[\n  = Quatre\n  #apparait(2)[d]\n]\n";
    let wanted = ["1 / 4", "2 / 4", "2 / 4", "2 / 4", "3 / 4", "4 / 4", "4 / 4"];
    let p = Project::new(main);
    apply(&p, Some(&choice("trait", "numero")), "fr");
    assert_eq!(numbers(&p), wanted);
    // A theme given by 0.6.4 is put right the next time a theme is chosen; the user's own edits stay.
    let file = p.dir.path().join("theme.typ");
    let now = std::fs::read_to_string(&file).unwrap();
    let (a, b) = (now.find("    // A slide in several steps").unwrap(), now.find("  }) if bas-de-page").unwrap());
    let old = format!("{}    counter(page).display(\"1 / 1\", both: true)\n{}", &now[..a], &now[b..]).replace("radius: 5pt", "radius: 9pt");
    p.write("theme.typ", &old);
    assert_eq!(numbers(&p)[6], "7 / 7");
    apply(&p, Some(&choice("trait", "numero")), "fr");
    assert_eq!(std::fs::read_to_string(&file).unwrap(), now.replace("radius: 5pt", "radius: 9pt"));
    // Same number for a presentation without a theme, as in the included templates.
    let p = Project::new(&main.replace("-16-9\")", "-16-9\", footer: numero-diapo())\n#show heading: it => { pagebreak(weak: true); it }"));
    assert_eq!(numbers(&p), wanted);
}

// ───────────────────────── slides made by a function, effects and order of appearance ─────────────────────────

/// Made like the presentation of a user on 26 Dec 2026, where only one slide was found.
const MADE: &str = "// My talk\n#import \"diapo.typ\": *\n#set page(width: 960pt, height: 540pt, margin: 0pt)\n#set text(size: 20pt)\n#let bloc(x, y, l, h, corps) = place(top + left, dx: x * 1pt, dy: y * 1pt, box(width: l * 1pt, height: h * 1pt, corps))\n#let diapo(titre, fond: white, corps) = page(fill: fond)[\n  #bloc(20, 20, 500, 60, heading(titre))\n  #corps\n]\n#let garde(titre, bas) = page(fill: yellow)[#bloc(90, 90, 500, 90, titre) #bas]\n\n// ---- 1. Garde ----\n#garde[Ma sortie][Troupe]\n\n#diapo[Composition][\n  #bloc(100, 120, 700, 300, {\n    set text(20pt)\n    [• Premier point]\n    v(0.5em)\n    [• Deuxième point]\n    v(0.5em)\n    [• Troisième point]\n  })\n  #bloc(100, 440, 700, 50)[Une remarque]\n]\n\n// ---- 3. Étapes ----\n#let etapes = ([Départ], [Arrivée])\n#diapo(fond: aqua)[Le trajet][\n  #for (i, e) in etapes.enumerate() { bloc(100, 120 + i * 50, 300, 40, e) }\n]\n\n#diapo[Sécurité][\n  #bloc(100, 120, 300, 40, etapes.first())\n  - Casque\n  - Corde\n    - trente mètres\n]\n\n#garde[Bon courage][Merci]\n";

fn change(piece: usize) -> Change { Change { piece, enter: None, reveal: None, steps: None } }

impl Project {
    /// Writes what the slide sorter prepared, then compiles.
    fn apply(&self, changes: &[Change], order: &[usize]) -> CompileOutput {
        let d = self.engine.deck(&self.root()).unwrap();
        for r in prepare(self.dir.path(), &d.file, &d.text, changes, &show(order), &d.makers, "fr").unwrap() {
            self.write(&r.file, &r.after);
        }
        self.compile()
    }
    /// What the pages really look like.
    fn look(&self) -> Vec<String> { self.compile(); self.engine.pages_svg(&self.req()).unwrap().into_iter().map(|p| p.svg).collect() }
    fn main(&self) -> String { std::fs::read_to_string(self.dir.path().join("main.typ")).unwrap() }
    fn steps(&self, k: usize) -> Vec<(String, usize)> { self.engine.deck(&self.root()).unwrap().slides[k].points.iter().map(|p| (p.title.clone(), p.step)).collect() }
}

#[test]
fn slides_made_by_a_function_are_all_found() {
    let p = Project::new(MADE);
    assert_eq!(p.compile().pages.len(), 5);
    let d = p.engine.deck(&p.root()).unwrap();
    assert_eq!(d.slides.iter().map(|s| (s.title.as_str(), s.page, s.pages, s.settings)).collect::<Vec<_>>(), [("Ma sortie", Some(0), 1, false), ("Composition", Some(1), 1, false), ("Le trajet", Some(2), 1, false), ("Sécurité", Some(3), 1, false), ("Bon courage", Some(4), 1, false)]);
    assert!(p.full().is_empty());
    // `etapes` is used by two slides: it is moved to the top, and every order compiles.
    let before = p.look();
    p.apply(&[], &[0, 3, 2, 1, 4]);
    assert!(p.look() == [0, 3, 2, 1, 4].map(|k| before[k].clone()));
    assert_eq!(p.titles(), ["Ma sortie", "Sécurité", "Le trajet", "Composition", "Bon courage"]);
    assert!(p.main().find("#let etapes").unwrap() < p.main().find("#garde[Ma sortie]").unwrap());
}

#[test]
fn a_theme_on_slides_made_by_a_function_keeps_one_page_per_slide() {
    let p = Project::new(MADE);
    assert_eq!(p.compile().pages.len(), 5);
    apply(&p, Some(&choice("trait", "document")), "fr");
    assert_eq!(p.compile().pages.len(), 5);
}

#[test]
fn functions_from_another_file_and_other_ways_to_make_a_page() {
    let p = Project::new("#import \"style/deck.typ\": *\n#set page(paper: \"presentation-16-9\")\n\n#simple(\"Première\")[Un]\n\n#double[Deuxième]\n\n#reglee[Troisième]\n\n#fin\n");
    std::fs::create_dir(p.dir.path().join("style")).unwrap();
    p.write("style/base.typ", "#let simple(t, c) = page[#heading(t) #c]\n");
    p.write("style/deck.typ", "#import \"base.typ\": *\n#let double(c) = simple(\"x\", c)\n#let reglee(c) = { set page(fill: yellow); c }\n#let fin = page[Merci]\n");
    assert_eq!(p.compile().pages.len(), 4);
    let d = p.engine.deck(&p.root()).unwrap();
    assert_eq!(d.slides.iter().map(|s| s.title.as_str()).collect::<Vec<_>>(), ["Première", "Deuxième", "Troisième", "fin"].map(|t| if t == "fin" { "" } else { t }));
    assert_eq!(d.slides.iter().map(|s| s.page).collect::<Vec<_>>()[..3], [Some(0), Some(1), Some(2)]);

    for (name, function, call) in [("début", "#let d(c) = { pagebreak(weak: true); c }", "#d"), ("fin", "#let d(c) = { c; pagebreak(weak: true) }", "#d")] {
        let p = Project::new(&format!("#set page(paper: \"presentation-16-9\")\n{function}\n\n{call}[A]\n\n{call}[B]\n\n{call}[C]\n"));
        let n = p.compile().pages.len();
        assert_eq!(p.titles(), ["A", "B", "C"], "{name}");
        assert_eq!(p.apply(&[], &[2, 0, 1]).pages.len(), n, "{name}");
        assert_eq!(p.titles(), ["C", "A", "B"], "{name}");
    }
}

#[test]
fn a_definition_that_replaces_another_one_stays_a_wall() {
    let p = Project::new("#set page(paper: \"presentation-16-9\")\n#let x = 1\n#let d(c) = page(c)\n#d[A #x]\n#let x = 2\n#d[B #x]\n#let y = x\n#d[C #y]\n");
    p.compile();
    let d = p.engine.deck(&p.root()).unwrap();
    assert_eq!(d.slides.iter().map(|s| s.settings).collect::<Vec<_>>(), [true, true, false]);
    assert!(prepare(p.dir.path(), &d.file, &d.text, &[], &show(&[1, 0, 2]), &d.makers, "fr").is_err());
}

#[test]
fn the_points_of_a_made_slide_appear_in_the_chosen_order() {
    let p = Project::new(MADE);
    p.compile();
    let plain = p.main();
    assert_eq!(p.steps(1), [("Premier point", 1), ("Deuxième point", 1), ("Troisième point", 1), ("Une remarque", 1)].map(|(t, k)| (t.to_string(), k)));
    let out = p.apply(&[Change { steps: Some(vec![1, 5, 3, 3]), ..change(1) }], &[0, 1, 2, 3, 4]);
    // Three steps: 5 pages + 2, all of the same slide, title and background included.
    assert_eq!(out.pages.len(), 7, "{}", p.main());
    let g: Vec<_> = out.pages.iter().map(|p| p.mark.group).collect();
    assert!(g[1].is_some() && g[1] == g[2] && g[2] == g[3] && g[0].is_none() && g[4].is_none(), "{g:?}");
    assert_eq!(out.pages.iter().map(|p| p.mark.folded).collect::<Vec<_>>(), [false, true, true, false, false, false, false]);
    assert_eq!(p.steps(1).iter().map(|x| x.1).collect::<Vec<_>>(), [1, 3, 2, 2]);
    assert_eq!(p.titles().len(), 5);
    let d = p.engine.deck(&p.root()).unwrap();
    assert_eq!((d.slides[2].points[0].title.as_str(), d.slides[2].points[0].kind), ("", Some("drawing")));
    for (word, pages) in [("Premier point", 3), ("Troisième", 2), ("remarque", 2), ("Deuxième", 1), ("Composition", 3)] {
        assert_eq!(p.engine.search_preview(&p.root(), word, false).len(), pages, "{word}");
    }
    // Everything at once again: the text of the slide is the one from before, `#pas-a-pas` aside.
    let out = p.apply(&[Change { steps: Some(vec![1; 4]), ..change(1) }], &[0, 1, 2, 3, 4]);
    assert_eq!(out.pages.len(), 5);
    assert_eq!(p.main().replacen("#pas-a-pas[\n", "", 1).replacen("]\n]\n", "]\n", 1), plain);
}

#[test]
fn lists_paragraphs_and_grids_appear_one_by_one() {
    let body = "= Titre\n\nUn paragraphe\nsur deux lignes.\n\n- Un\n- Deux\n  - détail\n  - autre\n+ Premier // note\n+ Second\n\n#align(center)[\n  - Centré\n  - Serré\n]\n#grid(columns: 2, [Gauche], rect[Droite])\n#notes[Ma note]\n\n= Suite\n\nFin\n";
    let p = Project::new(&format!("{HEAD}#set text(size: 15pt)\n#set page(footer: none)\n\n{body}"));
    assert_eq!(p.compile().pages.len(), 2);
    let names: Vec<String> = p.steps(0).into_iter().map(|x| x.0).collect();
    assert_eq!(names, ["Un paragraphe sur deux lignes.", "Un", "Deux", "Premier", "Second", "Centré", "Serré", "Gauche", "Droite"]);
    // Pixels: a list cut into pieces is drawn the same, but not described the same.
    let last = p.engine.page_image(&p.req(), 1).unwrap().0;
    let out = p.apply(&[Change { steps: Some((1..=9).collect()), ..change(0) }], &[0, 1]);
    assert_eq!(out.pages.len(), 10, "{}", p.main());
    assert_eq!(p.steps(0), names.iter().cloned().zip(1..=9).collect::<Vec<_>>());
    assert_eq!(p.engine.search_preview(&p.root(), "autre", false).len(), 7);
    assert_eq!(p.engine.search_preview(&p.root(), "Droite", false).len(), 1);
    assert_eq!(out.pages.iter().filter(|p| p.mark.folded).count(), 8);
    assert!(p.engine.page_image(&p.req(), 9).unwrap().0 == last, "la dernière étape est la diapositive d'avant");
    let out = p.apply(&[Change { steps: Some(vec![1; 9]), ..change(0) }], &[0, 1]);
    assert_eq!(out.pages.len(), 2);
    assert_eq!(p.main().matches("#apparait").count(), 0);
}

#[test]
fn a_slide_has_its_own_effects_and_keeps_them_when_moved() {
    let p = Project::new(MADE);
    let before = p.look();
    let set = |k, a: &str, b: &str| Change { enter: Some(a.into()), reveal: Some(b.into()), ..change(k) };
    let out = p.apply(&[set(1, "fade", ""), set(2, "wipe", "zoom"), set(4, "none", "")], &[0, 1, 2, 3, 4]);
    let looks = |o: &CompileOutput| o.pages.iter().map(|p| (p.mark.enter.unwrap_or(""), p.mark.reveal.unwrap_or(""))).collect::<Vec<_>>();
    assert_eq!(looks(&out), [("", ""), ("fade", ""), ("wipe", "zoom"), ("", ""), ("none", "")], "{}", p.main());
    assert!(p.main().contains("// transition : fondu\n#diapo[Composition]") && p.main().contains("// transition : balayage, points : zoom\n"));
    assert!(p.look() == before, "un réglage ne change pas les pages");
    let out = p.apply(&[], &[0, 2, 1, 3, 4]);
    assert_eq!(looks(&out)[1..3], [("wipe", "zoom"), ("fade", "")]);
    let out = p.apply(&[set(1, "", ""), set(2, "", ""), set(4, "", "")], &[0, 1, 2, 3, 4]);
    assert!(looks(&out).iter().all(|x| *x == ("", "")) && !p.main().contains("transition"));

    // Ordinary headings, page breaks by hand, a slide in steps: the effect is on each page of the slide.
    let p = Project::new(&format!("{HEAD}= Une\n\nA\n\n= Deux\n\n- a\n- b\n"));
    p.compile();
    let out = p.apply(&[Change { steps: Some(vec![1, 2]), ..set(1, "slide", "wipe") }], &[0, 1]);
    assert_eq!(looks(&out), [("", ""), ("slide", "wipe"), ("slide", "wipe")], "{}", p.main());
    // Written by hand, in another language, with an empty line; an ordinary comment stays one.
    p.write("main.typ", &format!("{HEAD}// transition: on parle du budget\n= Une\n\nA\n\n// Übergang: Wischen\n\n= Deux\n\nB\n"));
    assert_eq!(looks(&p.compile()), [("", ""), ("wipe", "")]);
}

#[test]
fn what_cannot_appear_step_by_step_is_said() {
    let p = Project::new(&format!("{HEAD}= A\n\n#let x = 1\nTexte #x\n\n= B <b>\n\nTexte\n\n= C\n\n= D\n\n#pas-a-pas[\n  #for i in range(2) {{ apparait(i + 1)[x] }}\n]\n"));
    p.compile();
    let d = p.engine.deck(&p.root()).unwrap();
    assert!(d.slides.iter().all(|s| s.why.is_some() && s.points.is_empty()), "{:?}", d.slides);
}

#[test]
fn an_old_helper_file_is_renewed_only_if_nobody_edited_it() {
    let p = Project::new(MADE);
    p.compile();
    let d = p.engine.deck(&p.root()).unwrap();
    let go = || prepare(p.dir.path(), &d.file, &d.text, &[Change { steps: Some(vec![1, 2, 3, 4]), ..change(1) }], &show(&[0, 1, 2, 3, 4]), &d.makers, "fr");
    assert_eq!(go().unwrap().len(), 1);
    p.write("diapo.typ", "// à moi\n#let pas-a-pas(c) = c\n#let apparait(k, c) = c\n");
    assert!(go().is_err());
    std::fs::remove_file(p.dir.path().join("diapo.typ")).unwrap();
    assert_eq!(go().unwrap()[0].after, DIAPO_TYP);
}
