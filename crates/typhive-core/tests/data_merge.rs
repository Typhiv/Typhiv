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

/// Part of a sheet chosen by the user ("rows 5 to 40", "columns A to C").
#[test]
fn zone_choisie() {
    use data::Zone;
    let m = usize::MAX;
    for (s, z) in [("A5:C40", Some(((1, 3), (5, 40)))), ("a:c", Some(((1, 3), (1, m)))), ("5:40", Some(((1, m), (5, 40)))), ("C40:A5", Some(((1, 3), (5, 40)))), ("B3:", Some(((2, m), (3, m)))), (":AA9", Some(((1, 27), (1, 9)))),
        ("A5", None), ("A0:B2", None), ("ABCD1:B2", None), ("A1é:B2", None), ("é:B", None), ("99999999999999999999999:2", None)] {
        assert_eq!(Zone::parse(s).map(|z| (z.cols, z.rows)), z, "{s}");
    }
    let d = tempfile::tempdir().unwrap();
    let p = d.path().join("t.csv");
    let mut s = "Ventes;;;\nVille;2024;2025;Note\n".to_string();
    for i in 3..=7000 { s += &format!("V{i};{i};{}5;x\n", i % 7 + 1) }
    std::fs::write(&p, &s).unwrap();
    let z = |zone: &str| data::read_zone(&p, None, Some(zone), "fr");
    // Under the names: they are taken above, even far down a large file.
    let t = z("A5:C8").unwrap();
    assert_eq!((t.columns.join(","), t.rows.len(), t.rows[0][0].text.as_str(), t.rows[3][1].number), ("Ville,2024,2025".into(), 4, "V5", Some(8.0)));
    assert_eq!(z("A:B").unwrap().columns, ["Ville", "2024"]);
    assert!(z("A:B").unwrap().cut);
    assert_eq!(z("2:4").unwrap().rows.len(), 2); // names included in the part
    let far = z("A6990:C7000").unwrap();
    assert_eq!((far.rows.len(), far.rows[10][0].text.as_str(), far.cut), (11, "V7000", false));
    assert!(z("J1:K9").is_err() && z("A8000:C8010").is_err() && z("rien").is_err());
    // Two tables one under the other: the second keeps its own names.
    std::fs::write(&p, "Nom;Prix\na;1,5\n\nVille;Habitants\nParis;12\nLyon;8\n").unwrap();
    assert_eq!(z("A4:B6").unwrap().columns, ["Ville", "Habitants"]);
    assert_eq!(z("A5:B6").unwrap().columns, ["Ville", "Habitants"]);

    // Workbook: real positions, in spite of the missing first row, the hidden column C and the hidden row 4.
    let p = d.path().join("n.xlsx");
    xlsx(&p);
    let t = data::read_zone(&p, Some("Notes"), Some("D2:E5"), "fr").unwrap();
    assert_eq!((t.columns.join(","), t.rows.len(), t.rows[0][1].number), ("Date,Part".into(), 2, Some(25.0)));
    assert_eq!(t.sheets, ["Notes", "Prix"], "the other sheets are still offered");
    let t = data::read_zone(&p, Some("Notes"), Some("B5:E5"), "fr").unwrap();
    assert_eq!((t.columns.join(","), t.rows.len(), t.rows[0].last().unwrap().number), ("Nom,Date,Part".into(), 1, Some(50.0)));
    assert!(data::read_zone(&p, Some("Notes"), Some("G1:H9"), "fr").is_err(), "never another sheet instead");

    // Small preview: true numbers of rows and columns, hidden ones left out, a long file piece by piece.
    let g = data::grid(&p, None, 1, "fr").unwrap();
    assert_eq!((g.sheet.as_str(), &g.letters, &g.lines, g.last), ("Notes", &vec![1, 2, 4, 5], &vec![1, 2, 3, 5], 5), "the empty row 1 is shown, the hidden row 4 is not");
    assert_eq!(g.rows[2], ["", "Léa", "03/03/2026", "25%"]);
    assert_eq!(data::grid(&p, Some("Prix"), 1, "fr").unwrap().rows.len(), 2);
    let p = d.path().join("long.csv");
    std::fs::write(&p, &s).unwrap();
    let g = data::grid(&p, None, 1, "fr").unwrap();
    assert_eq!((g.lines.len(), g.last, g.letters.len()), (1000, 7000, 4));
    let g = data::grid(&p, Some(&g.sheet), 6500, "fr").unwrap();
    assert_eq!((g.lines[0], g.lines.len(), g.rows[0][0].as_str()), (6500, 501, "V6500"));
    // No names anywhere: no row of numbers is lost.
    std::fs::write(&p, "1;2\n3;4\n5;6\n").unwrap();
    let t = data::read_zone(&p, None, Some("A1:B3"), "fr").unwrap();
    assert_eq!((t.columns.join(","), t.rows.len()), ("Colonne 1,Colonne 2".into(), 3));
}

