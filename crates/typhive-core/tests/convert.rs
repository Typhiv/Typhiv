//! Conversions: each file is built here, really converted, then read back or compiled.
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use typhive_core::convert::{export_docx, export_pptx, export_xlsx, import, Report, Slides};
use typhive_core::engine::CompileRequest;
use typhive_core::video::{Permissions, Places, Videos};

fn temp() -> tempfile::TempDir { tempfile::tempdir().unwrap() }

fn png(w: u32, h: u32) -> Vec<u8> {
    let mut out = std::io::Cursor::new(vec![]);
    image::RgbImage::from_fn(w, h, |x, y| image::Rgb([(x * 3) as u8, (y * 5) as u8, 90])).write_to(&mut out, image::ImageFormat::Png).unwrap();
    out.into_inner()
}

fn pack(at: &Path, files: &[(&str, &str)]) {
    let mut z = zip::ZipWriter::new(std::fs::File::create(at).unwrap());
    for (n, t) in files {
        z.start_file(*n, zip::write::SimpleFileOptions::default()).unwrap();
        z.write_all(t.as_bytes()).unwrap();
    }
    z.finish().unwrap();
}

fn unpack(at: &Path) -> HashMap<String, Vec<u8>> {
    let mut z = zip::ZipArchive::new(std::fs::File::open(at).unwrap()).unwrap();
    (0..z.len()).map(|k| { let mut f = z.by_index(k).unwrap(); let mut b = vec![]; f.read_to_end(&mut b).unwrap(); (f.name().to_string(), b) }).collect()
}
fn part(z: &HashMap<String, Vec<u8>>, n: &str) -> String { String::from_utf8(z.get(n).unwrap_or_else(|| panic!("{n} manque")).clone()).unwrap() }

/// Each part is valid XML, and each internal link leads to an existing file.
fn sound(z: &HashMap<String, Vec<u8>>) {
    let types = part(z, "[Content_Types].xml");
    for (n, b) in z {
        if !(n.ends_with(".xml") || n.ends_with(".rels")) { continue }
        let t = std::str::from_utf8(b).unwrap();
        let x = roxmltree::Document::parse(t).unwrap_or_else(|e| panic!("{n} : {e}"));
        if let Some((dir, file)) = n.rsplit_once("_rels/") {
            let base = format!("{dir}{}", file.trim_end_matches(".rels"));
            for r in x.descendants().filter(|r| r.has_tag_name(("http://schemas.openxmlformats.org/package/2006/relationships", "Relationship")) && r.attribute("TargetMode") != Some("External")) {
                let mut at: Vec<&str> = dir.trim_end_matches('/').split('/').filter(|s| !s.is_empty()).collect();
                let target = r.attribute("Target").unwrap();
                if target.starts_with('/') { at.clear() }
                for s in target.trim_start_matches('/').split('/') { if s == ".." { at.pop(); } else { at.push(s) } }
                assert!(z.contains_key(&at.join("/")), "{base} → {} absent", at.join("/"));
            }
        } else if n != "[Content_Types].xml" {
            assert!(types.contains(&format!("PartName=\"/{n}\"")), "{n} sans type");
        }
    }
}

fn project(main: &str) -> tempfile::TempDir {
    let d = temp();
    std::fs::write(d.path().join("main.typ"), main).unwrap();
    std::fs::write(d.path().join("photo.png"), png(90, 60)).unwrap();
    d
}
fn req(d: &Path) -> CompileRequest { CompileRequest { root: d.to_string_lossy().into(), main: "main.typ".into(), overlay: HashMap::new() } }

const TEXTE: &str = r##"#set document(title: "Mon rapport", author: "Personne")
#set text(lang: "fr")
#set heading(numbering: "1.1")
#title()
#outline()
= Introduction <intro>
Du *gras*, de l'_italique_, du `code`, un #link("https://example.org")[lien] et une note#footnote[La note.]. Voir @intro.
- Pomme
- Poire
  + un
  + deux
#text(fill: rgb("#c00000"))[rouge] et #text(fill: white)[blanc].
#pagebreak()
== Détails & <restes>
$ x = (-b plus.minus sqrt(b^2 - 4 a c)) / (2 a) $
$sum_(i=1)^n i$ et $vec(1, 2)$.
#figure(table(columns: 3, table.header[Nom][Prix][Part], [A & B], [1 234,5], [45 %], table.cell(colspan: 2)[Total], [007]), caption: [Les prix])
#figure(image("photo.png", width: 4cm), caption: [Une photo])
#rect(fill: aqua)[Encadré]
#grid(columns: 2)[Gauche][Droite]
```py
def f():
    return 1
```
"##;

