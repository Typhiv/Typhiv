//! Damaged or strange files given to the conversions (Word, Excel, PowerPoint, PDF, LaTeX): whatever they contain,
//! Typhiv must answer quickly, with a project or a clear message, and never crash nor fill the memory.
//!
//! Real files are made here by the exports, then damaged at random (always the same way for a given seed).
//! Long version: `cargo test -p typhive-core --test convert_abime -- --ignored`.
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::Path;
use std::time::{Duration, Instant};

use typhive_core::convert::{export_docx, export_pptx, export_xlsx, import, Slides};
use typhive_core::engine::{CompileRequest, Engine};
use typhive_core::video::{Permissions, Places, Videos};

struct Rng(u64);
impl Rng {
    fn new(seed: u64) -> Self { Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1) }
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }
    fn below(&mut self, n: usize) -> usize { (self.next() % n.max(1) as u64) as usize }
    fn pick<'a>(&mut self, l: &[&'a str]) -> &'a str { l[self.below(l.len())] }
}

const DOC: &str = r##"#set heading(numbering: "1.1")
= Introduction <intro>
Du *gras*, de l'_italique_, un #link("https://typst.app")[lien] et une note#footnote[Une note.].
- Pomme
- Poire
  + Un
  + Deux
#table(columns: 3, fill: (x, y) => if y == 0 { luma(220) }, table.header[Nom][Prix][Nombre], [A], [12,5], [3], table.cell(colspan: 2)[Total], [4])
== Formules
$ x = frac(a, b) + sqrt(2) + sum_(i=1)^n i^2 $
#figure(rect(width: 3cm, height: 2cm, fill: blue), caption: [Un rectangle]) <fig>
Voir @fig et @intro. « 50 % de 20 € » 😀 中文.
#align(center, text(size: 18pt, fill: red)[Grand titre])
"##;
const TEX: &str = r"\documentclass[11pt]{article}
\usepackage[margin=2cm]{geometry}
\newcommand{\vect}[1]{\mathbf{#1}}
\title{Mon titre}\author{Moi \and Toi}
\begin{document}\maketitle
\section{Début}\label{s:d}
Du \textbf{gras}, 50\,\% de 20~\$ et \emph{autre} : voir \ref{s:d}, $\mathbb{R}$, \cite{x}. % commentaire
\begin{itemize}\item Un \item[a)] Deux\end{itemize}
\begin{equation}\label{e} \vect{x} = \frac{a}{b} + \sqrt[3]{2} + \left( \begin{matrix} 1 & 2 \\ 3 & 4 \end{matrix} \right) \end{equation}
\begin{table}\caption{T}\begin{tabular}{|l|r|p{3cm}|}\hline Nom & \multicolumn{2}{c}{Prix} \\ \hline A & 12 & é \\\end{tabular}\end{table}
\begin{figure}\begin{subfigure}{.5\textwidth}\includegraphics[width=\linewidth]{a.png}\end{subfigure}\end{figure}
\verb|x_1| \footnote{Note} \begin{verbatim}
a & b
\end{verbatim}
\end{document}";
const TEX_PIECES: &[&str] = &["\\", "{", "}", "[", "]", "$", "$$", "&", "\\\\", "%", "_", "^", "#", "#1", "~", "\\begin{", "\\end{", "\\begin{tabular}", "\\begin{equation}", "\\item", "\\left(",
    "\\right", "\\verb|", "\\frac", "\\sqrt[", "\\newcommand{\\a}{\\a}\\a", "\\newcommand{\\b}[9]{#9#1}\\b", "\\def\\c#1{\\c{#1#1}}\\c{x}", "\\multicolumn{99999999}{c}{x}", "\\hspace{1e99cm}", "\\ref{", "\\input{these}",
    "\\includegraphics{../../x}", "\\section", "\\label{é è}", "\u{0}", "\u{feff}", "😀", "'''''", "...", "--"];
const VALUES: &[&str] = &["", "0", "-1", "1", "999999999", "-999999999", "99999999999999999999", "1e308", "NaN", "0.0000001", "x", "é😀", "true", "A1:XFD1048576", "ZZZZZZ9999999", "#", "\\", "../../../x", "rId1", "rId999"];

fn read(at: &Path) -> Vec<(String, Vec<u8>)> {
    let mut z = zip::ZipArchive::new(std::fs::File::open(at).unwrap()).unwrap();
    let mut l: Vec<_> = (0..z.len()).map(|k| { let mut f = z.by_index(k).unwrap(); let mut b = vec![]; f.read_to_end(&mut b).unwrap(); (f.name().to_string(), b) }).collect();
    l.sort();
    l
}
fn write(at: &Path, files: &[(String, Vec<u8>)]) {
    let mut z = zip::ZipWriter::new(std::fs::File::create(at).unwrap());
    for (n, b) in files {
        z.start_file(n.as_str(), zip::write::SimpleFileOptions::default()).unwrap();
        z.write_all(b).unwrap();
    }
    z.finish().unwrap();
}

/// Changes the XML while keeping it readable most of the time: that is where the reading really goes far.
fn damage_xml(t: &str, r: &mut Rng) -> String {
    let tags: Vec<(usize, usize)> = t.match_indices('<').filter_map(|(a, _)| t[a..].find('>').map(|e| (a, a + e + 1))).collect();
    let values: Vec<(usize, usize)> = { let q: Vec<usize> = t.match_indices("=\"").map(|(a, _)| a + 2).collect(); q.into_iter().filter_map(|a| t[a..].find('"').map(|e| (a, a + e))).collect() };
    if tags.len() < 4 { return t.to_string() }
    match r.below(10) {
        0..=5 if !values.is_empty() => { let (a, b) = values[r.below(values.len())]; format!("{}{}{}", &t[..a], r.pick(VALUES), &t[b..]) }
        6 | 7 => { // an element without its content, or taken out
            let k = r.below(tags.len()); let (a, b) = tags[k];
            if t[a..b].ends_with("/>") { return format!("{}{}", &t[..a], &t[b..]) }
            let name = t[a + 1..b - 1].split([' ', '/']).next().unwrap_or("");
            match (name.is_empty() || name.starts_with(['?', '!']), t[b..].find(&format!("</{name}>"))) { (false, Some(e)) => format!("{}{}", &t[..b], &t[b + e..]), _ => t.to_string() }
        }
        8 => { // the same element repeated
            let (a, b) = tags[r.below(tags.len())];
            if t[a..b].ends_with("/>") { format!("{}{}{}", &t[..b], t[a..b].repeat(3), &t[b..]) } else { t.to_string() }
        }
        _ => { let a = tags[r.below(tags.len())].0; t[..a].to_string() }
    }
}

struct Seeds { dir: tempfile::TempDir, office: Vec<(&'static str, Vec<(String, Vec<u8>)>)>, pdf: Vec<u8> }

fn seeds() -> Seeds {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("main.typ"), DOC).unwrap();
    let req = CompileRequest { root: dir.path().to_string_lossy().into(), main: "main.typ".into(), overlay: HashMap::new() };
    let at = |n: &str| dir.path().join(n);
    export_docx(&req, &at("a.docx"), "fr", None).unwrap();
    export_xlsx(&req, &at("a.xlsx"), "fr").unwrap();
    let (allowed, places) = (Permissions::new(dir.path()), Places::default());
    export_pptx(&req, &at("a.pptx"), Slides::Editable, true, &Videos { root: dir.path(), places: &places, permissions: &allowed }).unwrap();
    Engine::new().export_pdf(&req, &at("a.pdf")).unwrap();
    let office = ["docx", "xlsx", "pptx"].map(|e| (e, read(&at(&format!("a.{e}"))))).to_vec();
    let pdf = std::fs::read(at("a.pdf")).unwrap();
    Seeds { dir, office, pdf }
}

fn make(s: &Seeds, kind: usize, seed: u64) -> (&'static str, Vec<u8>) {
    let r = &mut Rng::new(seed * 7 + kind as u64);
    match kind {
        0..=2 => {
            let (ext, files) = &s.office[kind];
            let mut files = files.clone();
            for _ in 0..1 + r.below(4) {
                // The texts of the document more often than the rest.
                let main: Vec<usize> = files.iter().enumerate().filter(|(_, f)| f.0.ends_with(".xml") && ["document", "sheet", "slide", "styles", "numbering"].iter().any(|w| f.0.contains(w))).map(|(k, _)| k).collect();
                let k = if r.below(4) > 0 && !main.is_empty() { main[r.below(main.len())] } else { r.below(files.len()) };
                if r.below(25) == 0 { files.remove(k); continue }
                if let Ok(t) = String::from_utf8(files[k].1.clone()) { files[k].1 = damage_xml(&t, r).into_bytes() }
            }
            let at = s.dir.path().join(format!("tmp-{kind}-{seed}.{ext}"));
            write(&at, &files);
            let mut b = std::fs::read(&at).unwrap();
            std::fs::remove_file(at).unwrap();
            if r.below(15) == 0 { b.truncate(r.below(b.len())) }
            (ext, b)
        }
        3 => {
            let mut b = s.pdf.clone();
            for _ in 0..1 + r.below(6) { let k = r.below(b.len()); if r.below(3) == 0 { b[k] = r.below(256) as u8 } else if b[k].is_ascii_digit() { b[k] = b'0' + r.below(10) as u8 } }
            if r.below(8) == 0 { b.truncate(r.below(b.len())) }
            ("pdf", b)
        }
        _ => {
            let mut c: Vec<char> = TEX.chars().collect();
            for _ in 0..1 + r.below(5) {
                let k = r.below(c.len());
                if r.below(3) == 0 { let e = (k + 1 + r.below(30)).min(c.len()); c.drain(k..e); } else { let p: Vec<char> = r.pick(TEX_PIECES).chars().collect(); c.splice(k..k, p); }
            }
            ("tex", c.into_iter().collect::<String>().into_bytes())
        }
    }
}

/// Every kind of file, `n` seeds each, one thread per kind.
fn run(n: u64) {
    let s = &seeds();
    let faults: Vec<String> = std::thread::scope(|sc| {
        let all: Vec<_> = (0..5).map(|kind| std::thread::Builder::new().stack_size(16 << 20).spawn_scoped(sc, move || {
            let mut faults = vec![];
            let (mut fine, mut refused) = (0, 0);
            for seed in 1..=n {
                let (ext, bytes) = make(s, kind, seed);
                let d = tempfile::tempdir().unwrap();
                let f = d.path().join(format!("these.{ext}"));
                std::fs::write(&f, bytes).unwrap();
                let clean = seed % 2 == 0;
                let start = Instant::now();
                match std::panic::catch_unwind(|| import(&f, d.path(), "projet", clean, "fr")) {
                    Err(_) => faults.push(format!("{ext} {seed}: crash")),
                    Ok(Err(e)) => {
                        refused += 1;
                        if e.to_string().contains("inattendu") { faults.push(format!("{ext} {seed}: caught crash")) }
                        if d.path().join("projet").exists() { faults.push(format!("{ext} {seed}: folder left behind")) }
                    }
                    Ok(Ok(r)) => { fine += 1; if !r.ok { faults.push(format!("{ext} {seed}: does not compile: {}", r.error.unwrap_or_default())) } }
                }
                if start.elapsed() > Duration::from_secs(20) { faults.push(format!("{ext} {seed}: {:?}", start.elapsed())) }
            }
            println!("{kind}: {fine} converted, {refused} refused");
            faults
        }).unwrap()).collect();
        all.into_iter().flat_map(|t| t.join().unwrap()).collect()
    });
    assert!(faults.is_empty(), "{} faults\n{}", faults.len(), faults.join("\n"));
}

#[test]
fn damaged_files_never_crash() { run(25) }

#[test]
#[ignore]
fn damaged_files_never_crash_long() { run(600) }

/// One import, on a thread like those of the application (`guard::roomy_stacks`).
fn check(what: &str, file: &Path, dir: &Path) {
    let start = Instant::now();
    println!("{what}…");
    let r = std::thread::scope(|s| std::thread::Builder::new().stack_size(16 << 20).spawn_scoped(s, || import(file, dir, "p", false, "fr")).unwrap().join().unwrap());
    assert!(start.elapsed() < Duration::from_secs(20), "{what}: {:?}", start.elapsed());
    match r { Ok(r) => assert!(r.ok, "{what}: {:?}", r.error), Err(e) => assert!(!e.to_string().contains("inattendu"), "{what}: {e}") }
}

/// Files made on purpose: thousands of nested elements (stack), gigantic tables and repetitions (memory).
#[test]
fn oversized_files_stay_reasonable() {
    let s = seeds();
    let w = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"";
    let word = |body: String| vec![("word/document.xml".to_string(), format!("<w:document {w}><w:body>{body}</w:body></w:document>").into_bytes())];
    let x = "xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"";
    let sheet = |inner: &str| { let mut f = s.office[1].1.clone(); for p in f.iter_mut().filter(|p| p.0.starts_with("xl/worksheets/sheet")) { p.1 = format!("<worksheet {x}>{inner}</worksheet>").into_bytes() } f };
    let deep = 3000;
    let cases: Vec<(&str, &str, Vec<(String, Vec<u8>)>)> = vec![
        ("nested tables", "docx", word(format!("{}<w:p><w:r><w:t>x</w:t></w:r></w:p>{}", "<w:tbl><w:tr><w:tc>".repeat(deep), "</w:tc></w:tr></w:tbl>".repeat(deep)))),
        ("wide cell", "docx", word("<w:tbl><w:tr><w:tc><w:tcPr><w:gridSpan w:val=\"999999999\"/></w:tcPr><w:p><w:r><w:t>x</w:t></w:r></w:p></w:tc></w:tr></w:tbl>".into())),
        ("deep list", "docx", word("<w:p><w:pPr><w:numPr><w:ilvl w:val=\"999999999\"/><w:numId w:val=\"1\"/></w:numPr></w:pPr><w:r><w:t>x</w:t></w:r></w:p>".into())),
        ("last cell of Excel", "xlsx", sheet("<sheetData><row r=\"1\"><c r=\"A1\"><v>1</v></c></row><row r=\"1048576\"><c r=\"XFD1048576\"><v>2</v></c></row></sheetData>")),
        ("cell beyond Excel", "xlsx", sheet("<sheetData><row r=\"1\"><c r=\"ZZZZZZZZZZZZ99999999999999\"><v>1</v></c><c r=\"A1\"><v>1</v></c></row></sheetData>")),
        ("everything merged", "xlsx", sheet("<sheetData><row r=\"1\"><c r=\"A1\"><v>1</v></c></row></sheetData><mergeCells><mergeCell ref=\"A1:XFD1048576\"/><mergeCell ref=\"B2:A1\"/></mergeCells>")),
        ("merged backwards", "xlsx", sheet("<sheetData><row r=\"1\"><c r=\"A1\"><v>1</v></c><c r=\"C1\"><v>1</v></c></row><row r=\"3\"><c r=\"C3\"><v>1</v></c></row></sheetData><mergeCells><mergeCell ref=\"C3:B2\"/></mergeCells>")),
        ("wide columns", "xlsx", sheet("<cols><col min=\"1\" max=\"999999999\" width=\"1\"/></cols><sheetData><row r=\"1\"><c r=\"A1\"><v>1</v></c></row></sheetData>")),
    ];
    for (what, ext, files) in cases {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join(format!("a.{ext}"));
        write(&f, &files);
        check(what, &f, d.path());
    }
    for (what, t) in [
        ("braces", "{".repeat(20_000)),
        ("closed braces", "{".repeat(20_000) + &"}".repeat(20_000)),
        ("nested fractions", "$".to_string() + &"\\frac{".repeat(5_000) + "x" + &"}{y}".repeat(5_000) + "$"),
        ("nested lists", "\\begin{itemize}\\item ".repeat(3_000) + &"\\end{itemize}".repeat(3_000)),
        ("endless command", "\\newcommand{\\a}{\\a\\a}\\a".into()),
        ("columns", "\\begin{tabular}{*{999999999}{c}}a & b\\\\\\end{tabular}".into()),
    ] {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("a.tex");
        std::fs::write(&f, format!("\\documentclass{{article}}\\begin{{document}}{t}\\end{{document}}")).unwrap();
        check(what, &f, d.path());
    }
}
