//! Conversions: Word, Excel, PowerPoint, PDF and LaTeX → Typst project; document → PowerPoint, Word and Excel.
//!
//! Import: always into a NEW folder (nothing is ever replaced), with the text in `main.typ` and all the layout in
//! `style.typ`. The result is compiled before being announced; whatever blocks Typst is turned back into plain text.
use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::engine::{CompileRequest, Engine};
use crate::error::{Error, Result};

mod docx_in;
mod docx_model;
mod docx_out;
mod docx_table;
mod dom;
mod latex_in;
mod math;
pub mod office;
mod pdf_in;
mod pptx_in;
mod pptx_draw;
mod pptx_out;
mod typ;
pub(crate) mod xlsx_in;
mod xlsx_out;

pub use docx_out::export_docx;
pub use pptx_out::{export_pptx, Slides};
pub use xlsx_out::export_xlsx;

/// Look of a heading, in points.
#[derive(Clone, Debug, Default)]
pub(crate) struct Head {
    /// Coloured band behind the heading.
    pub fill: Option<String>,
    pub size: f64,
    pub bold: bool,
    pub italic: bool,
    pub color: Option<String>,
    pub before: f64,
    pub after: f64,
    /// Written in capitals.
    pub upper: bool,
    /// Line under the heading (Typst stroke).
    pub rule: Option<String>,
}

/// Layout found in the file (lengths in points).
#[derive(Clone, Debug)]
pub(crate) struct Look {
    pub page: (f64, f64),
    /// Top, right, bottom, left.
    pub margin: [f64; 4],
    pub columns: usize,
    pub font: Option<String>,
    pub head_font: Option<String>,
    pub size: f64,
    pub color: Option<String>,
    /// Space after a paragraph, and line spacing (1 = single).
    pub after: f64,
    pub line: f64,
    pub justify: bool,
    /// First-line indent (LaTeX).
    pub first_line: bool,
    /// Same indent on every paragraph, in points (Word).
    pub indent: Option<f64>,
    pub headings: Vec<Head>,
    pub title: Option<Head>,
    pub title_center: bool,
    /// The subtitle, if it is not placed like the title.
    pub subtitle_center: Option<bool>,
    pub numbering: Option<String>,
    pub equations: bool,
    pub header: Option<String>,
    pub footer: Option<String>,
    /// First page different from the others: its header, its footer ("": nothing).
    pub first: Option<[String; 2]>,
    /// Page number at the bottom although the file has no footer.
    pub numbered: bool,
    /// Captions written above the tables.
    pub table_caption_top: bool,
    /// Word written before the number of a figure, of a table ("Figure", "Tableau").
    pub words: [Option<String>; 2],
    pub lang: Option<String>,
    /// Helpers added at the end of `style.typ`.
    pub extra: Option<String>,
}

impl Default for Look {
    fn default() -> Self {
        Self {
            page: (595.28, 841.89), margin: [70.9; 4], columns: 1, font: None, head_font: None, size: 11.0, color: None, after: 8.0, line: 1.0, justify: false, first_line: false, indent: None,
            headings: vec![], title: None, title_center: false, subtitle_center: None, numbering: None, equations: false, header: None, footer: None, first: None, numbered: true, table_caption_top: false, words: [None, None], lang: None, extra: None,
        }
    }
}

pub(crate) struct Imported {
    pub main: String,
    pub look: Look,
    pub files: Vec<(String, Vec<u8>)>,
    /// What could not be carried over as is: (key for the interface, how many times).
    pub notes: Vec<(String, usize)>,
    pub title: Option<String>,
    pub author: Option<String>,
    /// Ready-made `style.typ` (presentations).
    pub slides: Option<String>,
}

/// Images of a document: one file per image, never the same one twice.
#[derive(Default)]
pub(crate) struct Pictures {
    pub files: Vec<(String, Vec<u8>)>,
    known: HashMap<String, String>,
    /// Formats Typst cannot read.
    pub lost: Vec<String>,
}

