//! "Sources" window: references changed inside the user's own .bib files, and placed in the document.
use std::collections::HashMap;
use std::path::Path;

use typhive_core::cite_style::{connect, Edit};
use typhive_core::engine::{CompileRequest, Engine};
use typhive_core::glossary::Action;
use typhive_core::sources::{edit, first, read, Source};

type Overlay = HashMap<String, String>;

fn put(root: &Path, path: &str, text: &str) {
    let p = root.join(path);
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, text).unwrap();
}
fn get(root: &Path, path: &str) -> String {
    std::fs::read_to_string(root.join(path)).unwrap()
}
fn apply(root: &Path, e: &Edit) {
    let text: Vec<u16> = get(root, &e.file).encode_utf16().collect();
    let new = [&text[..e.from], &e.insert.encode_utf16().collect::<Vec<_>>(), &text[e.to..]].concat();
    std::fs::write(root.join(&e.file), String::from_utf16(&new).unwrap()).unwrap();
}
fn source(key: &str, kind: &str, fields: &[(&str, &str)]) -> Source {
    Source { key: key.into(), kind: kind.into(), fields: fields.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect() }
}
fn compiles(root: &Path) {
    let req = CompileRequest { root: root.to_string_lossy().into(), main: "main.typ".into(), overlay: Overlay::new() };
    let out = Engine::new().compile(&req);
    assert!(out.ok, "{:?}\n{}", out.diagnostics, get(root, "main.typ"));
}
fn none() -> Overlay {
    Overlay::new()
}

/// Like an export of Zotero, with everything a hand-written file can contain.
const BIB: &str = "% Mes sources 📚\n@string{gv = \"Gauthier\"}\n\n@Book{curie1910,\n  author = {Curie, Marie and {École, Haute}},\n  title = \"Traité de {R}adioactivité, tome 1\", % à relire\n  year = 1910,\n  publisher = gv # \" Villars\",\n  abstract = {Un texte = long, avec {accolades}}\n}\n\n@online{web:1, title={Site}, url={https://exemple.ch/a?b=1,2}, year={2024}}\n\n@misc{vide}\n@article(paren, title = {Entre parenthèses}, year = {2000})\n@book{cassee, title = {jamais fermée\n";

#[test]
fn reads_what_is_written() {
    let d = tempfile::tempdir().unwrap();
    let r = d.path();
    put(r, "settings/refs.bib", BIB);
    put(r, "autre.yml", "livre:\n  type: Book\n  title: Un livre\n  author: [\"Dupont, Anne\"]\n  date: 2020\n");
    put(r, "main.typ", "@curie1910 et @curie1910[p. 3], #cite(<web:1>), #cite(label(\"web:1\"))\n");
    let l = read(r, &none()).unwrap();
    assert_eq!(l.iter().map(|x| (x.source.key.as_str(), x.uses, x.editable)).collect::<Vec<_>>(), [("curie1910", 2, true), ("livre", 0, false), ("paren", 0, true), ("vide", 0, true), ("web:1", 2, true)]);
    let curie = &l[0];
    assert_eq!((curie.source.kind.as_str(), curie.file.as_str(), curie.line), ("book", "settings/refs.bib", 4));
    let f = |n: &str| curie.source.fields.iter().find(|x| x.0 == n).unwrap().1.clone();
    assert_eq!(f("author"), "Curie, Marie and {École, Haute}");
    assert_eq!(f("title"), "Traité de {R}adioactivité, tome 1");
    assert_eq!((f("year"), f("publisher"), f("abstract")), ("1910".into(), "gv # \" Villars\"".into(), "Un texte = long, avec {accolades}".into()));
    assert_eq!(l[4].source.fields[1].1, "https://exemple.ch/a?b=1,2");
    // Like the answer of doi.org.
    let s = first(" @article{Curie_1910, title={Radio}, DOI={10.1/x}, author={Curie, M.} }\n").unwrap();
    assert_eq!((s.key.as_str(), s.fields[1].0.as_str(), s.fields[2].1.as_str()), ("Curie_1910", "doi", "Curie, M."));
    assert!(first("sds").is_err());
    // What is being typed counts.
    let typed = Overlay::from([("settings/refs.bib".to_string(), "@book{neuf, title={N}}".to_string())]);
    assert!(read(r, &typed).unwrap().iter().any(|x| x.source.key == "neuf"));
}

