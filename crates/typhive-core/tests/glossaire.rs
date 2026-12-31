//! Acronyms, abbreviations, glossary and citation style: what is written compiles, and the lists of a user's template are respected.
use std::collections::HashMap;
use std::path::Path;

use typhive_core::cite_style::{self, Edit};
use typhive_core::engine::{CompileRequest, Engine};
use typhive_core::glossary::{self, Action, Word};

type Overlay = HashMap<String, String>;

fn put(root: &Path, path: &str, text: &str) {
    let p = root.join(path);
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, text).unwrap();
}
fn apply(root: &Path, edits: &[Edit]) {
    // From the end: earlier positions stay right.
    for e in edits.iter().rev() {
        let text: Vec<u16> = std::fs::read_to_string(root.join(&e.file)).unwrap().encode_utf16().collect();
        let new = [&text[..e.from], &e.insert.encode_utf16().collect::<Vec<_>>(), &text[e.to..]].concat();
        std::fs::write(root.join(&e.file), String::from_utf16(&new).unwrap()).unwrap();
    }
}
fn word(key: &str, short: &str, long: &str, description: &str) -> Word {
    Word { key: key.into(), short: short.into(), long: long.into(), description: description.into(), ..Default::default() }
}
/// Compiles, and returns the text of the document (through the Word export's reader: the PDF text).
fn text(root: &Path) -> String {
    let req = CompileRequest { root: root.to_string_lossy().into(), main: "main.typ".into(), overlay: Overlay::new() };
    let e = Engine::new();
    let out = e.compile(&req);
    assert!(out.ok, "{:?}\n{}", out.diagnostics, std::fs::read_to_string(root.join("main.typ")).unwrap());
    assert!(!out.diagnostics.iter().any(|d| d.message.contains("converge")), "{:?}", out.diagnostics);
    if let Ok(to) = std::env::var("VOIR") {
        e.export(&req, &Path::new(&to).join(format!("{}.png", root.file_name().unwrap().to_string_lossy())), "png", 80).unwrap();
    }
    let to = root.join("sortie.docx");
    typhive_core::convert::export_docx(&req, &to, "fr", None).unwrap();
    let mut zip = zip::ZipArchive::new(std::fs::File::open(&to).unwrap()).unwrap();
    let mut xml = String::new();
    std::io::Read::read_to_string(&mut zip.by_name("word/document.xml").unwrap(), &mut xml).unwrap();
    let mut plain = String::new();
    let mut tag = false;
    for c in xml.replace("</w:p>", "\n").chars() {
        match c { '<' => tag = true, '>' => tag = false, c if !tag => plain.push(c), _ => {} }
    }
    plain.replace("&apos;", "'").replace("&quot;", "\"").replace("&amp;", "&").replace('\u{2019}', "'")
}
const EMPTY: fn() -> Overlay = Overlay::new;

/// A new project, exactly as the window does it.
fn installed(main: &str) -> tempfile::TempDir {
    let d = tempfile::tempdir().unwrap();
    put(d.path(), "main.typ", main);
    glossary::install(d.path(), "fr").unwrap();
    for (file, name, w) in [
        ("references/acronymes.typ", "mes-acronymes", word("hei", "HEI", "Haute École d'Ingénierie", "")),
        ("references/acronymes.typ", "mes-acronymes", word("pwm", "PWM", "Pulse Width Modulation", "Réglage par \"impulsions\" \\ #1.")),
        ("references/acronymes.typ", "mes-acronymes", word("jamais", "JAM", "Jamais cité", "")),
        ("references/abreviations.typ", "mes-abreviations", word("ca", "ca.", "circa", "")),
        ("references/termes.typ", "mes-termes", word("couple", "couple", "", "Force qui fait tourner.")),
    ] {
        let e = glossary::edit(d.path(), &EMPTY(), file, name, Action::Add, &w).unwrap();
        apply(d.path(), &[e]);
    }
    apply(d.path(), &glossary::connect(d.path(), "main.typ", &EMPTY()).unwrap());
    d
}