impl Pictures {
    /// `crop`: share removed on the left, top, right, bottom (0 to 1). `None`: image Typst cannot read.
    pub fn add(&mut self, from: &str, bytes: Vec<u8>, crop: [f64; 4]) -> Option<String> {
        let cut = crop.iter().any(|c| *c > 0.002);
        let key = if cut { format!("{from}{crop:?}") } else { from.to_string() };
        if let Some(f) = self.known.get(&key) {
            return Some(f.clone());
        }
        let ext = match picture_kind(&bytes) {
            Some(e) => e,
            None => {
                self.lost.push(from.rsplit('.').next().filter(|e| e.len() < 6).unwrap_or("?").to_lowercase());
                return None;
            }
        };
        let (mut bytes, mut ext) = (bytes, ext);
        if cut && (ext == "png" || ext == "jpg") {
            if let Ok(img) = image::load_from_memory(&bytes) {
                let (w, h) = (img.width() as f64, img.height() as f64);
                let c = crop.map(|c| c.clamp(0.0, 0.95));
                let (cw, ch) = ((w * (1.0 - c[0] - c[2])).max(1.0), (h * (1.0 - c[1] - c[3])).max(1.0));
                let part = img.crop_imm((w * c[0]) as u32, (h * c[1]) as u32, cw as u32, ch as u32);
                let mut out = std::io::Cursor::new(vec![]);
                let kind = if ext == "png" { image::ImageFormat::Png } else { image::ImageFormat::Jpeg };
                if part.write_to(&mut out, kind).is_ok() {
                    bytes = out.into_inner();
                } else if part.write_to(&mut std::io::Cursor::new(&mut bytes), image::ImageFormat::Png).is_ok() {
                    ext = "png";
                }
            }
        }
        let name = format!("images/image-{}.{ext}", self.files.len() + 1);
        self.files.push((name.clone(), bytes));
        self.known.insert(key, name.clone());
        Some(name)
    }
}

fn picture_kind(b: &[u8]) -> Option<&'static str> {
    Some(match b {
        [0x89, b'P', b'N', b'G', ..] => "png",
        [0xFF, 0xD8, 0xFF, ..] => "jpg",
        [b'G', b'I', b'F', b'8', ..] => "gif",
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => "webp",
        [b'%', b'P', b'D', b'F', ..] => "pdf",
        _ if String::from_utf8_lossy(&b[..b.len().min(600)]).contains("<svg") => "svg",
        _ => return None,
    })
}

/// Recognised import formats.
pub const FORMATS: &[&str] = &["docx", "docm", "xlsx", "xlsm", "pptx", "pptm", "pdf", "tex"];

/// Result of an export to Office.
#[derive(Debug, Clone, Serialize)]
pub struct Exported {
    pub file: String,
    pub bytes: u64,
    /// Slides, or tables written.
    pub count: usize,
    pub notes: Vec<(String, usize)>,
}

/// Report shown to the user.
#[derive(Debug, Clone, Serialize)]
pub struct Report {
    /// Folder created.
    pub root: String,
    pub main: String,
    pub pages: usize,
    /// The document compiles.
    pub ok: bool,
    /// First error, if it does not compile.
    pub error: Option<String>,
    /// (key, how many): what deserves a look.
    pub notes: Vec<(String, usize)>,
}

/// `clean`: Typhiv's layout instead of the file's. `parent`: folder in which to create the project.
pub fn import(file: &Path, parent: &Path, name: &str, clean: bool, lang: &str) -> Result<Report> {
    let ext = file.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    if !parent.is_dir() {
        return Err(Error::msg("Ce dossier n'existe pas."));
    }
    let bytes = std::fs::read(file)?;
    // A damaged file must never bring the application down.
    let made = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| match ext.as_str() {
        "docx" | "docm" => docx_in::read(bytes, clean),
        "xlsx" | "xlsm" => xlsx_in::read(bytes, lang),
        "pptx" | "pptm" => pptx_in::read(bytes, clean, lang),
        "pdf" => pdf_in::read(bytes),
        "tex" => latex_in::read(file, &bytes),
        "doc" | "xls" | "ppt" => Err(Error::msg("Ancien format d'Office : ouvrez ce fichier dans Office et enregistrez-le en .docx, .xlsx ou .pptx.")),
        _ => Err(Error::msg("Ce type de fichier ne peut pas être converti.")),
    }))
    .unwrap_or_else(|_| Err(Error::msg("Ce fichier n'a pas pu être converti : il est abîmé, ou contient quelque chose d'inattendu.")))?;
    write(made, parent, name, clean, lang)
}