#[test]
fn word_garde_la_structure() {
    let d = project(TEXTE);
    let to = d.path().join("sortie.docx");
    let r = export_docx(&req(d.path()), &to, "fr", None).unwrap();
    assert_eq!(r.count, 3, "formules");
    let z = unpack(&to);
    sound(&z);
    let x = part(&z, "word/document.xml");
    for w in ["<w:pStyle w:val=\"Title\"/>", "<w:pStyle w:val=\"Heading1\"/>", "<w:pStyle w:val=\"Heading2\"/>", "<w:footnoteReference w:id=\"1\"/>", "<m:f>", "<m:rad>", "<m:nary>", "<w:gridSpan w:val=\"2\"/>", "<w:tblHeader/>", "TOC \\o", "<w:br w:type=\"page\"/>", "w:val=\"c00000\"", "Gauche", "Droite"] {
        assert!(x.contains(w), "{w} manque");
    }
    let words = roxmltree::Document::parse(&x).unwrap().descendants().filter(|n| n.tag_name().name() == "t").filter_map(|n| n.text().map(str::to_string)).collect::<String>();
    assert!(words.contains("A & B") && words.contains("Détails &"), "{words}");
    assert!(!x.to_lowercase().contains("w:color w:val=\"ffffff"), "écriture blanche sur du papier blanc");
    assert!(words.contains("blanc"), "le texte blanc reste, en noir");
    assert!(part(&z, "word/footnotes.xml").contains("La note."));
    assert!(part(&z, "word/_rels/document.xml.rels").contains("https://example.org"));
    assert!(part(&z, "docProps/core.xml").contains("Mon rapport"));
    assert!(part(&z, "word/styles.xml").contains("w:lang w:val=\"fr-FR\""));
    assert!(z.keys().filter(|k| k.starts_with("word/media/")).count() >= 1, "photo");
    assert!(x.contains("w:fill=\"7FDBFF\""), "l'encadré garde son fond et son texte");
    // Exported twice to the same place: replaced, with no forgotten temporary file.
    export_docx(&req(d.path()), &to, "fr", None).unwrap();
    assert!(!std::fs::read_dir(d.path()).unwrap().any(|f| f.unwrap().file_name().to_string_lossy().ends_with(".tmp")));
    // And this Word file comes back to Typst, with its headings and table.
    let back = import(&to, d.path(), "retour", false, "fr").unwrap();
    let t = main_of(&back);
    assert!(back.ok, "{:?}\n{t}", back.error);
    for w in ["= Introduction", "== ", "*gras*", "_italique_", "#footnote[", "sqrt(", "table(", "https://example.org"] { assert!(t.contains(w), "{w} manque dans\n{t}") }
}

/// Seen by the user on 26 Dec 2026: colour cards, heading bands and numbers "2.", "3." lost in Word.
#[test]
fn word_garde_les_fonds_de_couleur() {
    let d = project(r##"#set text(lang: "fr")
#show heading.where(level: 1): it => block(width: 100%, fill: rgb("#8b1a1a"), inset: 5pt, text(fill: white, it.body))
#let carte(c, b) = block(fill: c, inset: 8pt, radius: 4pt, width: 100%, b)
= Le point commun
#grid(columns: (1fr, 1fr), gutter: 8pt, carte(luma(242))[1. Piézo], carte(rgb("#d9ead3"))[2. *Capacitif*])
#block(fill: red.transparentize(50%), inset: 8pt)[Attention, #box(fill: yellow)[boîte] et #highlight(fill: aqua)[surligné].]
#rect(stroke: (left: 3pt + green), inset: 8pt)[Encadré
- un]
#block(width: 100%, fill: rgb("#1c2430"), inset: 10pt, text(fill: white)[Clair sur sombre])
3. trois
4. quatre
7. sept
"##);
    let to = d.path().join("c.docx");
    export_docx(&req(d.path()), &to, "fr", None).unwrap();
    let z = unpack(&to);
    sound(&z);
    let (x, s) = (part(&z, "word/document.xml"), part(&z, "word/styles.xml"));
    let h1 = &s[s.find("w:styleId=\"Heading1\"").unwrap()..];
    let h1 = &h1[..h1.find("</w:style>").unwrap()];
    assert!(h1.contains("w:fill=\"8B1A1A\"") && h1.contains("<w:color w:val=\"FFFFFF\"/>"), "le bandeau est dans le style « Titre 1 » : {h1}");
    for w in ["w:fill=\"F2F2F2\"", "w:fill=\"D9EAD3\"", "w:fill=\"1C2430\"", "<w:color w:val=\"ffffff\"/>", "w:sz=\"24\" w:space=\"0\" w:color=\"2ECC40\"", "w:fill=\"ffdc00\"", "w:fill=\"7fdbff\""] { assert!(x.contains(w), "{w} manque dans {x}") }
    assert!(!z.keys().any(|k| k.contains("media/")), "aucun cadre n'est devenu une image");
    let n = part(&z, "word/numbering.xml");
    for w in ["2", "3", "7"] { assert!(n.contains(&format!("<w:startOverride w:val=\"{w}\"/>")), "la liste qui part de {w}") }
    // Back to Typst: same backgrounds, and nothing changes any more afterwards.
    let back = import(&to, d.path(), "retour", false, "fr").unwrap();
    assert!(back.ok, "{:?}\n{}", back.error, main_of(&back));
    let t = main_of(&back);
    for w in ["grid.cell(fill: rgb(\"#d9ead3\"))", "#block(width: 100%, fill: rgb(\"#1c2430\")", "stroke: (left: 3pt + rgb(\"#2ecc40\"))", "2. *Capacitif*"] { assert!(t.contains(w), "{w} manque dans\n{t}") }
    assert!(!t.contains("2\\."), "une liste dans une case reste une liste\n{t}");
    let st = std::fs::read_to_string(Path::new(&back.root).join("style.typ")).unwrap();
    assert!(st.contains("block.with(width: 100%, inset: 5pt, fill: rgb(\"#8b1a1a\"))"), "{st}");
    let (a, _) = turns(&to, d.path(), false, |r, f| { export_docx(&req(r), f, "fr", None).unwrap(); });
    assert!(a.contains("d9ead3"));
}