/// Sheet formatted down to the bottom (seen on the user's computer, 1 Jan 2027): a million empty rows must cost nothing.
#[test]
fn feuille_mise_en_forme_jusqu_en_bas() {
    let d = tempfile::tempdir().unwrap();
    let p = d.path().join("grand.xlsx");
    let book = |rows: &str| {
        let mut z = zip::ZipWriter::new(std::fs::File::create(&p).unwrap());
        let ns = "xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"";
        let rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
        for (n, t) in [
            ("_rels/.rels", format!("<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"r1\" Type=\"{rel}/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>")),
            ("xl/_rels/workbook.xml.rels", format!("<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"r1\" Type=\"{rel}/worksheet\" Target=\"worksheets/sheet1.xml\"/></Relationships>")),
            ("xl/workbook.xml", format!("<workbook {ns}><sheets><sheet name=\"Labo\" sheetId=\"1\" r:id=\"r1\"/></sheets></workbook>")),
            ("xl/worksheets/sheet1.xml", format!("<worksheet {ns}><sheetData>{rows}</sheetData></worksheet>")),
        ] {
            z.start_file(n, zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(t.as_bytes()).unwrap();
        }
        z.finish().unwrap();
    };
    let line = |r: usize, name: &str, v: &str| format!("<row r=\"{r}\"><c r=\"C{r}\" t=\"inlineStr\"><is><t>{name}</t></is></c><c r=\"D{r}\" {v}</c></row>");
    let mut rows = line(8, "Cube", "t=\"inlineStr\"><is><t>Masse</t></is>");
    for r in 9..=20 { if r == 12 { rows.push_str("<row r=\"12\" ht=\"15\"/>") } else if r == 13 { rows.push_str("<row r=\"13\" hidden=\"1\"><c r=\"D13\"><v>99</v></c></row>") } else { rows.push_str(&line(r, &format!("C{r}"), &format!("><v>{r}.5</v>"))) } }
    for r in 21..=300_000 { rows.push_str(&format!("<row r=\"{r}\"><c r=\"C{r}\" s=\"0\"/><c r=\"D{r}\" s=\"0\"/></row>")) }
    book(&rows);
    let t0 = std::time::Instant::now();
    let g = data::grid(&p, None, 1, "fr").unwrap();
    assert_eq!((g.last, g.lines.len(), g.lines[0], g.rows[7].join("|")), (20, 19, 1, "||Cube|Masse".into()), "the sheet ends at its last value");
    assert!(g.lines.contains(&12) && !g.lines.contains(&13));
    let t = data::read_zone(&p, Some("Labo"), Some("C10:D16"), "fr").unwrap();
    assert_eq!((t.columns.join(","), t.rows.len(), t.rows[0][1].number, t.rows.last().unwrap()[1].number), ("Cube,Masse".into(), 5, Some(10.5), Some(16.5)));
    assert_eq!(data::read(&p, None, "fr").unwrap().rows.len(), 10);
    assert!(t0.elapsed().as_secs() < 20, "{:?}", t0.elapsed());
    // Saved again: the copy kept in memory is not used any more.
    book(&format!("{}{}", line(8, "Cube", "t=\"inlineStr\"><is><t>Masse</t></is>"), line(9, "Neuf", "><v>1</v>")));
    let t = data::read(&p, None, "fr").unwrap();
    assert_eq!((t.rows.len(), t.rows[0][0].text.as_str()), (1, "Neuf"));
    // Rows without numbers (other programs): nothing is left out.
    book("<row><c t=\"str\"><v>Nom</v></c><c t=\"str\"><v>Prix</v></c></row><row/><row><c t=\"str\"><v>A</v></c><c><v>3</v></c></row>");
    let g = data::grid(&p, None, 1, "fr").unwrap();
    assert_eq!((g.lines, g.last), (vec![1, 2, 3], 3));
}