fn write(mut x: Imported, parent: &Path, name: &str, clean: bool, lang: &str) -> Result<Report> {
    let dir = new_folder(parent, name)?;
    let made = (|| -> Result<Report> {
        for (f, b) in &x.files {
            let p = dir.join(f);
            if let Some(d) = p.parent() {
                std::fs::create_dir_all(d)?;
            }
            std::fs::write(p, b)?;
        }
        let known: Vec<String> = crate::world::font_families(&dir).into_iter().map(|f| f.0).collect();
        // A PDF writes "TimesNewRoman", the computer "Times New Roman".
        let same = |f: &str| f.chars().filter(|c| c.is_alphanumeric()).collect::<String>().to_lowercase();
        let has = |f: &str| known.iter().find(|k| same(k) == same(f)).cloned();
        let mut missing: Vec<String> = vec![];
        if !clean {
            for f in [&mut x.look.font, &mut x.look.head_font] {
                if let Some(n) = f.take() {
                    *f = has(&n);
                    if f.is_some() { continue }
                    // A font of the same family rather than Typst's, which has serifs (Aptos, Word's font since 2024, has none).
                    if !serif(&n) { *f = SANS.iter().find_map(|s| has(s)) }
                    if !missing.contains(&n) { missing.push(n) }
                }
            }
        }
        x.notes.extend(missing.into_iter().map(|f| (format!("font:{f}"), 1)));
        let styled = |look: &Look| x.slides.clone().unwrap_or_else(|| style_file(look, clean, lang) + look.extra.as_deref().unwrap_or(""));
        std::fs::write(dir.join("style.typ"), styled(&x.look))?;
        // A header Typst refuses must not take the whole document with it: tried alone first, then left out.
        if x.look.header.is_some() || x.look.footer.is_some() || x.look.first.is_some() {
            let req = CompileRequest { root: dir.to_string_lossy().into(), main: "main.typ".into(), overlay: HashMap::from([("main.typ".to_string(), "#import \"style.typ\": *\n#show: modele\nA\n#pagebreak()\nB\n".to_string())]) };
            if !Engine::new().check(&req).ok {
                (x.look.header, x.look.footer, x.look.first, x.look.numbered) = (None, None, None, true);
                std::fs::write(dir.join("style.typ"), styled(&x.look))?;
                x.notes.push(("header".into(), 1));
            }
        }
        let mut args = vec![];
        if let Some(t) = &x.title { args.push(format!("title: {}", typ::string(t))) }
        if let Some(a) = &x.author { args.push(format!("author: {}", typ::string(a))) }
        let show = if args.is_empty() { "#show: modele".to_string() } else { format!("#show: modele.with({})", args.join(", ")) };
        // Other imported helpers: before the template, as one would write by hand.
        let mut text = x.main.trim();
        let mut imports = String::from("#import \"style.typ\": *\n");
        while let Some((l, rest)) = text.strip_prefix("#import ").and_then(|t| t.split_once('\n')) {
            imports += &format!("#import {l}\n");
            text = rest.trim_start();
        }
        // Typhiv's layout: it decides the table borders.
        let text = if clean { text.replace("\n  stroke: none,\n", "\n") } else { text.to_string() };
        let main = format!("{imports}{show}\n\n{text}\n");
        let (main, broken) = settle(&dir, main);
        if broken > 0 { x.notes.push(("broken".into(), broken)) }
        std::fs::write(dir.join("main.typ"), &main)?;
        let root = dir.to_string_lossy().into_owned();
        let out = Engine::new().compile(&CompileRequest { root: root.clone(), main: "main.typ".into(), overlay: HashMap::new() });
        let error = out.diagnostics.iter().find(|d| d.severity == "error").map(|d| format!("{}:{} : {}", d.file.as_deref().unwrap_or("main.typ"), d.line, d.message));
        let mut notes = x.notes;
        notes.sort();
        Ok(Report { root, main: "main.typ".into(), pages: out.pages.len(), ok: out.ok, error, notes })
    })();
    if made.is_err() {
        let _ = std::fs::remove_dir_all(&dir); // disk full: no half project (folder created just now)
    }
    made
}

