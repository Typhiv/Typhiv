//! Import of Word documents: each test is a small file with one thing real documents contain (seen in Word's own templates).
use std::io::Write as _;
use std::path::{Path, PathBuf};

use typhive_core::convert::import;

const NS: &str = r#"xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math""#;

const HEADINGS: &str = r#"<w:style w:type="paragraph" w:default="1" w:styleId="N"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="160"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="T"><w:name w:val="Title"/></w:style><w:style w:type="paragraph" w:styleId="T1"><w:name w:val="heading 1"/><w:rPr><w:caps/><w:b/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="L"><w:name w:val="caption"/></w:style><w:style w:type="paragraph" w:styleId="TH"><w:name w:val="TOC Heading"/></w:style>"#;

fn pack(at: &Path, files: &[(&str, String)]) {
    let mut z = zip::ZipWriter::new(std::fs::File::create(at).unwrap());
    for (n, t) in files {
        z.start_file(*n, zip::write::SimpleFileOptions::default()).unwrap();
        z.write_all(t.as_bytes()).unwrap();
    }
    z.finish().unwrap();
}

/// (main.typ, style.typ); the result must compile.
fn word(body: &str, styles: &str, more: &[(&str, &str)], clean: bool) -> (String, String) {
    let d = tempfile::tempdir().unwrap();
    let f = d.path().join("essai.docx");
    let mut files = vec![
        ("word/document.xml", format!("<w:document {NS}><w:body>{body}</w:body></w:document>")),
        ("word/styles.xml", format!("<w:styles {NS}>{styles}</w:styles>")),
    ];
    let kind = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles";
    let mut rels = format!(r#"<Relationship Id="rSt" Type="{kind}" Target="styles.xml"/>"#);
    for (n, x) in more {
        let kind = ["header", "footer", "numbering"].into_iter().find(|k| n.contains(k)).unwrap();
        rels += &format!(r#"<Relationship Id="{}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/{kind}" Target="{}"/>"#, n.trim_start_matches("word/").trim_end_matches(".xml"), n.trim_start_matches("word/"));
        let tag = match kind { "header" => "hdr", "footer" => "ftr", k => k };
        files.push((n, format!("<w:{tag} {NS}>{x}</w:{tag}>")));
    }
    files.push(("word/_rels/document.xml.rels", format!(r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{rels}</Relationships>"#)));
    pack(&f, &files);
    let r = import(&f, d.path(), "projet", clean, "fr").unwrap();
    let read = |n: &str| std::fs::read_to_string(PathBuf::from(&r.root).join(n)).unwrap_or_default();
    let (main, style) = (read("main.typ"), read("style.typ"));
    assert!(r.ok, "{:?}\n{main}\n----\n{style}", r.error);
    (main, style)
}

fn p(style: &str, ppr: &str, text: &str) -> String {
    let s = if style.is_empty() { String::new() } else { format!(r#"<w:pStyle w:val="{style}"/>"#) };
    format!("<w:p><w:pPr>{s}{ppr}</w:pPr>{}</w:p>", run("", text))
}
fn run(rpr: &str, text: &str) -> String {
    if text.is_empty() { return String::new() }
    format!(r#"<w:r><w:rPr>{rpr}</w:rPr><w:t xml:space="preserve">{text}</w:t></w:r>"#)
}
fn field(code: &str, shown: &str) -> String {
    format!(r#"<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> {code} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>{}<w:r><w:fldChar w:fldCharType="end"/></w:r>"#, run("", shown))
}
fn mark(name: &str) -> String { format!(r#"<w:bookmarkStart w:id="1" w:name="{name}"/><w:bookmarkEnd w:id="1"/>"#) }

#[track_caller]
fn has(text: &str, l: &[&str]) { for x in l { assert!(text.contains(x), "« {x} » manque dans :\n{text}") } }
#[track_caller]
fn hasnt(text: &str, l: &[&str]) { for x in l { assert!(!text.contains(x), "« {x} » de trop dans :\n{text}") } }

#[test]
fn les_renvois_restent_vivants() {
    let body = format!("{}{}{}{}",
        format!(r#"<w:p><w:pPr><w:pStyle w:val="T1"/></w:pPr>{}{}</w:p>"#, mark("_Ref1"), run("", "Le banc d'essai")),
        format!(r#"<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc>{}</w:tc></w:tr></w:tbl>"#, p("", "", "case")),
        format!(r#"<w:p><w:pPr><w:pStyle w:val="L"/></w:pPr>{}{}{}{}</w:p>"#, mark("_Ref2"), run("", "Tableau "), field("SEQ Tableau \\* ARABIC", "1"), run("", " : Les mesures")),
        format!("<w:p>{}{}{}{}{}{}{}{}</w:p>", run("", "Voir "), field("REF _Ref1 \\h", "Le banc d'essai"), run("", ", page "), field("PAGEREF _Ref1 \\h", "1"), run("", ", "), field("REF _Ref2 \\h", "Tableau 1"), run("", " ou "), field("REF _Perdu \\h", "le vieux texte")));
    let (m, _) = word(&body, HEADINGS, &[], false);
    has(&m, &["= Le banc d'essai <le-banc-d-essai>", "#link(<le-banc-d-essai>)[Le banc d'essai]", "counter(page).at(<le-banc-d-essai>)", "<tab-1>", "@tab-1[Tableau]", "le vieux texte"]);
    assert!(!m.chars().any(|c| ('\u{E000}'..'\u{F8FF}').contains(&c)), "repère oublié : {m:?}");
}

#[test]
fn un_repere_sans_renvoi_ne_laisse_pas_d_etiquette() {
    let (m, _) = word(&format!(r#"<w:p><w:pPr><w:pStyle w:val="T1"/></w:pPr>{}{}</w:p>"#, mark("_Toc12"), run("", "Bilan")), HEADINGS, &[], false);
    assert_eq!(m.matches("= Bilan").count(), 1);
    hasnt(&m, &["<bilan>"]);
}

#[test]
fn table_des_matieres_comme_dans_word() {
    let toc = |c: &str| format!("<w:p>{}</w:p>", field(c, "Introduction 1"));
    let (m, _) = word(&format!("{}{}{}", toc(r#"TOC \o "1-2" \h"#), toc(r#"TOC \h \z \c "Figure""#), p("T1", "", "Introduction")), HEADINGS, &[], false);
    has(&m, &["#outline(title: none, depth: 2)", "figure.where(kind: image)"]);
    let (m, _) = word(&format!("{}{}{}", p("TH", "", "Sommaire"), toc(r#"TOC \o "1-3""#), p("T1", "", "Introduction")), HEADINGS, &[], false);
    has(&m, &["#outline(depth: 3)"]);
}

#[test]
fn en_tetes_et_pieds_de_page() {
    let sect = |x: &str| format!(r#"<w:sectPr>{x}<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417"/></w:sectPr>"#);
    // A title style in a footer broke the whole document (Word template "Essential résumé").
    let title = p("T", "", "Mon CV");
    let (_, s) = word(&(p("", "", "Texte") + &sect(r#"<w:footerReference w:type="default" r:id="footer1"/>"#)), HEADINGS, &[("word/footer1.xml", &title)], false);
    has(&s, &["footer: ", "Mon CV"]);
    hasnt(&s, &["#title[", "= Mon CV"]);
    // First page without its header.
    let (_, s) = word(&(p("", "", "Texte") + &sect(r#"<w:headerReference w:type="default" r:id="header1"/><w:titlePg/>"#)), HEADINGS, &[("word/header1.xml", &p("", "", "Rapport"))], false);
    has(&s, &["context if here().page() > 1", "Rapport"]);
    // No page number in the file: none added; Typhiv's own layout keeps its own.
    let (_, s) = word(&p("", "", "Texte"), HEADINGS, &[], false);
    hasnt(&s, &["numbering: \"1\""]);
    let (_, s) = word(&p("", "", "Texte"), HEADINGS, &[], true);
    has(&s, &["numbering: \"1\""]);
}

#[test]
fn colonnes_au_milieu_d_une_page() {
    let sect = |n: u32| format!(r#"<w:sectPr><w:type w:val="continuous"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417"/><w:cols w:num="{n}"/></w:sectPr>"#);
    let end = |n| format!("<w:p><w:pPr>{}</w:pPr>{}</w:p>", sect(n), run("", "fin"));
    let (m, _) = word(&format!("{}{}{}{}{}{}", p("", "", "Chapeau"), end(1), p("", "", "En colonnes"), end(2), p("", "", "Après"), sect(1)), HEADINGS, &[], false);
    has(&m, &["#columns(2)["]);
    hasnt(&m, &["#set page(", "#pagebreak"]);
    let inside = m.split("#columns(2)[").nth(1).unwrap().split("\n]").next().unwrap();
    assert!(inside.contains("En colonnes") && !inside.contains("Après") && !inside.contains("Chapeau"), "{m}");
}

#[test]
fn retraits_tabulations_et_lignes_vides() {
    let tab = "<w:r><w:tab/></w:r>";
    let body = format!("{}{}{}{}{}{}{}{}",
        p("", r#"<w:ind w:left="720"/>"#, "Décalé"),
        p("", r#"<w:ind w:left="567" w:hanging="567"/>"#, "Suspendu"),
        format!(r#"<w:p><w:pPr><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="9000"/></w:tabs></w:pPr>{}{tab}{}</w:p>"#, run("", "Total"), run("", "12 CHF")),
        format!(r#"<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="2835"/></w:tabs></w:pPr>{}{tab}{}</w:p>"#, run("", "Nom"), run("", "Dupont")),
        p("", "", "Avant"), "<w:p/><w:p/><w:p/>", p("", "", "Après"), "<w:p/>");
    let (m, _) = word(&body, HEADINGS, &[], false);
    has(&m, &["#pad(left: 1.27cm)[Décalé]", "hanging-indent: 1cm", "Total#box(width: 1fr, repeat[.])", "#box(width: 5cm)[Nom]Dupont", "#v("]);
    assert_eq!(m.matches("#v(").count(), 1, "{m}");
}

#[test]
fn adresse_sur_plusieurs_lignes_serrees() {
    let tight = r#"<w:spacing w:after="0"/>"#;
    let (m, _) = word(&format!("{}{}{}{}", p("", tight, "Anna Meyer"), p("", tight, "Rue du Lac 3"), p("", "", "1000 Lausanne"), p("", "", "Bonjour,")), HEADINGS, &[], false);
    has(&m, &["Anna Meyer \\\nRue du Lac 3 \\\n1000 Lausanne\n\nBonjour,"]);
}

#[test]
fn tableau_bordures_et_style() {
    let styles = format!(r#"{HEADINGS}<w:style w:type="table" w:styleId="G"><w:name w:val="Grid Table 4"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="8" w:color="4472C4"/><w:bottom w:val="single" w:sz="8" w:color="4472C4"/></w:tblBorders></w:tblPr><w:tblStylePr w:type="firstRow"><w:rPr><w:b/><w:color w:val="FFFFFF"/></w:rPr><w:tcPr><w:shd w:val="clear" w:fill="4472C4"/></w:tcPr></w:tblStylePr><w:tblStylePr w:type="band1Horz"><w:tcPr><w:shd w:val="clear" w:fill="D9E2F3"/></w:tcPr></w:tblStylePr></w:style>"#);
    let cell = |t: &str, x: &str| format!("<w:tc><w:tcPr>{x}</w:tcPr>{}</w:tc>", p("", "", t));
    let grid = r#"<w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>"#;
    let row = |a: &str, b: &str| format!("<w:tr>{}{}</w:tr>", cell(a, ""), cell(b, ""));
    let (m, _) = word(&format!(r#"<w:tbl><w:tblPr><w:tblStyle w:val="G"/><w:jc w:val="center"/><w:tblLook w:firstRow="1" w:noHBand="0" w:noVBand="1"/></w:tblPr>{grid}{}{}{}</w:tbl>"#, row("Nom", "Âge"), row("Anna", "31"), row("Paul", "28")), &styles, &[], false);
    has(&m, &["align(center, table(", "stroke: none", "table.hline(y: 0, stroke: 1pt + rgb(\"#4472c4\"))", "table.hline(y: 3", "table.header(", "rgb(\"#4472c4\")", "rgb(\"#d9e2f3\")"]);
    assert_eq!(m.matches("d9e2f3").count(), 2, "seule la première ligne de texte est teintée : {m}");
    // Usual grid: nothing to write; no border at all: said.
    let plain = |b: &str| word(&format!("<w:tbl><w:tblPr>{b}</w:tblPr>{grid}{}{}</w:tbl>", row("a", "b"), row("c", "d")), HEADINGS, &[], false).0;
    let all: String = ["top", "left", "bottom", "right", "insideH", "insideV"].iter().map(|k| format!(r#"<w:{k} w:val="single" w:sz="4" w:color="auto"/>"#)).collect();
    hasnt(&plain(&format!("<w:tblBorders>{all}</w:tblBorders>")), &["stroke"]);
    has(&plain(""), &["stroke: none"]);
    // Text written upwards, border of a single cell.
    let (m, _) = word(&format!(r#"<w:tbl><w:tblPr/>{grid}<w:tr>{}{}</w:tr></w:tbl>"#, cell("Haut", r#"<w:tcBorders><w:bottom w:val="single" w:sz="12" w:color="FF0000"/></w:tcBorders><w:textDirection w:val="btLr"/>"#), cell("b", "")), HEADINGS, &[], false);
    has(&m, &["#rotate(-90deg, reflow: true)[Haut]", "bottom: 1.5pt + rgb(\"#ff0000\")"]);
}

#[test]
fn capitales_lettrine_et_traits() {
    let body = format!("{}{}{}{}{}",
        p("T1", "", "Résultats"),
        format!("<w:p>{}</w:p>", run("<w:caps/>", "important")),
        p("", r#"<w:framePr w:dropCap="drop" w:lines="3"/>"#, "L"), p("", "", "e matin se lève."),
        r#"<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:color="auto"/></w:pBdr></w:pPr></w:p>"#);
    let (m, s) = word(&body, HEADINGS, &[], false);
    has(&m, &["#upper[important]", "Le matin se lève.", "#line(length: 100%"]);
    has(&s, &["upper"]);
}

#[test]
fn titres_faits_a_la_main() {
    let big = |z: u32, t: &str| format!("<w:p>{}</w:p>", run(&format!(r#"<w:b/><w:sz w:val="{z}"/>"#), t));
    let text = p("", "", "Un paragraphe de texte ordinaire, assez long pour ne pas être un titre.");
    let (m, _) = word(&format!("{}{text}{}{text}{}{text}", big(40, "Mon rapport"), big(28, "Contexte"), big(28, "Méthode")), HEADINGS, &[], false);
    has(&m, &["#title[Mon rapport]", "= Contexte", "= Méthode"]);
    // A document that has real headings: its big bold text stays as it is.
    let (m, _) = word(&format!("{}{}{text}{}{text}", p("T1", "", "Vrai"), big(28, "Attention"), big(28, "Encore")), HEADINGS, &[], false);
    hasnt(&m, &["= Attention"]);
}

#[test]
fn listes_par_style_et_suite_d_une_puce() {
    let styles = format!(r#"{HEADINGS}<w:style w:type="paragraph" w:styleId="B1"><w:name w:val="List Bullet"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style><w:style w:type="paragraph" w:styleId="B2"><w:name w:val="List Bullet 2"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style>"#);
    let (m, _) = word(&format!("{}{}{}{}", p("B1", "", "Un"), p("B2", "", "Dedans"), p("", r#"<w:ind w:left="720"/>"#, "Suite"), p("B1", "", "Deux")), &styles, &[("word/numbering.xml", r#"<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>"#)], false);
    has(&m, &["Un\n  - Dedans", "Suite", "\n- Deux"]);
    hasnt(&m, &["#pad("]);
}

#[test]
fn equation_numerotee_et_accolade() {
    let r = |t: &str| format!("<m:r><m:t>{t}</m:t></m:r>");
    let eq = format!(r#"<w:p><m:oMathPara><m:oMath><m:eqArr><m:eqArrPr><m:maxDist m:val="1"/></m:eqArrPr><m:e>{}<m:d><m:e>{}</m:e></m:d></m:e></m:eqArr></m:oMath></m:oMathPara></w:p>"#, r("E=m#"), r("1"));
    let (m, _) = word(&eq, HEADINGS, &[], false);
    has(&m, &["#math.equation(block: true, numbering: \"(1)\""]);
    assert!(!m.contains('\u{E021}'), "{m:?}");
    let brace = format!(r#"<w:p><m:oMathPara><m:oMath><m:limUpp><m:e><m:groupChr><m:groupChrPr><m:chr m:val="⏞"/><m:pos m:val="top"/></m:groupChrPr><m:e>{}</m:e></m:groupChr></m:e><m:lim>{}</m:lim></m:limUpp></m:oMath></m:oMathPara></w:p>"#, r("x"), r("n"));
    has(&word(&brace, HEADINGS, &[], false).0, &["overbrace(x, n)"]);
}

// ───────────── Typst → Word ─────────────

fn read(z: &mut zip::ZipArchive<std::fs::File>, n: &str) -> String {
    use std::io::Read as _;
    let mut s = String::new();
    if let Ok(mut f) = z.by_name(n) { f.read_to_string(&mut s).unwrap(); roxmltree::Document::parse(&s).unwrap_or_else(|e| panic!("{n} : {e}\n{s}")); }
    s
}

/// The parts of the Word file: (document, styles, everything else by name), then the document that comes back to Typst.
fn out(main: &str, names: &[&str]) -> (String, String, Vec<String>, String) {
    use typhive_core::{convert::export_docx, engine::CompileRequest};
    let d = tempfile::tempdir().unwrap();
    std::fs::write(d.path().join("main.typ"), main).unwrap();
    let to = d.path().join("s.docx");
    export_docx(&CompileRequest { root: d.path().to_string_lossy().into(), main: "main.typ".into(), overlay: Default::default() }, &to, "fr", None).unwrap();
    let mut z = zip::ZipArchive::new(std::fs::File::open(&to).unwrap()).unwrap();
    let r = import(&to, d.path(), "retour", false, "fr").unwrap();
    let back = std::fs::read_to_string(Path::new(&r.root).join("main.typ")).unwrap();
    assert!(r.ok, "{:?}\n{back}", r.error);
    (read(&mut z, "word/document.xml"), read(&mut z, "word/styles.xml"), names.iter().map(|n| read(&mut z, n)).collect(), back)
}

#[test]
fn export_marges_en_tetes_et_numeros() {
    let (x, _, more, _) = out("#set page(margin: (left: 3cm, rest: 2cm), header: context if here().page() > 1 [Rapport #h(1fr) 2026], footer: align(center, context counter(page).display(\"1 / 1\", both: true)))\n= Un\nTexte.\n#pagebreak()\nDeux.\n#pagebreak()\nTrois.", &["word/header1.xml", "word/header2.xml", "word/footer1.xml"]);
    has(&x, &["w:left=\"1701\"", "w:right=\"1134\"", "<w:titlePg/>", "headerReference"]);
    has(&more[0], &["Rapport", "<w:ptab w:relativeTo=\"margin\" w:alignment=\"right\"", "2026"]);
    hasnt(&more[1], &["Rapport"]);
    has(&more[2], &[" PAGE ", " NUMPAGES ", "w:jc w:val=\"center\""]);
    // A document without page numbers gets none.
    let (x, _, more, _) = out("= Un\nTexte.", &["word/footer1.xml", "word/header1.xml"]);
    hasnt(&(x + &more[0] + &more[1]), &["PAGE", "titlePg"]);
}

#[test]
fn export_page_tournee_et_colonnes() {
    let (x, _, _, back) = out("Avant.\n#columns(2)[Gauche.\n\nDroite.]\nAprès.\n#set page(flipped: true)\n= Annexe\nLarge.", &[]);
    assert_eq!(x.matches("<w:sectPr>").count(), 4, "{x}");
    has(&x, &["w:orient=\"landscape\"", "w:cols w:num=\"2\"", "continuous"]);
    // The heading goes with its page.
    assert!(x.rfind("<w:sectPr>").unwrap() > x.find("Annexe").unwrap() && x[..x.find("Annexe").unwrap()].matches("<w:sectPr>").count() == 3, "{x}");
    has(&back, &["#columns(2)[", "= Annexe"]);
}

#[test]
fn export_police_taille_interligne_et_titres() {
    let (x, s, _, _) = out("#set text(font: \"Libertinus Serif\", size: 13pt)\n#set par(justify: true)\n#show heading.where(level: 1): set text(size: 20pt, weight: \"regular\", fill: rgb(\"#123456\"))\n= Titre\nUn texte assez long pour compter.\n\nUn autre texte.\n== Petit", &[]);
    has(&s, &["<w:sz w:val=\"26\"/>", "w:val=\"both\""]);
    let h = &s[s.find("w:styleId=\"Heading1\"").unwrap()..];
    has(&h[..h.find("</w:style>").unwrap()], &["<w:b w:val=\"0\"/>", "123456", "<w:sz w:val=\"40\"/>"]);
    // Typst's own font does not exist in Word.
    hasnt(&(x + &s), &["Libertinus"]);
}

#[test]
fn export_tableau_garde_ses_traits() {
    let (x, _, _, back) = out("#table(columns: (3cm, 5cm), stroke: none, table.hline(stroke: 1pt + red), [a], [b], table.hline(stroke: 0.5pt), [c], [d], table.hline(stroke: 1pt + red))\n\n#table(columns: 2, [x], [y])", &[]);
    has(&x, &["<w:gridCol w:w=\"1701\"/><w:gridCol w:w=\"2835\"/>", "w:sz=\"8\" w:space=\"0\" w:color=\"FF4136\"", "<w:insideV "]);
    assert_eq!(x.matches("<w:tblBorders>").count(), 1, "seul le deuxième est quadrillé : {x}");
    has(&back, &["table.hline(y: 0, stroke: 1pt + rgb(\"#ff4136\"))", "table.hline(y: 1", "table.hline(y: 2"]);
}

#[test]
fn export_retraits_et_tabulations_reviennent_pareils() {
    let text = "#pad(left: 1cm, right: 2cm)[Décalé.]\n\nTotal#box(width: 1fr, repeat[.])12 CHF\n\n#box(width: 5cm)[Nom]Dupont\n\nGauche#h(1fr)Droite\n\nAvant\n#v(2cm)\nAprès";
    let (x, _, _, back) = out(text, &[]);
    has(&x, &["w:left=\"567\" w:right=\"1134\"", "w:leader=\"dot\"", "<w:tab w:val=\"left\" w:pos=\"2835\"/>", "w:lineRule=\"exact\""]);
    has(&back, &["#pad(left: 1cm, right: 2cm)[Décalé.]", "Total#box(width: 1fr, repeat[.])12 CHF", "#box(width: 5cm)[Nom]Dupont", "Gauche#h(1fr)Droite", "#v(2cm)"]);
}

#[test]
fn export_details_vus_dans_le_vrai_word() {
    let (x, _, more, back) = out("#show std.title: set align(center)\n#title[Mon titre]\n#set math.equation(numbering: \"(1)\")\n$ E = m c^2 $\n#set enum(numbering: \"a)\")\n+ un\n+ deux\n  + dedans\n\n#table(columns: 2, rotate(-90deg, reflow: true)[Haut], [b])\n\n#block(width: 7cm, stroke: 1pt, inset: 8pt)[Zone]", &["word/numbering.xml", "word/settings.xml"]);
    let title = &x[x.find("w:val=\"Title\"").unwrap()..];
    has(&title[..title.find("</w:p>").unwrap()], &["<w:jc w:val=\"center\"/>", "Mon titre"]);
    has(&x, &["<m:maxDist m:val=\"1\"/>", "#(1)", "<w:textDirection w:val=\"btLr\"/>", "<w:gridCol w:w=\"3969\"/>"]);
    has(&more[0], &["w:val=\"lowerLetter\"/><w:lvlText w:val=\"%1)\"/>"]);
    has(&more[1], &["doNotExpandShiftReturn"]);
    has(&back, &["#title[Mon titre]", "numbering: \"(1)\"", "rotate(-90deg, reflow: true)[Haut]", "a)"]);
}

#[test]
fn export_sommaire_et_renvois_ont_leurs_pages() {
    let (x, _, _, back) = out("#outline(depth: 1)\n#outline(title: none, target: figure.where(kind: image))\n#pagebreak()\n= Un\nVoir page #context counter(page).at(<deux>).first().\n== Dedans\n#pagebreak()\n= Deux <deux>\n#figure(rect(width: 2cm, height: 1cm, fill: red), caption: [Le banc])", &[]);
    has(&x, &["TOC \\o \"1-1\"", "TOC \\h \\z \\c \"Fig", "PAGEREF t_"]);
    // Contents: "Un" page 2, "Deux" page 3; figure page 3; "Voir page 3".
    let shown: Vec<&str> = x.split("PAGEREF").skip(1).map(|p| p.split("<w:t>").nth(1).unwrap().split('<').next().unwrap()).collect();
    assert_eq!(shown, ["2", "3", "3", "3"], "{x}");
    has(&back, &["#outline(", "depth: 1", "target: figure.where(kind: image)", "counter(page).at(<"]);
}

#[test]
fn export_nouvelle_section_commence_au_saut_de_page() {
    let (x, _, _, back) = out("Un.\n#pagebreak(weak: true)\n#set page(margin: 4cm)\n= Titre\n#quote(block: true)[Cité.]\nDeux, à 1\\'250.", &[]);
    let (cut, title) = (x.find("<w:sectPr>").unwrap(), x.find("Titre").unwrap());
    assert!(x[..cut].matches("<w:p>").count() == 1 && cut < title, "{x}");
    has(&x, &["1'250"]);
    has(&back, &["1\\'250", "#pagebreak(weak: true)"]);
}

#[test]
fn export_sous_liste_numerotee_garde_ses_chiffres() {
    let (_, _, more, back) = out("- Un\n- Deux\n  + dedans\n  + encore\n\n+ Premier\n  + sous-point\n    + plus bas", &["word/numbering.xml"]);
    hasnt(&more[0], &["lowerLetter", "lowerRoman"]);
    has(&more[0], &["w:val=\"decimal\"/><w:lvlText w:val=\"%2.\"/>"]);
    has(&back, &["- Deux\n  + dedans\n  + encore", "+ Premier\n  + sous-point\n    + plus bas"]);
    hasnt(&back, &["numbering:"]);
    // Letters asked for in the document stay letters.
    let (_, _, more, _) = out("#set enum(numbering: \"1.a)\")\n+ Premier\n  + sous-point", &["word/numbering.xml"]);
    has(&more[0], &["lowerLetter"]);
}

#[test]
fn export_titre_du_sommaire_comme_les_autres_titres() {
    let look = |s: &str, id: &str| { let h = &s[s.find(&format!("w:styleId=\"{id}\"")).unwrap()..]; let h = &h[..h.find("</w:style>").unwrap()]; h[h.find("<w:rPr>").unwrap()..].to_string() };
    for set in ["", "#show heading: set text(fill: rgb(\"#aa0000\"))\n"] {
        let (x, s, _, _) = out(&format!("{set}#outline()\n= Un\nTexte.\n= Deux\nTexte."), &[]);
        has(&x, &["w:val=\"TOCHeading\""]);
        assert_eq!(look(&s, "TOCHeading"), look(&s, "Heading1"));
        hasnt(&look(&s, "TOCHeading"), &["1F5F8B"]);
    }
}

#[test]
fn tableau_ajuste_a_son_texte_reste_petit() {
    let table = |pr: &str, tc: &str| {
        let cell = |t: &str| format!("<w:tc><w:tcPr>{tc}</w:tcPr>{}</w:tc>", p("", "", t));
        let line = |a: &str, b: &str| format!("<w:tr>{}{}</w:tr>", cell(a), cell(b));
        format!(r#"<w:tbl><w:tblPr>{pr}</w:tblPr><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="6000"/></w:tblGrid>{}{}</w:tbl>"#, line("a", "b"), line("c", "d"))
    };
    let auto = r#"<w:tblW w:w="0" w:type="auto"/>"#;
    for tc in ["", r#"<w:tcW w:w="0" w:type="auto"/>"#] { has(&word(&table(auto, tc), HEADINGS, &[], false).0, &["columns: 2,"]) }
    // Widths really chosen in Word are kept.
    for (pr, tc) in [(auto.to_string(), r#"<w:tcW w:w="3000" w:type="dxa"/>"#), (format!(r#"{auto}<w:tblLayout w:type="fixed"/>"#), ""), (r#"<w:tblW w:w="9000" w:type="dxa"/>"#.into(), "")] {
        has(&word(&table(&pr, tc), HEADINGS, &[], false).0, &["columns: (1fr, 2fr)"]);
    }
    // There and back: the table is written as it was.
    has(&out("#align(center, table(columns: 3, [a], [b], [c]))", &[]).3, &["columns: 3,"]);
}

#[test]
fn renvois_vers_un_tableau_et_une_equation() {
    let main = "#set text(lang: \"fr\")\n#set math.equation(numbering: \"(1)\")\n= Début\nVoir @t, @f et l'équation @e.\n\n$ U = R I $ <e>\n\n#figure(table(columns: 2, [a], [b]), caption: [Mesures]) <t>\n\n= Suite\n#figure(rect(width: 2cm, height: 1cm, fill: red), caption: [Un carré]) <f>\n\n$ a = b $";
    let (_, _, _, back) = out(main, &[]);
    has(&back, &["<tab-1>", "@tab-1[Tableau]", "<fig-1>", "@fig-1[", "<eq-1>", "@eq-1["]);
    // The second equation is not pointed to, the heading after the table does not take its mark.
    hasnt(&back, &["<eq-2>", "<suite>"]);
    // Number alone in brackets, as Word users write it; a table without a caption gives its mark to nobody.
    let eq = format!(r#"<w:p>{}<m:oMathPara><m:oMath><m:eqArr><m:eqArrPr><m:maxDist m:val="1"/></m:eqArrPr><m:e><m:r><m:t>E=m#(1)</m:t></m:r></m:e></m:eqArr></m:oMath></m:oMathPara></w:p>"#, mark("_E"));
    let bare = format!(r#"{}<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc>{}</w:tc></w:tr></w:tbl>"#, mark("_T"), p("", "", "case"));
    let (m, _) = word(&format!("{eq}{bare}{}<w:p>{}{}{}{}</w:p>", p("T1", "", "Titre"), run("", "Voir "), field("REF _E \\h", "(1)"), run("", " puis "), field("REF _T \\h", "le tableau")), HEADINGS, &[], false);
    has(&m, &["<eq-1>", "Voir (@eq-1[]) puis le tableau"]);
    hasnt(&m, &["<titre>"]);
    // Files written by Typhiv up to 0.6.4: the bookmark is in the first cell.
    let old = format!(r#"<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc><w:p>{}{}</w:p></w:tc></w:tr></w:tbl><w:p/>"#, mark("t_5"), run("", "case"));
    let (m, _) = word(&format!(r#"{old}{}<w:p>{}<w:hyperlink w:anchor="t_5">{}</w:hyperlink></w:p>"#, p("L", "", "Tableau 1. Mesures"), run("", "Voir "), run("", "Tableau 1")), HEADINGS, &[], false);
    has(&m, &["<tab-1>", "Voir @tab-1[Tableau]"]);
}
