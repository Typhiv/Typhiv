//! Word → Typst: headings, lists, tables, images, notes, formulas, headers. The layout goes into `style.typ`.
use std::collections::{BTreeMap, HashMap, HashSet};

use super::office::*;
use super::docx_table::{self as dt, Edges, Line, Part, Spot};
use super::typ::{self, Cell, Fmt, Piece, Table};
use super::{Imported, Look, Pictures};
use crate::error::{Error, Result};

#[derive(Default, Clone, Debug)]
struct RunStyle {
    fmt: Fmt,
    font: Option<String>,
}

#[derive(Default, Clone, Debug)]
struct Style {
    name: String,
    based: Option<String>,
    paragraph: bool,
    default: bool,
    outline: Option<usize>,
    num: Option<(String, usize)>,
    align: Option<String>,
    after: Option<f64>,
    before: Option<f64>,
    line: Option<f64>,
    /// Paragraph background.
    fill: Option<String>,
    /// Settings written in this style (without the inherited ones).
    run: Vec<(&'static str, String)>,
    ind: Ind,
    tabs: Vec<Stop>,
    /// No space between two paragraphs of this style.
    contextual: bool,
    edges: Edges,
    /// Table style: whole table, then first row, banded rows…
    whole: Part,
    parts: HashMap<String, Part>,
}

/// Indents in points; `first` is negative for a hanging indent.
#[derive(Default, Clone, Copy, Debug)]
struct Ind { left: Option<f64>, right: Option<f64>, first: Option<f64> }

fn indents(ppr: Node<'_, '_>) -> Ind {
    let Some(i) = child(ppr, "ind") else { return Ind::default() };
    let v = |k: &str| float(at(i, k)).map(|v| (v / TWIP).clamp(-500.0, 500.0));
    Ind { left: v("left").or_else(|| v("start")), right: v("right").or_else(|| v("end")), first: v("hanging").map(|h| -h).or_else(|| v("firstLine")) }
}

/// Tab stop: place in points, side ("left", "right", "center"; "clear": removed), dots before it.
#[derive(Clone, Debug)]
struct Stop { at: f64, side: String, fill: Option<&'static str> }

fn stops(ppr: Node<'_, '_>) -> Vec<Stop> {
    child(ppr, "tabs").map(|t| kids(t, "tab").filter_map(|s| Some(Stop {
        at: float(at(s, "pos"))? / TWIP,
        side: match at(s, "val").unwrap_or("left") { "right" | "end" | "decimal" => "right", "center" => "center", "clear" => "clear", "bar" => return None, _ => "left" }.into(),
        fill: match at(s, "leader") { Some("dot" | "middleDot") => Some("."), Some("hyphen") => Some("-"), Some("underscore" | "heavy") => Some("\\_"), _ => None },
    })).collect()).unwrap_or_default()
}

/// Layout of a paragraph that Typst does not get from the document's settings (points).
#[derive(Default, Clone, Debug, PartialEq)]
struct Shape {
    left: f64,
    right: f64,
    hang: f64,
    first: f64,
    /// No space after it: an address, one line under the other.
    tight: bool,
    before: f64,
    /// Written big and bold by hand, without a heading style: (size × 10, colour, text without this formatting).
    loud: Option<(i64, Option<String>, String)>,
}

/// Marks left in the text until the whole document is read: a reference may come before what it points to.
/// "REF name MID kind MID shown text END", and "LABEL name END".
const REF: char = '\u{E100}';
const MID: char = '\u{E101}';
const END: char = '\u{E102}';
const LABEL: char = '\u{E103}';

#[derive(Clone, Debug)]
struct Level {
    kind: String,
    text: String,
    start: usize,
}

enum Block {
    Heading(usize, String),
    Para(String, Option<String>, Shape),
    /// Empty paragraph, with its height in points; `true`: a space of an exact height, meant as such.
    Blank(f64, bool),
    Title(String),
    Subtitle(String),
    Quote(String),
    /// Level, written bullet or number, content, source list, number format.
    Item { level: usize, sign: String, body: String, list: String, shape: Option<String> },
    /// Image, and its side if it is not on the left.
    Picture(String, Option<String>),
    Table(String, Option<String>),
    Caption(String),
    Math(String),
    Code(String),
    /// Text on a coloured background or in a frame (settings of `block`); several in a row become one.
    Shade(String, String),
    /// Line of a code block.
    Mono(String),
    Break(&'static str),
}

struct Reader<'p> {
    pack: &'p mut Package,
    styles: HashMap<String, Style>,
    base: Vec<(&'static str, String)>,
    theme: Theme,
    levels: HashMap<String, BTreeMap<usize, Level>>,
    counters: HashMap<(String, usize), usize>,
    rels: HashMap<String, Rel>,
    foot: HashMap<String, String>,
    end: HashMap<String, String>,
    pics: Pictures,
    /// Open fields (page number, table of contents…): instruction read, then displayed result.
    fields: Vec<Field>,
    toc: bool,
    room: f64,
    default_style: Option<String>,
    notes: HashMap<&'static str, usize>,
    in_header: bool,
    /// Page (width, height, margins, columns) of the current section.
    section: usize,
    sections: Vec<Page>,
    /// Header and footer of each section.
    bands: Vec<[Option<String>; 2]>,
    /// Columns that start in the middle of a page: from which block, how many.
    wrap: Option<(usize, usize)>,
    /// Columns of the page itself.
    page_cols: usize,
    aside: Vec<Block>,
    /// Typhiv's layout instead of the file's.
    clean: bool,
    /// Look given to the cell being read by the table style.
    cell: Vec<(&'static str, String)>,
    in_cell: usize,
    /// Space after a normal paragraph, line height, body size.
    after: f64,
    line: f64,
    size: f64,
    /// Bookmarks met since the last paragraph, then where they lead: name → label.
    marks: Vec<String>,
    /// Bookmarks written before a table: they are for the caption that follows it.
    held: Vec<String>,
    targets: HashMap<String, String>,
    labels: HashSet<String>,
    /// Labels given to figures, tables, equations.
    counts: [usize; 3],
    /// Large first letter, waiting for its paragraph.
    drop: String,
    toc_head: bool,
    /// Links inside links: a field only takes back the text of its own level.
    depth: usize,
    /// Captions above, below the tables.
    captions: [usize; 2],
    /// Word written before the number of a figure, of a table.
    words: [Option<String>; 2],
    /// First title and subtitle: written in the middle?
    centred: [Option<bool>; 2],
}

#[derive(Default)]
struct Field {
    code: String,
    shown: bool,
    hide: bool,
    seq: bool,
    /// Cross-reference: bookmark, kind, where its text starts, at which level.
    to: Option<(String, char, usize, usize)>,
}

#[derive(Clone, PartialEq, Debug)]
struct Page {
    w: f64,
    h: f64,
    /// Top, right, bottom, left.
    m: [f64; 4],
    cols: usize,
    kind: String,
}

fn on(n: Node<'_, '_>) -> bool {
    !matches!(at(n, "val"), Some("0" | "false" | "none" | "off"))
}

fn run_props(pr: Node<'_, '_>) -> Vec<(&'static str, String)> {
    let mut out = vec![];
    for p in pr.children().filter(Node::is_element) {
        let v = at(p, "val").unwrap_or_default();
        let flag = |k: &'static str| (k, if on(p) { "1".to_string() } else { String::new() });
        match p.tag_name().name() {
            "b" => out.push(flag("bold")),
            "i" => out.push(flag("italic")),
            "u" => out.push(flag("under")),
            "strike" | "dstrike" => out.push(flag("strike")),
            "smallCaps" => out.push(flag("caps")),
            "caps" => out.push(flag("upper")),
            "vertAlign" => out.push(("vert", v.to_string())),
            "color" => out.push(("color", hex(v).filter(|c| c != "000000").unwrap_or_default())),
            "highlight" => out.push(("mark", highlight(v).to_string())),
            "shd" => {
                let f = at(p, "fill").and_then(hex).filter(|f| f != "ffffff").unwrap_or_default();
                if !f.is_empty() { out.push(("mark", f)) }
            }
            "sz" => out.push(("size", v.to_string())),
            "vanish" => out.push(flag("hidden")),
            "rFonts" => {
                if let Some(f) = at(p, "ascii").or_else(|| at(p, "hAnsi")) {
                    out.push(("font", f.to_string()));
                } else if let Some(t) = at(p, "asciiTheme").or_else(|| at(p, "hAnsiTheme")) {
                    out.push(("font", if t.starts_with("major") { "+major" } else { "+minor" }.into()));
                }
            }
            _ => {}
        }
    }
    out
}

/// Background of a paragraph or cell; empty: "none", written on purpose.
fn shading(p: Node<'_, '_>) -> Option<String> {
    child(p, "shd").and_then(|s| at(s, "fill")).map(|f| hex(f).filter(|f| f != "ffffff").unwrap_or_default())
}

fn highlight(name: &str) -> &'static str {
    match name {
        "yellow" => "fff200", "green" => "8cf08c", "cyan" => "8ceeee", "magenta" => "ff9cff", "blue" => "9cb8ff", "red" => "ff9c9c",
        "darkYellow" => "d9c76a", "darkGreen" => "86c986", "darkCyan" => "7fc4c4", "lightGray" => "dddddd", "darkGray" => "bbbbbb", _ => "",
    }
}

fn is_mono(f: &str) -> bool {
    ["courier", "consolas", "mono", "menlo", "lucida console", "cascadia"].iter().any(|m| f.to_lowercase().contains(m))
}

impl Reader<'_> {
    fn note(&mut self, what: &'static str) {
        *self.notes.entry(what).or_default() += 1;
    }

    /// Settings of a style, inherited ones first.
    fn chain(&self, id: Option<&str>) -> Vec<&Style> {
        let (mut out, mut next, mut seen) = (vec![], id.map(str::to_string), HashSet::new());
        while let Some(s) = next.take().filter(|i| seen.insert(i.clone())).and_then(|i| self.styles.get(&i)) {
            out.push(s);
            next = s.based.clone();
        }
        out.reverse();
        out
    }