/// New folder, never someone else's.
fn new_folder(parent: &Path, name: &str) -> Result<PathBuf> {
    let clean: String = name.chars().map(|c| if c.is_control() || "\\/:*?\"<>|".contains(c) { '-' } else { c }).take(100).collect();
    let clean = match clean.trim_matches(|c: char| c == '.' || c == ' ') { "" => "document", s => s }.to_string();
    let mut dir = parent.join(&clean);
    let mut n = 2;
    while let Err(e) = std::fs::create_dir(&dir) {
        if e.kind() != std::io::ErrorKind::AlreadyExists {
            return Err(e.into());
        }
        dir = parent.join(format!("{clean} ({n})"));
        n += 1;
    }
    Ok(dir)
}

/// Compiles in memory; every passage Typst refuses (exotic formula, damaged image) becomes visible text again.
fn settle(dir: &Path, mut main: String) -> (String, usize) {
    let (engine, mut broken) = (Engine::new(), 0);
    for _ in 0..40 {
        let req = CompileRequest { root: dir.to_string_lossy().into(), main: "main.typ".into(), overlay: HashMap::from([("main.typ".to_string(), main.clone())]) };
        let out = engine.check(&req);
        if out.ok {
            break;
        }
        let source = typst_syntax::Source::detached(main.clone());
        let root = typst_syntax::LinkedNode::new(source.root());
        let mut spots: Vec<std::ops::Range<usize>> = out.diagnostics.iter()
            .filter(|d| d.severity == "error" && d.file.as_deref().is_none_or(|f| f == "main.typ"))
            .filter_map(|d| source.lines().line_column_to_byte(d.line - 1, d.column - 1))
            .filter_map(|b| culprit(&root, b))
            .collect();
        spots.sort_by_key(|r| std::cmp::Reverse(r.start));
        spots.dedup();
        if spots.is_empty() {
            break;
        }
        let mut last = usize::MAX;
        for r in spots {
            if r.end > last { continue }
            last = r.start;
            let code = main[r.clone()].to_string();
            let after = if main[r.end..].starts_with(['(', '[', '.', ';']) { ";" } else { "" };
            let hash = if main[..r.start].ends_with('#') { "" } else { "#" };
            main.replace_range(r, &format!("{hash}raw({}){after}", typ::string(&code)));
            broken += 1;
        }
    }
    (main, broken)
}

/// The smallest piece that can be replaced as a whole: a formula, or what sits directly in the text.
fn culprit(root: &typst_syntax::LinkedNode<'_>, at: usize) -> Option<std::ops::Range<usize>> {
    use typst_syntax::{Side, SyntaxKind as K};
    let mut n = root.leaf_at(at, Side::After)?;
    if n.kind() == K::Hash { n = n.next_sibling()? }
    loop {
        let up = n.parent()?.clone();
        if n.kind() == K::Equation || (up.kind() == K::Markup && !matches!(n.kind(), K::Heading | K::Strong | K::Emph | K::ListItem | K::EnumItem | K::Space)) {
            // Never the file header (import and template).
            return (!matches!(n.kind(), K::ModuleImport | K::ShowRule)).then(|| n.range());
        }
        n = up;
    }
}

/// Sans-serif fonts found on most computers.
const SANS: [&str; 7] = ["Calibri", "Carlito", "Segoe UI", "Helvetica Neue", "Arial", "Liberation Sans", "DejaVu Sans"];

/// Fonts with serifs, by name.
fn serif(font: &str) -> bool {
    let f = font.to_lowercase();
    !f.contains("sans") && ["serif", "times", "georgia", "garamond", "cambria", "book", "palatino", "century", "constantia", "roman", "minion", "baskerville", "didot", "bodoni", "caslon", "perpetua", "goudy", "libertin", "charter", "cmr", "sitka", "merriweather", "playfair"].iter().any(|s| f.contains(s)) && !f.contains("gothic")
}

fn lang_code(l: Option<&str>, or: &str) -> String {
    let c: String = l.unwrap_or(or).chars().take_while(|c| c.is_ascii_alphabetic()).collect::<String>().to_lowercase();
    if (2..=3).contains(&c.len()) { c } else { "fr".into() }
}