#[test]
fn changes_only_what_was_asked() {
    for crlf in [false, true] {
        let nl = |s: &str| if crlf { s.replace('\n', "\r\n") } else { s.to_string() };
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        put(r, "refs.bib", &nl(BIB));
        let run = |a: Action, s: &Source| edit(r, &none(), "refs.bib", a, s).map(|e| apply(r, &e)).map(|_| get(r, "refs.bib").replace("\r\n", "\n"));
        // The same values: not one letter moves.
        for l in read(r, &none()).unwrap() {
            assert_eq!(run(Action::Change, &l.source).unwrap(), BIB);
        }
        let t = run(Action::Change, &source("curie1910", "book", &[("title", "Traité"), ("year", "1911")])).unwrap();
        assert_eq!(t, BIB.replace("\"Traité de {R}adioactivité, tome 1\"", "{Traité}").replace("year = 1910", "year = {1911}"));
        // A new field, the last one removed in the same go, the type changed.
        let t = run(Action::Change, &source("curie1910", "mvbook", &[("abstract", ""), ("doi", "10.1/x")])).unwrap();
        assert!(t.contains("@mvbook{curie1910,") && t.contains("% à relire") && t.contains("doi = {10.1/x}") && !t.contains("abstract"), "{t}");
        let t = run(Action::Change, &source("vide", "misc", &[("title", "Plus vide")])).unwrap();
        assert!(t.contains("@misc{vide,\n  title = {Plus vide}}"), "{t}");
        let t = run(Action::Change, &source("web:1", "online", &[("url", ""), ("title", "Autre")])).unwrap();
        assert!(t.contains("@online{web:1, title={Autre}, year={2024}}"), "{t}");
        let t = run(Action::Delete, &source("web:1", "online", &[])).unwrap();
        assert!(!t.contains("web:1") && t.contains("% Mes sources 📚") && t.contains("@string{gv"), "{t}");
        assert_eq!(read(r, &none()).unwrap().len(), 3);
    }
}

#[test]
fn refuses_what_would_break_the_file() {
    let d = tempfile::tempdir().unwrap();
    let r = d.path();
    put(r, "refs.bib", BIB);
    put(r, "s.yml", "a:\n  type: Book\n  title: A\n");
    let bad = |file: &str, a: Action, s: &Source| assert!(edit(r, &none(), file, a, s).is_err(), "{s:?}");
    bad("refs.bib", Action::Change, &source("curie1910", "book", &[("title", "une { ouverte")]));
    bad("refs.bib", Action::Change, &source("curie1910", "book", &[("title", "a } b { c")]));
    bad("refs.bib", Action::Change, &source("inconnue", "book", &[]));
    bad("refs.bib", Action::Change, &source("vide", "bo ok", &[]));
    bad("refs.bib", Action::Add, &source("curie1910", "book", &[("title", "T")]));
    for key in ["", "deux mots", "a,b", "a}", "fin."] {
        bad("refs.bib", Action::Add, &source(key, "book", &[("title", "T")]));
    }
    bad("s.yml", Action::Change, &source("a", "book", &[("title", "T")]));
    bad("../ailleurs.bib", Action::Add, &source("k", "book", &[("title", "T")]));
}

#[test]
fn an_added_source_can_be_cited() {
    let d = tempfile::tempdir().unwrap();
    let r = d.path();
    put(r, "references/refs.bib", "");
    put(r, "main.typ", "Texte.\n");
    let s = source("dupont2024", "article", &[("author", "Dupont, Anne and Müller, Jörg"), ("title", "L'étude à 100 %"), ("journaltitle", "Revue"), ("year", "2024"), ("volume", "")]);
    apply(r, &edit(r, &none(), "references/refs.bib", Action::Add, &s).unwrap());
    apply(r, &edit(r, &none(), "references/refs.bib", Action::Add, &source("b", "book", &[("title", "Deux"), ("author", "B"), ("year", "2020")])).unwrap());
    let t = get(r, "references/refs.bib");
    assert!(t.starts_with("@article{dupont2024,\n  author = ") && t.contains("},\n}\n\n@book{b,\n") && !t.contains("volume"), "{t}");
    // Nothing reads the file yet: added at the end, once.
    let e = connect(r, "main.typ", &none(), "references/refs.bib").unwrap();
    assert_eq!(e.len(), 1);
    apply(r, &e[0]);
    assert_eq!(get(r, "main.typ"), "Texte.\n\n#bibliography(\"/references/refs.bib\", style: \"ieee\")\n");
    assert!(connect(r, "main.typ", &none(), "references/refs.bib").unwrap().is_empty());
    put(r, "main.typ", &get(r, "main.typ").replace("Texte.", "Voir @dupont2024 et @b."));
    compiles(r);
}

