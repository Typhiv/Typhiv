//! Typst document → Word: real headings, lists, tables, notes, links and editable formulas.
//! The layout is Typhiv's own, plain and clean; drawings are placed as images.
use std::collections::HashMap;
use std::path::Path;

use typst::foundations::StyleChain;
use typst::introspection::{Location, Tag};
use typst::model::{HeadingElem, Numbering, NumberingPattern};
use typst_html::{HtmlElement, HtmlNode};

use super::dom::{attr, core, draw, find, name, save, text, tree, xml, Lines, HEAD};
use super::Exported;
use crate::engine::CompileRequest;
use crate::error::Result;

#[derive(Clone, Default, PartialEq)]
struct Look { bold: bool, italic: bool, under: bool, strike: bool, sup: bool, sub: bool, code: bool, caps: bool, mark: bool, color: Option<String>, link: bool, size: Option<f64>, font: Option<String>, pale: bool, back: Option<String>, edge: Option<(String, f64)> }

/// Look of a heading in the document: text colour, background, borders.
#[derive(Clone, Default, PartialEq)]
struct Dress { color: Option<String>, fill: Option<String>, lines: Lines, bold: bool, italic: bool, size: Option<f64>, font: Option<String> }

impl Dress {
    fn looked(&self) -> bool { self.bold || self.italic || self.size.is_some() || self.color.is_some() || self.font.is_some() }
    /// Letters of the heading, as run settings.
    fn letters(&self, scale: f64) -> String {
        let on = |t: &str, v: bool| if v { format!("<w:{t}/>") } else { format!("<w:{t} w:val=\"0\"/>") };
        format!("{}{}{}<w:color w:val=\"{}\"/><w:sz w:val=\"{}\"/>", self.font.as_deref().map(face).unwrap_or_default(), on("b", self.bold), on("i", self.italic), self.color.as_deref().map_or("auto".into(), str::to_uppercase), half(self.size.unwrap_or(11.0) * scale))
    }
}

fn face(f: &str) -> String { let f = xml(f); format!("<w:rFonts w:ascii=\"{f}\" w:hAnsi=\"{f}\" w:cs=\"{f}\" w:eastAsia=\"{f}\"/>") }
/// Letter size in Word: half-points.
fn half(z: f64) -> i64 { (z * 2.0).round().clamp(2.0, 3000.0) as i64 }
fn twips(v: f64) -> i64 { (v * 20.0).round() as i64 }

/// Page settings of a part of the document (points).
#[derive(Clone, PartialEq, Debug)]
struct Sect { m: [f64; 4], w: f64, h: f64, cols: usize, flows: bool }

impl Sect {
    /// "top,right,bottom,left,width,height,columns,flags" written by the rules of dom.rs. Flags: header, footer, number.
    fn read(s: &str, page: (f64, f64)) -> Option<(Sect, String)> {
        let p: Vec<&str> = s.split(',').collect();
        let n = |k: usize| p.get(k).and_then(|v| v.parse::<f64>().ok());
        let size = |k: usize, d: f64| n(k).filter(|v| *v > 30.0).unwrap_or(d);
        let (w, h) = (size(4, page.0), size(5, page.1));
        let m = [n(0)?, n(1)?, n(2)?, n(3)?];
        if m[1] + m[3] > w - 30.0 || m[0] + m[2] > h - 30.0 { return None }
        Some((Sect { m: m.map(|v| v.max(0.0)), w, h, cols: n(6)?.clamp(1.0, 12.0) as usize, flows: false }, p.get(7).unwrap_or(&"").to_string()))
    }
    fn room(&self) -> f64 { (self.w - self.m[1] - self.m[3] - 24.0 * (self.cols - 1) as f64) / self.cols as f64 }
}

#[derive(Clone, Default)]
struct Par { style: &'static str, align: Option<&'static str>, list: Option<(usize, usize, bool)>, keep: bool, left: f64, right: f64, hang: f64, first: f64 }