#[test]
fn a_new_glossary_defines_once_then_lists_only_what_is_used() {
    let d = installed("// Mon rapport\n#set document(title: \"Essai\")\n#set page(width: 14cm, height: auto)\n#set text(lang: \"fr\")\n#outline()\n= Le @pwm en titre\nÀ la @hei puis @hei et @hei:pl, @hei:long. Un @couple. Vers @ca 1900, @ca 1920. Voir @t.\n= Autre <t>\n#set heading(numbering: \"1.\")\n== Numéroté <n>\nVoir @n.\n");
    let main = std::fs::read_to_string(d.path().join("main.typ")).unwrap();
    assert!(main.starts_with("// Mon rapport\n#import"), "{main}");
    let fail = main.contains("Voir @t.");
    assert!(fail);
    // A heading without a number cannot be referenced: that error of Typst must stay, it is not ours to hide.
    let main = main.replace(" Voir @t.", "");
    put(d.path(), "main.typ", &main);
    let t = text(d.path());
    assert!(t.contains("À la Haute École d'Ingénierie (HEI) puis HEI et HEI, Haute École d'Ingénierie."), "{t}");
    assert!(t.contains("Vers circa (ca.) 1900, ca. 1920."), "{t}");
    assert_eq!(t.matches("Pulse Width Modulation (PWM)").count(), 1, "{t}");
    assert!(t.contains("Table des acronymes") && t.contains("Table des abréviations") && t.contains("Glossaire"), "{t}");
    assert!(t.contains("Force qui fait tourner.") && t.contains("Réglage par \"impulsions\" \\ #1.") && !t.contains("Jamais cité"), "{t}");
    let g = glossary::read(d.path(), &EMPTY()).unwrap();
    assert!(!g.to_connect);
    let of = |k: &str| g.lists.iter().flat_map(|l| &l.words).find(|w| w.word.key == k).unwrap().uses;
    assert_eq!((of("hei"), of("ca"), of("jamais")), (4, 2, 0));
    let r = typhive_core::bib::analyze(d.path()).unwrap();
    assert!(r.missing.is_empty() && r.glossary.is_empty(), "{:?} {:?}", r.missing, r.glossary);
    assert_eq!(r.words.len(), 5);
}

#[test]
fn a_document_without_any_word_shows_no_list_and_no_error() {
    let d = tempfile::tempdir().unwrap();
    put(d.path(), "main.typ", "Bonjour.\n");
    glossary::install(d.path(), "de").unwrap();
    apply(d.path(), &glossary::connect(d.path(), "main.typ", &EMPTY()).unwrap());
    let t = text(d.path());
    assert!(t.contains("Bonjour") && !t.contains("List of"), "{t}");
    assert_eq!(glossary::connect(d.path(), "main.typ", &EMPTY()).unwrap(), vec![], "a second time: nothing more");
    // Never overwritten.
    put(d.path(), "references/termes.typ", "#let mes-termes = ((key: \"a\", short: \"A\"),)\n");
    glossary::install(d.path(), "fr").unwrap();
    assert!(std::fs::read_to_string(d.path().join("references/termes.typ")).unwrap().contains("\"A\""));
}

#[test]
fn lists_come_before_the_bibliography() {
    let d = installed("Le @hei et @curie.\n\n#bibliography(\"refs.bib\")\n");
    put(d.path(), "refs.bib", "@book{curie, author={Curie, Marie}, title={Radio}, year={1910}, publisher={G}}\n");
    let main = std::fs::read_to_string(d.path().join("main.typ")).unwrap();
    assert!(main.ends_with("#tables-glossaire()\n\n#bibliography(\"refs.bib\")\n"), "{main}");
    let t = text(d.path());
    assert!(t.contains("[1]") && t.contains("Haute École"), "{t}");
    // Same name as a source or a label: refused, one of the two would be lost.
    let e = glossary::edit(d.path(), &EMPTY(), "references/termes.typ", "mes-termes", Action::Add, &word("curie", "Curie", "", "")).unwrap_err();
    assert!(e.to_string().contains("@curie"), "{e}");
    assert!(glossary::edit(d.path(), &EMPTY(), "references/termes.typ", "mes-termes", Action::Add, &word("deux mots", "x", "", "")).is_err());
    assert!(glossary::edit(d.path(), &EMPTY(), "references/termes.typ", "mes-termes", Action::Add, &word("vide", " ", "", "")).is_err());
}

