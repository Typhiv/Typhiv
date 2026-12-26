//! Reading tables (Excel, CSV) and mail merge: one PDF per row, values never read as code.
use std::collections::{BTreeSet, HashMap};
use std::io::Write;
use std::path::Path;
use typhive_core::data::{self, number, DataTable};
use typhive_core::engine::{CompileRequest, Engine};
use typhive_core::merge;

fn csv(bytes: &[u8]) -> DataTable {
    let d = tempfile::tempdir().unwrap();
    let p = d.path().join("t.csv");
    std::fs::write(&p, bytes).unwrap();
    data::read(&p, None, "fr").unwrap()
}
fn texts(t: &DataTable) -> Vec<Vec<&str>> {
    t.rows.iter().map(|r| r.iter().map(|c| c.text.as_str()).collect()).collect()
}

#[test]
fn csv_de_toutes_les_origines() {
    // French Excel: semicolons, old Windows encoding, decimal comma.
    let t = csv(b"Pr\xe9nom;Note;Prix\r\nL\xe9a;12,5;1\xa0234,50 \x80\r\nZo\xeb;;3\r\n");
    assert_eq!(t.columns, ["Prénom", "Note", "Prix"]);
    assert_eq!(texts(&t), [["Léa", "12,5", "1\u{a0}234,50 €"], ["Zoë", "", "3"]]);
    assert_eq!((t.rows[0][1].number, t.rows[0][2].number, t.rows[1][1].number), (Some(12.5), Some(1234.5), None));
    // Commas, quotes, line break in a cell, BOM.
    let t = csv("\u{feff}Nom,Adresse\n\"Dupont, Marie\",\"1 rue \"\"A\"\"\nParis\"\n".as_bytes());
    assert_eq!(texts(&t), [["Dupont, Marie", "1 rue \"A\"\nParis"]]);
    // Excel "Unicode Text": UTF-16, tabs.
    let mut b = vec![0xFF, 0xFE];
    b.extend("A\tB\n1\té\n".encode_utf16().flat_map(u16::to_le_bytes));
    assert_eq!(texts(&csv(&b)), [["1", "é"]]);
    // Title above, empty row, unnamed or duplicate columns.
    let t = csv(b"Classe 3B;;;\n;;;\nNom;;Nom;Age\na;b;c;4\n");
    assert_eq!(t.columns, ["Nom", "Colonne 2", "Nom 2", "Age"]);
    assert_eq!(t.rows.len(), 1);
}

#[test]
fn nombres_ecrits_de_toutes_les_facons() {
    for (s, en, v) in [("12,5", false, Some(12.5)), ("1 234,5", false, Some(1234.5)), ("1\u{202f}234", false, Some(1234.0)), ("1,234", true, Some(1234.0)), ("1,234", false, Some(1.234)),
        ("1.234,5", false, Some(1234.5)), ("1,234.5", true, Some(1234.5)), ("1'200", false, Some(1200.0)), ("25 %", false, Some(25.0)), ("−3", false, Some(-3.0)), ("1.234.567", false, Some(1234567.0)),
        ("1e3", false, Some(1000.0)), ("12.5", true, Some(12.5)), ("", false, None), ("abc", false, None), ("03/04/2026", false, None), ("2026-04-03", false, None), ("12.04.2026", false, None), ("A4", false, None), ("-", false, None)] {
        assert_eq!(number(s, en), v, "{s}");
    }
}