struct Word {
    body: String,
    runs: String,
    par: Par,
    heading: Vec<(Location, usize)>,
    media: Vec<(String, Vec<u8>)>,
    rels: Vec<(String, bool)>,
    /// Numbered lists: first number of each.
    lists: Vec<usize>,
    /// Lists numbered in another way than "1.": (list, format, text around the number).
    letters: Vec<(usize, &'static str, String)>,
    /// Numbering written on the list about to be read, and how deep it is inside itself.
    pattern: Option<String>,
    nested: usize,
    /// Number of the equation about to be read.
    equation: String,
    marks: HashMap<String, usize>,
    pending: Vec<String>,
    notes: Vec<(String, usize)>,
    width: f64,
    height: f64,
    equations: usize,
    /// Headings numbered by Word itself: the pattern, the counters, and the number written by Typst to strip from the
    /// text.
    scheme: Option<NumberingPattern>,
    counts: Vec<u64>,
    strip: String,
    auto: Option<bool>,
    /// Caption whose number has not gone by yet.
    caption: Option<String>,
    captions: HashMap<String, usize>,
    /// With a Word template: size of its text relative to 11 pt, and style of its ordinary paragraphs.
    /// Look of the headings of each level, taken from the first one: it goes into their Word style.
    dress: [Option<Dress>; 6],
    now: Dress,
    scale: f64,
    plain: &'static str,
    /// Tab stops of the current paragraph: (place, "left" or "far", dots), and where the text has come to.
    tabs: Vec<(f64, bool, Option<&'static str>)>,
    here: f64,
    /// The last block was an ordinary paragraph.
    followed: bool,
    /// End of the last block that is not a heading: a new section starts there.
    safe: usize,
    /// Current page settings (`None`: with a Word template, the template decides), references of the headers.
    sect: Option<Sect>,
    refs: String,
    /// Inside a cell or a frame.
    deep: usize,
    fonts: HashMap<String, String>,
    title: Option<Dress>,
    /// Columns and lines of the table being written.
    drawn: Option<(String, String)>,
    /// Side given by a setting (`set align(center)`) and not by a block.
    lean: Option<&'static str>,
    /// Page break met since the last paragraph whose page settings are known: a new section starts there.
    wall: Option<usize>,
    /// Headings and captions with their page.
    places: Vec<super::dom::Place>,
}

/// Margins inside a frame. `left`, `right`: extra space taken by the white border between two cells.
fn pad(left: f64, right: f64) -> String {
    let m = |v: f64| 140 + (v * 20.0) as i64;
    format!("<w:tcMar><w:top w:w=\"100\" w:type=\"dxa\"/><w:left w:w=\"{}\" w:type=\"dxa\"/><w:bottom w:w=\"100\" w:type=\"dxa\"/><w:right w:w=\"{}\" w:type=\"dxa\"/></w:tcMar>", m(left), m(right))
}
const SPACER: &str = "<w:p><w:pPr><w:spacing w:after=\"60\" w:line=\"120\" w:lineRule=\"exact\"/></w:pPr></w:p>";

fn eighths(w: f64) -> i64 { ((w * 8.0).round() as i64).clamp(2, 96) }
fn shade(fill: &Option<String>) -> String { fill.as_ref().map(|c| format!("<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"{}\"/>", c.to_uppercase())).unwrap_or_default() }

/// Borders of a cell. `gap`: gap with the next cell, made of a thick white border (Word has no gap between cells).
fn sides(tag: &str, l: &Lines, gap: [f64; 4]) -> String {
    let s: String = [(0, "top"), (3, "left"), (2, "bottom"), (1, "right")].iter().filter_map(|(k, n)| match (&l[*k], gap[*k]) {
        (Some((c, w)), _) => Some(format!("<w:{n} w:val=\"single\" w:sz=\"{}\" w:space=\"0\" w:color=\"{}\"/>", eighths(*w), c.to_uppercase())),
        (None, g) if g > 0.5 => Some(format!("<w:{n} w:val=\"single\" w:sz=\"{}\" w:space=\"0\" w:color=\"FFFFFF\"/>", eighths(g))),
        _ => None,
    }).collect();
    if s.is_empty() { s } else { format!("<w:{tag}>{s}</w:{tag}>") }
}
fn edges(d: &Dress) -> String { sides("pBdr", &d.lines, [0.0; 4]) + &shade(&d.fill) }

/// Text of a cell or note: one line per paragraph, formulas included.
pub(super) fn plain(nodes: &[HtmlNode]) -> String {
    fn go(nodes: &[HtmlNode], out: &mut String) {
        for n in nodes {
            match n {
                HtmlNode::Text(t, _) => for c in t.chars() { if c.is_whitespace() && c != '\u{a0}' && c != '\u{202f}' { if !out.ends_with([' ', '\n']) && !out.is_empty() { out.push(' ') } } else { out.push(c) } },
                HtmlNode::Element(e) => {
                    let block = ["p", "li", "div", "tr", "pre", "figure"].contains(&name(e).as_str());
                    if (block || name(e) == "br") && !out.is_empty() && !out.ends_with('\n') { while out.ends_with(' ') { out.pop(); } out.push('\n') }
                    go(&e.children, out);
                    if block && !out.is_empty() && !out.ends_with('\n') { out.push('\n') }
                }
                _ => {}
            }
        }
    }
    let mut s = String::new();
    go(nodes, &mut s);
    s.trim().to_string()
}

fn light(hex: &str) -> bool {
    let v = |k: usize| u8::from_str_radix(&hex[k..k + 2], 16).unwrap_or(0) as f64;
    0.3 * v(0) + 0.59 * v(2) + 0.11 * v(4) > 195.0
}

const BREAK: &str = "<w:p><w:r><w:br w:type=\"page\"/></w:r></w:p>";

impl Word {
    fn note(&mut self, k: &str) {
        match self.notes.iter_mut().find(|n| n.0 == k) { Some(n) => n.1 += 1, None => self.notes.push((k.into(), 1)) }
    }

    fn flush(&mut self) {
        let mut runs = std::mem::take(&mut self.runs);
        // Line break right before a list or another paragraph: one empty line too many.
        while let Some(r) = runs.strip_suffix("<w:r><w:br/></w:r>") { runs.truncate(r.len()) }
        if runs.is_empty() { return }
        let style = match self.heading.last() { Some((_, l)) => ["Heading1", "Heading2", "Heading3", "Heading4", "Heading5", "Heading6"][(l - 1).min(5)], None if self.par.style.is_empty() => self.plain, None => self.par.style };
        let mut p = String::new();
        if !style.is_empty() { p += &format!("<w:pStyle w:val=\"{style}\"/>") }
        if self.par.keep { p += "<w:keepNext/>" }
        if !self.heading.is_empty() && self.auto == Some(false) { p += "<w:numPr><w:ilvl w:val=\"0\"/><w:numId w:val=\"0\"/></w:numPr>" }
        let is_title = self.par.style == "Title" && self.heading.is_empty();
        if is_title && self.plain.is_empty() && self.title.is_none() { self.title = Some(self.now.clone()) }
        if let Some((_, l)) = self.heading.last().filter(|_| self.plain.is_empty()) {
            let scale = self.scale;
            let own = self.dress[(l - 1).min(5)].get_or_insert_with(|| self.now.clone());
            if *own != self.now {
                if (&own.fill, &own.lines) != (&self.now.fill, &self.now.lines) { p += &if self.now.fill.is_none() && self.now.lines == Lines::default() { "<w:pBdr><w:top w:val=\"nil\"/><w:left w:val=\"nil\"/><w:bottom w:val=\"nil\"/><w:right w:val=\"nil\"/></w:pBdr><w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"auto\"/>".to_string() } else { edges(&self.now) } }
                if self.now.letters(scale) != own.letters(scale) { runs = runs.replace("<w:r><w:t", &format!("<w:r><w:rPr>{}</w:rPr><w:t", self.now.letters(scale))) }
            }
        }
        let stops = std::mem::take(&mut self.tabs);
        let mut tabs = String::new();
        if !stops.is_empty() {
            // Two "up to the margin" in one line: middle, then right.
            let far = stops.iter().filter(|s| !s.1).count();
            let mut n = 0;
            tabs += "<w:tabs>";
            let mut done: Vec<i64> = vec![];
            for (at, fixed, dots) in &stops {
                let (side, at) = if *fixed { ("left", *at) } else { n += 1; if n < far { ("center", self.width * n as f64 / far as f64) } else { ("right", self.width) } };
                let at = twips(at + if *fixed { 0.0 } else { self.par.left.min(0.0) });
                if done.contains(&at) { continue }
                done.push(at);
                tabs += &format!("<w:tab w:val=\"{side}\"{} w:pos=\"{at}\"/>", dots.map(|d| format!(" w:leader=\"{d}\"")).unwrap_or_default());
            }
            tabs += "</w:tabs>";
        }
        self.here = 0.0;
        // Inside a cell or frame, space matters: the list is less indented.
        let close = self.par.style == "TableText";
        if let Some((num, level, first)) = self.par.list {
            if first { p += &format!("<w:numPr><w:ilvl w:val=\"{level}\"/><w:numId w:val=\"{num}\"/></w:numPr>{tabs}{}<w:contextualSpacing/>", if close { format!("<w:ind w:left=\"{}\" w:hanging=\"300\"/>", 300 + 300 * level) } else { String::new() }) } else { p += &format!("{tabs}<w:ind w:left=\"{}\"/>", if close { 300 + 300 * level } else { 720 + 360 * level }) }
            self.par.list = Some((num, level, false));
        }
        else {
            p += &tabs;
            let (l, r, h) = (self.par.left, self.par.right, self.par.hang);
            let first = std::mem::take(&mut self.par.first);
            if l + r + h + first > 0.5 && self.heading.is_empty() {
                p += &format!("<w:ind w:left=\"{}\" w:right=\"{}\"{}/>", twips(l + h), twips(r), if h > 0.5 { format!(" w:hanging=\"{}\"", twips(h)) } else if first > 0.5 { format!(" w:firstLine=\"{}\"", twips(first)) } else { String::new() });
            }
        }
        if let Some(a) = self.par.align.or(self.lean.take()) { p += &format!("<w:jc w:val=\"{a}\"/>") }
        let marks: String = std::mem::take(&mut self.pending).into_iter().map(|id| self.bookmark(&id)).collect();
        self.body += &format!("<w:p>{}{marks}{runs}</w:p>", if p.is_empty() { p } else { format!("<w:pPr>{p}</w:pPr>") });
        self.followed = self.heading.is_empty() && self.par.list.is_none() && self.par.style.is_empty();
        if self.heading.is_empty() { self.safe = self.body.len() }
    }

    /// Settings of the current section, in Word's words.
    fn sect_code(&self) -> String {
        let Some(s) = &self.sect else { return String::new() };
        let edge = |v: f64| twips((v / 2.0).min(35.4));
        format!("<w:sectPr>{}{}<w:pgSz w:w=\"{}\" w:h=\"{}\"{}/><w:pgMar w:top=\"{}\" w:right=\"{}\" w:bottom=\"{}\" w:left=\"{}\" w:header=\"{}\" w:footer=\"{}\" w:gutter=\"0\"/>{}{}</w:sectPr>", self.refs.replace("<w:titlePg/>", ""), if s.flows { "<w:type w:val=\"continuous\"/>" } else { "" }, twips(s.w), twips(s.h), if s.w > s.h { " w:orient=\"landscape\"" } else { "" }, twips(s.m[0]), twips(s.m[1]), twips(s.m[2]), twips(s.m[3]), edge(s.m[0]), edge(s.m[2]),
            if s.cols > 1 { format!("<w:cols w:num=\"{}\" w:space=\"480\"/>", s.cols) } else { String::new() }, if self.refs.contains("<w:titlePg/>") { "<w:titlePg/>" } else { "" })
    }

    /// Other page settings from here on (or from the heading just above).
    fn section(&mut self, next: Sect, from: usize) {
        let from = from.min(self.body.len());
        let mut rest = self.body.split_off(from);
        while self.body.ends_with(BREAK) { self.body.truncate(self.body.len() - BREAK.len()) }
        while let Some(r) = rest.strip_prefix(BREAK) { rest = r.to_string() }
        if !self.body.is_empty() {
            // Written in the last paragraph; after a table, in an empty one.
            let code = self.sect_code();
            let last = self.body.rfind("<w:p>").filter(|k| self.body.ends_with("</w:p>") && !self.body[*k..].contains("</w:tbl>") && !self.body[*k..].contains("<w:sectPr>"));
            match last {
                Some(k) if self.body[k..].starts_with("<w:p><w:pPr>") => { let at = k + self.body[k..].find("</w:pPr>").unwrap_or(0); self.body.insert_str(at, &code) }
                Some(k) => self.body.insert_str(k + 5, &format!("<w:pPr>{code}</w:pPr>")),
                None => self.body += &format!("<w:p><w:pPr><w:spacing w:before=\"0\" w:after=\"0\" w:line=\"20\" w:lineRule=\"exact\"/>{code}</w:pPr></w:p>"),
            }
            // Only the very first page has its own header.
            self.refs = self.refs.replace("<w:titlePg/>", "");
        }
        self.safe = self.body.len();
        self.body += &rest;
        self.width = next.room();
        self.height = (next.h - next.m[0] - next.m[2] - 40.0).max(60.0);
        self.sect = Some(next);
    }

    /// Page settings recorded on a paragraph or a table: a new section if they changed.
    fn at_page(&mut self, code: &str) {
        if self.deep > 0 || self.sect.is_none() { return }
        let now = self.sect.clone().unwrap();
        let Some((next, _)) = Sect::read(code, (now.w, now.h)) else { return };
        if next != (Sect { flows: false, ..now }) { self.section(next, self.wall.unwrap_or(self.safe)) }
        self.wall = None;
    }

    /// Up to the next tab stop.
    fn tab(&mut self, at: f64, fixed: bool, dots: Option<&'static str>) {
        while self.runs.ends_with(" </w:t></w:r>") { let k = self.runs.len() - " </w:t></w:r>".len(); self.runs.replace_range(k..k + 1, "") }
        self.tabs.push((at, fixed, dots));
        self.runs += "<w:r><w:tab/></w:r>";
        self.here = at;
    }

    fn mark(&mut self, id: &str) -> usize { let n = self.marks.len() + 1; *self.marks.entry(id.to_string()).or_insert(n) }

    fn bookmark(&mut self, id: &str) -> String {
        let n = self.mark(id);
        format!("<w:bookmarkStart w:id=\"{n}\" w:name=\"t_{n}\"/><w:bookmarkEnd w:id=\"{n}\"/>")
    }

    fn style(&self, f: &Look) -> String {
        let mut s = String::new();
        if f.link { s += "<w:rStyle w:val=\"Hyperlink\"/>" } else if f.code { s += "<w:rStyle w:val=\"CodeChar\"/>" }
        for (on, x) in [(f.bold, "<w:b/>"), (f.italic, "<w:i/>"), (f.caps, "<w:smallCaps/>"), (f.strike, "<w:strike/>")] { if on { s += x } }
        if let Some(n) = f.font.as_ref().filter(|_| !f.code && !f.link) { s = face(n) + &s }
        if let Some(c) = &f.color { s += &format!("<w:color w:val=\"{c}\"/>") }
        if let Some(z) = f.size.filter(|_| !f.code && !f.sup && !f.sub) { s += &format!("<w:sz w:val=\"{}\"/>", (z * self.scale * 2.0).round() as i64) }
        for (on, x) in [(f.mark, "<w:highlight w:val=\"yellow\"/>"), (f.under, "<w:u w:val=\"single\"/>"), ] { if on { s += x } }
        if let Some((c, w)) = &f.edge { s += &format!("<w:bdr w:val=\"single\" w:sz=\"{}\" w:space=\"0\" w:color=\"{c}\"/>", eighths(*w)) }
        if let Some(c) = &f.back { s += &format!("<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"{c}\"/>") }
        for (on, x) in [(f.sup, "<w:vertAlign w:val=\"superscript\"/>"), (f.sub, "<w:vertAlign w:val=\"subscript\"/>")] { if on { s += x } }
        if s.is_empty() { s } else { format!("<w:rPr>{s}</w:rPr>") }
    }

    fn run(&mut self, t: &str, f: &Look, pre: bool) {
        let mut s = String::new();
        for c in t.chars() {
            // As on a web page: several spaces become one, none at the start of a line.
            if !pre && matches!(c, ' ' | '\n' | '\t') {
                let start = s.is_empty() && (self.runs.is_empty() || self.runs.ends_with(" </w:t></w:r>") || self.runs.ends_with("<w:br/></w:r>"));
                if !start && !s.ends_with(' ') { s.push(' ') }
            } else { s.push(c) }
        }
        self.here += t.chars().count() as f64 * f.size.unwrap_or(11.0) * self.scale * 0.5;
        if !self.strip.is_empty() {
            // Heading number: Word writes it itself.
            let t = s.trim_start();
            let same = self.strip.chars().zip(t.chars()).take_while(|(a, b)| a == b).count();
            let cut: usize = t.chars().take(same).map(char::len_utf8).sum();
            if same > 0 { self.strip = self.strip.chars().skip(same).collect(); s = t[cut..].trim_start().to_string() }
        }
        if s.is_empty() || self.runs.is_empty() && !self.heading.is_empty() && s.trim().is_empty() { return }
        if let Some(before) = self.caption.clone().filter(|_| self.par.style == "Caption") {
            // "Figure 3": a real caption number, which Word recomputes.
            if let Some(a) = s.find(|c: char| c.is_ascii_digit()) {
                self.caption = None;
                let b = s[a..].find(|c: char| !c.is_ascii_digit()).map_or(s.len(), |k| a + k);
                let next: String = s[b..].chars().take(2).collect();
                let part = next.starts_with(['.', '-']) && next.chars().nth(1).is_some_and(|c| c.is_alphanumeric());
                let label: String = before.chars().chain(s[..a].chars()).filter(|c| c.is_alphabetic()).collect();
                // Only if Word would find the same number.
                let next = self.captions.get(&label).copied().unwrap_or(0) + 1;
                if !part && !label.is_empty() && s[a..b].parse() == Ok(next) {
                    self.captions.insert(label.clone(), next);
                    let st = self.style(f);
                    let run = |x: String| format!("<w:r>{st}{x}</w:r>");
                    let txt = |x: &str| if x.is_empty() { String::new() } else { run(format!("<w:t xml:space=\"preserve\">{}</w:t>", xml(x))) };
                    self.runs += &format!("{}{}{}{}{}{}{}", txt(&s[..a]), run("<w:fldChar w:fldCharType=\"begin\"/>".into()), run(format!("<w:instrText xml:space=\"preserve\"> SEQ {} \\* ARABIC </w:instrText>", xml(&label))), run("<w:fldChar w:fldCharType=\"separate\"/>".into()), txt(&s[a..b]), run("<w:fldChar w:fldCharType=\"end\"/>".into()), txt(&s[b..]));
                    return;
                }
            } else { self.caption = Some(before + &s) }
        }
        for (k, line) in s.split('\n').enumerate() {
            if k > 0 { self.runs += "<w:r><w:br/></w:r>" }
            if line.is_empty() { continue }
            let open = format!("<w:r>{}<w:t xml:space=\"preserve\">", self.style(f));
            const CLOSE: &str = "</w:t></w:r>";
            // Same look as the piece just before: one piece, so that Word checks and edits whole words.
            if self.runs.ends_with(CLOSE) && self.runs.rfind("<w:r>").is_some_and(|k| self.runs[k..].starts_with(&open)) { self.runs.truncate(self.runs.len() - CLOSE.len()) } else { self.runs += &open }
            self.runs += &xml(line);
            self.runs += CLOSE;
        }
    }

    fn picture(&mut self, bytes: Vec<u8>, ext: &str, w: f64, h: f64, alt: &str) {
        let known = self.media.iter().position(|m| m.1 == bytes);
        let k = known.unwrap_or_else(|| { self.media.push((format!("image{}.{ext}", self.media.len() + 1), bytes)); self.media.len() - 1 });
        let r = (self.width / w.max(1.0)).min(self.height / h.max(1.0)).min(1.0);
        let (cx, cy) = ((w * r * 12700.0) as i64, (h * r * 12700.0) as i64);
        let id = self.body.len() + self.runs.len() + 1;
        self.runs += &format!("<w:r><w:drawing><wp:inline distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\"><wp:extent cx=\"{cx}\" cy=\"{cy}\"/><wp:docPr id=\"{id}\" name=\"Image {id}\" descr=\"{}\"/><a:graphic xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\"><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:pic xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:nvPicPr><pic:cNvPr id=\"{id}\" name=\"Image {id}\"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed=\"rImg{}\"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"{cx}\" cy=\"{cy}\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>", xml(alt), k + 1);
    }

    fn nodes(&mut self, nodes: &[HtmlNode], f: &Look, pre: bool) {
        for (at, n) in nodes.iter().enumerate() {
            match n {
                HtmlNode::Text(t, _) => self.run(t, f, pre),
                // A heading redrawn by the document is still a heading.
                HtmlNode::Tag(Tag::Start(c, _)) => if let (Some(h), Some(loc)) = (c.to_packed::<HeadingElem>(), c.location()) {
                    self.flush();
                    let level = h.resolve_level(StyleChain::default()).get();
                    self.number(h.numbering.get_cloned(StyleChain::default()), level, &text(&nodes[at + 1..]));
                    self.heading.push((loc, level));
                    self.now = Dress::default();
                },
                HtmlNode::Tag(Tag::End(loc, ..)) => if self.heading.last().is_some_and(|h| h.0 == *loc) { self.flush(); self.heading.pop(); self.strip.clear() },
                HtmlNode::Frame(fr) => match draw(&fr.inner) {
                    Some((b, w, h)) => { self.note("pictured"); self.picture(b, "png", w, h, "") }
                    None => {}
                },
                HtmlNode::Element(e) => self.element(e, f, pre),
            }
        }
    }

    /// Heading "2.1 Method": the number is left to Word if it matches; otherwise it stays written in the text.
    fn number(&mut self, n: Option<Numbering>, level: usize, written: &str) {
        self.auto = Some(false);
        let Some(Numbering::Pattern(p)) = n else { return };
        if level > 6 || p.pieces.iter().any(|x| x.1.shorthand().and_then(kind).is_none()) || self.scheme.as_ref().is_some_and(|s| *s != p) { return }
        let mut c = self.counts.clone();
        c.resize(level, 0);
        c[level - 1] += 1;
        let Ok(want) = p.apply(None, &c).map(|w| w.to_string()) else { return };
        if !written.trim_start().starts_with(&want) { return }
        self.counts = c;
        self.scheme = Some(p);
        self.strip = want;
        self.auto = Some(true);
    }

    /// Separate content, with its own paragraph style.
    fn inside(&mut self, e: &HtmlElement, f: &Look, change: impl FnOnce(&mut Par)) {
        self.flush();
        let old = self.par.clone();
        change(&mut self.par);
        self.nodes(&e.children, f, false);
        self.flush();
        let list = self.par.list;
        self.par = old;
        if let (Some(a), Some(b)) = (&mut self.par.list, list) { if a.0 == b.0 && a.1 == b.1 { *a = b } }
    }

    fn element(&mut self, e: &HtmlElement, f: &Look, pre: bool) {
        let tag = name(e);
        if let Some(id) = attr(e, "id") {
            if self.runs.is_empty() { self.pending.push(id) } else { let b = self.bookmark(&id); self.runs += &b }
        }
        let with = |change: &dyn Fn(&mut Look)| { let mut x = f.clone(); change(&mut x); x };
        match tag.as_str() {
            "p" => {
                self.flush();
                let style = attr(e, "style").unwrap_or_default();
                let (own, page) = style.split_once('#').unwrap_or((&style, ""));
                if !page.is_empty() { self.at_page(page) }
                let v: Vec<&str> = own.split('|').collect();
                let n = |k: usize| v.get(k).and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0);
                let (hang, before) = (n(5), self.par.hang);
                if self.par.list.is_none() && self.heading.is_empty() && self.par.style.is_empty() {
                    if hang > 2.0 { self.par.hang = hang }
                    self.par.first = if n(3) > 2.0 && self.par.align.is_none() && (v.get(4) == Some(&"a") || self.followed) { n(3) } else { 0.0 };
                }
                self.nodes(&e.children, f, pre);
                self.flush();
                (self.par.hang, self.par.first) = (before, 0.0);
            }
            "h1" => { self.flush(); self.now = Dress::default(); self.inside(e, f, |p| p.style = "Title") }
            "h2" | "h3" | "h4" | "h5" | "h6" => { self.flush(); self.nodes(&e.children, f, pre); self.flush() }
            "strong" | "b" => self.nodes(&e.children, &with(&|x| x.bold = true), pre),
            "em" | "i" => self.nodes(&e.children, &with(&|x| x.italic = !x.italic), pre),
            "s" | "del" => self.nodes(&e.children, &with(&|x| x.strike = true), pre),
            "mark" => self.nodes(&e.children, &with(&|x| x.mark = true), pre),
            "sub" => self.nodes(&e.children, &with(&|x| x.sub = true), pre),
            "sup" => {
                if attr(e, "role").as_deref() == Some("doc-noteref") {
                    if let Ok(n) = text(&e.children).trim().parse::<usize>() { self.runs += &format!("<w:r><w:rPr><w:rStyle w:val=\"FootnoteReference\"/></w:rPr><w:footnoteReference w:id=\"{n}\"/></w:r>"); return }
                }
                if attr(e, "role").as_deref() == Some("doc-backlink") { return }
                self.nodes(&e.children, &with(&|x| x.sup = true), pre)
            }
            "code" => self.nodes(&e.children, &with(&|x| x.code = !pre), pre),
            "pre" => { self.flush(); let old = std::mem::replace(&mut self.par.style, "Code"); self.nodes(&e.children, f, true); self.flush(); self.par.style = old }
            "br" => self.runs += "<w:r><w:br/></w:r>",
            "span" => {
                let css = e.css.to_inline().to_string();
                let mut x = f.clone();
                let class = attr(e, "class").unwrap_or_default();
                let free = self.deep == 0;
                if ["far", "gap", "tab"].contains(&class.as_str()) {
                    let style = attr(e, "style").unwrap_or_default();
                    let v = style.parse::<f64>().unwrap_or(0.0);
                    match class.as_str() {
                        "far" if free => return self.tab(self.width, false, match style.as_str() { "" => None, "_" => Some("underscore"), "-" => Some("hyphen"), _ => Some("dot") }),
                        // At the start of a line: an indent.
                        "gap" if self.runs.is_empty() && self.heading.is_empty() && self.par.list.is_none() => { self.par.first += v; return }
                        "tab" if free => {
                            let from = self.here;
                            self.nodes(&e.children, f, pre);
                            return self.tab(self.par.left + from + v, true, None);
                        }
                        _ => return self.nodes(&e.children, f, pre),
                    }
                }
                if attr(e, "class").as_deref() == Some("back") {
                    let (fill, lines, _) = super::dom::frame(&attr(e, "style").unwrap_or_default());
                    x.pale = fill.as_deref().map_or(x.pale, |c| !light(c));
                    x.back = fill.or(x.back);
                    x.edge = lines.into_iter().flatten().next().or(x.edge);
                }
                if css.contains("underline") { x.under = true }
                if css.contains("small-caps") { x.caps = true }
                if attr(e, "class").as_deref() == Some("look") {
                    let s = attr(e, "style").unwrap_or_default();
                    let mut p = s.split('|');
                    let (strong, slanted) = (p.next() == Some("b"), p.next() == Some("i"));
                    // Headings and title: their look goes into their Word style, except for a word apart.
                    let titled = !self.heading.is_empty() || self.par.style == "Title" && self.plain.is_empty();
                    let start = titled && self.runs.is_empty();
                    if start { (self.now.bold, self.now.italic) = (strong, slanted) } else {
                        if strong && !(titled && self.now.bold) { x.bold = true }
                        if slanted && !(titled && self.now.italic) { x.italic = true }
                    }
                    // Light text made for a dark background that Word does not have: unreadable on white.
                    if let Some(c) = p.next().and_then(super::office::hex).filter(|c| f.pale || !light(c)) { if !titled { x.color = Some(c) } else if start { self.now.color = Some(c) } else if self.now.color.as_ref() != Some(&c) { x.color = Some(c) } }
                    // Small letters of a caption or note: their Word style takes care of it.
                    let z = p.next().and_then(|z| z.parse::<f64>().ok()).map(|z| z.clamp(4.0, 200.0));
                    if start { self.now.size = z } else if !titled && ["", "TableText", "Quote"].contains(&self.par.style) { x.size = z.or(x.size) }
                    // Another font, if the document really uses it. With a Word template, the template's.
                    let other = p.next().and_then(|l| l.split(',').find_map(|n| self.fonts.get(n))).filter(|n| self.plain.is_empty() && !built_in(n)).cloned();
                    if self.runs.is_empty() && self.par.align.is_none() && self.par.list.is_none() { self.lean = match p.next() { Some("center") => Some("center"), Some("right") => Some("right"), _ => None } }
                    if start { self.now.font = other } else if !titled { x.font = other.or(x.font) }
                }
                self.nodes(&e.children, &x, pre)
            }
            "a" => {
                let href = attr(e, "href").unwrap_or_default();
                // Page number of a passage: Word works it out again by itself.
                let mut number = vec![];
                find(&e.children, &|x| attr(x, "class").as_deref() == Some("page"), &mut number);
                if let (Some(n), Some(id)) = (number.first(), href.strip_prefix('#')) {
                    let (shown, st, k) = (text(&n.children), self.style(f), self.mark(id));
                    self.runs += &page_field(k, &shown, &st);
                    return;
                }
                let before = std::mem::take(&mut self.runs);
                // Space already written just before: the start of the link does not add a second one.
                self.nodes(&e.children, &if href.starts_with('#') { f.clone() } else { with(&|x| x.link = true) }, pre);
                let inner = std::mem::replace(&mut self.runs, before);
                if inner.is_empty() { return }
                self.runs += &match href.strip_prefix('#') {
                    Some(id) => { let k = self.marks.len() + 1; let k = *self.marks.entry(id.to_string()).or_insert(k); format!("<w:hyperlink w:anchor=\"t_{k}\">{inner}</w:hyperlink>") }
                    None if href.is_empty() => inner,
                    None => {
                        let k = self.rels.iter().position(|r| r.0 == href).unwrap_or_else(|| { self.rels.push((href.clone(), true)); self.rels.len() - 1 });
                        format!("<w:hyperlink r:id=\"rLink{}\">{inner}</w:hyperlink>", k + 1)
                    }
                };
            }
            "ul" | "ol" => self.list(e, f, tag == "ol"),
            "dl" => {
                for c in &e.children {
                    match c {
                        HtmlNode::Element(d) if name(d) == "dt" => { self.flush(); self.nodes(&d.children, &with(&|x| x.bold = true), false); self.run("\u{2002}", f, true) }
                        HtmlNode::Element(d) => { self.nodes(&d.children, f, false); self.flush() }
                        other => self.nodes(std::slice::from_ref(other), f, false),
                    }
                }
            }
            "blockquote" => self.inside(e, f, |p| p.style = "Quote"),
            "div" => match attr(e, "class").as_deref() {
                Some("center") => self.inside(e, f, |p| p.align = Some("center")),
                Some("right") => self.inside(e, f, |p| p.align = Some("right")),
                Some("box") => self.boxed(e, f),
                Some("pad") => {
                    let s = attr(e, "style").unwrap_or_default();
                    let (l, r) = s.split_once('|').and_then(|(l, r)| Some((l.parse::<f64>().ok()?, r.parse::<f64>().ok()?))).unwrap_or_default();
                    self.inside(e, f, |p| { p.left = (p.left + l).max(0.0); p.right = (p.right + r).max(0.0) })
                }
                Some("enum") => {
                    let old = (self.pattern.replace(attr(e, "style").unwrap_or_default()), self.nested);
                    if old.0 != self.pattern { self.nested = 0 }
                    self.nodes(&e.children, f, false);
                    (self.pattern, self.nested) = old;
                }
                Some("number") => self.equation = text(&e.children).trim().to_string(),
                Some("space") => {
                    self.flush();
                    let h = attr(e, "style").and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.0).clamp(0.0, 1500.0);
                    self.body += &format!("<w:p><w:pPr><w:spacing w:before=\"0\" w:after=\"0\" w:line=\"{}\" w:lineRule=\"exact\"/></w:pPr></w:p>", twips(h));
                    self.safe = self.body.len();
                }
                // Columns in the middle of a page: a section of their own.
                Some("cols") => {
                    let n = attr(e, "style").and_then(|s| s.parse::<usize>().ok()).unwrap_or(1).min(12);
                    self.flush();
                    match self.sect.clone().filter(|s| self.deep == 0 && s.cols == 1).map(|s| Sect { flows: false, ..s }) {
                        Some(page) if n > 1 => {
                            let first = self.body.is_empty();
                            self.section(Sect { cols: n, flows: !first, ..page.clone() }, self.body.len());
                            // Nothing in there may start another section.
                            self.deep += 1;
                              self.nodes(&e.children, f, false);
                            self.flush();
                            self.deep -= 1;
                            self.section(Sect { flows: true, ..page.clone() }, self.body.len());
                        }
                        _ => self.nodes(&e.children, f, false),
                    }
                    self.flush();
                }
                Some("tbl") => {
                    self.flush();
                    let s = attr(e, "style").unwrap_or_default();
                    let mut p = s.split('#');
                    let (cols, lines) = (p.next().unwrap_or_default().to_string(), p.next().unwrap_or_default().to_string());
                    if let Some(p) = p.next() { self.at_page(p) }
                    self.drawn = Some((cols, lines));
                    self.nodes(&e.children, f, false);
                    self.drawn = None;
                    self.flush();
                }
                _ => self.inside(e, f, |_| {}),
            },
            "figure" => self.inside(e, f, |p| { p.align = Some("center"); p.keep = true }),
            "figcaption" => { self.flush(); self.caption = Some(String::new()); self.inside(e, f, |p| { p.style = "Caption"; p.keep = false }); self.caption = None }
            "hr" => {
                self.flush();
                let page = attr(e, "class").as_deref() == Some("page");
                // Never two page breaks in a row, nor at the start: the page would be empty.
                if page && (self.body.is_empty() || self.body.ends_with(BREAK)) { return }
                if page && self.deep == 0 { self.wall = Some(self.body.len()) }
                self.body += if page { BREAK } else { "<w:p><w:pPr><w:keepNext/><w:pBdr><w:bottom w:val=\"single\" w:sz=\"6\" w:space=\"1\" w:color=\"999999\"/></w:pBdr><w:spacing w:before=\"0\" w:after=\"120\" w:line=\"60\" w:lineRule=\"exact\"/></w:pPr></w:p>" };
                self.safe = self.body.len();
            }
            "img" => self.img(e),
            "table" => self.table(e, f),
            "math" => {
                let mut m = math(&e.children);
                let number = std::mem::take(&mut self.equation);
                // As Word does with "#" in an equation: the number goes to the right margin.
                if !number.is_empty() && attr(e, "display").as_deref() == Some("block") { m = format!("<m:eqArr><m:eqArrPr><m:maxDist m:val=\"1\"/></m:eqArrPr><m:e>{m}{}</m:e></m:eqArr>", mrun(&format!("#{number}"), true)) }
                self.equations += 1;
                if attr(e, "display").as_deref() == Some("block") {
                    self.flush();
                    let marks: String = std::mem::take(&mut self.pending).into_iter().map(|id| self.bookmark(&id)).collect();
                    self.body += &format!("<w:p>{marks}<m:oMathPara><m:oMath>{m}</m:oMath></m:oMathPara></w:p>");
                } else { self.runs += &format!("<m:oMath>{m}</m:oMath>") }
            }
            "nav" => self.contents(e, f),
            "section" => {
                if attr(e, "role").as_deref() == Some("doc-endnotes") { return } // written as real footnotes
                self.flush();
                if attr(e, "role").as_deref() == Some("doc-bibliography") {
                    for c in &e.children {
                        match c {
                            HtmlNode::Element(l) if ["ul", "ol"].contains(&name(l).as_str()) => for li in &l.children { if let HtmlNode::Element(li) = li { self.element_id(li); self.inside(li, f, |p| p.style = "Bibliography") } },
                            other => self.nodes(std::slice::from_ref(other), f, false),
                        }
                    }
                } else { self.nodes(&e.children, f, false) }
                self.flush();
            }
            "head" | "style" | "script" | "title" | "meta" => {}
            _ => self.nodes(&e.children, f, pre),
        }
    }