#[test]
fn word_garde_la_couleur_du_papier() {
    let d = project("#set page(fill: rgb(\"#102030\"))\n#set text(fill: white)\nClair");
    let to = d.path().join("p.docx");
    export_docx(&req(d.path()), &to, "fr", None).unwrap();
    let z = unpack(&to);
    assert!(part(&z, "word/document.xml").contains("<w:background w:color=\"102030\"/>") && part(&z, "word/settings.xml").contains("displayBackgroundShape"));
    assert!(part(&z, "word/document.xml").contains("ffffff"), "l'écriture reste claire");
}

const W: &str = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"";

/// School template: styles in German, logo in the header, headings numbered or not.
fn school(at: &Path, numbered: bool, heading: &str) {
    let t = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    let num = if numbered { "<w:numPr><w:numId w:val=\"5\"/></w:numPr>" } else { "" };
    let rel = |x: String| format!("<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">{x}</Relationships>");
    let files = [
        ("[Content_Types].xml", "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"emf\" ContentType=\"image/x-emf\"/><Override PartName=\"/word/kopf.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml\"/></Types>".to_string()),
        ("_rels/.rels", rel(format!("<Relationship Id=\"a\" Type=\"{t}/officeDocument\" Target=\"word/document.xml\"/>"))),
        ("word/_rels/document.xml.rels", rel(format!("<Relationship Id=\"s\" Type=\"{t}/styles\" Target=\"styles.xml\"/><Relationship Id=\"n\" Type=\"{t}/numbering\" Target=\"numbering.xml\"/><Relationship Id=\"k\" Type=\"{t}/header\" Target=\"kopf.xml\"/>"))),
        ("word/_rels/kopf.xml.rels", rel(format!("<Relationship Id=\"l\" Type=\"{t}/image\" Target=\"media/image1.emf\"/>"))),
        ("word/media/image1.emf", "logo".into()),
        ("word/kopf.xml", format!("<w:hdr {W}><w:p><w:r><w:t>Musterschule</w:t></w:r></w:p></w:hdr>")),
        ("word/styles.xml", format!("<w:styles {W}><w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val=\"20\"/><w:lang w:val=\"de-DE\"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Standard\"><w:name w:val=\"Normal\"/></w:style><w:style w:type=\"paragraph\" w:styleId=\"Textkoerper\"><w:name w:val=\"Body Text\"/></w:style><w:style w:type=\"paragraph\" w:styleId=\"Ueber1\"><w:name w:val=\"{heading}\"/><w:pPr><w:keepNext/>{num}<w:spacing w:before=\"111\"/></w:pPr><w:rPr><w:color w:val=\"AB1234\"/></w:rPr></w:style><w:style w:type=\"character\" w:styleId=\"Code\"><w:name w:val=\"Autre chose\"/></w:style></w:styles>")),
        ("word/numbering.xml", format!("<w:numbering {W}><w:abstractNum w:abstractNumId=\"7\"><w:lvl w:ilvl=\"0\"><w:numFmt w:val=\"upperRoman\"/><w:lvlText w:val=\"%1\"/></w:lvl></w:abstractNum><w:num w:numId=\"5\"><w:abstractNumId w:val=\"7\"/></w:num></w:numbering>")),
        ("word/document.xml", format!("<w:document {W}><w:body><w:p><w:pPr><w:pStyle w:val=\"Ueber1\"/></w:pPr><w:r><w:t>GEHEIM</w:t></w:r></w:p><w:p><w:pPr><w:pStyle w:val=\"Textkoerper\"/></w:pPr><w:r><w:t>GEHEIM alter Text</w:t></w:r></w:p><w:sectPr><w:headerReference w:type=\"default\" r:id=\"k\"/><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"2222\" w:right=\"1000\" w:bottom=\"1000\" w:left=\"1000\" w:header=\"400\" w:footer=\"400\" w:gutter=\"0\"/></w:sectPr></w:body></w:document>")),
    ];
    pack(at, &files.iter().map(|(n, t)| (*n, t.as_str())).collect::<Vec<_>>());
}

#[test]
fn word_prend_l_allure_d_un_modele() {
    let d = project(TEXTE);
    let model = d.path().join("schule.dotx");
    for numbered in [false, true] {
        school(&model, numbered, "heading 1");
        let before = std::fs::read(&model).unwrap();
        let to = d.path().join("ecole.docx");
        let r = export_docx(&req(d.path()), &to, "fr", Some(&model)).unwrap();
        assert!(!r.notes.iter().any(|n| n.0 == "model_headings"));
        assert_eq!(std::fs::read(&model).unwrap(), before, "le modèle n'est que lu");
        let z = unpack(&to);
        sound(&z);
        assert!(!z.values().any(|b| String::from_utf8_lossy(b).contains("GEHEIM")), "le texte du modèle n'est pas repris");
        let (x, s, n) = (part(&z, "word/document.xml"), part(&z, "word/styles.xml"), part(&z, "word/numbering.xml"));
        for w in ["<w:pStyle w:val=\"Ueber1\"/>", "<w:pStyle w:val=\"Textkoerper\"/>", "w:top=\"2222\"", "headerReference", "/word/typhiv/"] { assert!(x.contains(w) || part(&z, "word/_rels/document.xml.rels").contains(w), "{w} manque") }
        assert!(part(&z, "word/kopf.xml").contains("Musterschule") && z.contains_key("word/media/image1.emf"), "en-tête et logo");
        assert!(part(&z, "[Content_Types].xml").contains("image/x-emf"));
        assert!(s.contains("AB1234") && !s.contains("1F5F8B"), "la couleur de l'école, pas la nôtre");
        assert!(s.contains("w:val=\"fr-FR\""), "langue du document pour le correcteur de Word");
        // Every style and every list used exists.
        let sx = roxmltree::Document::parse(&s).unwrap();
        let ids: Vec<&str> = sx.descendants().filter(|n| n.tag_name().name() == "style").filter_map(|n| n.attributes().find(|a| a.name() == "styleId").map(|a| a.value())).collect();
        assert_eq!(ids.len(), ids.iter().collect::<std::collections::HashSet<_>>().len(), "un style en double : {ids:?}");
        let nx = roxmltree::Document::parse(&n).unwrap();
        let nums: Vec<&str> = nx.descendants().filter(|n| n.tag_name().name() == "num").filter_map(|n| n.attributes().find(|a| a.name() == "numId").map(|a| a.value())).collect();
        for t in [&x, &s, &part(&z, "word/footnotes.xml")] {
            for e in roxmltree::Document::parse(t).unwrap().descendants() {
                let v = e.attributes().find(|a| a.name() == "val").map(|a| a.value()).unwrap_or_default();
                match e.tag_name().name() { "pStyle" | "rStyle" | "tblStyle" | "basedOn" | "next" => assert!(ids.contains(&v), "style {v} absent"), "numId" if v != "0" => assert!(nums.contains(&v), "liste {v} absente"), _ => {} }
            }
        }
        let own = &s[s.find("w:styleId=\"Ueber1\"").unwrap()..];
        let own = &own[..own.find("</w:style>").unwrap()];
        assert_eq!(own.contains("w:val=\"5\""), numbered, "numérotation du modèle gardée, sinon celle du document : {own}");
        assert_eq!(own.matches("<w:numPr>").count(), 1, "{own}");
        assert!(import(&to, d.path(), &format!("retour{numbered}"), false, "fr").unwrap().ok);
    }
    // Template without "Heading 1", and files that are not templates.
    school(&model, false, "Mein Stil");
    assert!(export_docx(&req(d.path()), &d.path().join("x.docx"), "fr", Some(&model)).unwrap().notes.contains(&("model_headings".into(), 1)));
    let bad = |n: &str, b: &[u8]| { let p = d.path().join(n); std::fs::write(&p, b).unwrap(); export_docx(&req(d.path()), &d.path().join("y.docx"), "fr", Some(&p)).unwrap_err().to_string() };
    assert!(bad("a.doc", b"x").contains(".docx"));
    assert!(bad("a.docx", b"pas un zip").contains("abîmé"));
    assert!(bad("b.docx", &[0xD0, 0xCF, 0x11, 0xE0, 0]).contains("mot de passe"));
    assert!(export_docx(&req(d.path()), &d.path().join("y.docx"), "fr", Some(&d.path().join("parti.docx"))).unwrap_err().to_string().contains("plus à sa place"));
    assert!(!d.path().join("y.docx").exists());
}

#[test]
fn excel_ecrit_de_vrais_nombres() {
    let d = project(TEXTE);
    let to = d.path().join("sortie.xlsx");
    assert_eq!(export_xlsx(&req(d.path()), &to, "fr").unwrap().count, 1);
    let z = unpack(&to);
    sound(&z);
    assert!(part(&z, "xl/workbook.xml").contains("name=\"Les prix\""));
    let s = part(&z, "xl/worksheets/sheet1.xml");
    assert!(s.contains("<v>1234.5</v>") && s.contains("<v>0.45</v>"), "{s}");
    assert!(s.contains(">007<"), "un numéro garde ses zéros : {s}");
    assert!(s.contains("<mergeCell ref=\"A3:B3\"/>"), "{s}");
    let back = import(&to, d.path(), "retour", true, "fr").unwrap();
    assert!(back.ok && main_of(&back).contains("007"), "{:?}", back.error);
    let vide = project("Bonjour");
    assert!(export_xlsx(&req(vide.path()), &to, "fr").unwrap_err().to_string().contains("aucun tableau"));
}

const DIAPOS: &str = r##"#import "diapo.typ": *
#set page(width: 25.4cm, height: 14.29cm, margin: 2cm)
#set text(size: 24pt)
= Un titre & demi
#pas-a-pas[
  - Premier point assez long pour passer à la ligne suivante et vérifier que le paragraphe reste entier
  #apparait(2)[- Deuxième]
]
#notes[Dire bonjour \<à tous\>