/// Same shape as the template of a user: its own lists in `settings/`, their comments, its own functions.
const OWN: &str = "// ACRONYMES\n// key (obligatoire)\n\n#let mes-acronymes = (\n  (\n    key: \"hei\",\n    short: \"HEI\",\n    long: \"Haute École\", // à compléter\n  ),\n  (\n    key: \"pwm\",\n    short: \"PWM\",\n    long: [Pulse _Width_ Modulation],\n    group: \"élec\",\n  ),\n)\n";

#[test]
fn the_lists_of_a_template_are_changed_in_place() {
    for crlf in [false, true] {
        let nl = |s: &str| if crlf { s.replace('\n', "\r\n") } else { s.to_string() };
        let d = tempfile::tempdir().unwrap();
        put(d.path(), "settings/acronymes.typ", &nl(OWN));
        put(d.path(), "settings/abreviations.typ", "#let mes-abreviations = ()\n");
        put(d.path(), "main.typ", "@hei @hei:pl\n#let couleurs = ((nom: \"a\"),)\n");
        let g = glossary::read(d.path(), &EMPTY()).unwrap();
        assert_eq!(g.lists.iter().map(|l| (l.kind, l.words.len())).collect::<Vec<_>>(), [("acronyms", 2), ("abbreviations", 0)]);
        assert!(!g.to_connect, "this template has its own functions: nothing to add");
        assert_eq!(g.lists[0].words[0].uses, 2);
        let f = "settings/acronymes.typ";
        let run = |a: Action, w: &Word| {
            let e = glossary::edit(d.path(), &EMPTY(), f, "mes-acronymes", a, w).unwrap();
            apply(d.path(), &[e]);
            std::fs::read_to_string(d.path().join(f)).unwrap()
        };
        let mut w = g.lists[0].words[0].word.clone();
        w.long = "Haute École d'Ingénierie".into();
        w.plural = "HEIs".into();
        let t = run(Action::Change, &w);
        assert_eq!(t, nl(&OWN.replace("\"Haute École\"", "\"Haute École d'Ingénierie\"").replace("\"Haute École d'Ingénierie\",", "\"Haute École d'Ingénierie\",\n    plural: \"HEIs\",")), "comments and layout kept");
        // Content written with markup stays content; unknown fields stay.
        let mut w = g.lists[0].words[1].word.clone();
        assert_eq!(w.long, "Pulse _Width_ Modulation");
        w.long = "Modulation de *largeur*".into();
        let t = run(Action::Change, &w);
        assert!(t.contains("long: [Modulation de *largeur*]") && t.contains("group: \"élec\""), "{t}");
        let t = run(Action::Add, &word("hes-so", "HES-SO", "Haute école \"spé\"", ""));
        assert!(t.ends_with(&nl("  (\n    key: \"hes-so\",\n    short: \"HES-SO\",\n    long: \"Haute école \\\"spé\\\"\",\n  ),\n)\n")), "{t}");
        let t = run(Action::Delete, &word("pwm", "", "", ""));
        assert!(!t.contains("pwm") && t.contains("\"hei\"") && t.contains("hes-so"), "{t}");
        run(Action::Delete, &word("hei", "", "", ""));
        let t = run(Action::Delete, &word("hes-so", "", "", ""));
        assert!(t.contains(&nl("#let mes-acronymes = (\n)")), "{t}");
        assert_eq!(glossary::read(d.path(), &EMPTY()).unwrap().lists[0].words.len(), 0, "an emptied list is still there");
        run(Action::Add, &word("a", "A", "", ""));
        assert!(glossary::edit(d.path(), &EMPTY(), f, "mes-acronymes", Action::Delete, &word("b", "", "", "")).is_err());
    }
}