    /// Frame or coloured background: a heading takes it itself, the rest goes into a one-cell table (text still editable).
    fn boxed(&mut self, e: &HtmlElement, f: &Look) {
        let (fill, lines, wide) = super::dom::frame(&attr(e, "style").unwrap_or_default());
        let look = Look { pale: fill.as_deref().map_or(f.pale, |c| !light(c)), ..f.clone() };
        if !self.heading.is_empty() {
            (self.now.fill, self.now.lines) = (fill, lines);
            return self.nodes(&e.children, &look, false);
        }
        self.flush();
        let num = |s: &str| s[..s.len() - 1].parse::<f64>().unwrap_or(100.0);
        let room = match wide.chars().last() { Some('r') => self.width * (num(&wide) / 100.0).clamp(0.05, 1.0), Some('p') => num(&wide).clamp(20.0, self.width), _ => self.width };
        let outer = (std::mem::take(&mut self.body), self.par.clone(), self.width);
        self.width = (room - 14.0).max(20.0);
        self.par = Par { style: if self.par.style.is_empty() { "TableText" } else { self.par.style }, align: self.par.align, ..Default::default() };
        let place = (self.safe, self.followed);
        self.deep += 1;
        self.nodes(&e.children, &look, false);
        self.flush();
        self.deep -= 1;
        (self.safe, self.followed) = place;
        let mut inner = std::mem::take(&mut self.body);
        (self.body, self.par, self.width) = outer;
        // A page break cannot be inside a cell.
        inner = inner.replace(BREAK, "");
        if inner.is_empty() || inner.ends_with("</w:tbl>") { inner += "<w:p/>" }
        let side = match self.par.align { Some("center") => "<w:jc w:val=\"center\"/>", Some("right") => "<w:jc w:val=\"right\"/>", _ => "" };
        let marks: String = std::mem::take(&mut self.pending).into_iter().map(|id| self.bookmark(&id)).collect();
        let w = (room * 20.0).round() as i64;
        let size = if wide.is_empty() { "<w:tblW w:w=\"0\" w:type=\"auto\"/>".to_string() } else { format!("<w:tblW w:w=\"{w}\" w:type=\"dxa\"/>") };
        self.body += &format!("{marks}<w:tbl><w:tblPr><w:tblStyle w:val=\"TyphivGrid\"/>{size}{side}<w:tblLook w:val=\"0000\"/></w:tblPr><w:tblGrid><w:gridCol w:w=\"{w}\"/></w:tblGrid><w:tr><w:tc><w:tcPr>{}{}{}</w:tcPr>{inner}</w:tc></w:tr></w:tbl>{}", sides("tcBorders", &lines, [0.0; 4]), shade(&fill), pad(0.0, 0.0), if ["TableText", "Caption"].contains(&self.par.style) { "" } else { SPACER });
        self.safe = self.body.len();
    }