#[test]
fn a_second_bib_file_joins_the_bibliography() {
    let bib = |k: &str| format!("@book{{{k}, title={{T}}, author={{A}}, year={{2020}}}}\n");
    for (written, wanted) in [
        ("#bibliography(\"../a.bib\", style: \"apa\")", "#bibliography((\"../a.bib\", \"/docs/b.bib\"), style: \"apa\")"),
        ("#bibliography(style: \"apa\", (\"../a.bib\",\n))", "#bibliography(style: \"apa\", (\"../a.bib\", \"/docs/b.bib\"))"),
        ("#bibliography((\"../a.bib\"))", "#bibliography((\"../a.bib\", \"/docs/b.bib\"))"),
    ] {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        put(r, "a.bib", &bib("a"));
        put(r, "docs/b.bib", &bib("b"));
        put(r, "layout/fin.typ", &format!("é {written}\n"));
        put(r, "main.typ", "@a #cite(<b>)\n#include \"layout/fin.typ\"\n");
        assert!(connect(r, "main.typ", &none(), "a.bib").unwrap().is_empty(), "already read");
        for e in connect(r, "main.typ", &none(), "docs/b.bib").unwrap() {
            apply(r, &e);
        }
        assert_eq!(get(r, "layout/fin.typ"), format!("é {wanted}\n"));
        compiles(r);
    }
    // A style chosen by a rule of the document is not overruled.
    let d = tempfile::tempdir().unwrap();
    put(d.path(), "b.bib", &bib("b"));
    put(d.path(), "main.typ", "#set bibliography(style: \"apa\")\n@b\n");
    apply(d.path(), &connect(d.path(), "main.typ", &none(), "b.bib").unwrap()[0]);
    assert!(get(d.path(), "main.typ").ends_with("#bibliography(\"/b.bib\")\n"));
    compiles(d.path());
    // Chosen by the code of a template: said, never guessed.
    let d = tempfile::tempdir().unwrap();
    put(d.path(), "b.bib", &bib("b"));
    put(d.path(), "main.typ", "#let modele(f) = bibliography(f)\n");
    assert!(connect(d.path(), "main.typ", &none(), "b.bib").unwrap_err().to_string().contains("b.bib"));
}

#[test]
fn a_key_is_renamed_everywhere() {
    use typhive_core::sources::rename;
    let d = tempfile::tempdir().unwrap();
    let r = d.path();
    put(r, "refs/a.bib", "% 📚 Aut1\n@book{Aut1, title = {Aut1}, author = {A}, year = 2020}\n@book{Aut10, title = {B}, author = {B}, year = 2021}\n@inbook{c, crossref = {Aut1}, title = {C}, author = {C}, year = 2020}\n");
    put(r, "main.typ", "📚 @Aut1. Et @Aut1[p. 3], @Aut10, @Aut1: #cite(<Aut1>) #cite(label(\"Aut1\"), form: \"prose\") `@Aut1` // @Aut1\n#include \"b.typ\"\n= T <titre>\n#bibliography(\"refs/a.bib\")\n");
    put(r, "b.typ", "Aut1 @Aut1\n");
    compiles(r);
    let list = rename(r, &none(), "Aut1", "dupont-2024").unwrap();
    let mut files: Vec<&str> = list.iter().map(|e| e.file.as_str()).collect();
    files.dedup();
    assert_eq!(files, ["b.typ", "main.typ", "refs/a.bib"]);
    for e in list.iter().rev() {
        apply(r, e);
    }
    assert_eq!(get(r, "main.typ"), "📚 @dupont-2024. Et @dupont-2024[p. 3], @Aut10, @dupont-2024: #cite(<dupont-2024>) #cite(label(\"dupont-2024\"), form: \"prose\") `@Aut1` // @Aut1\n#include \"b.typ\"\n= T <titre>\n#bibliography(\"refs/a.bib\")\n");
    assert_eq!(get(r, "b.typ"), "Aut1 @dupont-2024\n");
    assert!(get(r, "refs/a.bib").contains("@book{dupont-2024, title = {Aut1}") && get(r, "refs/a.bib").contains("crossref = {dupont-2024}"));
    compiles(r);
    // Already a source, a label of the text, or not readable after "@".
    for bad in ["Aut10", "titre", "a b", ""] {
        assert!(rename(r, &none(), "dupont-2024", bad).is_err(), "{bad}");
    }
    assert!(rename(r, &none(), "inconnu", "x").is_err());
}