#[test]
fn unusual_lists() {
    for (before, count) in [
        ("#let mes-acronymes = ((key: \"a\", short: \"A\"))", 1),
        ("#let mes-acronymes = ((key: \"a\", short: \"A\"), (key: \"b\", short: \"B\"))", 2),
        ("#let mes-acronymes = ()", 0),
        ("#let mes-acronymes = (\n)", 0),
        ("#let mes-acronymes = (\n  // rien\n)", 0),
    ] {
        let d = tempfile::tempdir().unwrap();
        put(d.path(), "l.typ", before);
        let w = word("neuf", "N", "Neuf", "");
        let e = glossary::edit(d.path(), &EMPTY(), "l.typ", "mes-acronymes", Action::Add, &w).unwrap_or_else(|e| panic!("{before}: {e}"));
        apply(d.path(), &[e]);
        let g = glossary::read(d.path(), &EMPTY()).unwrap();
        assert_eq!(g.lists[0].words.len(), count + 1, "{before}");
        for k in g.lists[0].words.iter().map(|w| w.word.clone()).collect::<Vec<_>>() {
            let changed = Word { description: "Un « mot » \"dit\"".into(), ..k.clone() };
            apply(d.path(), &[glossary::edit(d.path(), &EMPTY(), "l.typ", "mes-acronymes", Action::Change, &changed).unwrap()]);
            let now = glossary::read(d.path(), &EMPTY()).unwrap();
            assert_eq!(now.lists[0].words.iter().find(|w| w.word.key == k.key).unwrap().word, changed);
        }
    }
}

#[test]
fn every_citation_style_is_drawn() {
    let e = Engine::new();
    let d = tempfile::tempdir().unwrap();
    let root = d.path().to_string_lossy().to_string();
    let all = cite_style::styles();
    assert!(all.len() > 70, "{}", all.len());
    let head: Vec<&str> = all.iter().take_while(|s| s.common).map(|s| s.id.as_str()).collect();
    assert_eq!(head.len(), 12, "{head:?}");
    let kind = |id: &str| all.iter().find(|s| s.id == id).unwrap().kind;
    assert_eq!((kind("ieee"), kind("apa"), kind("chicago-notes")), ("number", "author", "note"));
    assert!(!all.iter().any(|s| s.id == "alphanumeric"), "not made for a bibliography");
    for s in all {
        let (svg, w, h) = e.cite_svg(&root, &s.id, "fr").unwrap_or_else(|x| panic!("{} : {x}", s.id));
        assert!(svg.starts_with("<svg") && w > 300.0 && h > 60.0, "{}", s.id);
    }
    // With the project's own references, then with an unreadable file: the preview still shows something.
    put(d.path(), "refs.bib", "@book{moi, author={Moi, Jean}, title={Mon livre}, year={2020}}\n");
    let own = e.cite_svg(&root, "apa", "de").unwrap().0;
    put(d.path(), "refs.bib", "@book{moi, author={Moi, Jean}, title={Mon livre}, year={2020}\n@book{");
    assert_ne!(own, e.cite_svg(&root, "apa", "de").unwrap().0);
}

#[test]
fn the_style_is_written_wherever_the_bibliography_is() {
    let cases = [
        ("#bibliography(\"refs.bib\")", "#bibliography(\"refs.bib\", style: \"apa\")"),
        ("#bibliography(\"refs.bib\", style: \"ieee\", title: none)", "#bibliography(\"refs.bib\", style: \"apa\", title: none)"),
        ("#bibliography(\n  \"refs.bib\",\n  title: [Sources],\n)", "#bibliography(\n  \"refs.bib\",\n  title: [Sources], style: \"apa\"\n)"),
        ("#set bibliography(style: \"mla\")\n#bibliography(\"refs.bib\")", "#set bibliography(style: \"apa\")\n#bibliography(\"refs.bib\")"),
        ("#set bibliography(title: [É])\n#bibliography(\"refs.bib\")", "#set bibliography(title: [É])\n#bibliography(\"refs.bib\", style: \"apa\")"),
        ("Été 🎉 // #bibliography(\"x.bib\")\n#let fin() = { bibliography(\"refs.bib\") }\n#fin()", "Été 🎉 // #bibliography(\"x.bib\")\n#let fin() = { bibliography(\"refs.bib\", style: \"apa\") }\n#fin()"),
        ("Fin.\n", "Fin.\n\n#bibliography(\"/refs.bib\", style: \"apa\")\n"),
    ];
    for (before, after) in cases {
        let d = tempfile::tempdir().unwrap();
        put(d.path(), "refs.bib", "@book{moi, author={Moi, Jean}, title={Mon livre}, year={2020}, publisher={X}}\n");
        put(d.path(), "main.typ", &format!("Voir @moi.\n{before}"));
        apply(d.path(), &cite_style::change(d.path(), "main.typ", &EMPTY(), "apa").unwrap());
        assert_eq!(std::fs::read_to_string(d.path().join("main.typ")).unwrap(), format!("Voir @moi.\n{after}"));
        assert!(text(d.path()).contains("(Moi, 2020)"), "{after}");
        let s = cite_style::state(d.path(), &EMPTY()).unwrap();
        assert_eq!((s.style.as_deref(), s.placed), (Some("apa"), true));
        assert_eq!(cite_style::change(d.path(), "main.typ", &EMPTY(), "apa").unwrap(), vec![]);
    }
}