    fn element_id(&mut self, e: &HtmlElement) { if let Some(id) = attr(e, "id") { self.pending.push(id) } }

    /// Table of contents: a real Word field, with the page numbers of the document (right-click, "Update field", after a change).
    fn contents(&mut self, e: &HtmlElement, f: &Look) {
        self.flush();
        let mut rows: Vec<(usize, &HtmlElement)> = vec![];
        fn walk<'a>(nodes: &'a [HtmlNode], level: usize, out: &mut Vec<(usize, &'a HtmlElement)>, head: &mut Vec<&'a HtmlElement>) {
            for n in nodes {
                let HtmlNode::Element(e) = n else { continue };
                match name(e).as_str() {
                    "ol" | "ul" => for li in &e.children { if let HtmlNode::Element(li) = li { out.push((level, li)); for c in &li.children { if let HtmlNode::Element(c) = c { if ["ol", "ul"].contains(&name(c).as_str()) { walk(std::slice::from_ref(li.children.iter().find(|x| matches!(x, HtmlNode::Element(y) if std::ptr::eq(y, c))).unwrap()), level + 1, out, head) } } } } },
                    _ if out.is_empty() => head.push(e),
                    _ => {}
                }
            }
        }
        let mut head = vec![];
        walk(&e.children, 0, &mut rows, &mut head);
        for h in head { self.inside(h, f, |p| p.style = "TOCHeading") }
        let old = std::mem::take(&mut self.heading);
        // Each line with its passage: same order, same end of the text.
        let mut from = 0;
        let found: Vec<Option<(usize, usize)>> = rows.iter().map(|(_, li)| {
            let own: Vec<HtmlNode> = li.children.iter().filter(|c| !matches!(c, HtmlNode::Element(x) if ["ol", "ul"].contains(&name(x).as_str()))).cloned().collect();
            let t = super::dom::letters(&text(&own));
            let fits = |p: &super::dom::Place| !p.text.is_empty() && t.ends_with(&p.text);
            let k = (from..self.places.len()).chain(0..from).find(|k| fits(&self.places[*k]))?;
            from = k + 1;
            Some((self.places[k].page, self.places[k].level))
        }).collect();
        // Every line is a caption: list of figures or of tables, under the word written before their number.
        let word = rows.first().map(|(_, li)| text(&li.children).trim().chars().take_while(|c| !c.is_ascii_digit()).filter(|c| c.is_alphabetic()).collect::<String>()).filter(|w| !w.is_empty() && found.iter().all(|p| p.is_some_and(|p| p.1 == 0)));
        let shown = rows.iter().map(|r| r.0 + 1).max().unwrap_or(3);
        let deep = if self.places.iter().any(|p| p.level > shown) { shown } else { shown.max(3) };
        let code = match word { Some(w) => format!("TOC \\h \\z \\c \"{}\"", xml(&w)), None => format!("TOC \\o \"1-{deep}\" \\h \\z \\u") };
        for (k, (level, li)) in rows.iter().enumerate() {
            if k == 0 { self.runs += "<w:r><w:fldChar w:fldCharType=\"begin\"/></w:r><w:r><w:instrText xml:space=\"preserve\"> "; self.runs += &code; self.runs += " </w:instrText></w:r><w:r><w:fldChar w:fldCharType=\"separate\"/></w:r>" }
            let style = ["TOC1", "TOC2", "TOC3"][(*level).min(2)];
            let before = std::mem::replace(&mut self.par.style, style);
            for c in &li.children { if matches!(c, HtmlNode::Element(x) if ["ol", "ul"].contains(&name(x).as_str())) { continue } self.unwrapped(c, f) }
            if let Some((page, _)) = found[k] {
                let at = self.runs.rfind("w:anchor=\"t_").and_then(|a| self.runs[a + 12..].split('"').next()?.parse().ok());
                self.runs += "<w:r><w:tab/></w:r>";
                self.runs += &match at { Some(k) => page_field(k, &page.to_string(), ""), None => format!("<w:r><w:t>{page}</w:t></w:r>") };
            }
            if k + 1 == rows.len() { self.runs += "<w:r><w:fldChar w:fldCharType=\"end\"/></w:r>" }
            self.flush();
            self.par.style = before;
        }
        self.heading = old;
    }
    /// Content without a paragraph change.
    fn unwrapped(&mut self, n: &HtmlNode, f: &Look) {
        match n {
            HtmlNode::Element(e) if ["div", "p"].contains(&name(e).as_str()) => for c in &e.children { self.unwrapped(c, f) },
            other => self.nodes(std::slice::from_ref(other), f, false),
        }
    }

    fn list(&mut self, e: &HtmlElement, f: &Look, numbered: bool) {
        self.flush();
        let old = self.par.list;
        let level = old.map_or(0, |l| l.1 + 1).min(8);
        let shape = if numbered { self.pattern.clone().and_then(|p| level_of(&p, self.nested)) } else { None };
        let mut num = if numbered { self.lists.push(attr(e, "start").and_then(|s| s.parse().ok()).unwrap_or(1)); self.lists.len() + 1 } else { 1 };
        if let Some((k, t)) = &shape { self.letters.push((num, k, t.clone())) }
        if numbered { self.nested += 1 }
        // "3." written by the author: the list restarts from that number.
        let mut next = numbered.then(|| self.lists[num - 2]);
        for (k, c) in e.children.iter().enumerate() {
            if let HtmlNode::Element(li) = c {
                if let (Some(n), Some(v)) = (&mut next, attr(li, "value").and_then(|v| v.parse::<usize>().ok())) {
                    if *n != v { if e.children[..k].iter().any(|c| matches!(c, HtmlNode::Element(_))) { self.lists.push(v); num = self.lists.len() + 1; if let Some((k, t)) = &shape { self.letters.push((num, k, t.clone())) } } else { self.lists[num - 2] = v } }
                    *n = v;
                }
                if let Some(n) = &mut next { *n += 1 }
                self.element_id(li); self.inside(li, f, |p| p.list = Some((num, level, true))) } else { self.nodes(std::slice::from_ref(c), f, false) }
        }
        if numbered { self.nested -= 1 }
        self.par.list = old.map(|l| (l.0, l.1, false));
    }

    fn img(&mut self, e: &HtmlElement) {
        use base64::Engine as _;
        let src = attr(e, "src").unwrap_or_default();
        let Some((kind, data)) = src.split_once(";base64,") else { return };
        let Ok(mut bytes) = base64::engine::general_purpose::STANDARD.decode(data) else { return };
        let n = |k: &str| attr(e, k).and_then(|v| v.parse::<f64>().ok()).unwrap_or(300.0).max(1.0);
        let (w, h) = (n("width"), n("height"));
        let mut ext = kind.rsplit('/').next().unwrap_or("png").replace("jpeg", "jpg");
        if ext != "png" && ext != "jpg" && ext != "gif" {
            // WebP and others: Word cannot read them everywhere.
            let mut out = std::io::Cursor::new(vec![]);
            match image::load_from_memory(&bytes).map(|i| i.write_to(&mut out, image::ImageFormat::Png)) { Ok(Ok(())) => { bytes = out.into_inner(); ext = "png".into() } _ => { self.note(&format!("format:{ext}")); return } }
        }
        // Size written in the document, otherwise that of the image (96 dots per inch).
        let css = e.css.to_inline().to_string();
        let size = |k: &str, whole: f64| css.split(';').find_map(|p| { let (a, b) = p.split_once(':')?; (a.trim() == k).then(|| b.trim())?; let n: f64 = b.trim().trim_end_matches(|c: char| !c.is_ascii_digit()).parse().ok()?; Some(if b.ends_with('%') { n / 100.0 * whole } else if b.ends_with("em") { n * 11.0 } else if b.ends_with("px") { n * 0.75 } else { n }) }).filter(|v| *v > 1.0);
        let (ww, hh) = match (size("width", self.width), size("height", 600.0)) {
            (Some(a), Some(b)) => (a, b),
            (Some(a), None) => (a, a * h / w),
            (None, Some(b)) => (b * w / h, b),
            _ => (w * 0.75, h * 0.75),
        };
        self.picture(bytes, &ext, ww, hh, &attr(e, "alt").unwrap_or_default());
    }

    fn table(&mut self, e: &HtmlElement, f: &Look) {
        self.flush();
        // Bookmarks of the table itself: before it, not in its first cell.
        let marks: String = std::mem::take(&mut self.pending).into_iter().map(|id| self.bookmark(&id)).collect();
        self.body += &marks;
        self.table_code(e, f);
        self.safe = self.body.len();
        self.followed = false;
    }