    fn resolve(&self, sources: &[&[(&'static str, String)]]) -> (RunStyle, bool) {
        let mut m: HashMap<&str, &str> = HashMap::new();
        for s in sources {
            for (k, v) in s.iter() {
                m.insert(k, v);
            }
        }
        let yes = |k: &str| m.get(k).is_some_and(|v| !v.is_empty());
        let word = |k: &str| m.get(k).filter(|v| !v.is_empty()).map(|v| v.to_string());
        let font = word("font").and_then(|f| match f.as_str() { "+major" => self.theme.major.clone(), "+minor" => self.theme.minor.clone(), _ => Some(f) });
        let fmt = Fmt {
            bold: yes("bold"), italic: yes("italic"), under: yes("under"), strike: yes("strike"), caps: yes("caps"), upper: yes("upper"),
            sup: m.get("vert") == Some(&"superscript"), sub: m.get("vert") == Some(&"subscript"),
            mono: font.as_deref().is_some_and(is_mono), color: word("color"), mark: word("mark"), size: float(m.get("size").copied()).map(|s| s / 2.0),
        };
        (RunStyle { fmt, font }, yes("hidden"))
    }

    fn style_run(&self, id: Option<&str>) -> RunStyle {
        let chain = self.chain(id);
        let mut l: Vec<&[(&'static str, String)]> = vec![&self.base];
        l.extend(chain.iter().map(|s| s.run.as_slice()));
        self.resolve(&l).0
    }

    /// Formatting of a run compared with that of the paragraph: only what differs is written.
    fn run_fmt(&self, rpr: Option<Node<'_, '_>>, para: Option<&str>, plain: bool) -> (Fmt, bool) {
        let direct = rpr.map(run_props).unwrap_or_default();
        let char_style = rpr.and_then(|r| child(r, "rStyle")).and_then(|s| at(s, "val"));
        let (pc, cc) = (self.chain(para), self.chain(char_style));
        let mut l: Vec<&[(&'static str, String)]> = vec![&self.base, &self.cell];
        l.extend(pc.iter().map(|s| s.run.as_slice()));
        l.extend(cc.iter().map(|s| s.run.as_slice()));
        l.push(&direct);
        let (got, hidden) = self.resolve(&l);
        let base = if plain { self.style_run(para) } else { self.style_run(self.default_style.as_deref()) }.fmt;
        let mut f = got.fmt;
        f.bold &= !base.bold;
        f.italic &= !base.italic;
        f.under &= !base.under;
        f.caps &= !base.caps;
        f.upper &= !base.upper;
        f.mono &= !base.mono;
        if f.color == base.color || plain { f.color = None }
        if f.size == base.size || plain || f.sup || f.sub || f.mono || para.and_then(|p| self.styles.get(p)).is_some_and(|s| ["footnote text", "endnote text"].contains(&s.name.to_lowercase().as_str())) { f.size = None }
        // A link needs neither its colour nor its underline: Typst already has them.
        if char_style.and_then(|s| self.styles.get(s)).is_some_and(|s| s.name.eq_ignore_ascii_case("hyperlink")) {
            f.color = None;
            f.under = false;
        }
        (f, hidden)
    }

    fn hiding(&self) -> bool {
        self.fields.iter().any(|f| !f.shown || f.hide)
    }

    fn inline(&mut self, n: Node<'_, '_>, para: Option<&str>, plain: bool, out: &mut Vec<Piece>) {
        for c in n.children().filter(Node::is_element) {
            match c.tag_name().name() {
                "r" => self.run(c, para, plain, out),
                "hyperlink" => {
                    let mut inner = vec![];
                    self.depth += 1;
                    self.inline(c, para, plain, &mut inner);
                    self.depth -= 1;
                    let inside = at(c, "anchor").filter(|_| rel_at(c, "id").is_none()).map(str::to_string);
                    if let Some(name) = inside.filter(|_| !self.hiding()) { out.push(refer(&name, 't', &inner)); continue }
                    let to = rel_at(c, "id").and_then(|i| self.rels.get(i)).filter(|r| r.outside).map(|r| r.target.clone());
                    match to {
                        Some(url) if !self.hiding() => {
                            let body = typ::pieces(&inner);
                            let bare = matches!(&inner[..], [Piece::Text(t, _)] if t.trim() == url);
                            if !body.trim().is_empty() {
                                out.push(Piece::Code(if bare { format!("#link({})", typ::string(&url)) } else { format!("#link({})[{}]", typ::string(&url), body.trim()) }, true));
                            }
                        }
                        _ => out.extend(inner), // reference inside the document: its text
                    }
                }
                "fldSimple" => {
                    let code = at(c, "instr").unwrap_or_default().trim().to_string();
                    let (seen, from) = (self.field(&code, out), out.len());
                    if !seen {
                        self.inline(c, para, plain, out);
                        if let Some((name, kind)) = target(&code) { let shown = out.split_off(from.min(out.len())); out.push(refer(&name, kind, &shown)) }
                    }
                }
                "ins" | "smartTag" | "sdtContent" | "moveTo" | "customXml" | "dir" | "bdo" => self.inline(c, para, plain, out),
                "sdt" => {
                    if let Some(k) = child(c, "sdtContent") { self.inline(k, para, plain, out) }
                }
                "del" | "moveFrom" => self.note("deleted"),
                "oMath" => {
                    let m = super::math::omml(c);
                    if !m.is_empty() { out.push(Piece::Code(format!("${m}$"), false)) }
                }
                "oMathPara" => {
                    let m: Vec<String> = kids(c, "oMath").map(super::math::omml).filter(|m| !m.is_empty()).collect();
                    if !m.is_empty() { self.aside.push(Block::Math(m.join(" \\\n  "))) }
                }
                "commentRangeStart" => self.note("comments"),
                "bookmarkStart" => self.mark(c),
                "AlternateContent" => {
                    if let Some(k) = choice(c) { self.inline(k, para, plain, out) }
                }
                _ => {}
            }
        }
    }

    /// Word field. `true`: its displayed result is not needed.
    fn field(&mut self, code: &str, out: &mut Vec<Piece>) -> bool {
        let word = code.split_whitespace().next().unwrap_or_default().to_uppercase();
        match word.as_str() {
            "TOC" => {
                // "\c": list of figures or tables.
                if let Some(of) = code.split("\\c").nth(1) {
                    let kind = if tabular(of.trim().trim_start_matches('"')) { "table" } else { "image" };
                    self.aside.push(Block::Code(format!("#outline(title: none, target: figure.where(kind: {kind}))")));
                    return true;
                }
                if !self.toc {
                    // "\o "1-3"": the deepest level shown.
                    let deep = code.split("\\o").nth(1).and_then(|r| r.split('"').nth(1)).and_then(|r| r.rsplit('-').next()?.trim().parse::<usize>().ok()).filter(|d| (1..=6).contains(d));
                    let mut args = vec![];
                    // Word only shows a title if somebody wrote it.
                    if !self.toc_head { args.push("title: none".to_string()) }
                    if let Some(d) = deep { args.push(format!("depth: {d}")) }
                    self.aside.push(Block::Code(format!("#outline({})", args.join(", "))));
                }
                self.toc = true;
                true
            }
            "PAGE" if self.in_header => { out.push(Piece::Code("#context counter(page).display()".into(), true)); true }
            "NUMPAGES" | "SECTIONPAGES" if self.in_header => { out.push(Piece::Code("#context counter(page).final().first()".into(), true)); true }
            _ => false,
        }
    }

    fn run(&mut self, r: Node<'_, '_>, para: Option<&str>, plain: bool, out: &mut Vec<Piece>) {
        let (fmt, hidden) = self.run_fmt(child(r, "rPr"), para, plain);
        if hidden { return }
        for c in r.children().filter(Node::is_element) {
            let name = c.tag_name().name();
            if name == "fldChar" {
                match at(c, "fldCharType") {
                    Some("begin") => self.fields.push(Field::default()),
                    Some("separate") => {
                        let hidden = self.fields.iter().rev().skip(1).any(|f| !f.shown || f.hide);
                        if let Some(mut f) = self.fields.pop() {
                            f.shown = true;
                            f.seq = f.code.trim().to_uppercase().starts_with("SEQ");
                            if !hidden {
                                f.hide = self.field(&f.code.clone(), out);
                                f.to = target(&f.code).map(|(n, k)| (n, k, out.len(), self.depth));
                            }
                            self.fields.push(f);
                        }
                    }
                    Some("end") => {
                        if let Some(f) = self.fields.pop() {
                            // Field never computed by Word: no displayed result.
                            if !f.shown && !self.hiding() { self.field(&f.code, out); }
                            if let Some((name, kind, from, _)) = f.to.filter(|t| t.2 <= out.len() && t.3 == self.depth && !self.hiding()) {
                                let shown = out.split_off(from);
                                out.push(refer(&name, kind, &shown));
                            }
                        }
                    }
                    _ => {}
                }
                continue;
            }
            if name == "instrText" {
                if let (Some(f), Some(t)) = (self.fields.last_mut(), c.text()) { f.code.push_str(t) }
                continue;
            }
            if self.hiding() { continue }
            match name {
                "t" => out.push(Piece::Text(c.text().unwrap_or_default().replace([REF, MID, END, LABEL], ""), fmt.clone())),
                // Settled once the tab stops of the paragraph are known.
                "ptab" => out.push(Piece::Code("#h(1fr)".into(), true)),
                "tab" => out.push(Piece::Code(if self.in_header { "#h(1fr)" } else { TAB }.into(), true)),
                "noBreakHyphen" => out.push(Piece::Text("\u{2011}".into(), fmt.clone())),
                "br" => match at(c, "type") {
                    Some("page") => self.aside.push(Block::Break("#pagebreak()")),
                    Some("column") => self.aside.push(Block::Break("#colbreak()")),
                    _ => out.push(Piece::Break),
                },
                "cr" => out.push(Piece::Break),
                "sym" => {
                    let code = at(c, "char").and_then(|v| u32::from_str_radix(v, 16).ok()).unwrap_or(0);
                    let s = symbol(at(c, "font").unwrap_or_default(), code);
                    out.push(Piece::Text(s.into(), fmt.clone()));
                }
                "footnoteReference" | "endnoteReference" => {
                    let from = if name.starts_with("foot") { &self.foot } else { &self.end };
                    if let Some(t) = at(c, "id").and_then(|i| from.get(i)) {
                        out.push(Piece::Code(format!("#footnote[{t}]"), true));
                    }
                }
                "drawing" | "pict" | "object" => self.drawing(c, out),
                "AlternateContent" => {
                    if let Some(k) = choice(c) {
                        for d in k.children().filter(|d| ["drawing", "pict", "object"].contains(&d.tag_name().name())) { self.drawing(d, out) }
                    }
                }
                _ => {}
            }
        }
    }

    fn drawing(&mut self, d: Node<'_, '_>, out: &mut Vec<Piece>) {
        // Text box: its content, framed, after the paragraph.
        if let Some(t) = find(d, "txbxContent") {
            self.in_cell += 1;
            let blocks = self.body(t);
            self.in_cell -= 1;
            let body = render(blocks);
            if !body.trim().is_empty() {
                // In a header, the box is only there to place the text.
                if self.in_header { self.aside.push(Block::Code(body)); return }
                self.note("textbox");
                let (args, dark) = self.box_look(d);
                let body = if dark { format!("#set text(fill: white)\n{body}") } else { body };
                self.aside.push(Block::Code(if args.contains("stroke") || args.contains("fill") { format!("#block({args}, inset: 8pt){}", typ::content(&body)) } else { body }));
            }
            return;
        }
        let pic = find(d, "blip").and_then(|b| rel_at(b, "embed").or_else(|| rel_at(b, "link"))).or_else(|| find(d, "imagedata").and_then(|i| rel_at(i, "id")));
        // Horizontal line inserted from Word's borders menu.
        if find(d, "rect").is_some_and(|r| matches!(at(r, "hr"), Some("t" | "true"))) {
            self.aside.push(Block::Code("#line(length: 100%, stroke: 0.5pt + luma(60%))".into()));
            return;
        }
        let Some(rel) = pic.and_then(|i| self.rels.get(i)).cloned() else {
            if d.descendants().any(|x| is(x, "chart")) { self.note("chart") } else if d.descendants().any(|x| is(x, "relIds")) { self.note("smartart") } else { self.note("shape") }
            return;
        };
        let floating = find(d, "anchor").is_some();
        if floating { self.note("floating") }
        let crop = find(d, "srcRect").map(|r| ["l", "t", "r", "b"].map(|k| float(at(r, k)).unwrap_or(0.0) / 100_000.0)).unwrap_or_default();
        let alt = find(d, "docPr").and_then(|p| at(p, "descr")).filter(|s| !s.trim().is_empty()).map(str::to_string);
        let wide = find(d, "extent").and_then(|e| float(at(e, "cx"))).map(|x| x / EMU).or_else(|| find(d, "shape").and_then(|s| at(s, "style")).and_then(css_width));
        let bytes = if rel.outside { None } else { self.pack.bytes(&rel.target) };
        match bytes.and_then(|b| self.pics.add(&rel.target, b, crop)) {
            Some(file) => {
                let mut args = typ::string(&file);
                match wide {
                    Some(w) if w >= self.room * 0.95 => args += ", width: 100%",
                    Some(w) if w > 0.0 => args += &format!(", width: {}", typ::cm(w)),
                    _ => {}
                }
                if let Some(a) = alt { args += &format!(", alt: {}", typ::string(&a)) }
                // Text ran around it: alone on its line, never in the middle of a heading.
                if floating && !self.in_header {
                    let side = find(d, "positionH").and_then(|p| child(p, "align")).and_then(|a| a.text()).unwrap_or("center").to_string();
                    self.aside.push(Block::Picture(format!("image({args})"), side_of(Some(&side))));
                } else {
                    out.push(Piece::Code(format!("#image({args})"), true));
                }
            }
            None => self.note("image"),
        }
    }

    fn paragraph(&mut self, p: Node<'_, '_>, out: &mut Vec<Block>) {
        let ppr = child(p, "pPr");
        let prop = |k: &str| ppr.and_then(|x| child(x, k));
        let id = prop("pStyle").and_then(|s| at(s, "val")).map(str::to_string).or_else(|| self.default_style.clone());
        let chain: Vec<Style> = self.chain(id.as_deref()).into_iter().cloned().collect();
        let name = chain.last().map(|s| s.name.to_lowercase()).unwrap_or_default();
        if self.in_header { return self.header_line(p, ppr, &chain, id.as_deref(), out) }
        let heading = (1..=6).find(|n| chain.iter().any(|s| s.name.eq_ignore_ascii_case(&format!("heading {n}"))))
            .or_else(|| prop("outlineLvl").and_then(|o| float(at(o, "val"))).or_else(|| chain.iter().rev().find_map(|s| s.outline).map(|o| o as f64)).filter(|o| *o < 6.0).map(|o| o as usize + 1));
        let toc_title = name.starts_with("toc ") || name == "table of contents";
        let special = heading.is_some() || ["title", "subtitle", "caption"].contains(&name.as_str());
        if prop("pageBreakBefore").is_some_and(on) && !out.is_empty() { out.push(Block::Break("#pagebreak()")) }

        let outer = std::mem::take(&mut self.aside);
        let mut list = vec![];
        self.inline(p, id.as_deref(), special, &mut list);
        let mut aside = std::mem::replace(&mut self.aside, outer);
        if toc_title {
            if name.contains("heading") && list.iter().any(|p| matches!(p, Piece::Text(t, _) if !t.trim().is_empty())) { self.toc_head = true }
            list.clear();
        }
        // Large first letter: Word puts it in a paragraph of its own.
        if prop("framePr").and_then(|f| at(f, "dropCap")).is_some_and(|d| d != "none") {
            self.drop = list.iter().filter_map(|p| match p { Piece::Text(t, _) => Some(t.as_str()), _ => None }).collect();
            out.append(&mut aside);
            return;
        }
        if !self.drop.is_empty() {
            let f = list.iter().find_map(|p| match p { Piece::Text(_, f) => Some(f.clone()), _ => None }).unwrap_or_default();
            list.insert(0, Piece::Text(std::mem::take(&mut self.drop), f));
        }
        let align = prop("jc").and_then(|j| at(j, "val")).map(str::to_string).or_else(|| chain.iter().rev().find_map(|s| s.align.clone()));
        // A page break alone in its paragraph comes before what follows; otherwise after the text.
        let pictures = list.iter().filter(|p| matches!(p, Piece::Code(c, _) if c.starts_with("#image("))).count();
        let only_pictures = pictures > 0 && list.iter().all(|p| match p { Piece::Text(t, _) => t.trim().is_empty(), Piece::Code(c, _) => c.starts_with("#image("), Piece::Break => true });
        if only_pictures {
            let imgs: Vec<String> = list.iter().filter_map(|p| match p { Piece::Code(c, _) => Some(c.trim_start_matches('#').to_string()), _ => None }).collect();
            out.push(Block::Picture(if let [one] = &imgs[..] { one.clone() } else {
                format!("grid(\n  columns: {},\n  gutter: 0.5em,\n  {},\n)", imgs.len().min(3), imgs.iter().map(|i| flexible(i)).collect::<Vec<_>>().join(",\n  "))
            }, side_of(align.as_deref())));
            self.held.clear();
            out.append(&mut aside);
            return;
        }
        for q in &mut list {
            // Small image in the middle of a sentence.
            if let Piece::Code(c, _) = q { if c.starts_with("#image(") { *c = format!("#box({})", &c[1..]) } }
        }
        let caption = name == "caption";
        let num = prop("numPr").map(|n| (child(n, "numId").and_then(|i| at(i, "val")).unwrap_or_default().to_string(), child(n, "ilvl").and_then(|i| float(at(i, "val"))).unwrap_or(0.0).clamp(0.0, 8.0) as usize))
            .or_else(|| chain.iter().rev().find_map(|s| s.num.clone()))
            .filter(|(id, _)| self.levels.contains_key(id) && id != "0");
        let table_caption = caption && list.iter().find_map(|p| match p { Piece::Text(t, _) if !t.trim().is_empty() => Some(tabular(t.trim())), _ => None }).unwrap_or(false);
        if caption {
            // "Figure 1", "Abb. 1": the word of the document, not Typst's.
            let word: String = list.iter().filter_map(|p| match p { Piece::Text(t, _) => Some(t.as_str()), _ => None }).collect::<String>().trim_start().chars().take_while(|c| c.is_alphabetic() || *c == '.').collect();
            let k = table_caption as usize;
            let before = list.len();
            let whole: String = list.iter().map(|p| match p { Piece::Text(t, _) => t.as_str(), _ => "" }).collect();
            list = strip_caption(list);
            let cut = list.len() != before || list.iter().map(|p| match p { Piece::Text(t, _) => t.len(), _ => 0 }).sum::<usize>() != whole.len();
            if cut && self.words[k].is_none() && (3..=14).contains(&word.chars().count()) { self.words[k] = Some(word) }
        }
        // Whole paragraph in a code font: a code block, with nothing to escape.
        let words: Vec<&Piece> = list.iter().filter(|p| !matches!(p, Piece::Text(t, _) if t.trim().is_empty())).collect();
        if !special && !words.is_empty() && words.iter().all(|p| matches!(p, Piece::Text(_, f) if f.mono) || matches!(p, Piece::Break)) {
            out.push(Block::Mono(list.iter().map(|p| match p { Piece::Text(t, _) => t.replace('\u{a0}', " "), _ => "\n".into() }).collect()));
            out.append(&mut aside);
            return;
        }
        let mut ind = Ind::default();
        for i in chain.iter().map(|s| s.ind).chain(ppr.map(indents)) { ind = Ind { left: i.left.or(ind.left), right: i.right.or(ind.right), first: i.first.or(ind.first) } }
        let mut stops: Vec<Stop> = vec![];
        for s in chain.iter().flat_map(|s| s.tabs.clone()).chain(ppr.map(stops_of).unwrap_or_default()) { stops.retain(|t| (t.at - s.at).abs() > 0.5); if s.side != "clear" { stops.push(s) } }
        let (left, first) = (ind.left.unwrap_or(0.0).max(0.0), ind.first.unwrap_or(0.0));
        let free = !special && num.is_none();
        if free && first < 0.0 && left > 0.0 { stops.push(Stop { at: left, side: "left".into(), fill: None }) }
        stops.sort_by(|a, b| a.at.total_cmp(&b.at));
        let list = settle_tabs(list, if free { &stops } else { &[] }, if free { (left + first).max(0.0) } else { 0.0 }, self.size, self.room);
        let body = typ::pieces(&list);
        let mut body = body.trim().trim_end_matches('\\').trim().to_string();
        let mut marks = std::mem::take(&mut self.marks);
        if !body.is_empty() { let held = std::mem::take(&mut self.held); if caption { marks.extend(held) } }
        // Numbered equation: references point to it.
        if body.is_empty() && !marks.is_empty() {
            if let Some(Block::Math(m)) = aside.iter_mut().find(|b| matches!(b, Block::Math(m) if m.ends_with(super::math::NUMBER))) {
                self.counts[2] += 1;
                *m += &self.label(format!("eq-{}", self.counts[2]), std::mem::take(&mut marks));
            }
        }
        if !body.is_empty() && (caption || heading.is_some()) && !marks.is_empty() {
            let label = if caption { let k = table_caption as usize; self.counts[k] += 1; format!("{}-{}", ["fig", "tab"][k], self.counts[k]) } else { slug(&list) };
            body += &self.label(label, marks);
        }
        let own = ppr.map(|p| dt::edges(child(p, "pBdr"))).unwrap_or_default();
        let sides = chain.iter().fold(Edges::default(), |e, s| dt::mix(&e, &s.edges));
        let sides: Vec<Line> = dt::mix(&sides, &own)[..4].iter().map(|l| l.clone().flatten()).collect();
        if body.is_empty() && aside.is_empty() && self.in_cell == 0 {
            // Empty paragraph with a border: a line across the page.
            if let Some(l) = sides[2].as_ref().or(sides[0].as_ref()).filter(|_| !special) { out.push(Block::Code(format!("#line(length: 100%, stroke: {})", dt::stroke(l)))) }
            else if !toc_title {
                let exact = prop("spacing").filter(|s| at(*s, "lineRule") == Some("exact")).map(|s| ["line", "before", "after"].iter().filter_map(|k| float(at(s, k))).sum::<f64>() / TWIP);
                match exact { Some(h) if h < 18.0 => {} Some(h) => out.push(Block::Blank(h, true)), None => out.push(Block::Blank(self.size * 1.2 * self.line + self.after, false)) }
            }
        }
        if !body.is_empty() {
            out.push(match (heading, name.as_str(), num) {
                _ if caption => Block::Caption(body),
                (Some(n), _, _) => Block::Heading(n, body),
                (_, "title", _) => { self.centred[0].get_or_insert(align.as_deref() == Some("center")); Block::Title(body) }
                (_, "subtitle", _) => {
                    let upper = self.style_run(id.as_deref()).fmt.upper;
                    self.centred[1].get_or_insert(align.as_deref() == Some("center"));
                    Block::Subtitle(if upper { format!("#upper[{body}]") } else { body })
                }
                // "List Bullet 2": the level is in the name of the style.
                (_, n, Some((id, level))) => { let deep = n.strip_prefix("list bullet ").or_else(|| n.strip_prefix("list number ")).and_then(|d| d.parse::<usize>().ok()).unwrap_or(1).clamp(1, 5); self.item(id, level.max(deep - 1), body) }
                (_, "quote" | "intense quote", _) => Block::Quote(body),
                _ => {
                    let a = side_of(align.as_deref());
                    let fill = ppr.and_then(shading).or_else(|| chain.iter().rev().find_map(|s| s.fill.clone())).filter(|f| !f.is_empty() && !["code", "macro text", "html preformatted"].contains(&name.as_str()));
                    let mut look: Vec<String> = fill.map(|f| format!("fill: rgb(\"#{f}\")")).into_iter().collect();
                    if let Some(s) = dt::frame(&sides) { look.push(format!("stroke: {s}")) }
                    if !look.is_empty() {
                        let s = typ::line_start(&body);
                        Block::Shade(look.join(", "), match a { Some(a) => format!("#align({a}){}", typ::content(&s)), None => s })
                    } else {
                        let spacing = |k: &str| prop("spacing").and_then(|s| float(at(s, k))).map(|v| v / TWIP);
                        let after = spacing("after").or_else(|| chain.iter().rev().find_map(|s| s.after)).unwrap_or(self.after);
                        let contextual = prop("contextualSpacing").map(on).unwrap_or_else(|| chain.iter().any(|s| s.contextual));
                        let mut sh = Shape { tight: self.after >= 3.0 && (after < 1.0 || contextual), before: spacing("before").or_else(|| chain.iter().rev().find_map(|s| s.before)).unwrap_or(0.0), loud: loud(&list, self.size), ..Default::default() };
                        let some = |v: f64| if v >= 6.0 { v } else { 0.0 };
                        // In a cell, indents only make up for the borders.
                        if self.in_cell == 0 {
                            let hang = some(-first).min(left);
                            sh = Shape { left: some(left - hang), right: some(ind.right.unwrap_or(0.0)), hang, first: some(first), ..sh };
                        }
                        Block::Para(body, a, sh)
                    }
                }
            });
        }
        out.append(&mut aside);
    }

    /// Label not used yet, where these bookmarks lead: the mark to write after what it names.
    fn label(&mut self, wanted: String, marks: Vec<String>) -> String {
        let label = (1..).map(|n| if n == 1 { wanted.clone() } else { format!("{wanted}-{n}") }).find(|l| !self.labels.contains(l)).unwrap_or_default();
        self.labels.insert(label.clone());
        for m in marks { self.targets.insert(m, label.clone()); }
        format!("{LABEL}{label}{END}")
    }

    fn item(&mut self, id: String, level: usize, body: String) -> Block {
        let lv = self.levels.get(&id).and_then(|l| l.get(&level)).cloned();
        let (kind, start) = lv.as_ref().map(|l| (l.kind.as_str(), l.start)).unwrap_or(("bullet", 1));
        if kind == "bullet" || kind == "none" {
            return Block::Item { level, sign: "-".into(), body, list: id, shape: None };
        }
        let n = *self.counters.entry((id.clone(), level)).and_modify(|n| *n += 1).or_insert(start);
        self.counters.retain(|(i, l), _| *i != id || *l <= level);
        let shape = self.levels.get(&id).map(|l| l.values().take_while(|l| l.kind != "bullet").map(pattern).collect::<String>()).filter(|s| s.replace("1.", "") != "");
        Block::Item { level, sign: format!("{n}."), body, list: id, shape }
    }

    /// One line of a header or footer: real headings there would go into the table of contents.
    fn header_line(&mut self, p: Node<'_, '_>, ppr: Option<Node<'_, '_>>, chain: &[Style], id: Option<&str>, out: &mut Vec<Block>) {
        let outer = std::mem::take(&mut self.aside);
        let mut list = vec![];
        self.inline(p, id, false, &mut list);
        let tabs = list.iter().filter(|p| matches!(p, Piece::Code(c, _) if c == "#h(1fr)")).count();
        let mut aside = std::mem::replace(&mut self.aside, outer);
        self.marks.clear();
        // Word's headers have two stops, middle and right: "left⇥⇥right" is a single space for Typst.
        list.dedup_by(|a, b| matches!((&*a, &*b), (Piece::Code(x, _), Piece::Code(y, _)) if x == "#h(1fr)" && y == "#h(1fr)"));
        let gaps = list.iter().filter(|p| matches!(p, Piece::Code(c, _) if c == "#h(1fr)")).count();
        let middle = chain.iter().flat_map(|s| s.tabs.iter()).cloned().chain(ppr.map(stops_of).unwrap_or_default()).any(|s| s.side == "center") || find(p, "ptab").is_some_and(|t| at(t, "alignment") == Some("center"));
        if gaps == 1 && middle && tabs == 1 { list.push(Piece::Code("#h(1fr)".into(), true)) }
        for q in &mut list { if let Piece::Code(c, _) = q { if c.starts_with("#image(") { *c = format!("#box({})", &c[1..]) } } }
        let align = ppr.and_then(|p| child(p, "jc")).and_then(|j| at(j, "val")).map(str::to_string).or_else(|| chain.iter().rev().find_map(|s| s.align.clone()));
        let body = typ::pieces(&list).trim().trim_end_matches('\\').trim().to_string();
        let sides = chain.iter().fold(Edges::default(), |e, s| dt::mix(&e, &s.edges));
        let sides: Vec<Line> = dt::mix(&sides, &ppr.map(|p| dt::edges(child(p, "pBdr"))).unwrap_or_default())[..4].iter().map(|l| l.clone().flatten()).collect();
        if !body.is_empty() {
            let shape = Shape { tight: true, ..Default::default() };
            out.push(match dt::frame(&sides) {
                Some(s) => Block::Shade(format!("stroke: {s}"), match side_of(align.as_deref()) { Some(a) => format!("#align({a}){}", typ::content(&typ::line_start(&body))), None => typ::line_start(&body) }),
                None => Block::Para(body, side_of(align.as_deref()), shape),
            });
        }
        out.append(&mut aside);
    }

    /// Border and background of a text box: (settings of `block`, white text on a dark background).
    fn box_look(&self, d: Node<'_, '_>) -> (String, bool) {
        let mut args = vec![];
        let color = |f: Node<'_, '_>| -> Option<String> {
            if let Some(c) = child(f, "srgbClr") { return at(c, "val").and_then(hex) }
            let c = child(f, "schemeClr").filter(|c| !c.children().any(|m| m.is_element()))?;
            let name = match at(c, "val")? { "tx1" => "dk1", "bg1" => "lt1", "tx2" => "dk2", "bg2" => "lt2", n => n };
            self.theme.colors.get(name).cloned()
        };
        let wide = find(d, "extent").and_then(|e| float(at(e, "cx"))).map(|x| x / EMU).or_else(|| find(d, "shape").and_then(|s| at(s, "style")).and_then(css_width));
        args.push(match wide { Some(w) if w > 20.0 && w < self.room * 0.85 => format!("width: {}", typ::cm(w)), _ => "width: 100%".into() });
        let mut dark = false;
        if let Some(s) = find(d, "spPr") {
            let ln = child(s, "ln");
            if ln.is_some_and(|l| child(l, "noFill").is_none() && l.children().any(|c| c.is_element())) {
                let l = ln.unwrap();
                let c = child(l, "solidFill").and_then(color).unwrap_or_else(|| "000000".into());
                args.push(format!("stroke: {}", dt::stroke(&(float(at(l, "w")).map_or(0.5, |w| w / EMU).clamp(0.25, 6.0), c))));
            }
            if let Some(f) = child(s, "solidFill").and_then(color).filter(|f| f != "ffffff") {
                let part = |k: usize| u8::from_str_radix(&f[k..k + 2], 16).unwrap_or(0) as f64;
                dark = part(0) * 0.3 + part(2) * 0.59 + part(4) * 0.11 < 130.0;
                args.push(format!("fill: rgb(\"#{f}\")"));
            }
        } else if let Some(s) = find(d, "shape").or_else(|| find(d, "rect")) {
            if !matches!(at(s, "stroked"), Some("f" | "false")) { args.push("stroke: 0.5pt".into()) }
        }
        (args.join(", "), dark)
    }

    fn mark(&mut self, c: Node<'_, '_>) {
        if let Some(n) = at(c, "name").filter(|n| *n != "_GoBack") { self.marks.push(n.to_string()) }
    }

    /// The table, and its side on the page.
    fn table(&mut self, t: Node<'_, '_>) -> (String, Option<String>) {
        let side = side_of(down(t, &["tblPr", "jc"]).and_then(|j| at(j, "val")));
        (self.table_code(t), side)
    }

    fn table_code(&mut self, t: Node<'_, '_>) -> String {
        let outer = std::mem::take(&mut self.cell);
        self.in_cell += 1;
        let s = self.table_text(t, &outer);
        self.in_cell -= 1;
        self.cell = outer;
        s
    }

    fn table_text(&mut self, t: Node<'_, '_>, outer: &[(&'static str, String)]) -> String {
        let widths: Vec<f64> = child(t, "tblGrid").map(|g| kids(g, "gridCol").map(|c| float(at(c, "w")).unwrap_or(0.0) / TWIP).collect()).unwrap_or_default();
        let style = down(t, &["tblPr", "tblStyle"]).and_then(|s| at(s, "val")).map(str::to_lowercase).unwrap_or_default();
        let lines = down(t, &["tblPr", "tblBorders"]).map(|b| b.children().any(|c| c.is_element() && !matches!(at(c, "val"), Some("none" | "nil"))));
        let borders = lines.unwrap_or(!style.is_empty() && !style.contains("normal") && !style.contains("plain"));
        let grid = style == "typhivgrid";
        // Look of the table style, inherited parts first.
        let styled: Vec<Style> = self.chain(down(t, &["tblPr", "tblStyle"]).and_then(|s| at(s, "val"))).into_iter().cloned().collect();
        let use_ = dt::used(down(t, &["tblPr", "tblLook"]));
        let (mut whole, mut parts) = (Edges::default(), HashMap::<String, Part>::new());
        for s in &styled {
            whole = dt::mix(&whole, &s.whole.edges);
            for (k, p) in [("wholeTable".to_string(), &s.whole)].into_iter().chain(s.parts.iter().map(|(k, p)| (k.clone(), p))) {
                let e = parts.entry(k).or_default();
                e.edges = dt::mix(&e.edges, &p.edges);
                if p.fill.is_some() { e.fill = p.fill.clone() }
                e.run.extend(p.run.iter().cloned());
            }
        }
        let whole = dt::mix(&whole, &dt::edges(down(t, &["tblPr", "tblBorders"])));
        let count = kids(t, "tr").count();
        let mut spots: Vec<Vec<Spot>> = vec![];
        let mut tab = Table { borders, grid, room: self.room, ready: true, ..Default::default() };
        // Cell open downwards, by column: (row, position in the row).
        let mut open: HashMap<usize, (usize, usize)> = HashMap::new();
        let mut n = widths.len();
        for tr in t.children().flat_map(|c| if is(c, "sdt") { child(c, "sdtContent").map(|s| s.children().collect::<Vec<_>>()).unwrap_or_default() } else { vec![c] }).filter(|c| is(*c, "tr")) {
            let pr = child(tr, "trPr");
            let skip = |k: &str| pr.and_then(|p| child(p, k)).and_then(|g| float(at(g, "val"))).unwrap_or(0.0) as usize;
            let mut col = skip("gridBefore");
            let mut row: Vec<Cell> = (0..col).map(|_| Cell { cols: 1, rows: 1, ..Default::default() }).collect();
            let y = tab.rows.len();
            let nil = || -> Edges { std::array::from_fn(|k| (k < 4).then_some(None)) };
            let mut line: Vec<Spot> = (0..col).map(|c| Spot { row: y, col: c, cols: 1, rows: 1, own: nil() }).collect();
            for tc in tr.children().flat_map(|c| if is(c, "sdt") { child(c, "sdtContent").map(|s| s.children().collect::<Vec<_>>()).unwrap_or_default() } else { vec![c] }).filter(|c| is(*c, "tc")) {
                let p = child(tc, "tcPr");
                let get = |k: &str| p.and_then(|p| child(p, k));
                let span = get("gridSpan").and_then(|g| float(at(g, "val"))).unwrap_or(1.0).clamp(1.0, 200.0) as usize;
                let merge = get("vMerge").map(|m| at(m, "val").unwrap_or("continue"));
                if merge == Some("continue") {
                    if let Some(&(r, c)) = open.get(&col) {
                        let rows: &mut Vec<Vec<Cell>> = &mut tab.rows;
                        rows[r][c].rows += 1;
                        let above: &mut Vec<Vec<Spot>> = &mut spots;
                        above[r][c].rows += 1;
                        // The bottom border is written in the last merged cell.
                        if let Some(l) = dt::edges(get("tcBorders"))[2].clone() { above[r][c].own[2] = Some(l) }
                        col += span;
                        continue;
                    }
                }
                if merge == Some("restart") { open.insert(col, (tab.rows.len(), row.len())); } else { open.remove(&col); }
                let mut fill = get("shd").and_then(|s| at(s, "fill")).and_then(hex);
                self.cell = outer.to_vec();
                if !self.clean && !grid {
                    for p in dt::parts(use_, y, col, count, widths.len().max(1)).into_iter().filter_map(|k| parts.get(k)) {
                        self.cell.extend(p.run.iter().cloned());
                        if get("shd").and_then(|s| at(s, "fill")).is_none_or(|f| f == "auto") && p.fill.is_some() { fill = p.fill.clone() }
                    }
                }
                let blocks = self.body(tc);
                let mut al: Vec<Option<String>> = blocks.iter().map(|b| match b { Block::Para(_, a, _) | Block::Picture(_, a) => a.clone(), _ => None }).collect();
                al.dedup();
                let same = if al.len() == 1 { al.remove(0) } else { None };
                let blocks = if same.is_some() { blocks.into_iter().map(|b| match b { Block::Para(s, _, k) => Block::Para(s, None, k), Block::Picture(p, _) => Block::Picture(p, None), b => b }).collect() } else { blocks };
                let mut body = render(blocks);
                match get("textDirection").and_then(|d| at(d, "val")) {
                    Some("btLr") if !body.trim().is_empty() => body = format!("#rotate(-90deg, reflow: true){}", typ::content(&body)),
                    Some("tbRl" | "tbRlV") if !body.trim().is_empty() => body = format!("#rotate(90deg, reflow: true){}", typ::content(&body)),
                    _ => {}
                }
                line.push(Spot { row: y, col, cols: span, rows: 1, own: dt::edges(get("tcBorders")) });
                let v = match get("vAlign").and_then(|v| at(v, "val")) { Some("center") => Some("horizon"), Some("bottom") => Some("bottom"), _ => None };
                let align = match (same.as_deref(), v) { (Some(a), Some(b)) => Some(format!("{a} + {b}")), (Some(a), None) => Some(a.into()), (None, Some(b)) => Some(b.into()), _ => None };
                row.push(Cell { body, cols: span, rows: 1, fill: fill.filter(|f| f != "ffffff"), align, stroke: None });
                col += span;
            }
            n = n.max(col);
            if pr.and_then(|p| child(p, "tblHeader")).is_some_and(on) && tab.header == tab.rows.len() { tab.header += 1 }
            tab.rows.push(row);
            spots.push(line);
        }
        // The style draws a first row apart: it is the header.
        if tab.header == 0 && use_.first_row && tab.rows.len() > 1 && !grid && parts.get("firstRow").is_some_and(|p| p.fill.is_some() || p.run.iter().any(|r| r.0 == "bold" && !r.1.is_empty())) && spots[0].iter().all(|s| s.rows == 1) { tab.header = 1 }
        // Single-cell table: a frame.
        if let ([row], true) = (&tab.rows[..], n == 1) {
            if let [c] = &row[..] {
                let edge = |k: &str| find(t, "tcBorders").or_else(|| down(t, &["tblPr", "tblBorders"])).and_then(|b| child(b, k)).filter(|b| !matches!(at(*b, "val"), Some("none" | "nil"))).map(|b| format!("{} + rgb(\"#{}\")", typ::pt(float(at(b, "sz")).unwrap_or(4.0) / 8.0), at(b, "color").and_then(hex).unwrap_or("000000".into())));
                let all = ["top", "right", "bottom", "left"].map(|k| (k, edge(k)));
                let mut args = String::new();
                if widths.first().is_some_and(|w| *w > self.room * 0.85) && down(t, &["tblPr", "tblW"]).and_then(|w| at(w, "type")) != Some("auto") { args += "width: 100%, " }
                if let Some(f) = &c.fill { args += &format!("fill: rgb(\"#{f}\"), ") }
                if all.iter().all(|e| e.1.is_some() && e.1 == all[0].1) { args += &format!("stroke: {}, ", all[0].1.clone().unwrap_or_default()) }
                else if all.iter().any(|e| e.1.is_some()) { args += &format!("stroke: ({}), ", all.iter().filter_map(|(k, e)| Some(format!("{k}: {}", e.as_ref()?))).collect::<Vec<_>>().join(", ")) }
                else if borders && c.fill.is_none() { args += "stroke: 0.5pt, " }
                let body = match &c.align { Some(a) => format!("#align({a}){}", typ::content(&c.body)), None => c.body.clone() };
                return format!("#block({args}inset: 6pt){}", typ::content(&body));
            }
        }
        // "Fit to the text": Word works the widths out itself, those of the file say nothing.
        let fitted = !grid && down(t, &["tblPr", "tblW"]).and_then(|w| at(w, "type")) == Some("auto") && down(t, &["tblPr", "tblLayout"]).and_then(|l| at(l, "type")) != Some("fixed")
            && !t.descendants().any(|c| is(c, "tcW") && at(c, "type") != Some("auto") && float(at(c, "w")).unwrap_or(0.0) > 0.0);
        tab.widths = if widths.len() == n && !fitted { widths } else { vec![0.0; n] };
        if !self.clean && !grid { dt::borders(&mut tab, &spots, &whole, &parts, use_) }
        typ::table(&tab)
    }

    fn body(&mut self, n: Node<'_, '_>) -> Vec<Block> {
        let mut out = vec![];
        for c in n.children().filter(Node::is_element) {
            match c.tag_name().name() {
                "p" => {
                    self.paragraph(c, &mut out);
                    if let Some(s) = down(c, &["pPr", "sectPr"]) { self.section_end(s, &mut out) }
                }
                "tbl" => {
                    // Typhiv up to 0.6.4 wrote the bookmark of the table in its first cell.
                    if let Some(p) = c.descendants().find(|n| is(*n, "p")) { for b in kids(p, "bookmarkStart") { self.mark(b) } }
                    let held = std::mem::take(&mut self.marks);
                    let (t, side) = self.table(c);
                    self.held = held;
                    out.push(Block::Table(t, side))
                }
                "bookmarkStart" => self.mark(c),
                "sdt" => {
                    if let Some(k) = child(c, "sdtContent") { out.extend(self.body(k)) }
                }
                "ins" | "customXml" | "smartTag" => out.extend(self.body(c)),
                "AlternateContent" => {
                    if let Some(k) = choice(c) { out.extend(self.body(k)) }
                }
                "oMathPara" => {
                    let m: Vec<String> = kids(c, "oMath").map(super::math::omml).collect();
                    out.push(Block::Math(m.join(" \\\n  ")));
                }
                _ => {}
            }
        }
        out
    }

    /// Columns started in the middle of a page: what they hold goes into a `columns` block.
    fn close_columns(&mut self, out: &mut Vec<Block>) {
        let Some((from, n)) = self.wrap.take() else { return };
        if from >= out.len() { return }
        let inner = render(out.split_off(from));
        out.push(Block::Code(format!("#columns({n}){}", if inner.contains('\n') { typ::content(&inner) } else { format!("[{inner}]") })));
    }

    /// End of a Word section: the next one may have another orientation or other columns.
    fn section_end(&mut self, _s: Node<'_, '_>, out: &mut Vec<Block>) {
        let (Some(now), Some(next)) = (self.sections.get(self.section).cloned(), self.sections.get(self.section + 1).cloned()) else { return };
        self.section += 1;
        self.room = (next.w - next.m[1] - next.m[3] - 36.0 * (next.cols - 1) as f64) / next.cols as f64;
        let flat = |p: &Page| Page { kind: String::new(), cols: 1, ..p.clone() };
        let flows = next.kind == "continuous" && flat(&now) == flat(&next);
        // A page break is refused inside columns: these take the whole page.
        let whole = self.wrap.is_some_and(|(from, _)| out[from.min(out.len())..].iter().any(|b| matches!(b, Block::Break(c) if c.contains("pagebreak"))));
        if whole { let (from, n) = self.wrap.take().unwrap(); out.insert(from.min(out.len()), Block::Code(format!("#set page(columns: {n})"))); self.page_cols = n }
        self.close_columns(out);
        if flows && self.page_cols == 1 {
            if next.cols > 1 { self.wrap = Some((out.len(), next.cols)) }
            return;
        }
        let same = flat(&now) == flat(&next) && self.page_cols == next.cols;
        self.page_cols = next.cols;
        let mut band = String::new();
        if next.kind != "continuous" {
            let (a, b) = (self.bands.get(self.section - 1).cloned().unwrap_or_default(), self.bands.get(self.section).cloned().unwrap_or_default());
            for (k, n) in ["header", "footer"].iter().enumerate() {
                if a[k] != b[k] { band += &format!(", {n}: {}", b[k].as_deref().map_or("none".into(), typ::content)) }
            }
        }
        // Said clearly, although Typst changes page by itself here: easier to read, and found again by the export.
        if next.kind != "continuous" && (!same || !band.is_empty()) && !out.is_empty() && !matches!(out.last(), Some(Block::Break(_))) { out.push(Block::Break("#pagebreak(weak: true)")) }
        if same && !band.is_empty() {
            out.push(Block::Code(format!("#set page({})", band.trim_start_matches(", "))));
            return;
        }
        if !same {
            out.push(Block::Code(format!("#set page(width: {}, height: {}, margin: (top: {}, right: {}, bottom: {}, left: {}), columns: {}{band})", typ::cm(next.w), typ::cm(next.h), typ::cm(next.m[0]), typ::cm(next.m[1]), typ::cm(next.m[2]), typ::cm(next.m[3]), next.cols)));
        } else if next.kind != "continuous" {
            out.push(Block::Break("#pagebreak()"));
        }
    }
}

/// Tab met in a line, before its stop is known.
const TAB: &str = "\t";

fn stops_of(p: Node<'_, '_>) -> Vec<Stop> { stops(p) }

fn side_of(jc: Option<&str>) -> Option<String> {
    match jc { Some("center") => Some("center".into()), Some("right" | "end") => Some("right".into()), _ => None }
}

/// "Table 3", "Tableau", "Tabelle": caption of a table.
fn tabular(s: &str) -> bool { s.to_lowercase().starts_with("tab") }

/// Cross-reference field: (bookmark, kind: `n`umber, `p`age or `t`ext).
fn target(code: &str) -> Option<(String, char)> {
    let mut w = code.split_whitespace();
    let kind = w.next()?.to_uppercase();
    let name = w.next()?.trim_matches('"').to_string();
    let number = w.any(|f| ["\\r", "\\n", "\\w"].contains(&f.to_lowercase().as_str()));
    match kind.as_str() { "REF" => Some((name, if number { 'n' } else { 't' })), "PAGEREF" => Some((name, 'p')), _ => None }
}

fn refer(name: &str, kind: char, shown: &[Piece]) -> Piece {
    let name: String = name.chars().filter(|c| ![REF, MID, END, LABEL].contains(c)).collect();
    Piece::Code(format!("{REF}{name}{MID}{kind}{MID}{}{END}", typ::pieces(shown)), true)
}

/// Label made from a heading: "Détail du banc" → "détail-du-banc".
fn slug(list: &[Piece]) -> String {
    let text: String = list.iter().filter_map(|p| match p { Piece::Text(t, _) => Some(t.as_str()), _ => None }).collect();
    let mut s = String::new();
    for c in text.to_lowercase().chars() { if c.is_alphanumeric() { s.push(c) } else if !s.is_empty() && !s.ends_with('-') { s.push('-') } if s.chars().count() >= 32 { break } }
    let s = s.trim_matches('-').to_string();
    if s.is_empty() { "titre".into() } else { s }
}

/// Cross-references become real ones, whose number follows the document; without a known target, the text stays.
fn resolve(text: String, targets: &HashMap<String, String>, numbered: bool) -> String {
    let there = |l: &str| text.contains(&format!("{LABEL}{l}{END}"));
    let mut used = HashSet::new();
    let mut out = String::with_capacity(text.len());
    let mut rest = text.as_str();
    // Inner references first would need a tree: a reference inside another one keeps its text.
    while let Some(a) = rest.find(REF) {
        out.push_str(&rest[..a]);
        let after = &rest[a + REF.len_utf8()..];
        let (mut end, mut open) = (after.len(), 1);
        for (k, c) in after.char_indices() { if c == REF { open += 1 } else if c == END { open -= 1; if open == 0 { end = k; break } } }
        let inside = &after[..end];
        rest = after.get(end + END.len_utf8()..).unwrap_or("");
        let mut p = inside.splitn(3, MID);
        let (name, kind, shown) = (p.next().unwrap_or(""), p.next().unwrap_or("t"), p.next().unwrap_or(""));
        let shown = if shown.contains(REF) { resolve(shown.to_string(), &HashMap::new(), false) } else { shown.to_string() };
        let label = targets.get(name).filter(|l| there(l)).cloned();
        let code = label.as_ref().and_then(|l| {
            // An equation is often shown as its number in brackets: "(1)".
            let round = shown.trim().strip_prefix('(').and_then(|s| s.strip_suffix(')')).filter(|_| l.starts_with("eq-"));
            let plain = round.unwrap_or(shown.trim());
            let digits = plain.trim_start_matches(|c: char| !c.is_ascii_digit());
            let word = plain[..plain.len() - digits.len()].trim_end_matches(|c: char| c.is_whitespace() || c == '\u{a0}');
            let number = !digits.is_empty() && digits.chars().all(|c| c.is_ascii_digit()) && word.chars().all(|c| c.is_alphabetic() || c == '.');
            let figure = l.starts_with("fig-") || l.starts_with("tab-") || l.starts_with("eq-");
            Some(match kind {
                "p" => format!("#context counter(page).at(<{l}>).first()"),
                _ if figure && number && round.is_some() => format!("(@{l}[])"),
                _ if figure && number => format!("@{l}[{word}]"),
                "n" if numbered && !figure => format!("@{l}[]"),
                _ if plain.is_empty() || plain.starts_with("#link(") => return None,
                _ => format!("#link(<{l}>)[{}]", shown.trim()),
            })
        });
        match code {
            Some(c) => {
                used.insert(label.unwrap_or_default());
                out.push_str(&c);
            }
            None => {
                out.push_str(&shown);
                // The ";" that ended the call has nothing to end any more.
                if rest.starts_with(';') && rest[1..].starts_with(['(', '[', ';', '.']) { rest = &rest[1..] }
            }
        }
    }
    out.push_str(rest);
    let mut done = String::with_capacity(out.len());
    let mut rest = out.as_str();
    while let Some(a) = rest.find(LABEL) {
        done.push_str(&rest[..a]);
        let after = &rest[a + LABEL.len_utf8()..];
        let end = after.find(END).unwrap_or(after.len());
        if used.contains(&after[..end]) { done.push_str(&format!(" <{}>", &after[..end])) }
        rest = after.get(end + END.len_utf8()..).unwrap_or("");
    }
    done.push_str(rest);
    done
}

/// Tabs → boxes of the right width, space up to the margin, or dots.
fn settle_tabs(list: Vec<Piece>, stops: &[Stop], from: f64, size: f64, room: f64) -> Vec<Piece> {
    let is_tab = |p: &Piece| matches!(p, Piece::Code(c, _) if c == TAB);
    if !list.iter().any(is_tab) { return list }
    let mut parts: Vec<Vec<Piece>> = vec![vec![]];
    for p in list { if is_tab(&p) { parts.push(vec![]) } else { parts.last_mut().unwrap().push(p) } }
    let (n, mut out, mut here) = (parts.len(), vec![], from);
    let mut centered = false;
    for (k, part) in parts.into_iter().enumerate() {
        if k + 1 == n { out.extend(part); break }
        let broken = part.iter().rposition(|p| matches!(p, Piece::Break));
        if broken.is_some() { here = from }
        let wide: f64 = part[broken.map_or(0, |b| b + 1)..].iter().map(|p| match p { Piece::Text(t, f) => t.chars().count() as f64 * f.size.unwrap_or(size) * 0.52, Piece::Code(c, _) if c.starts_with(REF) => size * 5.0, Piece::Code(..) => size * 3.0, _ => 0.0 }).sum();
        let empty = wide == 0.0;
        let code = |s: String| Piece::Code(s, true);
        match stops.iter().find(|s| s.at > here + wide + if empty { 0.5 } else { size * 0.4 }) {
            Some(s) if s.side == "left" => {
                let gap = typ::cm(s.at - here);
                if empty { out.extend(part); out.push(code(format!("#h({gap})"))) }
                else if broken.is_some() { out.extend(part); out.push(code(format!("#h({})", typ::cm(s.at - here - wide)))) }
                else {
                    // Spaces at the end would be lost in the box anyway.
                    let dots = s.fill.map(|f| format!(" #box(width: 1fr, repeat[{f}])")).unwrap_or_default();
                    out.push(code(format!("#box(width: {gap})[{}{dots}]", typ::pieces(&part).trim())));
                }
                here = s.at;
            }
            Some(s) => {
                out.extend(part);
                out.push(code(match s.fill { Some(f) => format!("#box(width: 1fr, repeat[{f}])"), None => "#h(1fr)".into() }));
                here = s.at.min(room);
                centered = s.side == "center" && k + 2 == n;
            }
            None if empty => { out.extend(part); out.push(code("#h(1.25cm)".into())); here += 35.4 }
            None => { out.extend(part); out.push(code("#h(2em)".into())); here += wide + 2.0 * size }
        }
    }
    if centered { out.push(Piece::Code("#h(1fr)".into(), true)) }
    out
}

/// A short line, all bold and larger than the text: a heading written by hand.
fn loud(list: &[Piece], size: f64) -> Option<(i64, Option<String>, String)> {
    let mut seen: Option<(f64, Option<String>)> = None;
    let mut letters = 0;
    for p in list {
        match p {
            Piece::Text(t, _) if t.trim().is_empty() => {}
            Piece::Text(t, f) => {
                let z = f.size?;
                if !f.bold || z < size + 0.9 || seen.as_ref().is_some_and(|s| s.0 != z) { return None }
                seen = Some((z, f.color.clone()));
                letters += t.chars().count();
            }
            _ => return None,
        }
    }
    let (z, color) = seen.filter(|_| (2..=110).contains(&letters))?;
    let plain: Vec<Piece> = list.iter().map(|p| match p { Piece::Text(t, f) => Piece::Text(t.clone(), Fmt { bold: false, under: false, size: None, color: None, ..f.clone() }), p => p.clone() }).collect();
    Some(((z * 10.0).round() as i64, color, typ::pieces(&plain).trim().to_string()))
}

/// Settings shared by most paragraphs, headings written by hand: seen once everything is read. Returns the sizes of these headings.
fn settle_shapes(blocks: &mut [Block], look: &mut Look) {
    let paras = || blocks.iter().filter_map(|b| match b { Block::Para(s, a, k) => Some((s, a, k)), _ => None });
    let body: Vec<&Shape> = paras().filter(|p| p.1.is_none()).map(|p| p.2).collect();
    let close = |a: f64, b: f64| (a - b).abs() < 1.0;
    // Same first-line indent nearly everywhere: a setting of the document.
    let first = body.iter().map(|s| s.first).find(|f| *f > 0.0).unwrap_or(0.0);
    let common = first > 0.0 && body.len() >= 3 && body.iter().filter(|s| close(s.first, first)).count() * 10 >= body.len() * 9;
    // Text entirely moved to the right by its style: the margin of the template, not a setting of each paragraph.
    let pad = body.iter().map(|s| (s.left, s.right)).max_by_key(|p| body.iter().filter(|s| close(s.left, p.0) && close(s.right, p.1)).count()).unwrap_or_default();
    let moved = pad != (0.0, 0.0) && body.len() >= 4 && body.iter().filter(|s| close(s.left, pad.0) && close(s.right, pad.1)).count() * 2 > body.len();
    // Headings written by hand, only if the document has no real one.
    let real = blocks.iter().any(|b| matches!(b, Block::Heading(..)));
    let mut sizes: Vec<i64> = vec![];
    if !real {
        let found: Vec<(i64, bool)> = paras().filter_map(|(_, a, k)| Some((k.loud.as_ref()?.0, a.is_some()))).collect();
        if found.len() >= 2 && paras().count() >= found.len() * 2 {
            sizes = found.iter().map(|f| f.0).collect();
            sizes.sort_by_key(|s| std::cmp::Reverse(*s));
            sizes.dedup();
            sizes.truncate(4);
        }
    }
    let count = |z: i64| paras().filter(|p| p.2.loud.as_ref().is_some_and(|l| l.0 == z)).count();
    let title = sizes.first().copied().filter(|z| sizes.len() > 1 && count(*z) == 1 && matches!(blocks.iter().find(|b| !matches!(b, Block::Blank(..))), Some(Block::Para(_, _, k)) if k.loud.as_ref().is_some_and(|l| l.0 == *z)));
    if title.is_some() { sizes.remove(0); }
    let head = |z: i64, c: &Option<String>| super::Head { size: z as f64 / 10.0, bold: true, color: c.clone(), before: 12.0, after: 6.0, ..Default::default() };
    if !sizes.is_empty() { look.headings = sizes.iter().map(|z| head(*z, &None)).collect() }
    for b in blocks.iter_mut() {
        let Block::Para(s, a, k) = b else { continue };
        if common { k.first = 0.0 }
        if moved && close(k.left, pad.0) && close(k.right, pad.1) { (k.left, k.right) = (0.0, 0.0) }
        if k.first > 0.0 { *s = format!("#h({}){s}", typ::cm(k.first)); k.first = 0.0 }
        let Some((z, color, plain)) = k.loud.clone() else { continue };
        if title == Some(z) {
            look.title = Some(super::Head { after: 12.0, ..head(z, &color) });
            look.title_center = a.as_deref() == Some("center");
            *b = Block::Title(plain);
        } else if let Some(n) = sizes.iter().position(|x| *x == z) {
            if look.headings[n].color.is_none() { look.headings[n].color = color }
            *b = Block::Heading(n + 1, if a.is_some() { format!("#align({}){}", a.as_deref().unwrap_or("center"), typ::content(&plain)) } else { plain });
        }
    }
    if common { look.indent = Some(first) }
}

fn flexible(image: &str) -> String {
    match image.find(", width: ") {
        Some(a) => { let rest = &image[a + 9..]; let e = rest.find([',', ')']).unwrap_or(rest.len()); format!("{}, width: 100%{}", &image[..a], &rest[e..]) }
        None => image.to_string(),
    }
}

fn css_width(s: &str) -> Option<f64> {
    let v = s.split(';').find_map(|p| p.trim().strip_prefix("width:"))?;
    let v = v.trim();
    if let Some(p) = v.strip_suffix("pt") { float(Some(p)) } else { v.strip_suffix("in").and_then(|i| float(Some(i))).map(|i| i * 72.0) }
}

fn pattern(l: &Level) -> String {
    let n = match l.kind.as_str() { "lowerLetter" => "a", "upperLetter" => "A", "lowerRoman" => "i", "upperRoman" => "I", _ => "1" };
    // "%1)", "(%2)", "%1.%2.": we keep what surrounds the last number.
    let last = l.text.rfind('%').map(|k| (k, &l.text[k + 1..])).map(|(k, r)| (l.text[..k].chars().last().filter(|c| *c == '('), r.trim_start_matches(|c: char| c.is_ascii_digit())));
    let (open, close) = last.unwrap_or((None, "."));
    let close: String = close.chars().filter(|c| ".):-".contains(*c)).take(1).collect();
    format!("{}{n}{}", open.map(String::from).unwrap_or_default(), if close.is_empty() { ".".into() } else { close })
}

/// Most common letters of symbol fonts (Wingdings, Symbol).
pub fn symbol(font: &str, code: u32) -> &'static str {
    let c = code & 0xFF;
    if font.eq_ignore_ascii_case("wingdings 3") { return match c { 0x75 | 0x7D => "▶", 0x74 | 0x7C => "◀", 0x70 => "▲", 0x71 => "▼", 0xE0 | 0x22 => "→", _ => "▶" } }
    if font.to_lowercase().contains("wingdings") {
        return match c { 0xE0 | 0xF0 => "→", 0xDF => "←", 0xFC | 0xFE => "✓", 0xFB | 0xFD => "✗", 0xA8 | 0x6F => "☐", 0x4A => "☺", 0xA7 | 0x6E => "■", 0x6C => "●", 0x28 => "☎", 0x2A => "✉", _ => "•" };
    }
    match c { 0xB7 => "•", 0xAE => "→", 0xAC => "←", 0xB3 => "≥", 0xA3 => "≤", 0xB1 => "±", 0xB4 => "×", 0xB8 => "÷", 0xB9 => "≠", 0xBB => "≈", 0xA5 => "∞", 0x61 => "α", 0x62 => "β", 0x67 => "γ", 0x64 => "δ", 0x44 => "Δ", 0x70 => "π", 0x6D => "μ", 0x6C => "λ", 0x57 => "Ω", 0x53 => "Σ", 0xB0 => "°", _ => "•" }
}

/// "Figure 3 – Title" → "Title": Typst writes the word and the number itself.
pub fn caption_text(s: &str) -> usize {
    const WORDS: [&str; 18] = ["figure", "fig", "tableau", "tabelle", "table", "tab", "abbildung", "abb", "illustration", "image", "équation", "equation", "gleichung", "graphique", "schéma", "chart", "photo", "listing"];
    let lower = s.to_lowercase();
    let start = lower.len() - lower.trim_start().len();
    let Some(w) = WORDS.iter().find(|w| lower[start..].starts_with(**w)) else { return 0 };
    if lower.len() != s.len() { return 0 }
    let mut at = start + w.len();
    let mut digits = false;
    for c in s[at..].chars() {
        if c.is_ascii_digit() { digits = true } else if !(c.is_whitespace() || ".:-–—\u{a0})".contains(c)) { break }
        at += c.len_utf8();
    }
    if digits { at } else { 0 }
}

fn strip_caption(list: Vec<Piece>) -> Vec<Piece> {
    let whole: String = list.iter().map(|p| match p { Piece::Text(t, _) => t.as_str(), _ => "\u{1}" }).collect();
    let mut cut = caption_text(&whole);
    list.into_iter()
        .filter_map(|p| match p {
            Piece::Text(t, f) if cut > 0 => {
                let k = cut.min(t.len());
                cut -= k;
                (k < t.len()).then(|| Piece::Text(t[k..].to_string(), f))
            }
            p => Some(p),
        })
        .collect()
}

/// Blocks → Typst text.
fn render(blocks: Vec<Block>) -> String {
    let mut out: Vec<String> = vec![];
    let mut it = tidy(blocks).into_iter().peekable();
    while let Some(b) = it.next() {
        match b {
            Block::Heading(n, s) => out.push(format!("{} {s}", "=".repeat(n))),
            Block::Title(s) => out.push(format!("#title[{s}]")),
            Block::Subtitle(s) => out.push(format!("#subtitle[{s}]")),
            Block::Blank(h, _) => out.push(format!("#v({})", typ::cm(h))),
            Block::Para(s, a, k) => {
                let mut text = typ::line_start(&s);
                let framed = a.is_some() || k.left > 0.0 || k.right > 0.0 || k.hang > 0.0;
                // Several paragraphs placed the same way: a single block. Lines without space between them: line breaks.
                let mut tight = k.tight && k.hang == 0.0 && short(&s);
                while let Some(Block::Para(_, b, n)) = it.peek() {
                    if *b != a || (n.left, n.right, n.hang) != (k.left, k.right, k.hang) || !(framed || tight && n.before < 3.0) { break }
                    let joined = tight && n.before < 3.0;
                    let Some(Block::Para(s, _, n)) = it.next() else { break };
                    text += if joined { " \\\n" } else { "\n\n" };
                    text += &typ::line_start(&s);
                    tight = n.tight && n.hang == 0.0 && short(&s);
                }
                if k.hang > 0.0 { text = format!("#set par(hanging-indent: {})\n{text}", typ::cm(k.hang)) }
                if let Some(a) = &a { text = format!("#align({a}){}", typ::content(&text)) }
                let pad: Vec<String> = [("left", k.left), ("right", k.right)].iter().filter(|p| p.1 > 0.0).map(|p| format!("{}: {}", p.0, typ::cm(p.1))).collect();
                if !pad.is_empty() { text = format!("#pad({}){}", pad.join(", "), typ::content(&text)) }
                else if k.hang > 0.0 && a.is_none() { text = format!("#{}", typ::content(&text)) }
                out.push(text);
            }
            Block::Quote(s) => out.push(format!("#quote(block: true)[{s}]")),
            Block::Math(m) => {
                let code = |m: &str| if m.contains('\n') { format!("$\n  {m}\n$") } else { format!("$ {m} $") };
                let (m, label) = m.find(LABEL).map_or((m.as_str(), ""), |k| m.split_at(k));
                out.push(match m.strip_suffix(super::math::NUMBER) {
                    Some(m) => format!("#math.equation(block: true, numbering: \"(1)\", {}){label}", code(m)),
                    None => code(&m.replace(super::math::NUMBER, "")),
                });
            }
            Block::Code(c) => out.push(c),
            Block::Break(c) => { if !out.is_empty() && out.last().is_none_or(|l| l != c) { out.push(c.into()) } }
            Block::Shade(look, first) => {
                let mut l = vec![first];
                while let Some(Block::Shade(f, _)) = it.peek() { if *f != look { break } if let Some(Block::Shade(_, s)) = it.next() { l.push(s) } }
                out.push(format!("#block(width: 100%, {look}, inset: 5pt){}", typ::content(&l.join("\n\n"))));
            }
            Block::Mono(first) => {
                let mut l = vec![first];
                while let Some(Block::Mono(_)) = it.peek() { if let Some(Block::Mono(m)) = it.next() { l.push(m) } }
                let code = l.join("\n");
                let fence = if code.contains("```") { "`````" } else { "```" };
                out.push(format!("{fence}\n{code}\n{fence}"));
            }
            Block::Picture(p, side) => match it.peek() {
                Some(Block::Caption(_)) => {
                    let Some(Block::Caption(c)) = it.next() else { continue };
                    out.push(figure(&p, &c));
                }
                _ => out.push(match side { Some(a) => format!("#align({a}, {p})"), None => format!("#{p}") }),
            },
            Block::Table(t, side) => match it.peek() {
                Some(Block::Caption(_)) => {
                    let Some(Block::Caption(c)) = it.next() else { continue };
                    out.push(figure(t.trim_start_matches('#'), &c));
                }
                _ => out.push(match side { Some(a) => format!("#align({a}, {})", t.trim_start_matches('#')), None => t }),
            },
            Block::Caption(c) => match it.peek() {
                // Word often puts a table's caption above it.
                Some(Block::Table(..)) => {
                    let Some(Block::Table(t, _)) = it.next() else { continue };
                    out.push(figure(t.trim_start_matches('#'), &c));
                }
                // Not a figure for Typst: nothing can point to it.
                _ => out.push(format!("#align(center)[_{}_]", c.split(LABEL).next().unwrap_or("").replace('_', "\\_"))),
            },
            Block::Item { level, sign, body, list, shape } => {
                let mut l = vec![(level, sign, body)];
                while let Some(Block::Item { list: other, .. }) = it.peek() {
                    if shape.is_some() && *other != list { break }
                    if let Some(Block::Item { level, sign, body, .. }) = it.next() { l.push((level, sign, body)) }
                }
                out.push(items(l, shape));
            }
        }
    }
    out.join("\n\n")
}

fn figure(body: &str, caption: &str) -> String {
    let (caption, label) = caption.split_once(LABEL).map_or((caption, String::new()), |(c, l)| (c, format!("{LABEL}{l}")));
    format!("#figure(\n{},\n  caption: [{caption}],\n){label}", typ::indent(body, 2))
}

/// A line of an address, a signature: not a full paragraph.
fn short(s: &str) -> bool { !s.contains('\n') && s.chars().count() < 90 }

/// Empty paragraphs: a single one only separates two paragraphs, which Typst does by itself; several make a space.
/// Paragraph moved to the right between two items: the continuation of the first.
fn tidy(blocks: Vec<Block>) -> Vec<Block> {
    let mut out: Vec<Block> = Vec::with_capacity(blocks.len());
    let mut it = blocks.into_iter().peekable();
    while let Some(b) = it.next() {
        match b {
            Block::Blank(h, exact) => {
                let (mut n, mut high) = (if exact { 2 } else { 1 }, h);
                while let Some(Block::Blank(h, exact)) = it.peek() { n += if *exact { 2 } else { 1 }; high += h; it.next(); }
                let useless = match it.peek() {
                    None | Some(Block::Break(_)) => true,
                    Some(Block::Caption(_)) => matches!(out.last(), Some(Block::Picture(..) | Block::Table(..))),
                    Some(Block::Table(..) | Block::Picture(..)) => matches!(out.last(), Some(Block::Caption(_))),
                    _ => false,
                };
                if n >= 2 && !useless { out.push(Block::Blank(high, true)) }
            }
            Block::Para(s, None, k) if k.left >= 14.0 && matches!(it.peek(), Some(Block::Item { .. })) && matches!(out.last(), Some(Block::Item { .. })) => {
                if let Some(Block::Item { body, .. }) = out.last_mut() { *body += &format!("\n\n{}", typ::line_start(&s)) }
            }
            b => out.push(b),
        }
    }
    out
}

/// The first `n` levels of a numbering: "1.a)i.1.a)" → "1.a)".
fn levels(p: &str, n: usize) -> String {
    let mut seen = 0;
    let mut cut = p.len();
    for (k, c) in p.char_indices() { if c.is_alphanumeric() { seen += 1; if seen > n { cut = k; break } } }
    let cut = if p[..cut].ends_with('(') && cut < p.len() { cut - 1 } else { cut };
    p[..cut].to_string()
}

fn items(list: Vec<(usize, String, String)>, shape: Option<String>) -> String {
    let least = list.iter().map(|i| i.0).min().unwrap_or(0);
    let mut out = vec![];
    // Number expected at each level: "+" is enough while the sequence is normal.
    let mut next: Vec<usize> = vec![];
    let mut above = 0;
    for (k, (level, sign, body)) in list.iter().enumerate() {
        let d = (level - least).min(if k == 0 { 0 } else { above + 1 });
        next.resize(d + 1, 1);
        above = d;
        let n: usize = sign.trim_end_matches('.').parse().unwrap_or(0);
        let sign = if n == 0 { next[d] = 1; "-".to_string() } else if n == next[d] { next[d] += 1; "+".into() } else { next[d] = n.saturating_add(1); sign.clone() };
        let pad = "  ".repeat(d);
        out.push(format!("{pad}{sign} {}", typ::indent(&typ::line_start(body), pad.len() + sign.len() + 1).trim_start()));
    }
    let s = out.join("\n");
    // "1. a) i." does not show when there is only one level: the default numbering is enough.
    let deep = next.len().max(list.iter().map(|i| i.0 - least + 1).max().unwrap_or(1)).min(3);
    let shape = shape.map(|p| levels(&p, deep)).filter(|p| p != "1.");
    match shape { Some(p) => format!("#[\n  #set enum(numbering: {})\n{}\n]", typ::string(&p), typ::indent(&s, 2)), None => s }
}

fn page(s: Node<'_, '_>) -> Page {
    let g = |n: &str, k: &str, d: f64| child(s, n).and_then(|e| float(at(e, k))).map(|v| v.abs() / TWIP).unwrap_or(d);
    let cols = child(s, "cols").and_then(|c| float(at(c, "num"))).unwrap_or(1.0).clamp(1.0, 6.0) as usize;
    let (w, h) = (g("pgSz", "w", 595.3).clamp(50.0, 5000.0), g("pgSz", "h", 841.9).clamp(50.0, 5000.0));
    let m = [g("pgMar", "top", 70.9).min(h * 0.4), g("pgMar", "right", 70.9).min(w * 0.4), g("pgMar", "bottom", 70.9).min(h * 0.4), g("pgMar", "left", 70.9).min(w * 0.4)];
    Page { w, h, m, cols, kind: child(s, "type").and_then(|t| at(t, "val")).unwrap_or("nextPage").to_string() }
}

pub fn read(bytes: Vec<u8>, clean: bool) -> Result<Imported> {
    let mut pack = Package::open(bytes)?;
    let main = pack.rels("").into_values().find(|r| r.kind == "officeDocument").map(|r| r.target).unwrap_or_else(|| "word/document.xml".into());
    let text = pack.text(&main).ok_or_else(|| Error::msg("Ce fichier n'est pas un document Word (.docx)."))?;
    let doc = parse(&text)?;
    let body = child(doc.root_element(), "body").ok_or_else(|| Error::msg("Ce fichier n'est pas un document Word (.docx)."))?;
    let rels = pack.rels(&main);
    let part = |kind: &str| rels.values().find(|r| r.kind == kind).map(|r| r.target.clone());
    let (title, author) = properties(&mut pack);
    let theme = theme(part("theme").and_then(|p| pack.text(&p)));

    let mut styles = HashMap::new();
    let (mut base, mut after, mut line) = (vec![], 0.0, 1.0);
    if let Some(t) = part("styles").and_then(|p| pack.text(&p)) {
        let x = parse(&t)?;
        let root = x.root_element();
        base = down(root, &["docDefaults", "rPrDefault", "rPr"]).map(run_props).unwrap_or_default();
        if let Some(s) = down(root, &["docDefaults", "pPrDefault", "pPr", "spacing"]) {
            after = float(at(s, "after")).unwrap_or(0.0) / TWIP;
            line = float(at(s, "line")).unwrap_or(240.0) / 240.0;
        }
        for s in kids(root, "style") {
            let Some(id) = at(s, "styleId") else { continue };
            let p = child(s, "pPr");
            let sp = p.and_then(|p| child(p, "spacing"));
            styles.insert(id.to_string(), Style {
                name: child(s, "name").and_then(|n| at(n, "val")).unwrap_or(id).to_string(),
                based: child(s, "basedOn").and_then(|n| at(n, "val")).map(str::to_string),
                paragraph: at(s, "type") == Some("paragraph"),
                default: matches!(at(s, "default"), Some("1" | "true")),
                outline: p.and_then(|p| child(p, "outlineLvl")).and_then(|o| float(at(o, "val"))).map(|o| o as usize),
                num: p.and_then(|p| child(p, "numPr")).and_then(|n| Some((at(child(n, "numId")?, "val")?.to_string(), child(n, "ilvl").and_then(|i| float(at(i, "val"))).unwrap_or(0.0).clamp(0.0, 8.0) as usize))),
                align: p.and_then(|p| child(p, "jc")).and_then(|j| at(j, "val")).map(str::to_string),
                after: sp.and_then(|s| float(at(s, "after"))).map(|v| v / TWIP),
                before: sp.and_then(|s| float(at(s, "before"))).map(|v| v / TWIP),
                line: sp.filter(|s| at(*s, "lineRule").is_none_or(|r| r == "auto")).and_then(|s| float(at(s, "line"))).map(|v| v / 240.0),
                fill: p.and_then(shading),
                run: child(s, "rPr").map(run_props).unwrap_or_default(),
                ind: p.map(indents).unwrap_or_default(),
                tabs: p.map(stops_of).unwrap_or_default(),
                contextual: p.and_then(|p| child(p, "contextualSpacing")).is_some_and(on),
                edges: dt::edges(p.and_then(|p| child(p, "pBdr"))),
                whole: part_of(s, true),
                parts: kids(s, "tblStylePr").filter_map(|c| Some((at(c, "type")?.to_string(), part_of(c, false)))).collect(),
            });
        }
    }
    let default_style = styles.iter().find(|(_, s)| s.paragraph && s.default).map(|(k, _)| k.clone());

    let mut levels = HashMap::new();
    if let Some(t) = part("numbering").and_then(|p| pack.text(&p)) {
        let x = parse(&t)?;
        let read = |n: Node<'_, '_>| -> BTreeMap<usize, Level> {
            kids(n, "lvl").filter_map(|l| {
                let v = |k: &str| child(l, k).and_then(|c| at(c, "val"));
                Some((float(at(l, "ilvl"))? as usize, Level { kind: v("numFmt").unwrap_or("decimal").into(), text: v("lvlText").unwrap_or("%1.").into(), start: float(v("start")).unwrap_or(1.0) as usize }))
            }).collect()
        };
        let abs: HashMap<&str, BTreeMap<usize, Level>> = kids(x.root_element(), "abstractNum").filter_map(|a| Some((at(a, "abstractNumId")?, read(a)))).collect();
        for n in kids(x.root_element(), "num") {
            let (Some(id), Some(a)) = (at(n, "numId"), child(n, "abstractNumId").and_then(|a| at(a, "val"))) else { continue };
            let mut l = abs.get(a).cloned().unwrap_or_default();
            for o in kids(n, "lvlOverride") {
                if let (Some(k), Some(s)) = (float(at(o, "ilvl")), child(o, "startOverride").and_then(|s| float(at(s, "val")))) {
                    if let Some(v) = l.get_mut(&(k as usize)) { v.start = s as usize }
                }
            }
            levels.insert(id.to_string(), l);
        }
    }

    let sects: Vec<Node<'_, '_>> = body.children().filter_map(|c| if is(c, "sectPr") { Some(c) } else { down(c, &["pPr", "sectPr"]) }).collect();
    let sections: Vec<Page> = sects.iter().map(|s| page(*s)).collect();
    let mut first = sections.first().cloned().unwrap_or(Page { w: 595.3, h: 841.9, m: [70.9; 4], cols: 1, kind: String::new() });
    // Two sections of the same page with different columns: the page itself has a single one.
    let mut wrap = None;
    if first.cols > 1 && sections.get(1).is_some_and(|n| n.kind == "continuous" && n.cols != first.cols && (n.w, n.h, n.m) == (first.w, first.h, first.m)) { wrap = Some((0, first.cols)); }
    let room = (first.w - first.m[1] - first.m[3] - 36.0 * (first.cols - 1) as f64) / first.cols as f64;
    if wrap.is_some() { first.cols = 1 }
    let mut r = Reader {
        bands: vec![], wrap, page_cols: first.cols, clean, cell: vec![], in_cell: 0, after, line, size: 11.0, marks: vec![], held: vec![], targets: HashMap::new(), labels: HashSet::new(), counts: [0; 3], drop: String::new(), toc_head: false, depth: 0, captions: [0; 2], words: [None, None], centred: [None; 2],
        pack: &mut pack, styles, base, theme, levels, counters: HashMap::new(), rels: rels.clone(), foot: HashMap::new(), end: HashMap::new(), pics: Pictures::default(), fields: vec![], toc: false,
        room, default_style, notes: HashMap::new(), in_header: false, section: 0, sections, aside: vec![],
    };
    {
        let chain = r.chain(r.default_style.as_deref());
        let (a, l) = (chain.iter().rev().find_map(|s| s.after).unwrap_or(after), chain.iter().rev().find_map(|s| s.line).unwrap_or(line));
        let size = r.style_run(r.default_style.as_deref()).fmt.size.unwrap_or(10.0);
        (r.after, r.line, r.size) = (a, l, size);
    }
    for (kind, tag) in [("footnotes", "footnote"), ("endnotes", "endnote")] {
        let Some(p) = part(kind) else { continue };
        let Some(t) = r.pack.text(&p) else { continue };
        let x = parse(&t)?;
        let own = r.pack.rels(&p);
        let saved = std::mem::replace(&mut r.rels, own);
        let mut found = HashMap::new();
        for n in kids_named(x.root_element(), tag) {
            if at(n, "type").is_some_and(|t| t != "normal") { continue }
            r.in_cell += 1;
            let blocks = r.body(n);
            r.in_cell -= 1;
            let s = render(blocks);
            if let Some(id) = at(n, "id") { found.insert(id.to_string(), s.trim().to_string()); }
        }
        r.rels = saved;
        if tag == "footnote" { r.foot = found } else { r.end = found }
    }

    // Headers and footers. `None`: this section does not say, it keeps those of the one before.
    let margin_text = |r: &mut Reader<'_>, s: Node<'_, '_>, kind: &str, page: &str| -> Option<Option<String>> {
        let id = kids_named(s, kind).find(|h| at(*h, "type") == Some(page)).and_then(|h| rel_at(h, "id"))?;
        let p = rels.get(id)?.target.clone();
        let t = r.pack.text(&p)?;
        let x = parse(&t).ok()?;
        let own = r.pack.rels(&p);
        let saved = std::mem::replace(&mut r.rels, own);
        r.in_header = true;
        let b = r.body(x.root_element());
        r.in_header = false;
        r.rels = saved;
        let s = resolve(render(b), &HashMap::new(), false);
        // "#box(…)" and spaces alone: nothing to show.
        Some(Some(s).filter(|s| !s.trim().is_empty() && !s.replace("#h(1fr)", "").trim().is_empty()))
    };
    let mut bands: Vec<[Option<String>; 2]> = vec![];
    for s in &sects {
        let last = bands.last().cloned().unwrap_or_default();
        let one = |r: &mut Reader<'_>, k: usize, kind: &str| margin_text(r, *s, kind, "default").unwrap_or_else(|| last[k].clone());
        let band = [one(&mut r, 0, "headerReference"), one(&mut r, 1, "footerReference")];
        bands.push(band);
    }
    let [header, footer] = bands.first().cloned().unwrap_or_default();
    // "Different first page".
    let first_band = sects.first().filter(|s| child(**s, "titlePg").is_some_and(on)).map(|s| [margin_text(&mut r, *s, "headerReference", "first").flatten().unwrap_or_default(), margin_text(&mut r, *s, "footerReference", "first").flatten().unwrap_or_default()])
        .filter(|f| *f != [header.clone().unwrap_or_default(), footer.clone().unwrap_or_default()]);
    r.bands = bands;
    r.fields.clear();
    r.counters.clear();
    r.marks.clear();
    let mut blocks = r.body(body);
    r.close_columns(&mut blocks);
    let mut look = Look::default();
    settle_shapes(&mut blocks, &mut look);
    for w in blocks.iter().filter(|b| !matches!(b, Block::Blank(..))).collect::<Vec<_>>().windows(2) {
        match w { [Block::Caption(_), Block::Table(..)] => r.captions[0] += 1, [Block::Table(..), Block::Caption(_)] => r.captions[1] += 1, _ => {} }
    }
    let written_title = blocks.iter().find_map(|b| match b { Block::Title(t) => Some(t.clone()), _ => None });
    let main = render(blocks);

    let normal = r.style_run(r.default_style.as_deref());
    let chain = r.chain(r.default_style.as_deref());
    let by_hand = !look.headings.is_empty() || look.title.is_some();
    let mut look = Look {
        first: first_band, numbered: clean, table_caption_top: r.captions[0] > r.captions[1], words: r.words.clone(),
        page: (first.w, first.h), margin: first.m, columns: first.cols, font: normal.font.clone(), size: normal.fmt.size.unwrap_or(10.0), color: normal.fmt.color.clone(),
        after: chain.iter().rev().find_map(|s| s.after).unwrap_or(after), line: chain.iter().rev().find_map(|s| s.line).unwrap_or(line), header, footer, ..look
    };
    // Look of body text: justified if most paragraphs are.
    let paras: Vec<Node<'_, '_>> = kids(body, "p").filter(|p| p.descendants().filter(|t| is(*t, "t")).filter_map(|t| t.text()).map(str::len).sum::<usize>() > 80).collect();
    let both = paras.iter().filter(|p| down(**p, &["pPr", "jc"]).and_then(|j| at(j, "val")).or_else(|| r.chain(down(**p, &["pPr", "pStyle"]).and_then(|s| at(s, "val")).or(r.default_style.as_deref())).into_iter().rev().find_map(|s| s.align.as_deref())) == Some("both")).count();
    look.justify = both * 2 > paras.len();
    let by_name = |n: &str| r.styles.iter().find(|(_, s)| s.paragraph && s.name.eq_ignore_ascii_case(n)).map(|(k, _)| k.clone());
    let rule = |c: &[&Style]| c.iter().fold(Edges::default(), |e, s| dt::mix(&e, &s.edges))[2].clone().flatten().map(|l| dt::stroke(&l));
    for n in 1..=4 {
        if by_hand { break }
        let Some(id) = by_name(&format!("heading {n}")) else { break };
        let s = r.style_run(Some(&id));
        let c = r.chain(Some(&id));
        look.headings.push(super::Head { size: s.fmt.size.unwrap_or(look.size), bold: s.fmt.bold, italic: s.fmt.italic, color: s.fmt.color, before: c.iter().rev().find_map(|s| s.before).unwrap_or(12.0), after: c.iter().rev().find_map(|s| s.after).unwrap_or(6.0), fill: c.iter().rev().find_map(|s| s.fill.clone()).filter(|f| !f.is_empty()), upper: s.fmt.upper, rule: rule(&c) });
        if n == 1 { look.head_font = s.font }
    }
    if let Some(id) = by_name("title").filter(|_| !by_hand) {
        let s = r.style_run(Some(&id));
        look.title = Some(super::Head { size: s.fmt.size.unwrap_or(28.0), bold: s.fmt.bold, italic: s.fmt.italic, color: s.fmt.color, before: 0.0, after: 12.0, upper: s.fmt.upper, ..Default::default() });
        look.title_center = r.centred[0].unwrap_or_else(|| r.chain(Some(&id)).iter().rev().find_map(|s| s.align.as_deref()) == Some("center"));
    }
    look.subtitle_center = r.centred[1];
    // Headings numbered by Word.
    if let Some((id, _)) = by_name("heading 1").and_then(|h| r.chain(Some(&h)).iter().rev().find_map(|s| s.num.clone())) {
        if let Some(l) = r.levels.get(&id) {
            let mut p = l.values().take(3).map(pattern).collect::<Vec<_>>().join("").trim_end_matches('.').to_string();
            if p == "1.1.1" { p = "1.1".into() } // Typst repeats the last level by itself.
            if !p.is_empty() { look.numbering = Some(p) }
        }
    }
    let main = resolve(main, &r.targets, look.numbering.is_some());
    look.lang = find(doc.root_element(), "lang").and_then(|l| at(l, "val")).map(str::to_string);

    let mut notes = vec![];
    for (k, n) in std::mem::take(&mut r.notes) { notes.push((k.to_string(), n)) }
    notes.extend(r.pics.lost.drain(..).map(|f| (format!("format:{f}"), 1)));
    let files = std::mem::take(&mut r.pics.files);
    let plain_title = written_title.filter(|t| !t.contains(['#', '*', '_', '$', '\\']));
    Ok(Imported { main, look, files, notes, title: plain_title.or(title), author, slides: None })
}

/// Look written in a table style, or in one of its parts.
fn part_of(s: Node<'_, '_>, whole: bool) -> Part {
    let borders = if whole { down(s, &["tblPr", "tblBorders"]) } else { down(s, &["tcPr", "tcBorders"]).or_else(|| down(s, &["tblPr", "tblBorders"])) };
    Part { edges: dt::edges(borders), fill: down(s, &["tcPr", "shd"]).and_then(|f| at(f, "fill")).and_then(hex), run: child(s, "rPr").map(run_props).unwrap_or_default() }
}

fn kids_named<'a, 'i: 'a>(n: Node<'a, 'i>, name: &'a str) -> impl Iterator<Item = Node<'a, 'i>> + 'a {
    n.children().filter(move |c| is(*c, name))
}