#[test]
fn style_left_alone_or_given_by_a_file() {
    let d = tempfile::tempdir().unwrap();
    put(d.path(), "main.typ", "Fin.\n");
    assert!(cite_style::change(d.path(), "main.typ", &EMPTY(), "apa").is_err(), "no source yet");
    assert!(cite_style::change(d.path(), "main.typ", &EMPTY(), "inconnu").is_err());
    put(d.path(), "refs.bib", "@book{moi, author={Moi, Jean}, title={Mon livre}, year={2020}}\n");
    put(d.path(), "main.typ", "#let s = \"apa\"\n@moi #bibliography(\"refs.bib\", style: s)\n");
    assert_eq!(cite_style::state(d.path(), &EMPTY()).unwrap().style, None);
    assert!(cite_style::change(d.path(), "main.typ", &EMPTY(), "apa").is_err(), "chosen by the user's code");
    // What is being typed counts, not only the file.
    let typed = Overlay::from([("main.typ".to_string(), "#bibliography(\"refs.bib\", style: \"american-psychological-association\")".to_string())]);
    assert_eq!(cite_style::state(d.path(), &typed).unwrap().style.as_deref(), Some("apa"));
    put(d.path(), "styles/ecole.csl", "<style/>");
    put(d.path(), "ch/fin.typ", "#bibliography(\"../refs.bib\")");
    put(d.path(), "main.typ", "#include \"ch/fin.typ\"\n");
    assert_eq!(cite_style::state(d.path(), &EMPTY()).unwrap().own, ["styles/ecole.csl"]);
    let e = cite_style::change(d.path(), "main.typ", &EMPTY(), "styles/ecole.csl").unwrap();
    assert_eq!((e[0].file.as_str(), e[0].insert.as_str()), ("ch/fin.typ", ", style: \"/styles/ecole.csl\""));
}