    fn table_code(&mut self, e: &HtmlElement, f: &Look) {
        self.flush();
        let drawn = self.drawn.take();
        let place = (self.safe, self.followed);
        // Layout grid: Typst columns, without borders.
        let plan: Option<Vec<String>> = attr(e, "class").filter(|c| c == "grid").and_then(|_| attr(e, "style")).map(|s| s.split('#').next().unwrap_or_default().split(';').map(String::from).collect());
        let gaps: Vec<f64> = attr(e, "style").unwrap_or_default().split('#').skip(1).map(|g| g.parse().unwrap_or(0.0)).collect();
        let (gx, gy) = (gaps.first().copied().unwrap_or(0.0), gaps.get(1).copied().unwrap_or(0.0));
        let count = plan.as_ref().map_or(0, Vec::len);
        // Cells of a real table: place, size and borders, written once the lines of the whole table are known.
        let mut cells: Vec<(usize, usize, usize, usize, Lines)> = vec![];
        let mut trs = vec![];
        find(&e.children, &|e| name(e) == "tr", &mut trs);
        // Column of each cell, taking into account the tall cells above.
        let mut open: Vec<(usize, usize)> = vec![]; // by column: (rows left, cell width)
        let mut weight: Vec<f64> = vec![];
        let mut rows = String::new();
        let outer = (std::mem::take(&mut self.body), self.par.clone(), self.width, std::mem::take(&mut self.heading));
        let high = trs.len();
        self.deep += 1;
        for (y, tr) in trs.into_iter().enumerate() {
            let head = tr.children.iter().any(|c| matches!(c, HtmlNode::Element(e) if name(e) == "th"));
            rows += if head { "<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>" } else { "<w:tr><w:trPr><w:cantSplit/></w:trPr>" };
            let mut x = 0;
            let skip = |x: &mut usize, open: &mut Vec<(usize, usize)>, rows: &mut String| while open.get(*x).is_some_and(|o| o.0 > 0) {
                let w = open[*x].1.max(1);
                for o in open.iter_mut().skip(*x).take(w) { o.0 -= 1 }
                *rows += &format!("<w:tc><w:tcPr>{}<w:vMerge/></w:tcPr><w:p/></w:tc>", if w > 1 { format!("<w:gridSpan w:val=\"{w}\"/>") } else { String::new() });
                *x += w;
            };
            for td in tr.children.iter().filter_map(|n| match n { HtmlNode::Element(e) => Some(e), _ => None }) {
                skip(&mut x, &mut open, &mut rows);
                let n = |k: &str| attr(td, k).and_then(|v| v.parse::<usize>().ok()).unwrap_or(1).clamp(1, 1000);
                let (w, h) = (n("colspan"), n("rowspan"));
                if open.len() < x + w { open.resize(x + w, (0, 1)); weight.resize(x + w, 4.0) }
                for o in open.iter_mut().skip(x).take(w) { *o = (h - 1, w) }
                if w == 1 { let l = plain(&td.children).lines().map(|l| l.chars().count()).max().unwrap_or(0) as f64; weight[x] = weight[x].max(l.min(45.0)) }
                let (mut fill, side) = super::dom::cell(td);
                let mut lines = Lines::default();
                let mut nodes = &td.children[..];
                if plan.is_some() {
                    lines = super::dom::cell_lines(td);
                    if let Some(b) = super::dom::only(nodes) {
                        let (c, l, _) = super::dom::frame(&attr(b, "style").unwrap_or_default());
                        (fill, lines, nodes) = (c.or(fill), if l == Lines::default() { lines } else { l }, &b.children[..]);
                    }
                }
                let framed = plan.is_some() && (fill.is_some() || lines != Lines::default());
                self.par = Par { style: "TableText", align: side, ..Default::default() };
                self.width = outer.2 / 2.0;
                self.nodes(nodes, &Look { bold: head && !self.plain.is_empty() || f.bold, pale: fill.as_deref().map_or(f.pale, |c| !light(c)), ..f.clone() }, false);
                self.flush();
                let mut inner = std::mem::take(&mut self.body);
                if inner.is_empty() || inner.ends_with("</w:tbl>") { inner += "<w:p/>" }
                rows += &format!("<w:tc><w:tcPr>{}{}{}</w:tcPr>{inner}</w:tc>", if w > 1 { format!("<w:gridSpan w:val=\"{w}\"/>") } else { String::new() }, if h > 1 { "<w:vMerge w:val=\"restart\"/>" } else { "" }, if framed {
                    let (l, r) = (if x > 0 { gx } else { 0.0 }, if x + w < count { gx } else { 0.0 });
                    format!("{}{}{}", sides("tcBorders", &lines, [gy.max(gx), r, gy.max(gx), l]), shade(&fill), pad(l.min(12.0), r.min(12.0)))
                } else if plan.is_some() { shade(&fill) + &turned(td) } else {
                    let own = super::dom::cell_lines_of(td);
                    cells.push((x, y, w, h, own));
                    // The place of the borders, filled in at the end.
                    format!("\u{1}{}\u{1}{}{}", cells.len() - 1, shade(&fill), turned(td))
                });
                x += w;
            }
            skip(&mut x, &mut open, &mut rows);
            rows += "</w:tr>";
        }
        self.deep -= 1;
        (self.safe, self.followed) = place;
        (self.body, self.par, self.width, self.heading) = outer;
        if let Some(p) = &plan {
            weight.resize(p.len(), 4.0);
            let p: Vec<String> = p.iter().map(|s| s.strip_suffix('p').and_then(|v| v.parse::<f64>().ok()).map_or(s.clone(), |v| format!("{}p", v + 6.0))).collect();
            let w = spread(&p, &weight, self.width);
            let g: String = w.iter().map(|x| format!("<w:gridCol w:w=\"{}\"/>", (x * 20.0).round() as i64)).collect();
            let marks: String = std::mem::take(&mut self.pending).into_iter().map(|id| self.bookmark(&id)).collect();
            let side = match self.par.align { Some("center") => "<w:jc w:val=\"center\"/>", Some("right") => "<w:jc w:val=\"right\"/>", _ => "" };
            self.body += &format!("{marks}<w:tbl><w:tblPr><w:tblStyle w:val=\"TyphivGrid\"/><w:tblW w:w=\"{}\" w:type=\"dxa\"/>{side}<w:tblLayout w:type=\"fixed\"/><w:tblLook w:val=\"0000\"/></w:tblPr><w:tblGrid>{g}</w:tblGrid>{rows}</w:tbl>{}", (w.iter().sum::<f64>() * 20.0).round() as i64, if self.par.style == "TableText" { "" } else { "<w:p><w:pPr><w:spacing w:after=\"60\" w:line=\"120\" w:lineRule=\"exact\"/></w:pPr></w:p>" });
            return;
        }
        let (cols, drawn) = drawn.unwrap_or_default();
        let all = edge_cells(&mut cells, &drawn, weight.len(), high);
        for (k, c) in cells.iter().enumerate() { rows = rows.replacen(&format!("\u{1}{k}\u{1}"), &if all.is_some() { String::new() } else { sides("tcBorders", &c.4, [0.0; 4]) }, 1) }
        let borders = all.map(|l| {
            let one = |n: &str| l.as_ref().map(|(c, w)| format!("<w:{n} w:val=\"single\" w:sz=\"{}\" w:space=\"0\" w:color=\"{}\"/>", eighths(*w), c.to_uppercase())).unwrap_or_default();
            if l.is_none() { String::new() } else { format!("<w:tblBorders>{}</w:tblBorders>", ["top", "left", "bottom", "right", "insideH", "insideV"].map(one).concat()) }
        }).unwrap_or_default();
        let side = match self.par.align { Some("center") => "<w:jc w:val=\"center\"/>", Some("right") => "<w:jc w:val=\"right\"/>", _ => "" };
        let plan: Vec<String> = cols.split(';').map(String::from).collect();
        // Widths written in the document; otherwise Word adjusts the columns to their text.
        let fixed = plan.len() == weight.len() && plan.iter().any(|c| c != "a");
        let widths = if fixed { spread(&plan, &weight, self.width) } else { let total: f64 = weight.iter().sum::<f64>().max(1.0); weight.iter().map(|w| w / total * self.width).collect() };
        let whole = if fixed { format!("<w:tblW w:w=\"{}\" w:type=\"dxa\"/>{side}{borders}<w:tblLayout w:type=\"fixed\"/>", twips(widths.iter().sum())) } else { format!("<w:tblW w:w=\"0\" w:type=\"auto\"/>{side}{borders}") };
        let grid: String = widths.iter().map(|w| format!("<w:gridCol w:w=\"{}\"/>", twips(*w))).collect();
        let marks: String = std::mem::take(&mut self.pending).into_iter().map(|id| self.bookmark(&id)).collect();
        self.body += &format!("{marks}<w:tbl><w:tblPr><w:tblStyle w:val=\"TyphivTable\"/>{whole}<w:tblLook w:val=\"0420\" w:firstRow=\"1\" w:noVBand=\"1\"/></w:tblPr><w:tblGrid>{grid}</w:tblGrid>{rows}</w:tbl>{}", if self.par.style == "TableText" { "" } else { "<w:p><w:pPr><w:spacing w:after=\"60\" w:line=\"120\" w:lineRule=\"exact\"/></w:pPr></w:p>" });
    }
}

/// Fonts that come with Typst: Word does not have them.
fn built_in(font: &str) -> bool { let f = font.to_lowercase(); f.starts_with("libertinus") || f.starts_with("new computer modern") || f == "dejavu sans mono" }

/// Page of a bookmark: the number is there at once, and Word works it out again when asked.
fn page_field(mark: usize, shown: &str, style: &str) -> String {
    format!("<w:r>{style}<w:fldChar w:fldCharType=\"begin\"/></w:r><w:r>{style}<w:instrText xml:space=\"preserve\"> PAGEREF t_{mark} \\h </w:instrText></w:r><w:r>{style}<w:fldChar w:fldCharType=\"separate\"/></w:r><w:r>{style}<w:t>{}</w:t></w:r><w:r>{style}<w:fldChar w:fldCharType=\"end\"/></w:r>", xml(shown.trim()))
}

/// Format of a numbered list at this depth: "a)" → (lowerLetter, "%)"), where % is the number.
fn level_of(pattern: &str, depth: usize) -> Option<(&'static str, String)> {
    let p: NumberingPattern = pattern.parse().ok()?;
    let k = depth.min(p.pieces.len().checked_sub(1)?);
    Some((p.pieces[k].1.shorthand().and_then(kind)?, format!("{}%{}", p.pieces[k].0, if p.pieces.len() == 1 || k + 1 == p.pieces.len() { p.suffix.to_string() } else { ".".into() })))
}

/// Direction of a text standing up in its cell.
fn turned(td: &HtmlElement) -> String {
    let mut l = vec![];
    find(&td.children, &|e| attr(e, "class").as_deref() == Some("turn"), &mut l);
    l.first().and_then(|e| attr(e, "style")).map(|s| format!("<w:textDirection w:val=\"{s}\"/>")).unwrap_or_default()
}

/// Width of each column: "80p" points, "20r" per cent, "1f" share of what is left, "a" as wide as its text.
fn spread(plan: &[String], weight: &[f64], width: f64) -> Vec<f64> {
    let num = |s: &str| s[..s.len().max(1) - 1].parse::<f64>().unwrap_or(1.0).max(0.0);
    let mut w: Vec<f64> = plan.iter().zip(weight).map(|(s, n)| match s.chars().last() { Some('p') => num(s), Some('r') => num(s) / 100.0 * width, Some('f') => 0.0, _ => n * 5.6 + 12.0 }).collect();
    let fr: f64 = plan.iter().filter(|s| s.ends_with('f')).map(|s| num(s)).sum();
    let fixed: f64 = w.iter().sum();
    let limit = if fr > 0.0 { width * 0.75 } else { width };
    if fixed > limit { for x in &mut w { *x *= limit / fixed } }
    let rest = width - fixed.min(limit);
    for (x, s) in w.iter_mut().zip(plan) { if s.ends_with('f') { *x = rest * num(s) / fr.max(0.001) } }
    w
}

/// Adds the lines drawn one by one ("h,row,from,to,colour,thickness") to the cells they touch.
/// Returns the border shared by all the cells, if there is only one (`Some(None)`: no border at all).
fn edge_cells(cells: &mut [(usize, usize, usize, usize, Lines)], lines: &str, cols: usize, rows: usize) -> Option<Option<(String, f64)>> {
    for l in lines.split(';') {
        let p: Vec<&str> = l.split(',').collect();
        let [kind, at, from, to, color, wide] = p[..] else { continue };
        let (Ok(at), Ok(from), Ok(to), Ok(wide)) = (at.parse::<usize>(), from.parse::<usize>(), to.parse::<usize>(), wide.parse::<f64>()) else { continue };
        let Some(color) = super::office::hex(color) else { continue };
        for (x, y, w, h, own) in cells.iter_mut() {
            let (start, end, across) = if kind == "h" { (*y, (*y + *h).min(rows), *x) } else { (*x, (*x + *w).min(cols), *y) };
            if across < from || across >= to { continue }
            let (first, last) = if kind == "h" { (0, 2) } else { (3, 1) };
            if start == at { own[first] = Some((color.clone(), wide)) }
            if end == at { own[last] = Some((color.clone(), wide)) }
        }
    }
    let one = cells.first()?.4[0].clone();
    cells.iter().all(|c| c.4.iter().all(|l| *l == one)).then_some(one)
}

/// A header or a footer as it is laid out: its lines, from left to right.
struct Band { lines: Vec<Vec<(char, String, f64, Option<String>)>>, rule: Option<String> }

/// Text above `limit` (header) or below it (footer).
fn band(s: &super::dom::Sheet, limit: f64, top: bool, page: &Sect) -> Band {
    let there = |y: f64| if top { y < limit - 1.0 } else { y > limit + 1.0 };
    let mut words: Vec<&super::dom::Word> = s.words.iter().filter(|w| there(if top { w.y } else { w.y - w.size * 0.7 }) && !w.text.trim().is_empty()).collect();
    words.sort_by(|a, b| a.y.total_cmp(&b.y));
    let mut rows: Vec<Vec<&super::dom::Word>> = vec![];
    for w in words { match rows.last_mut() { Some(r) if (r[0].y - w.y).abs() < 3.0 => r.push(w), _ => rows.push(vec![w]) } }
    let (left, right) = (page.m[3], page.w - page.m[1]);
    let lines = rows.into_iter().map(|mut r| {
        r.sort_by(|a, b| a.x.total_cmp(&b.x));
        let mut l: Vec<(char, String, f64, Option<String>)> = vec![];
        let (mut start, mut end) = (0.0, f64::MIN);
        for w in r {
            let gap = w.x - end;
            if l.is_empty() || gap > w.size * 2.0 { start = w.x; l.push((' ', String::new(), w.size, w.color.clone())) }
            let t = l.last_mut().unwrap();
            if !t.1.is_empty() && gap > w.size * 0.12 && !t.1.ends_with(' ') { t.1.push(' ') }
            t.1 += &w.text;
            end = w.x + w.wide;
            let middle = ((start + end) / 2.0 - (left + right) / 2.0).abs();
            t.0 = if start < left + 6.0 { 'l' } else if middle < (right - left) * 0.04 { 'c' } else if end > right - 8.0 { 'r' } else if middle < (right - left) * 0.2 { 'c' } else if end > (left + right) / 2.0 { 'r' } else { 'l' };
        }
        l
    }).collect();
    Band { lines, rule: s.lines.iter().find(|l| there(l.0)).map(|l| l.1.clone()) }
}

impl Band {
    fn words(&self) -> String { self.lines.iter().flatten().map(|s| s.1.as_str()).collect::<Vec<_>>().join("\n") }
    /// Same words, with the page number left out.
    fn shape(&self, number: usize) -> String { swap(&self.words(), &number.to_string(), "\u{1}") }