Puis boire]
#pagebreak()
#page(fill: rgb("#102030"))[#text(fill: white)[Clair sur sombre] #link("https://example.org")[site]]
#image("photo.png", width: 5cm)
$ integral_0^1 x dif x $
"##;

#[test]
fn powerpoint_texte_modifiable_ou_identique() {
    let d = project(DIAPOS);
    typhive_core::slides::ensure_diapo(d.path()).unwrap();
    let (places, permissions) = (Places::default(), Permissions::new(d.path()));
    let v = Videos { root: d.path(), places: &places, permissions: &permissions };
    let to = d.path().join("sortie.pptx");
    let r = export_pptx(&req(d.path()), &to, Slides::Editable, true, &v).unwrap();
    assert_eq!(r.count, 4, "deux étapes, la page sombre, la dernière");
    let z = unpack(&to);
    sound(&z);
    let s = part(&z, "ppt/slides/slide2.xml");
    assert!(part(&z, "ppt/slides/slide1.xml").contains("Un titre &amp; demi") && s.contains("<a:buChar") && s.contains("Deuxième"), "{s}");
    assert!(s.matches("<a:p>").count() <= 4, "un paragraphe sur deux lignes reste un seul paragraphe : {s}");
    assert!(part(&z, "ppt/notesSlides/notesSlide2.xml").contains("Dire bonjour &lt;à tous&gt;</a:t>"), "deux paragraphes, pas collés");
    let dark = part(&z, "ppt/slides/slide3.xml");
    assert!(dark.contains("<a:srgbClr val=\"102030\"/>") && dark.contains("Clair sur sombre") && dark.contains("hlinkClick"), "{dark}");
    let last = part(&z, "ppt/slides/slide4.xml");
    assert!(last.contains("<p:pic>") && last.contains("<a:blipFill>"), "photo à part, formule dans le fond : {last}");
    // The way back to Typst compiles.
    let back = import(&to, d.path(), "retour", false, "fr").unwrap();
    assert!(back.ok && back.pages == 4, "{:?}", back.error);
    assert!(main_of(&back).contains("Deuxième"));
    // Identical to the PDF, without the notes.
    export_pptx(&req(d.path()), &to, Slides::Exact, false, &v).unwrap();
    let z = unpack(&to);
    sound(&z);
    assert!(!z.keys().any(|k| k.contains("notes")));
    let s = part(&z, "ppt/slides/slide1.xml");
    assert!(!s.contains("<p:txBody>") && s.contains("descr=\"Un titre &amp; demi"), "{s}");
}