/// Asked by a user: one folder for everything, but only after searching what the project already has.
#[test]
fn one_folder_and_only_what_exists_nowhere() {
    for lang in ["fr", "en", "de"] {
        let d = tempfile::tempdir().unwrap();
        put(d.path(), "main.typ", "Bonjour.\n");
        let made = glossary::install(d.path(), lang).unwrap();
        assert_eq!(made, ["references/refs.bib", "references/acronymes.typ", "references/abreviations.typ", "references/termes.typ", "references/glossaire.typ"]);
        assert!(glossary::install(d.path(), lang).unwrap().is_empty(), "a second time: nothing");
        // Still empty: the style can be chosen, the document compiles, and the first source goes into this file.
        apply(d.path(), &cite_style::change(d.path(), "main.typ", &EMPTY(), "apa").unwrap());
        assert!(std::fs::read_to_string(d.path().join("main.typ")).unwrap().contains("#bibliography(\"/references/refs.bib\", style: \"apa\")"));
        text(d.path());
        typhive_core::bib::append_bibtex(d.path(), "references/refs.bib", "@book{curie, author={Curie, Marie}, title={Radio}, year={1910}, publisher={G}}").unwrap();
        put(d.path(), "main.typ", &std::fs::read_to_string(d.path().join("main.typ")).unwrap().replace("Bonjour.", "Voir @curie."));
        assert!(text(d.path()).contains("Curie, 1910"));
    }
    // Sources elsewhere, even an empty file: no second one. Lists elsewhere: none added.
    let d = tempfile::tempdir().unwrap();
    put(d.path(), "main.typ", "Bonjour.\n");
    put(d.path(), "biblio/mes sources.bib", "");
    assert_eq!(cite_style::state(d.path(), &EMPTY()).unwrap().sources, ["biblio/mes sources.bib"]);
    assert!(!glossary::install(d.path(), "fr").unwrap().contains(&"references/refs.bib".to_string()));
    let d = tempfile::tempdir().unwrap();
    put(d.path(), "main.typ", "Bonjour.\n");
    put(d.path(), "settings/acronymes.typ", "#let mes-acronymes = ((key: \"a\", short: \"A\", long: \"Aa\"),)\n");
    // Seen by the user on 31 Dec 2026: with only acronyms of their own, no abbreviation could be added. The two missing lists
    // are made, never a second list of acronyms, and the document uses them beside its own.
    assert_eq!(glossary::install(d.path(), "fr").unwrap(), ["references/refs.bib", "references/abreviations.typ", "references/termes.typ", "references/glossaire.typ"]);
    let e = glossary::edit(d.path(), &EMPTY(), "references/abreviations.typ", "mes-abreviations", Action::Add, &word("env", "env.", "environ", "")).unwrap();
    apply(d.path(), &[e]);
    put(d.path(), "main.typ", "#set text(lang: \"fr\")\n#import \"settings/acronymes.typ\": mes-acronymes\n#show ref: it => { let m = mes-acronymes.find(m => m.key == str(it.target)); if m == none { it } else [#m.long (propre)] }\nLe @a, puis @env 20.\n");
    apply(d.path(), &glossary::connect(d.path(), "main.typ", &EMPTY()).unwrap());
    let t = text(d.path());
    assert!(t.contains("Le Aa (propre), puis environ (env.) 20.") && t.contains("Table des abréviations") && !t.contains("Table des acronymes"), "{t}");
    assert!(glossary::install(d.path(), "fr").unwrap().is_empty());
    // The three elsewhere: nothing.
    let d = tempfile::tempdir().unwrap();
    put(d.path(), "main.typ", "Bonjour.\n");
    put(d.path(), "mots.typ", "#let acronymes = ()\n#let abreviations = ()\n#let glossaire = ()\n");
    assert_eq!(glossary::install(d.path(), "fr").unwrap(), ["references/refs.bib"]);
}

/// A template with its own glossary may keep its lists in `references/` too: Typhiv must not add a second glossary to it.
#[test]
fn lists_of_a_template_in_the_references_folder_stay_its_own() {
    let d = tempfile::tempdir().unwrap();
    let r = d.path();
    let put = |f: &str, t: &str| {
        std::fs::create_dir_all(r.join(f).parent().unwrap()).unwrap();
        std::fs::write(r.join(f), t).unwrap();
    };
    put("references/refs.bib", "");
    for (f, n) in [("acronymes", "mes-acronymes"), ("abreviations", "mes-abreviations"), ("termes", "mes-termes")] {
        put(&format!("references/{f}.typ"), &format!("#let {n} = (\n)\n"));
    }
    put("layout/lib.typ", "#import \"../references/acronymes.typ\": mes-acronymes\n#import \"/references/abreviations.typ\": mes-abreviations\n#import \"../references/termes.typ\": mes-termes\n");
    put("main.typ", "#import \"layout/lib.typ\": *\nTexte.\n");
    let g = typhive_core::glossary::read(r, &Default::default()).unwrap();
    assert!(!g.to_connect && g.lists.len() == 3 && g.lists.iter().all(|l| l.own));
    assert!(typhive_core::glossary::install(r, "fr").unwrap().is_empty());
    assert!(typhive_core::glossary::connect(r, "main.typ", &Default::default()).unwrap().is_empty());
}