    /// Paragraphs for Word. `number`: number of this page; `heads`: headings, for a running title.
    fn code(&self, number: usize, total: Option<usize>, heads: Option<&[String]>, size: f64, top: bool) -> String {
        let field = |code: &str, shown: &str, look: &str| {
            let run = |x: String| format!("<w:r>{look}{x}</w:r>");
            [run("<w:fldChar w:fldCharType=\"begin\"/>".into()), run(format!("<w:instrText xml:space=\"preserve\"> {code} </w:instrText>")), run("<w:fldChar w:fldCharType=\"separate\"/>".into()), run(format!("<w:t>{}</w:t>", xml(shown))), run("<w:fldChar w:fldCharType=\"end\"/>".into())].concat()
        };
        let mut out = String::new();
        for (k, line) in self.lines.iter().enumerate() {
            let mut ppr = String::new();
            if let Some(c) = self.rule.as_ref().filter(|_| k + 1 == self.lines.len() && top || k == 0 && !top) { ppr += &format!("<w:pBdr><w:{0} w:val=\"single\" w:sz=\"4\" w:space=\"4\" w:color=\"{1}\"/></w:pBdr>", if top { "bottom" } else { "top" }, c.to_uppercase()) }
            let alone = line.len() == 1;
            ppr += "<w:spacing w:before=\"0\" w:after=\"0\"/>";
            if alone { ppr += match line[0].0 { 'c' => "<w:jc w:val=\"center\"/>", 'r' => "<w:jc w:val=\"right\"/>", _ => "" } }
            out += &format!("<w:p><w:pPr>{ppr}</w:pPr>");
            let mut at = 0;
            for (side, text, z, color) in line {
                let stop = match side { 'c' => 1, 'r' => 2, _ => 0 };
                // Tab up to the middle or the right margin, whatever the width of the page (portrait, landscape).
                if !alone && at < stop { out += &format!("<w:r><w:ptab w:relativeTo=\"margin\" w:alignment=\"{}\" w:leader=\"none\"/></w:r>", if stop == 1 { "center" } else { "right" }); at = stop }
                let mut look = String::new();
                if let Some(c) = color { look += &format!("<w:color w:val=\"{}\"/>", c.to_uppercase()) }
                if (z - size).abs() > 0.6 { look += &format!("<w:sz w:val=\"{}\"/>", half(*z)) }
                if !look.is_empty() { look = format!("<w:rPr>{look}</w:rPr>") }
                if heads.is_some_and(|h| h.iter().any(|h| h == text.trim())) { out += &field("STYLEREF 1", text.trim(), &look); continue }
                let marked = swap(text, &number.to_string(), "\u{1}");
                let marked = match total { Some(t) => swap(&marked, &t.to_string(), "\u{2}"), None => marked };
                for part in marked.split_inclusive(['\u{1}', '\u{2}']) {
                    let plain = part.trim_end_matches(['\u{1}', '\u{2}']);
                    if !plain.is_empty() { out += &format!("<w:r>{look}<w:t xml:space=\"preserve\">{}</w:t></w:r>", xml(plain)) }
                    if part.ends_with('\u{1}') { out += &field("PAGE", &number.to_string(), &look) }
                    if part.ends_with('\u{2}') { out += &field("NUMPAGES", &total.unwrap_or(1).to_string(), &look) }
                }
            }
            out += "</w:p>";
        }
        if out.is_empty() { "<w:p/>".into() } else { out }
    }
}

/// Replaces a number written on its own ("3", not the 3 of "2023" nor of "3.5").
fn swap(text: &str, number: &str, by: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(k) = rest.find(number) {
        let after = &rest[k + number.len()..];
        let before = out.chars().chain(rest[..k].chars()).last();
        let mut next = after.chars();
        let (a, b) = (next.next(), next.next());
        let alone = !before.is_some_and(|c| c.is_alphanumeric() || c == '.' || c == ',') && !a.is_some_and(char::is_alphanumeric) && !(matches!(a, Some('.' | ',')) && b.is_some_and(|c| c.is_ascii_digit()));
        out += &rest[..k];
        out += if alone { by } else { number };
        rest = after;
    }
    out + rest
}

// ───────────── MathML → Word formulas ─────────────

fn mrun(t: &str, upright: bool) -> String {
    if t.is_empty() { return String::new() }
    format!("<m:r>{}<w:rPr><w:rFonts w:ascii=\"Cambria Math\" w:hAnsi=\"Cambria Math\"/></w:rPr><m:t xml:space=\"preserve\">{}</m:t></m:r>", if upright { "<m:rPr><m:sty m:val=\"p\"/></m:rPr>" } else { "" }, xml(t))
}

fn kind(k: &str) -> Option<&'static str> {
    Some(match k { "1" => "decimal", "a" => "lowerLetter", "A" => "upperLetter", "i" => "lowerRoman", "I" => "upperRoman", _ => return None })
}

const BIG: &str = "∑∏∐∫∬∭∮∯∰⋃⋂⨁⨂⨀⋁⋀⨆";

fn math(nodes: &[HtmlNode]) -> String {
    let list: Vec<&HtmlNode> = nodes.iter().filter(|n| !matches!(n, HtmlNode::Tag(_))).filter(|n| !matches!(n, HtmlNode::Text(t, _) if t.trim().is_empty())).collect();
    // Parentheses around a part: they grow with it.
    let fence = |n: &HtmlNode| match n { HtmlNode::Element(e) if name(e) == "mo" => Some(text(&e.children).trim().to_string()).filter(|t| t.chars().count() == 1 || t.is_empty()), _ => None };
    let mut out = String::new();
    let mut i = 0;
    while i < list.len() {
        if let Some(open) = fence(list[i]).filter(|t| "([{⟨⌊⌈|‖".contains(t.as_str()) && !t.is_empty()) {
            let same = "|‖".contains(&open);
            let mut deep = 0;
            let end = (i + 1..list.len()).find(|k| match fence(list[*k]) {
                Some(t) if same && t == open => true,
                Some(t) if !same && !t.is_empty() && "([{⟨⌊⌈".contains(t.as_str()) => { deep += 1; false }
                Some(t) if !same && !t.is_empty() && ")]}⟩⌋⌉".contains(t.as_str()) => { if deep == 0 { true } else { deep -= 1; false } }
                _ => false,
            });
            // Lone brace of a "cases": open on the left, nothing on the right.
            let end = end.or((open == "{" && i + 2 == list.len()).then_some(list.len()));
            if let Some(e) = end {
                let shut = list.get(e).and_then(|n| fence(n)).unwrap_or_default();
                let inner: Vec<HtmlNode> = list[i + 1..e].iter().map(|n| (*n).clone()).collect();
                out += &format!("<m:d><m:dPr><m:begChr m:val=\"{}\"/><m:endChr m:val=\"{}\"/></m:dPr><m:e>{}</m:e></m:d>", xml(&open), xml(&shut), math(&inner));
                i = e + 1;
                continue;
            }
        }
        // Large operator: what follows goes inside, as in Word.
        if let HtmlNode::Element(e) = list[i] {
            if let Some((sign, sub, sup, under)) = nary(e) {
                let rest: Vec<HtmlNode> = list[i + 1..].iter().map(|n| (*n).clone()).collect();
                // Up to the next equals sign or line change.
                let stop = rest.iter().position(|n| matches!(fence(n).as_deref(), Some("=" | "≠" | "≤" | "≥" | "<" | ">" | "≈" | "," | ";" | "⇒" | "⇔"))).unwrap_or(rest.len());
                let hide = |k: &str, v: &str| if v.is_empty() { format!("<m:{k}Hide m:val=\"1\"/>") } else { String::new() };
                out += &format!("<m:nary><m:naryPr><m:chr m:val=\"{}\"/><m:limLoc m:val=\"{}\"/>{}{}</m:naryPr><m:sub>{sub}</m:sub><m:sup>{sup}</m:sup><m:e>{}</m:e></m:nary>", xml(&sign), if under { "undOvr" } else { "subSup" }, hide("sub", &sub), hide("sup", &sup), math(&rest[..stop]));
                i += 1 + stop;
                continue;
            }
            out += &one(e);
        } else if let HtmlNode::Text(t, _) = list[i] { out += &mrun(t, false) }
        i += 1;
    }
    out
}

fn parts(e: &HtmlElement) -> Vec<&HtmlElement> {
    e.children.iter().filter_map(|n| match n { HtmlNode::Element(e) => Some(e), _ => None }).collect()
}
fn whole(e: &HtmlElement) -> String {
    if ["mrow", "mstyle", "mpadded"].contains(&name(e).as_str()) { math(&e.children) } else { one(e) }
}

fn nary(e: &HtmlElement) -> Option<(String, String, String, bool)> {
    let sign = |e: &HtmlElement| { let t = text(&e.children).trim().to_string(); (t.chars().count() == 1 && BIG.contains(&t) && ["mo", "mrow", "mi"].contains(&name(e).as_str())).then_some(t) };
    let n = name(e);
    if n == "mo" { return sign(e).map(|s| (s, String::new(), String::new(), false)) }
    let p = parts(e);
    let s = sign(p.first()?)?;
    let get = |k: usize| p.get(k).map(|e| whole(e)).unwrap_or_default();
    Some(match n.as_str() {
        "msub" => (s, get(1), String::new(), false),
        "msup" => (s, String::new(), get(1), false),
        "msubsup" => (s, get(1), get(2), false),
        "munder" => (s, get(1), String::new(), true),
        "mover" => (s, String::new(), get(1), true),
        "munderover" => (s, get(1), get(2), true),
        _ => return None,
    })
}

fn one(e: &HtmlElement) -> String {
    let p = parts(e);
    let get = |k: usize| p.get(k).map(|e| whole(e)).unwrap_or_default();
    match name(e).as_str() {
        "mi" => { let t = text(&e.children); mrun(&t, attr(e, "mathvariant").as_deref() == Some("normal") || t.chars().count() > 1) }
        "mn" | "mo" => mrun(&text(&e.children), true),
        "mtext" => { let t = text(&e.children); if t.is_empty() { math(&e.children) } else { mrun(&t, true) } }
        "mspace" => { let w = attr(e, "width").and_then(|w| w.trim_end_matches("em").parse::<f64>().ok()).unwrap_or(0.0); if w > 0.8 { mrun("\u{2003}", true) } else if w > 0.1 { mrun("\u{2009}", true) } else { String::new() } }
        "mfrac" => format!("<m:f>{}<m:num>{}</m:num><m:den>{}</m:den></m:f>", if attr(e, "linethickness").is_some_and(|l| l.starts_with('0')) { "<m:fPr><m:type m:val=\"noBar\"/></m:fPr>" } else { "" }, get(0), get(1)),
        "msqrt" => format!("<m:rad><m:radPr><m:degHide m:val=\"1\"/></m:radPr><m:deg/><m:e>{}</m:e></m:rad>", math(&e.children)),
        "mroot" => format!("<m:rad><m:deg>{}</m:deg><m:e>{}</m:e></m:rad>", get(1), get(0)),
        "msup" => format!("<m:sSup><m:e>{}</m:e><m:sup>{}</m:sup></m:sSup>", get(0), get(1)),
        "msub" => format!("<m:sSub><m:e>{}</m:e><m:sub>{}</m:sub></m:sSub>", get(0), get(1)),
        "msubsup" => format!("<m:sSubSup><m:e>{}</m:e><m:sub>{}</m:sub><m:sup>{}</m:sup></m:sSubSup>", get(0), get(1), get(2)),
        "mover" => {
            let sign = p.get(1).map(|x| text(&x.children).trim().to_string()).unwrap_or_default();
            // Accents: Word expects the sign that combines with the letter.
            let acc = match sign.as_str() { "^" | "ˆ" | "\u{302}" => "\u{302}", "~" | "˜" | "\u{303}" | "∼" => "\u{303}", "→" | "\u{20d7}" => "\u{20d7}", "˙" | "." | "\u{307}" => "\u{307}", "¨" | "\u{308}" => "\u{308}", "ˇ" | "\u{30c}" => "\u{30c}", "´" | "\u{301}" => "\u{301}", "`" | "\u{300}" => "\u{300}", "˘" | "\u{306}" => "\u{306}", _ => "" };
            if !acc.is_empty() { return format!("<m:acc><m:accPr><m:chr m:val=\"{acc}\"/></m:accPr><m:e>{}</m:e></m:acc>", get(0)) }
            if ["¯", "‾", "_", "\u{304}", "\u{305}", "―", "─"].contains(&sign.as_str()) { return format!("<m:bar><m:barPr><m:pos m:val=\"top\"/></m:barPr><m:e>{}</m:e></m:bar>", get(0)) }
            if sign == "⏞" { return format!("<m:groupChr><m:groupChrPr><m:chr m:val=\"⏞\"/><m:pos m:val=\"top\"/><m:vertJc m:val=\"bot\"/></m:groupChrPr><m:e>{}</m:e></m:groupChr>", get(0)) }
            format!("<m:limUpp><m:e>{}</m:e><m:lim>{}</m:lim></m:limUpp>", get(0), get(1))
        }
        "munder" => {
            let sign = p.get(1).map(|x| text(&x.children).trim().to_string()).unwrap_or_default();
            if ["_", "‾", "¯", "\u{332}", "―", "─"].contains(&sign.as_str()) { return format!("<m:bar><m:barPr><m:pos m:val=\"bot\"/></m:barPr><m:e>{}</m:e></m:bar>", get(0)) }
            if sign == "⏟" { return format!("<m:groupChr><m:groupChrPr><m:chr m:val=\"⏟\"/></m:groupChrPr><m:e>{}</m:e></m:groupChr>", get(0)) }
            format!("<m:limLow><m:e>{}</m:e><m:lim>{}</m:lim></m:limLow>", get(0), get(1))
        }
        "munderover" => format!("<m:limUpp><m:e><m:limLow><m:e>{}</m:e><m:lim>{}</m:lim></m:limLow></m:e><m:lim>{}</m:lim></m:limUpp>", get(0), get(1), get(2)),
        "mtable" => {
            let rows: Vec<Vec<String>> = p.iter().map(|r| parts(r).iter().map(|c| math(&c.children)).collect()).collect();
            let cols = rows.iter().map(Vec::len).max().unwrap_or(1).max(1);
            let kind = attr(e, "class").unwrap_or_default();
            if kind.contains("multiline") || kind.contains("cases") || kind.contains("aligned") {
                // Aligned lines, as in Word: "&" marks the alignment.
                return format!("<m:eqArr>{}</m:eqArr>", rows.iter().map(|r| format!("<m:e>{}</m:e>", r.iter().filter(|c| !c.is_empty()).cloned().collect::<Vec<_>>().join(&mrun("&", true)))).collect::<String>());
            }
            format!("<m:m><m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val=\"{cols}\"/><m:mcJc m:val=\"center\"/></m:mcPr></m:mc></m:mcs></m:mPr>{}</m:m>", rows.iter().map(|r| format!("<m:mr>{}</m:mr>", (0..cols).map(|k| format!("<m:e>{}</m:e>", r.get(k).map(String::as_str).unwrap_or(""))).collect::<String>())).collect::<String>())
        }
        "mphantom" => format!("<m:phant><m:phantPr><m:show m:val=\"0\"/></m:phantPr><m:e>{}</m:e></m:phant>", math(&e.children)),
        "menclose" => format!("<m:borderBox><m:e>{}</m:e></m:borderBox>", math(&e.children)),
        _ => math(&e.children),
    }
}