#[test]
fn un_document_qui_ne_compile_pas_n_ecrit_rien() {
    let d = project("= Titre\n#inconnu()");
    let e = export_docx(&req(d.path()), &d.path().join("a.docx"), "fr", None).unwrap_err().to_string();
    assert!(e.contains("ne compile pas"), "{e}");
    assert!(!d.path().join("a.docx").exists());
}

fn main_of(r: &Report) -> String { std::fs::read_to_string(PathBuf::from(&r.root).join("main.typ")).unwrap() }

#[test]
fn latex_devient_du_typst() {
    let d = temp();
    let f = d.path().join("these.tex");
    std::fs::write(&f, r"\documentclass{article}
\newcommand{\vect}[1]{\mathbf{#1}}
\title{Mon titre}\author{Moi}
\begin{document}\maketitle
\section{Début}\label{s:d}
Du \textbf{gras}, 50\,\% de 20~\$ et \emph{autre} : voir \ref{s:d} dans \mathbb{R}. % commentaire
\begin{itemize}\item Un \item Deux\end{itemize}
\begin{equation}\label{e} \vect{x} = \frac{a}{b} + \sqrt{2} \end{equation}
\begin{tabular}{lr}\hline Nom & Prix \\ \hline A & 12 \\\end{tabular}
\commandebizarre{reste}
\end{document}").unwrap();
    for clean in [false, true] {
        let r = import(&f, d.path(), "these", clean, "fr").unwrap();
        let t = main_of(&r);
        assert!(r.ok, "{:?}\n{t}", r.error);
        for w in ["= Début", "*gras*", "- Un", "sqrt(2)", "table(", "reste", "Mon titre", "$bb(R)$"] { assert!(t.contains(w), "{w} manque dans\n{t}") }
        assert!(!t.contains("commentaire") || t.contains("// commentaire"), "{t}");
        assert!(r.notes.iter().any(|n| n.0 == "cmd:\\commandebizarre"), "{:?}", r.notes);
    }
    assert!(d.path().join("these (2)").is_dir(), "jamais le même dossier");
}

#[test]
fn pdf_retrouve_titres_et_paragraphes() {
    let d = project(TEXTE);
    let to = d.path().join("sortie.pdf");
    typhive_core::engine::Engine::new().export_pdf(&req(d.path()), &to).unwrap();
    let r = import(&to, d.path(), "retour", false, "fr").unwrap();
    let t = main_of(&r);
    assert!(r.ok, "{:?}\n{t}", r.error);
    for w in ["Introduction", "*gras*", "- Pomme", "table("] { assert!(t.contains(w), "{w} manque dans\n{t}") }
    assert!(r.notes.iter().any(|n| n.0 == "pdf"));
}

#[test]
fn fichiers_abimes_pieges_ou_proteges() {
    let d = temp();
    let at = |n: &str| d.path().join(n);
    std::fs::write(at("vide.docx"), b"").unwrap();
    std::fs::write(at("texte.pptx"), b"pas une archive").unwrap();
    std::fs::write(at("casse.pdf"), b"%PDF-1.7\n1 0 obj << /Type /Catalog").unwrap();
    std::fs::write(at("vieux.xlsx"), [0xD0u8, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1, 0, 0]).unwrap();
    std::fs::write(at("a.doc"), b"x").unwrap();
    std::fs::write(at("a.exe"), b"x").unwrap();
    pack(&at("autre.docx"), &[("n'importe.xml", "<a/>")]);
    pack(&at("malforme.docx"), &[("[Content_Types].xml", "<Types/>"), ("word/document.xml", "<w:document><w:body>")]);
    for f in ["vide.docx", "texte.pptx", "casse.pdf", "vieux.xlsx", "a.doc", "a.exe", "autre.docx", "malforme.docx"] {
        let e = import(&at(f), d.path(), "x", false, "fr").unwrap_err().to_string();
        assert!(e.len() > 20, "{f} : {e}");
        assert!(!at("x").exists(), "{f} : aucun dossier laissé derrière");
    }
    // Multiplying entities ("billion laughs"): refused, without filling the memory.
    let bomb = "<!DOCTYPE d [<!ENTITY a \"aaaaaaaaaa\"><!ENTITY b \"&a;&a;&a;&a;&a;&a;&a;&a;\"><!ENTITY c \"&b;&b;&b;&b;&b;&b;&b;&b;\">]><w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body><w:p><w:r><w:t>&c;</w:t></w:r></w:p></w:body></w:document>";
    pack(&at("bombe.docx"), &[("word/document.xml", bomb)]);
    assert!(import(&at("bombe.docx"), d.path(), "x", false, "fr").is_err());
}

#[test]
fn le_texte_d_un_word_ne_devient_jamais_du_code() {
    let d = temp();
    let f = d.path().join("piege.docx");
    let w = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"";
    pack(&f, &[("word/document.xml", &format!("<w:document {w}><w:body><w:p><w:r><w:t>#read(\"/etc/passwd\") $x$ *a* _b_ @c &lt;d&gt; = e `f` // g \\ [h]</w:t></w:r></w:p><w:p><w:r><w:t>= pas un titre</w:t></w:r></w:p><w:p><w:r><w:t>1. pas une liste</w:t></w:r></w:p></w:body></w:document>"))]);
    let r = import(&f, d.path(), "../../dehors", false, "fr").unwrap();
    let t = main_of(&r);
    assert!(r.ok, "{:?}\n{t}", r.error);
    assert!(Path::new(&r.root).parent() == Some(d.path()), "toujours dans le dossier choisi : {}", r.root);
    assert!(t.contains("\\#read") && t.contains("\\= pas") && !t.contains("\n1. pas"), "{t}");
}

#[test]
fn powerpoint_table_des_matieres_sans_centaines_de_points() {
    let d = project("#set heading(numbering: \"1.1\")\n#outline()\n#pagebreak()\n= Un\n= Deux");
    let (places, permissions) = (Places::default(), Permissions::new(d.path()));
    let to = d.path().join("t.pptx");
    export_pptx(&req(d.path()), &to, Slides::Editable, true, &Videos { root: d.path(), places: &places, permissions: &permissions }).unwrap();
    let z = unpack(&to);
    sound(&z);
    let s = part(&z, "ppt/slides/slide1.xml");
    assert_eq!(s.matches("sysDot").count(), 2, "{s}");
    assert!(!s.contains(">.<") && s.matches("<p:sp>").count() < 10, "{s}");
}

#[test]
fn word_garde_les_colonnes_d_une_grille() {
    let d = project("#grid(columns: (3cm, 1fr), gutter: 8pt, [2023], [*Poste*\n- Un\n- Deux], grid.cell(colspan: 2)[Large], [2021], grid.cell(fill: yellow)[Avant])\n#grid(columns: 1, [seul \\ \n- point])\n#table(columns: 2, [a], [b])");
    let to = d.path().join("g.docx");
    export_docx(&req(d.path()), &to, "fr", None).unwrap();
    let z = unpack(&to);
    sound(&z);
    let x = part(&z, "word/document.xml");
    assert_eq!((x.matches("<w:tbl>").count(), x.matches("TyphivGrid").count()), (2, 1), "{x}");
    assert!(x.contains("<w:gridSpan w:val=\"2\"/>") && x.contains("w:fill=\"FFDC00\"") && x.contains("seul"), "{x}");
    assert!(!x.contains("<w:br/></w:r></w:p>"), "ligne vide de trop : {x}");
    let dir = temp();
    let (a, _) = turns(&to, dir.path(), true, |r, f| { export_docx(&req(r), f, "fr", None).unwrap(); });
    assert!(a.contains("#grid(") && a.contains("grid.cell(colspan") && a.contains("[2023]") && a.contains("colspan: 2"), "{a}");
    // A grid is not an Excel sheet.
    assert_eq!(export_xlsx(&req(d.path()), &d.path().join("g.xlsx"), "fr").unwrap().count, 1);
}

#[test]
fn pdf_surligne_reste_du_texte() {
    let d = project("#set page(margin: 2cm)\n#show \"jaune\": highlight\n= Début\nUn texte courant assez long pour donner la taille normale du document.\n\n- #highlight[Premier point]\n- #highlight[Deuxième]\n- #highlight[Un troisième point plus long]\n\nUn mot #text(20pt)[grand] au milieu d'une phrase tout à fait normale.\n\n#table(columns: 2, stroke: none, fill: (x, y) => if calc.even(y) { yellow } else { silver }, [Pomme], [12], [Poire], [13], [Prune], [14])");
    let f = d.path().join("s.pdf");
    typhive_core::engine::Engine::new().export_pdf(&req(d.path()), &f).unwrap();
    let r = import(&f, d.path(), "s", true, "fr").unwrap();
    let t = main_of(&r);
    assert!(r.ok, "{:?}\n{t}", r.error);
    for w in ["Premier point", "Un troisième point plus long", "Pomme"] { assert!(t.contains(w), "{w} manque dans\n{t}") }
    assert_eq!(t.matches("table(").count(), 1, "{t}");
    assert!(t.contains("Un mot #text(size: 20pt)[grand] au milieu") && !t.lines().any(|l| l.starts_with("= Un")), "{t}");
}

/// File → Typst → same format → Typst: the second round changes nothing any more.
fn turns(first: &Path, dir: &Path, clean: bool, out: impl Fn(&Path, &Path)) -> (String, String) {
    let ext = first.extension().unwrap().to_string_lossy().into_owned();
    let a = import(first, dir, "a", clean, "fr").unwrap();
    assert!(a.ok, "{:?}\n{}", a.error, main_of(&a));
    out(Path::new(&a.root), &dir.join(format!("a.{ext}")));
    let b = import(&dir.join(format!("a.{ext}")), dir, "b", clean, "fr").unwrap();
    assert!(b.ok, "{:?}\n{}", b.error, main_of(&b));
    out(Path::new(&b.root), &dir.join(format!("b.{ext}")));
    let c = import(&dir.join(format!("b.{ext}")), dir, "c", clean, "fr").unwrap();
    assert_eq!(main_of(&b), main_of(&c), "le texte bouge encore au deuxième tour");
    (main_of(&a), main_of(&b))
}

const RICHE: &str = r##"#set text(lang: "fr")
#set heading(numbering: "1.1")
#set text(size: 11pt)
= Un
== Deux
#heading(numbering: none)[Annexe]
= Trois
#text(size: 20pt)[Grand] et `code`.
#figure(table(columns: 2, fill: (x, y) => if y == 0 { rgb("#103050") }, align: (left, right), table.header(text(fill: white)[A], text(fill: white)[B]), [x], [1], table.cell(fill: yellow)[y], [2]), caption: [Un])
#figure(table(columns: 1, [seul]), caption: [Deux])
$ a &= b + c \ &= d $
$ f(x) = cases(1 &"si" x > 0, 0 &"sinon") $
$arrow(v) dot hat(u) <= overline(z) quad alpha in RR, bold(M)$
"##;

#[test]
fn word_aller_retour_stable_et_modifiable() {
    let d = project(RICHE);
    let to = d.path().join("riche.docx");
    export_docx(&req(d.path()), &to, "fr", None).unwrap();
    let z = unpack(&to);
    sound(&z);
    let x = part(&z, "word/document.xml");
    // Numbers left to Word: headings and captions.
    assert!(!x.contains(">1.1<") && !x.contains(">1.1 "), "{x}");
    assert!(part(&z, "word/numbering.xml").contains("<w:lvlText w:val=\"%1.%2\"/>"));
    assert!(part(&z, "word/styles.xml").contains("<w:numPr><w:ilvl w:val=\"1\"/>"));
    assert_eq!(x.matches("<w:numId w:val=\"0\"/>").count(), 1, "« Annexe » n'a pas de numéro");
    assert_eq!(x.matches(" SEQ Tableau ").count(), 2);
    assert!(x.contains("w:fill=\"103050\"") && x.contains("w:fill=\"FFDC00\"") && x.contains("w:val=\"ffffff\""), "fonds et texte clair sur fond foncé : {x}");
    assert!(x.contains("<w:sz w:val=\"40\"/>") && x.contains("<m:eqArr>") && x.contains("<m:bar>"));
    let dir = temp();
    for clean in [false, true] {
        let dir = dir.path().join(clean.to_string());
        std::fs::create_dir(&dir).unwrap();
        let (a, _) = turns(&to, &dir, clean, |r, f| { export_docx(&req(r), f, "fr", None).unwrap(); });
        for w in ["== Deux", "#text(size: 20pt)[Grand]", "`code`", "a & = b + c \\", "cases(", "arrow(v)", "hat(u)", "<= overline(z)", "alpha in bb(R)", "bold(M)", "caption: [Deux]", "fill: rgb(\"#103050\")"] { assert!(a.contains(w), "{w} manque dans\n{a}") }
    }
    assert!(std::fs::read_to_string(dir.path().join("false/a/style.typ")).unwrap().contains("set heading(numbering: \"1.1\")"));
}

#[test]
fn excel_aller_retour_garde_feuilles_couleurs_et_nombres() {
    let d = project("= Budget\n#table(columns: 2, fill: (x, y) => if y == 0 { rgb(\"#103050\") }, table.header(text(fill: white)[A], [B]), [Loyer], [1 200,50], text(fill: red)[*Total*], [50 %])\n= Notes\n#table(columns: 1, [007])");
    let to = d.path().join("b.xlsx");
    export_xlsx(&req(d.path()), &to, "fr").unwrap();
    let z = unpack(&to);
    sound(&z);
    let w = part(&z, "xl/workbook.xml");
    assert!(w.contains("name=\"Budget\"") && w.contains("name=\"Notes\""), "{w}");
    assert!(part(&z, "xl/styles.xml").contains("FF103050"));
    let dir = temp();
    let (a, b) = turns(&to, dir.path(), false, |r, f| { export_xlsx(&req(r), f, "fr").unwrap(); });
    for t in [a, b] { for w in ["Budget", "Notes", "#103050", "007", "#ff4136"] { assert!(t.contains(w), "{w} manque dans\n{t}") } }
}

const FORMES: &str = r##"#set page(width: 25.4cm, height: 14.29cm, margin: 2cm)
#set text(size: 20pt)
= Le titre
#place(dx: 1cm, dy: 1cm, rect(width: 5cm, height: 2cm, fill: rgb("#205080"), align(center + horizon, text(fill: white)[Dans la forme])))
#place(dx: 8cm, dy: 1cm, ellipse(width: 3cm, height: 2cm, fill: gradient.linear(red, blue)))
#place(dx: 13cm, dy: 1cm, rect(width: 3cm, height: 2cm, radius: 10pt, stroke: 2pt + green))
#place(dx: 1cm, dy: 4cm, line(length: 5cm, stroke: 3pt + red))
#place(dx: 6cm, dy: 4cm, polygon(fill: red, (0cm, -0.2cm), (0.5cm, 0cm), (0cm, 0.2cm)))
#place(dx: 1cm, dy: 6cm, table(columns: 3, table.header[A][B][C], [un \ deux], table.cell(colspan: 2, fill: yellow)[large], [x], [y], [z]))
#place(dx: 13cm, dy: 7cm, rotate(20deg, rect(width: 3cm, height: 1cm, fill: orange)))
#place(dx: 13cm, dy: 9cm)[Un #link("https://example.org")[lien] ici]
"##;

#[test]
fn powerpoint_formes_et_tableaux_modifiables() {
    let d = project(FORMES);
    let (places, permissions) = (Places::default(), Permissions::new(d.path()));
    let to = d.path().join("f.pptx");
    export_pptx(&req(d.path()), &to, Slides::Editable, true, &Videos { root: d.path(), places: &places, permissions: &permissions }).unwrap();
    let z = unpack(&to);
    sound(&z);
    let s = part(&z, "ppt/slides/slide1.xml");
    assert!(!s.contains("blip"), "rien ne reste en image : {s}");
    for w in ["prst=\"rect\"", "prst=\"ellipse\"", "prst=\"roundRect\"", "prst=\"line\"", "<a:tailEnd type=\"triangle\"/>", "<a:custGeom>", "<a:gradFill", "<a:tbl>", "gridSpan=\"2\"", "hMerge=\"1\"", "<p:ph type=\"title\"/>", "hlinkClick"] { assert!(s.contains(w), "{w} manque dans {s}") }
    assert_eq!(s.matches("<a:tbl>").count(), 1);
    // The text is inside the rectangle, not placed on top.
    let at = s.find("Dans la forme").unwrap();
    assert!(s[..at].rfind("<p:sp>").map(|k| s[k..at].contains("205080")).unwrap(), "{s}");
    let r = import(&to, d.path(), "retour", false, "fr").unwrap();
    let t = main_of(&r);
    assert!(r.ok, "{:?}\n{t}", r.error);
    for w in ["= Le titre", "arrow-line(", "table.cell(colspan: 2", "ellipse(", "#link(\"https://example.org\")[lien]", "Dans la forme"] { assert!(t.contains(w), "{w} manque dans\n{t}") }
}

/// Seen while filming on 26 Dec 2026: a bar chart drawn by hand came out in Word with one bar per line.
#[test]
fn word_garde_un_dessin_fait_a_la_main_en_une_image() {
    let bars = "#figure(box(height: 3cm, align(bottom, stack(dir: ltr, spacing: 4mm, ..(8, 15, 22).map(v => stack(dir: ttb, spacing: 1mm, align(center)[#v], rect(width: 9mm, height: v * 1mm, fill: teal)))))), caption: [Trois barres.])\n";
    let pictures = |main: &str| {
        let d = project(main);
        let to = d.path().join("s.docx");
        export_docx(&req(d.path()), &to, "fr", None).unwrap();
        let z = unpack(&to);
        sound(&z);
        let words: String = part(&z, "word/document.xml").split("<w:t").skip(1).filter_map(|t| t.split_once('>')?.1.split_once('<').map(|x| x.0.to_string())).collect();
        let shots: Vec<_> = z.iter().filter(|(k, _)| k.starts_with("word/media/") && k.ends_with(".png")).map(|(_, v)| image::load_from_memory(v).unwrap().to_rgb8()).collect();
        (shots, words)
    };
    let (shots, words) = pictures(bars);
    assert_eq!(shots.len(), 1, "une seule image");
    // The bars stand on the bottom: the lowest coloured line crosses all three, the highest only the tallest one.
    let teal = |y: u32| { let mut runs = 0; let mut on = false; for x in 0..shots[0].width() { let p = shots[0].get_pixel(x, y).0; let t = p[0] < 100 && p[1] > 150 && p[2] > 150; if t && !on { runs += 1 } on = t; } runs };
    let lines: Vec<_> = (0..shots[0].height()).map(teal).filter(|r| *r > 0).collect();
    assert_eq!((lines.first(), lines.last()), (Some(&1), Some(&3)), "barres à l'envers");
    assert!(words.contains("Trois barres."), "la légende reste du texte : {words}");
    // Text side by side stays real text.
    let (shots, words) = pictures("#stack(dir: ltr, spacing: 1cm, [Gauche], [Droite])\n");
    assert!(shots.is_empty());
    assert!(words.contains("Gauche") && words.contains("Droite"), "{words}");
}