fn xlsx(path: &Path) {
    let mut z = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
    let ns = "xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"";
    let rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    for (n, t) in [
        ("[Content_Types].xml", "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"/>".to_string()),
        ("_rels/.rels", format!("<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"r1\" Type=\"{rel}/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>")),
        ("xl/_rels/workbook.xml.rels", format!("<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"r1\" Type=\"{rel}/worksheet\" Target=\"worksheets/sheet1.xml\"/><Relationship Id=\"r2\" Type=\"{rel}/worksheet\" Target=\"worksheets/sheet2.xml\"/><Relationship Id=\"r3\" Type=\"{rel}/sharedStrings\" Target=\"sharedStrings.xml\"/><Relationship Id=\"r4\" Type=\"{rel}/styles\" Target=\"styles.xml\"/></Relationships>")),
        ("xl/workbook.xml", format!("<workbook {ns}><sheets><sheet name=\"Notes\" sheetId=\"1\" r:id=\"r1\"/><sheet name=\"Prix\" sheetId=\"2\" r:id=\"r2\"/></sheets></workbook>")),
        ("xl/sharedStrings.xml", format!("<sst {ns}><si><t>Nom</t></si><si><r><t>Lé</t></r><r><t>a</t></r></si><si><t>Date</t></si><si><t>Part</t></si></sst>")),
        ("xl/styles.xml", format!("<styleSheet {ns}><numFmts><numFmt numFmtId=\"164\" formatCode=\"dd/mm/yyyy\"/></numFmts><cellXfs><xf numFmtId=\"0\"/><xf numFmtId=\"164\"/><xf numFmtId=\"9\"/></cellXfs></styleSheet>")),
        ("xl/worksheets/sheet1.xml", format!("<worksheet {ns}><cols><col min=\"3\" max=\"3\" hidden=\"1\"/></cols><sheetData><row r=\"2\"><c r=\"B2\" t=\"s\"><v>0</v></c><c r=\"C2\" t=\"inlineStr\"><is><t>Caché</t></is></c><c r=\"D2\" t=\"s\"><v>2</v></c><c r=\"E2\" t=\"s\"><v>3</v></c></row><row r=\"3\"><c r=\"B3\" t=\"s\"><v>1</v></c><c r=\"C3\"><v>9</v></c><c r=\"D3\" s=\"1\"><v>46084</v></c><c r=\"E3\" s=\"2\"><v>0.25</v></c></row><row r=\"4\" hidden=\"1\"><c r=\"B4\"><v>7</v></c></row><row r=\"5\"><c r=\"B5\" t=\"e\"><v>#N/A</v></c><c r=\"E5\" s=\"2\"><v>0.5</v></c></row></sheetData></worksheet>")),
        ("xl/worksheets/sheet2.xml", format!("<worksheet {ns}><sheetData><row><c t=\"str\"><v>P</v></c></row><row><c><v>12.5</v></c></row></sheetData></worksheet>")),
    ] {
        z.start_file(n, zip::write::SimpleFileOptions::default()).unwrap();
        z.write_all(t.as_bytes()).unwrap();
    }
    z.finish().unwrap();
}

#[test]
fn classeur_excel() {
    let d = tempfile::tempdir().unwrap();
    let p = d.path().join("n.xlsx");
    xlsx(&p);
    let t = data::read(&p, None, "fr").unwrap();
    assert_eq!(t.sheets, ["Notes", "Prix"]);
    assert_eq!(t.columns, ["Nom", "Date", "Part"]);
    assert_eq!(t.rows.len(), 2, "ligne cachée laissée de côté");
    assert_eq!((t.rows[0][0].text.as_str(), t.rows[0][1].text.as_str(), t.rows[0][1].number), ("Léa", "03/03/2026", None));
    assert_eq!((t.rows[0][2].number, t.rows[1][0].text.as_str(), t.rows[1][2].number), (Some(25.0), "", Some(50.0)));
    assert_eq!(data::read(&p, Some("Prix"), "fr").unwrap().rows[0][0].number, Some(12.5));
    std::fs::write(&p, "pas un classeur").unwrap();
    assert!(data::read(&p, None, "fr").is_err());
    assert!(data::read(&d.path().join("absent.csv"), None, "fr").unwrap_err().to_string().contains("n'existe plus"));
}

#[test]
fn les_valeurs_ne_sont_jamais_du_code() {
    let nasty = ["50 $", "A. *B* _c_", "#panic(\"x\")", "[a] <b> @c", "- tiret", "= titre", "1. un", "\"guillemets\" \\ fin", "`x`", "// rien", "deux\nlignes", "", "L'été «Nom»", "a;b", "\\"];
    let src = "#set document(title: \"Pour «NOM»\")\n// commentaire «Nom»\nCher « Nom », #strong[«Nom»] ; «Nom»(suite) «Nom»[x] «Nom».at \"«Nom»\" $x = «Nom»$ `«Nom»` et « une citation » «Inconnu» *«Nom»* #link(\"https://a.fr/«Nom»\")[ici]\n- «Nom»\n= «Nom»\n«Nom»\n";
    let e = Engine::new();
    let d = tempfile::tempdir().unwrap();
    for v in nasty {
        let row = HashMap::from([("nom".to_string(), v.to_string())]);
        let mut used = BTreeSet::new();
        let out = merge::fill(src, &row, &mut used);
        assert!(out.contains("« une citation »") && out.contains("«Inconnu»") && out.contains("// commentaire «Nom»"), "{out}");
        assert_eq!(used.len(), 1);
        std::fs::write(d.path().join("main.typ"), &out).unwrap();
        let r = e.compile(&CompileRequest { root: d.path().to_string_lossy().into(), main: "main.typ".into(), overlay: HashMap::new() });
        assert!(r.ok, "« {v} » : {:?}\n{out}", r.diagnostics);
    }
    // No field: the text does not change by a single letter.
    assert_eq!(merge::fill("« Autre » et «x\ny»", &HashMap::from([("nom".into(), "a".into())]), &mut BTreeSet::new()), "« Autre » et «x\ny»");
}

#[test]
fn un_pdf_par_ligne_dans_un_dossier_neuf() {
    let d = tempfile::tempdir().unwrap();
    let out = tempfile::tempdir().unwrap();
    std::fs::create_dir(d.path().join("ch")).unwrap();
    std::fs::write(d.path().join("main.typ"), "Bonjour «Nom»\n#include \"ch/a.typ\"\n").unwrap();
    std::fs::write(d.path().join("ch/a.typ"), "Note : «Note»").unwrap();
    let t = csv("Nom;Note;Vide\nLéa: A/B?;12;\nléa a b;13;\nCON;1;\n;2;\n".as_bytes());
    // The text not saved yet counts.
    let req = CompileRequest { root: d.path().to_string_lossy().into(), main: "main.typ".into(), overlay: HashMap::from([("ch/a.typ".to_string(), "Ta note : «note»".to_string())]) };
    assert_eq!(merge::used_columns(&req, &t).unwrap(), ["Nom", "Note"]);
    assert_eq!(merge::names(&t, &[0, 1, 2, 3], "«Nom»"), ["Léa A B", "léa a b (2)", "_CON", "4"]);
    assert_eq!(merge::names(&t, &[0, 3], "Note - «Nom»"), ["Note - Léa A B", "Note"]);
    let mut seen = vec![];
    let r = merge::run(&req, &t, &[0, 1, 2, 3], out.path(), "Bulletins", "«Nom»", |i, n| { seen.push((i, n)); true }).unwrap();
    assert_eq!((r.done, r.failed.len(), r.stopped, seen.len()), (4, 0, false, 4));
    assert_eq!(std::fs::read_dir(&r.folder).unwrap().count(), 4);
    // Second time: another folder, nothing overwritten; stop requested after one PDF.
    let r2 = merge::run(&req, &t, &[0, 1, 2], out.path(), "Bulletins", "«Nom»", |i, _| i < 1).unwrap();
    assert!(r2.stopped && r2.done == 1 && r2.folder.ends_with("Bulletins (2)"), "{r2:?}");
    // The project did not move, and a row that does not compile does not stop the others.
    assert_eq!(std::fs::read_to_string(d.path().join("ch/a.typ")).unwrap(), "Note : «Note»");
    std::fs::write(d.path().join("main.typ"), "#assert(\"«Nom»\" != \"CON\", message: \"non\") «Nom»").unwrap();
    let r = merge::run(&req, &t, &[0, 2, 3], out.path(), "B", "«Nom»", |_, _| true).unwrap();
    assert_eq!((r.done, r.failed.len(), r.failed[0].0.as_str()), (2, 1, "_CON"));
    // No field, or broken first row: refused, with no folder left behind.
    let before = std::fs::read_dir(out.path()).unwrap().count();
    assert!(merge::run(&req, &t, &[2], out.path(), "C", "«Nom»", |_, _| true).is_err());
    std::fs::write(d.path().join("main.typ"), "rien").unwrap();
    let none = CompileRequest { overlay: HashMap::from([("ch/a.typ".to_string(), String::new())]), ..req };
    assert!(merge::run(&none, &t, &[0], out.path(), "C", "«Nom»", |_, _| true).is_err());
    assert_eq!(std::fs::read_dir(out.path()).unwrap().count(), before);
}