const NS: &str = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" xmlns:m=\"http://schemas.openxmlformats.org/officeDocument/2006/math\" xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\"";

/// Body text of the document (points): it goes into Word's "Normal" style.
struct Base { font: String, size: f64, justify: bool, after: f64, line: f64 }

/// Spacing of most paragraphs: "j|leading|spacing|…" recorded by dom.rs.
fn base(root: &HtmlElement, page: &super::dom::Page) -> Base {
    let mut l = vec![];
    find(&root.children, &|e| name(e) == "p" && attr(e, "class").as_deref() == Some("par"), &mut l);
    let mut n: std::collections::BTreeMap<String, usize> = Default::default();
    for p in l { *n.entry(attr(p, "style").unwrap_or_default().split('|').take(3).collect::<Vec<_>>().join("|")).or_default() += 1 }
    let top = n.into_iter().max_by_key(|x| x.1).map(|x| x.0).unwrap_or_default();
    let v: Vec<&str> = top.split('|').collect();
    let size = page.size.clamp(4.0, 60.0);
    let get = |k: usize, d: f64| v.get(k).and_then(|x| x.parse::<f64>().ok()).unwrap_or(d);
    let (lead, space) = (get(1, size * 0.65), get(2, size * 1.2));
    // Same rule as the import, the other way round (style_file, mod.rs).
    Base { font: if page.font.is_empty() || built_in(&page.font) { "Calibri".into() } else { page.font.clone() }, size, justify: v.first() == Some(&"j"), after: (space - lead).clamp(0.0, 200.0), line: ((lead / size + 0.7) / 1.2).clamp(0.6, 4.0) }
}

fn styles(lang: &str, numbered: Option<usize>, dress: &[Option<Dress>; 6], title: Option<&Dress>, base: Option<&Base>) -> String {
    let par = |id: &str, name: &str, ppr: &str, rpr: &str| format!("<w:style w:type=\"paragraph\" w:styleId=\"{id}\"><w:name w:val=\"{name}\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:qFormat/><w:pPr>{ppr}</w:pPr><w:rPr>{rpr}</w:rPr></w:style>");
    let blue = "<w:color w:val=\"1F5F8B\"/>";
    let (font, size, after, line, just) = base.map_or((face("Calibri"), 22, 140, 269, ""), |b| (face(&b.font), half(b.size), twips(b.after), (b.line * 240.0).round() as i64, if b.justify { "<w:pPr><w:jc w:val=\"both\"/></w:pPr>" } else { "" }));
    let scale = base.map_or(1.0, |b| b.size / 11.0);
    let mut s = format!("{HEAD}<w:styles {NS}><w:docDefaults><w:rPrDefault><w:rPr>{font}<w:sz w:val=\"{size}\"/><w:lang w:val=\"{lang}\"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after=\"{after}\" w:line=\"{line}\" w:lineRule=\"auto\"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:name w:val=\"Normal\"/><w:qFormat/>{just}</w:style><w:style w:type=\"character\" w:default=\"1\" w:styleId=\"DefaultParagraphFont\"><w:name w:val=\"Default Paragraph Font\"/></w:style>");
    s += &par("Title", "Title", "<w:spacing w:after=\"200\" w:line=\"240\" w:lineRule=\"auto\"/>", &title.filter(|t| t.looked()).map_or_else(|| format!("<w:b/>{blue}<w:sz w:val=\"48\"/>"), |t| t.letters(scale)));
    let letters = |k: usize| dress[k].as_ref().filter(|d| base.is_some() && (d.size.is_some() || d.bold || d.italic || d.font.is_some())).map(|d| d.letters(scale)).unwrap_or_else(|| format!("<w:b/>{}{}<w:sz w:val=\"{}\"/>", if k > 3 { "<w:i/>" } else { "" }, dress[k].as_ref().and_then(|d| d.color.as_ref()).map_or(blue.to_string(), |c| format!("<w:color w:val=\"{}\"/>", c.to_uppercase())), [32, 26, 23, 22, 22, 22][k]));
    for k in 0..6 {
        s += &par(&format!("Heading{}", k + 1), &format!("heading {}", k + 1), &format!("<w:keepNext/><w:keepLines/>{}{}<w:spacing w:before=\"{}\" w:after=\"100\"/><w:outlineLvl w:val=\"{k}\"/>", numbered.map(|n| format!("<w:numPr><w:ilvl w:val=\"{k}\"/><w:numId w:val=\"{n}\"/></w:numPr>")).unwrap_or_default(), dress[k].as_ref().map(edges).unwrap_or_default(), [360, 280, 220, 180, 160, 160][k]), &letters(k));
    }
    s += &par("Caption", "caption", "<w:spacing w:before=\"60\" w:after=\"240\"/><w:jc w:val=\"center\"/>", "<w:color w:val=\"555555\"/><w:sz w:val=\"19\"/>");
    s += &par("Quote", "Quote", "<w:ind w:left=\"567\" w:right=\"567\"/>", "<w:i/><w:color w:val=\"444444\"/>");
    s += &par("Code", "Code", "<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"F3F5F7\"/><w:spacing w:line=\"240\" w:lineRule=\"auto\"/>", "<w:rFonts w:ascii=\"Consolas\" w:hAnsi=\"Consolas\" w:cs=\"Consolas\"/><w:noProof/><w:sz w:val=\"19\"/>");
    s += &par("Bibliography", "Bibliography", "<w:ind w:left=\"425\" w:hanging=\"425\"/>", "");
    s += &par("TableText", "Table Text", "<w:spacing w:before=\"40\" w:after=\"40\" w:line=\"240\" w:lineRule=\"auto\"/>", "");
    s += &par("TOCHeading", "TOC Heading", "<w:keepNext/><w:spacing w:before=\"240\" w:after=\"100\"/>", &letters(0)); // a heading of level 1 for Typst
    for k in 0..3 { s += &par(&format!("TOC{}", k + 1), &format!("toc {}", k + 1), &format!("<w:tabs><w:tab w:val=\"right\" w:leader=\"dot\" w:pos=\"9060\"/></w:tabs><w:spacing w:after=\"60\"/><w:ind w:left=\"{}\"/>", k * 240), "") }
    s += &par("FootnoteText", "footnote text", "<w:spacing w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/>", "<w:sz w:val=\"18\"/>");
    s += "<w:style w:type=\"character\" w:styleId=\"FootnoteReference\"><w:name w:val=\"footnote reference\"/><w:rPr><w:vertAlign w:val=\"superscript\"/></w:rPr></w:style><w:style w:type=\"character\" w:styleId=\"Hyperlink\"><w:name w:val=\"Hyperlink\"/><w:rPr><w:color w:val=\"0563C1\"/><w:u w:val=\"single\"/></w:rPr></w:style><w:style w:type=\"character\" w:styleId=\"CodeChar\"><w:name w:val=\"Code Char\"/><w:rPr><w:rFonts w:ascii=\"Consolas\" w:hAnsi=\"Consolas\" w:cs=\"Consolas\"/><w:noProof/><w:sz w:val=\"20\"/></w:rPr></w:style>";
    s += "<w:style w:type=\"table\" w:default=\"1\" w:styleId=\"TableNormal\"><w:name w:val=\"Normal Table\"/><w:tblPr><w:tblInd w:w=\"0\" w:type=\"dxa\"/><w:tblCellMar><w:top w:w=\"0\" w:type=\"dxa\"/><w:left w:w=\"108\" w:type=\"dxa\"/><w:bottom w:w=\"0\" w:type=\"dxa\"/><w:right w:w=\"108\" w:type=\"dxa\"/></w:tblCellMar></w:tblPr></w:style><w:style w:type=\"table\" w:customStyle=\"1\" w:styleId=\"TyphivTable\"><w:name w:val=\"Typhiv\"/><w:basedOn w:val=\"TableNormal\"/></w:style><w:style w:type=\"table\" w:customStyle=\"1\" w:styleId=\"TyphivGrid\"><w:name w:val=\"Typhiv grille\"/><w:basedOn w:val=\"TableNormal\"/><w:tblPr><w:tblCellMar><w:left w:w=\"0\" w:type=\"dxa\"/><w:right w:w=\"120\" w:type=\"dxa\"/></w:tblCellMar></w:tblPr></w:style></w:styles>";
    s
}