/// Sentences written in `style.typ`, in the interface language.
fn words(lang: &str) -> [&'static str; 3] {
    match lang {
        "en" => ["Page layout, kept apart from the text: change fonts, colours and margins here.", "Page and text", "Headings"],
        "de" => ["Layout, getrennt vom Text: Schriften, Farben und Ränder hier ändern.", "Seite und Text", "Überschriften"],
        _ => ["Mise en page, séparée du texte : changez ici les polices, les couleurs et les marges.", "Page et texte", "Titres"],
    }
}

fn style_file(l: &Look, clean: bool, ui: &str) -> String {
    use typ::{cm, num, pt, string};
    let w = words(ui);
    let lang = lang_code(l.lang.as_deref(), ui);
    let mut s = format!("// {}\n", w[0]);
    let paged = |s: &mut String, m: [f64; 4]| {
        if (l.page.0 - 595.28).abs() < 2.0 && (l.page.1 - 841.89).abs() < 2.0 {
            s.push_str("  set page(paper: \"a4\")\n");
        } else {
            s.push_str(&format!("  set page(width: {}, height: {})\n", cm(l.page.0), cm(l.page.1)));
        }
        s.push_str(&format!("  set page(margin: (top: {}, right: {}, bottom: {}, left: {}))\n", cm(m[0]), cm(m[1]), cm(m[2]), cm(m[3])));
        if l.columns > 1 { s.push_str(&format!("  set page(columns: {})\n", l.columns)) }
        let first = l.first.clone().map(|[h, f]| [Some(h), Some(f)]).unwrap_or_default();
        for (k, name, usual) in [(0, "header", &l.header), (1, "footer", &l.footer)] {
            let block = |t: &str| typ::indent(&typ::content(t), 2).trim_start().to_string();
            let is_first = first[k].as_deref().is_some_and(|f| f.trim() != usual.as_deref().unwrap_or("").trim());
            let code = match (usual, first[k].as_deref().filter(|_| is_first)) {
                (Some(u), Some("")) => format!("context if here().page() > 1 {}", block(u)),
                (Some(u), Some(f)) => format!("context if here().page() == 1 {} else {}", block(f), block(u)),
                (None, Some(f)) => format!("context if here().page() == 1 {}", block(f)),
                (Some(u), None) => block(u),
                (None, None) => continue,
            };
            s.push_str(&format!("  set page({name}: {code})\n"));
        }
        if l.footer.is_none() && l.first.is_none() && l.numbered { s.push_str("  set page(numbering: \"1\")\n") }
    };
    let document = "#let modele(title: none, author: none, body) = {\n  set document(title: title, author: if author == none { () } else { author })\n\n";
    let extra = |s: &mut String| {
        if let Some(n) = &l.numbering { s.push_str(&format!("  set heading(numbering: {})\n", string(n))) }
        if l.equations { s.push_str("  set math.equation(numbering: \"(1)\")\n") }
    };
    if clean {
        s.push_str("#let font = \"Libertinus Serif\"\n#let title-font = \"Libertinus Serif\"\n#let main-color = rgb(\"#1f5f8b\")\n\n");
        s.push_str(document);
        s.push_str(&format!("  // {}\n", w[1]));
        paged(&mut s, if l.page.0 > l.page.1 { [56.7; 4] } else { [70.9, 70.9, 70.9, 70.9] });
        s.push_str(&format!("  set text(font: font, size: 11pt, lang: \"{lang}\")\n  set par(justify: true, leading: 0.7em, spacing: 1.1em)\n"));
        s.push_str("  set table(stroke: (x, y) => (bottom: if y == 0 { 1pt + main-color } else { 0.4pt + luma(200) }), inset: 6pt)\n  show table.cell.where(y: 0): set text(weight: \"bold\")\n  show link: set text(fill: main-color)\n");
        s.push_str(&format!("\n  // {}\n", w[2]));
        extra(&mut s);
        s.push_str("  show heading: set text(font: title-font, fill: main-color)\n  show heading: set block(above: 1.5em, below: 0.8em)\n  show heading.where(level: 1): set text(size: 1.25em)\n  show std.title: set text(font: title-font, size: 1.5em, fill: main-color)\n  show std.title: set block(below: 0.8em)\n  body\n}\n\n#let subtitle(body) = block(below: 2em, text(size: 1.3em, fill: luma(90), body))\n");
        return s;
    }
    let font = l.font.as_deref().unwrap_or("Libertinus Serif");
    s.push_str(&format!("#let font = {}\n#let title-font = {}\n", string(font), string(l.head_font.as_deref().unwrap_or(font))));
    let accent = l.headings.iter().find_map(|h| h.color.clone()).or_else(|| l.title.as_ref().and_then(|t| t.color.clone()));
    if let Some(a) = &accent { s.push_str(&format!("#let main-color = rgb(\"#{a}\")\n")) }
    s.push('\n');
    s.push_str(document);
    s.push_str(&format!("  // {}\n", w[1]));
    paged(&mut s, l.margin);
    let color = l.color.as_ref().map(|c| format!(", fill: rgb(\"#{c}\")")).unwrap_or_default();
    s.push_str(&format!("  set text(font: font, size: {}, lang: \"{lang}\"{color})\n", pt(l.size)));
    // Word's single spacing ≈ 1.2 times the letter size; Typst counts the space between two lines.
    let lead = (l.line * 1.2 - 0.7).clamp(0.3, 2.5);
    let indent = match l.indent { Some(i) => format!(", first-line-indent: (amount: {}, all: true)", cm(i)), None if l.first_line => ", first-line-indent: 1.5em".into(), _ => String::new() };
    s.push_str(&format!("  set par(justify: {}, leading: {}em, spacing: {}{indent})\n", l.justify, num(lead), pt(lead * l.size + l.after)));
    s.push_str("  set table(stroke: 0.5pt, inset: 5pt)\n");
    for (kind, w) in ["image", "table"].iter().zip(&l.words) { if let Some(w) = w { s.push_str(&format!("  show figure.where(kind: {kind}): set figure(supplement: [{w}])\n")) } }
    if l.table_caption_top { s.push_str("  show figure.where(kind: table): set figure.caption(position: top)\n") }
    let paint = |c: &Option<String>| match (c, &accent) {
        (Some(c), Some(a)) if c == a => ", fill: main-color".to_string(),
        (Some(c), _) => format!(", fill: rgb(\"#{c}\")"),
        _ => String::new(),
    };
    let text = |h: &Head| format!("set text(font: title-font, size: {}, weight: \"{}\", style: \"{}\"{})", pt(h.size), if h.bold { "bold" } else { "regular" }, if h.italic { "italic" } else { "normal" }, paint(&h.color));
    s.push_str(&format!("\n  // {}\n", w[2]));
    extra(&mut s);
    if l.headings.is_empty() { s.push_str("  show heading: set text(font: title-font)\n") }
    for (i, h) in l.headings.iter().enumerate() {
        let sel = format!("  show heading.where(level: {}): ", i + 1);
        if let Some(f) = &h.fill { s.push_str(&format!("{sel}block.with(width: 100%, inset: 5pt, fill: rgb(\"#{f}\"))\n")) }
        if let Some(r) = &h.rule { s.push_str(&format!("{sel}block.with(width: 100%, inset: (bottom: 4pt), stroke: (bottom: {r}))\n")) }
        if h.upper { s.push_str(&format!("{sel}upper\n")) }
        s.push_str(&format!("{sel}{}\n{sel}set block(above: {}, below: {})\n", text(h), pt(h.before + lead * l.size), pt(h.after + lead * h.size * 0.6)));
    }
    let title = l.title.clone().unwrap_or(Head { size: l.size * 1.8, bold: true, after: 12.0, ..Default::default() });
    s.push_str(&format!("  show std.title: {}\n  show std.title: set block(below: {})\n", text(&title), pt(title.after + 6.0)));
    if title.upper { s.push_str("  show std.title: upper\n") }
    if l.title_center { s.push_str("  show std.title: set align(center)\n") }
    let middle = l.subtitle_center.unwrap_or(l.title_center);
    s.push_str(&format!("  body\n}}\n\n#let subtitle(body) = block(below: 1.5em, {}text(size: {}, fill: luma(90), body){})\n", if middle { "align(center, " } else { "" }, pt(l.size * 1.3), if middle { ")" } else { "" }));
    s
}
