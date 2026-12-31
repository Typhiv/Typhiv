use typhive_core::bib::*;

const BIB: &str = r#"
@book{knuth84, author = {Donald E. Knuth and Leslie Lamport}, title = {The {TeX}book}, year = 1984}
@article{doe2020,
  title = "Un titre",
  author = "Jane Doe",
  date = {2020-05-01}
}
@comment{ignoré}
"#;

#[test]
fn parses_bibtex() {
    let e = parse_bibtex(BIB, "refs.bib");
    assert_eq!(e.len(), 2);
    assert_eq!(e[0].key, "knuth84");
    assert_eq!(e[0].title, "The TeXbook");
    assert_eq!(e[0].authors, "Donald E. Knuth; Leslie Lamport");
    assert_eq!(e[0].year, "1984");
    assert_eq!(e[1].year, "2020");
    assert_eq!(e[1].line, 3);
}

#[test]
fn parses_hayagriva() {
    let y = "harry:\n    type: Book\n    title: Harry Potter\n    author:\n      - Rowling, J. K.\n      - Autre, A.\n    date: 1997\n\nsolo:\n    type: Article\n    title: \"Court\"\n    author: Martin\n";
    let e = parse_hayagriva(y, "r.yml");
    assert_eq!(e.len(), 2);
    assert_eq!(e[0].authors, "Rowling, J. K.; Autre, A.");
    assert_eq!(e[0].year, "1997");
    assert_eq!(e[1].authors, "Martin");
}

#[test]
fn finds_missing_and_unused() {
    let d = tempfile::tempdir().unwrap();
    std::fs::write(d.path().join("refs.bib"), BIB).unwrap();
    std::fs::write(d.path().join("main.typ"), "= T <intro>\nVoir @knuth84 et @inconnu, puis @intro et #cite(<absent>).\n#bibliography(\"refs.bib\")\n").unwrap();
    let r = analyze(d.path()).unwrap();
    let miss: Vec<_> = r.missing.iter().map(|m| m.0.as_str()).collect();
    assert_eq!(miss, vec!["inconnu", "absent"]);
    assert_eq!(r.unused, vec!["doe2020"]);
    assert!(r.labels.iter().any(|l| l.0 == "intro"));
}

#[test]
fn appends_without_duplicates() {
    let d = tempfile::tempdir().unwrap();
    let k = append_bibtex(d.path(), "refs.bib", "@misc{a1, title={X}}").unwrap();
    assert_eq!(k, "a1");
    assert!(append_bibtex(d.path(), "refs.bib", "@misc{a1, title={Y}}").is_err());
    assert!(append_bibtex(d.path(), "refs.bib", "n'importe quoi").is_err());
    append_bibtex(d.path(), "refs.bib", "@misc{a2, title={Z}}").unwrap();
    assert_eq!(parse_bibtex(&std::fs::read_to_string(d.path().join("refs.bib")).unwrap(), "refs.bib").len(), 2);
}

#[test]
fn abbreviations_are_not_missing_references() {
    let d = tempfile::tempdir().unwrap();
    let r = d.path();
    std::fs::create_dir_all(r.join("settings")).unwrap();
    std::fs::write(r.join("settings/refs.bib"), "@book{k1, title={T}, author={A}, year={2020}}\n").unwrap();
    std::fs::write(r.join("settings/acro.typ"), "#let acronyms = (\"hei\": \"Haute école\")\n").unwrap();
    std::fs::write(r.join("main.typ"), "Voir @hei et @k1 et @vraiment-absent.\n#bibliography(\"settings/refs.bib\")\n").unwrap();
    let rep = typhive_core::bib::analyze(r).unwrap();
    assert_eq!(rep.glossary, vec!["hei"]);
    assert_eq!(rep.missing.iter().map(|m| m.0.as_str()).collect::<Vec<_>>(), vec!["vraiment-absent"]);
    assert_eq!(rep.used_bibs, vec!["settings/refs.bib"]);
}

/// Seen on the user's computer on 31 Dec 2026: "layout/../settings/refs.bib" was offered as the destination, then refused ("path not allowed").
#[test]
fn a_bibliography_reached_through_a_parent_folder_can_be_added_to() {
    let d = tempfile::tempdir().unwrap();
    let r = d.path();
    std::fs::create_dir_all(r.join("settings")).unwrap();
    std::fs::create_dir_all(r.join("layout/deep")).unwrap();
    std::fs::write(r.join("settings/refs.bib"), "@book{k1, title={T}, author={A}, year={2020}}\n").unwrap();
    std::fs::write(r.join("layout/end.typ"), "#bibliography(\"../settings/refs.bib\")\n").unwrap();
    std::fs::write(r.join("layout/deep/x.typ"), "#bibliography(\"../../settings/./refs.bib\")\n#bibliography(\"../../../outside.bib\")\n").unwrap();
    std::fs::write(r.join("main.typ"), "@k1 #include \"layout/end.typ\"\n#let b = \"/settings/refs.bib\"\n").unwrap();
    let rep = typhive_core::bib::analyze(r).unwrap();
    assert_eq!(rep.used_bibs, vec!["settings/refs.bib"], "one file, one name");
    assert_eq!(append_bibtex(r, &rep.used_bibs[0], "@book{k2, title={U}, author={B}, year={2021}}").unwrap(), "k2");
    assert!(std::fs::read_to_string(r.join("settings/refs.bib")).unwrap().contains("@book{k2"));
    // A path that leaves the folder is still refused when writing.
    assert!(append_bibtex(r, "../outside.bib", "@book{k3, title={U}}").is_err());
}

/// Old .bib files are often not in UTF-8: adding a reference used to treat them as empty and overwrite the whole bibliography.
#[test]
fn a_bibliography_we_cannot_read_is_never_overwritten() {
    let d = tempfile::tempdir().unwrap();
    let old = b"@book{k1, title={\xC9tude}, author={A}, year={1998}}\r\n".to_vec();
    std::fs::write(d.path().join("refs.bib"), &old).unwrap();
    assert!(append_bibtex(d.path(), "refs.bib", "@misc{a1, title={X}}").is_err());
    assert_eq!(std::fs::read(d.path().join("refs.bib")).unwrap(), old);
}