/// `model`: Word file whose styles, headers and margins are reused.
pub fn export_docx(req: &CompileRequest, dest: &Path, lang: &str, model: Option<&Path>) -> Result<Exported> {
    // Read first: an unreadable template is reported before compiling.
    let model = model.map(super::docx_model::Model::open).transpose()?;
    let (doc, mut page) = tree(req)?;
    let margin = 70.9f64.min(page.width * 0.12);
    let paper = page.fill.clone().filter(|_| model.is_none());
    let first = Look { pale: paper.as_deref().is_some_and(|c| !light(c)), ..Default::default() };
    let mut w = Word { body: String::new(), runs: String::new(), par: Par::default(), heading: vec![], media: vec![], rels: vec![], lists: vec![], letters: vec![], pattern: None, nested: 0, equation: String::new(), marks: HashMap::new(), pending: vec![], notes: vec![], width: page.width - 2.0 * margin, height: (page.height - 2.0 * margin - 40.0).max(60.0), equations: 0, scheme: None, counts: vec![], strip: String::new(), auto: None, caption: None, captions: HashMap::new(), dress: Default::default(), now: Dress::default(), scale: (page.size / 11.0).clamp(0.3, 6.0), plain: "", tabs: vec![], here: 0.0, followed: false, safe: 0, sect: None, refs: String::new(), deep: 0, fonts: page.fonts.clone(), title: None, drawn: None, lean: None, wall: None, places: std::mem::take(&mut page.places) };
    if let Some(m) = &model { (w.width, w.height, w.scale, w.plain) = (m.width, m.height, m.size / 11.0, super::docx_model::BODY) }
    let root = doc.root();
    // Margins, header and footer of the document. A Word template brings its own.
    let mut placed = vec![];
    find(&root.children, &|e| matches!(attr(e, "class").as_deref(), Some("par" | "tbl")), &mut placed);
    let start = placed.first().and_then(|e| Sect::read(attr(e, "style")?.rsplit('#').next()?, (page.width, page.height))).filter(|_| model.is_none());
    let mut bands: Vec<(&str, String)> = vec![];
    let mut numbered = true;
    if let Some((sect, flags)) = start {
        let (sect, flags) = (Sect { w: if (sect.w - page.width).abs() > 1.0 { page.width } else { sect.w }, h: if (sect.h - page.height).abs() > 1.0 { page.height } else { sect.h }, ..sect }, flags);
        (w.width, w.height) = (sect.room(), (sect.h - sect.m[0] - sect.m[2] - 40.0).max(60.0));
        w.refs = "<w:footerReference w:type=\"default\" r:id=\"rFoot\"/>".into();
        let mut heads = vec![];
        find(&root.children, &|e| name(e) == "h2", &mut heads);
        let heads: Vec<String> = heads.iter().map(|h| plain(&h.children).trim().to_string()).filter(|h| !h.is_empty()).collect();
        let f: Vec<char> = flags.chars().collect();
        let flag = |k: usize| f.get(k).copied().unwrap_or('n');
        numbered = false;
        for (k, tag) in [(0, "header"), (1, "footer")] {
            let top = k == 0;
            if flag(k) == 'n' || flag(k) == 'a' && flag(2) != 'y' { continue }
            let limit = if top { sect.m[0] } else { sect.h - sect.m[2] };
            let all: Vec<(usize, Band)> = page.sheets.iter().map(|s| (s.number, band(s, limit, top, &sect))).collect();
            let Some(first) = all.first() else { continue };
            if page.sheets.iter().any(|s| s.pictures.iter().any(|y| if top { *y < limit * 0.8 } else { *y > limit })) { w.note("header_image") }
            // The second page tells the usual one; the first may be a cover.
            let usual = all.get(1).unwrap_or(first);
            let running = all.len() > 2 && all[1].1.shape(all[1].0) != all[2].1.shape(all[2].0);
            let total = (page.count > 2).then_some(page.count);
            let code = usual.1.code(usual.0, total, running.then_some(&heads[..]), page.size, top);
            let apart = all.len() > 1 && first.1.shape(first.0) != usual.1.shape(usual.0) && (first.1.lines.is_empty() || all.len() > 2 && !running);
            if usual.1.lines.is_empty() && first.1.lines.is_empty() { continue }
            if top { w.refs = format!("<w:headerReference w:type=\"default\" r:id=\"rHead\"/>{}", w.refs) }
            bands.push((if top { "header1" } else { "footer1" }, code));
            if apart {
                bands.push((if top { "header2" } else { "footer2" }, first.1.code(first.0, total, None, page.size, top)));
                w.refs += &format!("<w:{tag}Reference w:type=\"first\" r:id=\"{}\"/>", if top { "rHead2" } else { "rFoot2" });
            }
        }
        if bands.iter().any(|b| b.0.ends_with('2')) {
            // Word then uses the "first page" of both: the one that does not change is repeated.
            for (one, two, tag, id) in [("header1", "header2", "header", "rHead2"), ("footer1", "footer2", "footer", "rFoot2")] {
                if bands.iter().any(|b| b.0 == two) { continue }
                if let Some(c) = bands.iter().find(|b| b.0 == one).map(|b| b.1.clone()) { bands.push((two, c)); w.refs += &format!("<w:{tag}Reference w:type=\"first\" r:id=\"{id}\"/>") }
            }
            w.refs += "<w:titlePg/>";
        }
        w.sect = Some(sect);
    }
    let base = model.is_none().then(|| base(root, &page));
    let mut bodies = vec![];
    find(std::slice::from_ref(doc.root_node()), &|e| name(e) == "body", &mut bodies);
    w.nodes(bodies.first().map(|b| &b.children[..]).unwrap_or(&root.children), &first, false);
    w.flush();
    if !w.pending.is_empty() { w.runs = "<w:r/>".into(); w.flush() }
    let main = std::mem::take(&mut w.body);
    let last_sect = w.sect_code();
    w.sect = None;

    // Footnotes: in document order.
    let mut ends = vec![];
    find(&root.children, &|e| attr(e, "role").as_deref() == Some("doc-endnotes"), &mut ends);
    let mut foot = String::new();
    let mut n = 0;
    for s in ends {
        let mut lis = vec![];
        find(&s.children, &|e| name(e) == "li", &mut lis);
        for li in lis {
            n += 1;
            w.par = Par { style: "FootnoteText", ..Default::default() };
            w.runs = "<w:r><w:rPr><w:rStyle w:val=\"FootnoteReference\"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space=\"preserve\"> </w:t></w:r>".into();
            for c in &li.children { w.unwrapped(c, &Look::default()) }
            w.flush();
            foot += &format!("<w:footnote w:id=\"{n}\">{}</w:footnote>", std::mem::take(&mut w.body));
        }
    }
    let full = match doc.root().attrs.0.iter().find(|(a, _)| a.resolve().as_str() == "lang").map(|(_, v)| v.to_string()).unwrap_or_else(|| lang.into()).as_str() { "fr" => "fr-FR", "de" => "de-DE", "en" => "en-GB", "it" => "it-IT", "es" => "es-ES", "pt" => "pt-PT", "nl" => "nl-NL", _ => "fr-FR" };
    let tw = twips;
    let sect = if !last_sect.is_empty() { last_sect } else { format!("<w:sectPr><w:footerReference w:type=\"default\" r:id=\"rFoot\"/><w:pgSz w:w=\"{}\" w:h=\"{}\"{}/><w:pgMar w:top=\"{m}\" w:right=\"{m}\" w:bottom=\"{m}\" w:left=\"{m}\" w:header=\"500\" w:footer=\"500\" w:gutter=\"0\"/></w:sectPr>", tw(page.width), tw(page.height), if page.width > page.height { " w:orient=\"landscape\"" } else { "" }, m = tw(margin)) };
    let bullets: String = (0..9).map(|k| format!("<w:lvl w:ilvl=\"{k}\"><w:start w:val=\"1\"/><w:numFmt w:val=\"bullet\"/><w:lvlText w:val=\"{}\"/><w:lvlJc w:val=\"left\"/><w:pPr><w:ind w:left=\"{}\" w:hanging=\"360\"/></w:pPr></w:lvl>", ["•", "–", "▪"][k % 3], 720 + 360 * k)).collect();
    // Without a setting, Typst numbers every level "1.".
    let digits: String = (0..9).map(|k| format!("<w:lvl w:ilvl=\"{k}\"><w:start w:val=\"1\"/><w:numFmt w:val=\"decimal\"/><w:lvlText w:val=\"%{}.\"/><w:lvlJc w:val=\"left\"/><w:pPr><w:ind w:left=\"{}\" w:hanging=\"360\"/></w:pPr></w:lvl>", k + 1, 720 + 360 * k)).collect();
    // One definition per way of numbering, after the three usual ones.
    let mut ways: Vec<(&'static str, String)> = vec![];
    for (_, k, t) in &w.letters { if !ways.iter().any(|x| x.0 == *k && x.1 == *t) { ways.push((k, t.clone())) } }
    let way = |num: usize| w.letters.iter().find(|l| l.0 == num).and_then(|l| ways.iter().position(|x| x.0 == l.1 && x.1 == l.2)).map_or(2, |k| k + 4);
    let lettered: String = ways.iter().enumerate().map(|(k, (f, t))| format!("<w:abstractNum w:abstractNumId=\"{}\"><w:multiLevelType w:val=\"hybridMultilevel\"/>{}</w:abstractNum>", k + 4, (0..9).map(|l| format!("<w:lvl w:ilvl=\"{l}\"><w:start w:val=\"1\"/><w:numFmt w:val=\"{f}\"/><w:lvlText w:val=\"{}\"/><w:lvlJc w:val=\"left\"/><w:pPr><w:ind w:left=\"{}\" w:hanging=\"360\"/></w:pPr></w:lvl>", xml(&t.replacen('%', &format!("%{}", l + 1), 1)), 720 + 360 * l)).collect::<String>())).collect();
    let nums: String = w.lists.iter().enumerate().map(|(k, s)| format!("<w:num w:numId=\"{}\"><w:abstractNumId w:val=\"{}\"/>{}</w:num>", k + 2, way(k + 2), (0..9).map(|l| format!("<w:lvlOverride w:ilvl=\"{l}\"><w:startOverride w:val=\"{s}\"/></w:lvlOverride>")).collect::<String>())).collect();
    let (outline, nums) = match &w.scheme {
        Some(p) => {
            let last = p.pieces.len() - 1;
            let lvl: String = (0..9).map(|k| {
                let text: String = (0..=k).map(|j| { let q = if j > last { last } else { j }; let sep = if j > last && p.pieces[q].0.is_empty() { &p.suffix } else { &p.pieces[q].0 }; format!("{sep}%{}", j + 1) }).collect();
                let style = if k < 6 { format!("<w:pStyle w:val=\"Heading{}\"/>", k + 1) } else { String::new() };
                format!("<w:lvl w:ilvl=\"{k}\"><w:start w:val=\"1\"/><w:numFmt w:val=\"{}\"/>{style}<w:suff w:val=\"space\"/><w:lvlText w:val=\"{}\"/><w:lvlJc w:val=\"left\"/><w:pPr><w:ind w:left=\"0\" w:firstLine=\"0\"/></w:pPr></w:lvl>", p.pieces[k.min(last)].1.shorthand().and_then(kind).unwrap_or("decimal"), xml(&format!("{text}{}", p.suffix)))
            }).collect();
            (format!("<w:abstractNum w:abstractNumId=\"3\"><w:multiLevelType w:val=\"multilevel\"/>{lvl}</w:abstractNum>"), format!("{nums}<w:num w:numId=\"{}\"><w:abstractNumId w:val=\"3\"/></w:num>", w.lists.len() + 2))
        }
        None => (String::new(), nums),
    };
    const R: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    let links = w.rels.iter().enumerate().map(|(k, r)| format!("<Relationship Id=\"rLink{}\" Type=\"{R}/hyperlink\" Target=\"{}\" TargetMode=\"External\"/>", k + 1, xml(&r.0))).collect::<String>();
    let images = w.media.iter().enumerate().map(|(k, m)| format!("<Relationship Id=\"rImg{}\" Type=\"{R}/image\" Target=\"media/{}\"/>", k + 1, m.0)).collect::<String>();
    let rels = |x: &str| format!("{HEAD}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">{x}</Relationships>").into_bytes();
    let types = [("document", "document.main"), ("styles", "styles"), ("numbering", "numbering"), ("footnotes", "footnotes"), ("footer1", "footer"), ("settings", "settings")].into_iter().chain(bands.iter().filter(|b| b.0 != "footer1").map(|b| (b.0, &b.0[..6]))).collect::<Vec<_>>().iter().map(|(f, t)| format!("<Override PartName=\"/word/{f}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.{t}+xml\"/>")).collect::<String>();
    let mut titles = vec![];
    find(&root.children, &|e| name(e) == "title", &mut titles);
    let title = titles.first().map(|t| text(&t.children)).unwrap_or_default();
    let mut metas = vec![];
    find(&root.children, &|e| name(e) == "meta" && attr(e, "name").as_deref() == Some("authors"), &mut metas);
    let author = metas.first().and_then(|m| attr(m, "content")).unwrap_or_default();
    let mut parts: Vec<(String, Vec<u8>)> = vec![
        ("[Content_Types].xml".into(), format!("{HEAD}<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Default Extension=\"png\" ContentType=\"image/png\"/><Default Extension=\"jpg\" ContentType=\"image/jpeg\"/><Default Extension=\"gif\" ContentType=\"image/gif\"/><Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/>{types}</Types>").into_bytes()),
        ("_rels/.rels".into(), rels(&format!("<Relationship Id=\"rId1\" Type=\"{R}/officeDocument\" Target=\"word/document.xml\"/><Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties\" Target=\"docProps/core.xml\"/>"))),
        ("docProps/core.xml".into(), core(&title, &author)),
        ("word/document.xml".into(), format!("{HEAD}<w:document {NS}>{}<w:body>{main}{sect}</w:body></w:document>", paper.as_ref().map(|c| format!("<w:background w:color=\"{}\"/>", c.to_uppercase())).unwrap_or_default()).into_bytes()),
        ("word/_rels/document.xml.rels".into(), rels(&format!("{}{links}{images}", [("rStyle", "styles", "styles"), ("rNum", "numbering", "numbering"), ("rNote", "footnotes", "footnotes"), ("rFoot", "footer", "footer1"), ("rSet", "settings", "settings")].into_iter().chain(bands.iter().filter(|b| b.0 != "footer1").map(|b| (match b.0 { "header1" => "rHead", "header2" => "rHead2", _ => "rFoot2" }, &b.0[..6], b.0))).collect::<Vec<_>>().iter().map(|(i, t, f)| format!("<Relationship Id=\"{i}\" Type=\"{R}/{t}\" Target=\"{f}.xml\"/>")).collect::<String>()))),
        ("word/_rels/footnotes.xml.rels".into(), rels(&format!("{links}{images}"))),
        ("word/styles.xml".into(), styles(full, w.scheme.as_ref().map(|_| w.lists.len() + 2), &w.dress, w.title.as_ref(), base.as_ref()).replace("w:pos=\"9060\"", &format!("w:pos=\"{}\"", twips(w.width))).into_bytes()),
        ("word/settings.xml".into(), format!("{HEAD}<w:settings {NS}>{}<w:footnotePr><w:footnote w:id=\"-1\"/><w:footnote w:id=\"0\"/></w:footnotePr><w:compat><w:doNotExpandShiftReturn/><w:compatSetting w:name=\"compatibilityMode\" w:uri=\"http://schemas.microsoft.com/office/word\" w:val=\"15\"/></w:compat></w:settings>", if paper.is_some() { "<w:displayBackgroundShape/>" } else { "" }).into_bytes()),
        ("word/numbering.xml".into(), format!("{HEAD}<w:numbering {NS}><w:abstractNum w:abstractNumId=\"1\"><w:multiLevelType w:val=\"hybridMultilevel\"/>{bullets}</w:abstractNum><w:abstractNum w:abstractNumId=\"2\"><w:multiLevelType w:val=\"hybridMultilevel\"/>{digits}</w:abstractNum>{outline}{lettered}<w:num w:numId=\"1\"><w:abstractNumId w:val=\"1\"/></w:num>{nums}</w:numbering>").into_bytes()),
        ("word/footnotes.xml".into(), format!("{HEAD}<w:footnotes {NS}><w:footnote w:type=\"separator\" w:id=\"-1\"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type=\"continuationSeparator\" w:id=\"0\"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>{foot}</w:footnotes>").into_bytes()),
        ("word/footer1.xml".into(), if !numbered { format!("{HEAD}<w:ftr {NS}>{}</w:ftr>", bands.iter().find(|b| b.0 == "footer1").map_or("<w:p/>", |b| &b.1)).into_bytes() } else { format!("{HEAD}<w:ftr {NS}><w:p><w:pPr><w:jc w:val=\"center\"/></w:pPr><w:r><w:fldChar w:fldCharType=\"begin\"/></w:r><w:r><w:instrText xml:space=\"preserve\"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType=\"separate\"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType=\"end\"/></w:r></w:p></w:ftr>").into_bytes() }),
    ];
    for (n, code) in bands.iter().filter(|b| b.0 != "footer1") {
        let tag = if n.starts_with("header") { "hdr" } else { "ftr" };
        parts.push((format!("word/{n}.xml"), format!("{HEAD}<w:{tag} {NS}>{code}</w:{tag}>").into_bytes()));
    }
    for (n, b) in std::mem::take(&mut w.media) { parts.push((format!("word/media/{n}"), b)) }
    let mut notes = std::mem::take(&mut w.notes);
    if let Some(m) = model {
        if !m.has_headings() { notes.push(("model_headings".into(), 1)) }
        parts = m.dress(parts, full, w.scheme.is_some())?;
    }
    let bytes = save(dest, parts, vec![])?;
    Ok(Exported { file: dest.to_string_lossy().into_owned(), bytes, count: w.equations, notes })
}
