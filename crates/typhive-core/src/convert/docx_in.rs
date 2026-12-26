//! Word → Typst: headings, lists, tables, images, notes, formulas, headers. The layout goes into `style.typ`.
use std::collections::{BTreeMap, HashMap, HashSet};

use super::office::*;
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
}

#[derive(Clone, Debug)]
struct Level {
    kind: String,
    text: String,
    start: usize,
}

enum Block {
    Heading(usize, String),
    Para(String, Option<String>),
    Title(String),
    Subtitle(String),
    Quote(String),
    /// Level, written bullet or number, content, source list, number format.
    Item { level: usize, sign: String, body: String, list: String, shape: Option<String> },
    Picture(String),
    Table(String),
    Caption(String),
    Math(String),
    Code(String),
    /// Text on a coloured background (`rrggbb`); several in a row become one.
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
    aside: Vec<Block>,
}

#[derive(Default)]
struct Field {
    code: String,
    shown: bool,
    hide: bool,
    seq: bool,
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
            bold: yes("bold"), italic: yes("italic"), under: yes("under"), strike: yes("strike"), caps: yes("caps"),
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
        let mut l: Vec<&[(&'static str, String)]> = vec![&self.base];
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
                    self.inline(c, para, plain, &mut inner);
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
                    let seen = self.field(&code, out);
                    if !seen { self.inline(c, para, plain, out) }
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
                let what = if code.contains("\\c") { "#outline(title: none, target: figure)" } else { "#outline()" };
                if !self.toc || what.contains("figure") { self.aside.push(Block::Code(what.into())) }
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
                            if !hidden { f.hide = self.field(&f.code.clone(), out) }
                            self.fields.push(f);
                        }
                    }
                    Some("end") => {
                        if let Some(f) = self.fields.pop() {
                            // Field never computed by Word: no displayed result.
                            if !f.shown && !self.hiding() { self.field(&f.code, out); }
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
                "t" => out.push(Piece::Text(c.text().unwrap_or_default().to_string(), fmt.clone())),
                "tab" => out.push(Piece::Code(if self.in_header { "#h(1fr)" } else { "#h(2em)" }.into(), true)),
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
            let blocks = self.body(t);
            let body = render(blocks);
            if !body.trim().is_empty() {
                self.note("textbox");
                self.aside.push(Block::Code(format!("#block(stroke: 0.5pt, inset: 8pt, width: 100%){}", typ::content(&body))));
            }
            return;
        }
        let pic = find(d, "blip").and_then(|b| rel_at(b, "embed").or_else(|| rel_at(b, "link"))).or_else(|| find(d, "imagedata").and_then(|i| rel_at(i, "id")));
        let Some(rel) = pic.and_then(|i| self.rels.get(i)).cloned() else {
            if d.descendants().any(|x| is(x, "chart")) { self.note("chart") } else if d.descendants().any(|x| is(x, "relIds")) { self.note("smartart") } else { self.note("shape") }
            return;
        };
        if find(d, "anchor").is_some() { self.note("floating") }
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
                out.push(Piece::Code(format!("#image({args})"), true));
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
            list.clear();
        }
        // A page break alone in its paragraph comes before what follows; otherwise after the text.
        let pictures = list.iter().filter(|p| matches!(p, Piece::Code(c, _) if c.starts_with("#image("))).count();
        let only_pictures = pictures > 0 && list.iter().all(|p| match p { Piece::Text(t, _) => t.trim().is_empty(), Piece::Code(c, _) => c.starts_with("#image("), Piece::Break => true });
        if only_pictures {
            let imgs: Vec<String> = list.iter().filter_map(|p| match p { Piece::Code(c, _) => Some(c.trim_start_matches('#').to_string()), _ => None }).collect();
            out.push(Block::Picture(if let [one] = &imgs[..] { one.clone() } else {
                format!("grid(\n  columns: {},\n  gutter: 0.5em,\n  {},\n)", imgs.len().min(3), imgs.iter().map(|i| flexible(i)).collect::<Vec<_>>().join(",\n  "))
            }));
            out.append(&mut aside);
            return;
        }
        for q in &mut list {
            // Small image in the middle of a sentence.
            if let Piece::Code(c, _) = q { if c.starts_with("#image(") { *c = format!("#box({})", &c[1..]) } }
        }
        let align = prop("jc").and_then(|j| at(j, "val")).map(str::to_string).or_else(|| chain.iter().rev().find_map(|s| s.align.clone()));
        let caption = name == "caption";
        let num = prop("numPr").map(|n| (child(n, "numId").and_then(|i| at(i, "val")).unwrap_or_default().to_string(), child(n, "ilvl").and_then(|i| float(at(i, "val"))).unwrap_or(0.0).clamp(0.0, 8.0) as usize))
            .or_else(|| chain.iter().rev().find_map(|s| s.num.clone()))
            .filter(|(id, _)| self.levels.contains_key(id) && id != "0");
        if caption { list = strip_caption(list) }
        // Whole paragraph in a code font: a code block, with nothing to escape.
        let words: Vec<&Piece> = list.iter().filter(|p| !matches!(p, Piece::Text(t, _) if t.trim().is_empty())).collect();
        if !special && !words.is_empty() && words.iter().all(|p| matches!(p, Piece::Text(_, f) if f.mono) || matches!(p, Piece::Break)) {
            out.push(Block::Mono(list.iter().map(|p| match p { Piece::Text(t, _) => t.replace('\u{a0}', " "), _ => "\n".into() }).collect()));
            out.append(&mut aside);
            return;
        }
        let body = typ::pieces(&list);
        let body = body.trim().trim_end_matches('\\').trim().to_string();
        if !body.is_empty() {
            out.push(match (heading, name.as_str(), num) {
                _ if caption => Block::Caption(body),
                (Some(n), _, _) => Block::Heading(n, body),
                (_, "title", _) => Block::Title(body),
                (_, "subtitle", _) => Block::Subtitle(body),
                (_, _, Some((id, level))) => self.item(id, level, body),
                (_, "quote" | "intense quote", _) => Block::Quote(body),
                _ => {
                    let a = match align.as_deref() { Some("center") => Some("center".to_string()), Some("right" | "end") => Some("right".into()), _ => None };
                    let fill = ppr.and_then(shading).or_else(|| chain.iter().rev().find_map(|s| s.fill.clone())).filter(|f| !f.is_empty() && !["code", "macro text", "html preformatted"].contains(&name.as_str()));
                    match fill {
                        Some(f) => { let s = typ::line_start(&body); Block::Shade(f, match a { Some(a) => format!("#align({a}){}", typ::content(&s)), None => s }) }
                        None => Block::Para(body, a),
                    }
                }
            });
        }
        out.append(&mut aside);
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

    fn table(&mut self, t: Node<'_, '_>) -> String {
        let widths: Vec<f64> = child(t, "tblGrid").map(|g| kids(g, "gridCol").map(|c| float(at(c, "w")).unwrap_or(0.0) / TWIP).collect()).unwrap_or_default();
        let style = down(t, &["tblPr", "tblStyle"]).and_then(|s| at(s, "val")).map(str::to_lowercase).unwrap_or_default();
        let lines = down(t, &["tblPr", "tblBorders"]).map(|b| b.children().any(|c| c.is_element() && !matches!(at(c, "val"), Some("none" | "nil"))));
        let borders = lines.unwrap_or(!style.is_empty() && !style.contains("normal") && !style.contains("plain"));
        let grid = style == "typhivgrid";
        let mut tab = Table { borders, grid, room: self.room, ready: true, ..Default::default() };
        // Cell open downwards, by column: (row, position in the row).
        let mut open: HashMap<usize, (usize, usize)> = HashMap::new();
        let mut n = widths.len();
        for tr in t.children().flat_map(|c| if is(c, "sdt") { child(c, "sdtContent").map(|s| s.children().collect::<Vec<_>>()).unwrap_or_default() } else { vec![c] }).filter(|c| is(*c, "tr")) {
            let pr = child(tr, "trPr");
            let skip = |k: &str| pr.and_then(|p| child(p, k)).and_then(|g| float(at(g, "val"))).unwrap_or(0.0) as usize;
            let mut col = skip("gridBefore");
            let mut row: Vec<Cell> = (0..col).map(|_| Cell { cols: 1, rows: 1, ..Default::default() }).collect();
            for tc in tr.children().flat_map(|c| if is(c, "sdt") { child(c, "sdtContent").map(|s| s.children().collect::<Vec<_>>()).unwrap_or_default() } else { vec![c] }).filter(|c| is(*c, "tc")) {
                let p = child(tc, "tcPr");
                let get = |k: &str| p.and_then(|p| child(p, k));
                let span = get("gridSpan").and_then(|g| float(at(g, "val"))).unwrap_or(1.0).clamp(1.0, 200.0) as usize;
                let merge = get("vMerge").map(|m| at(m, "val").unwrap_or("continue"));
                if merge == Some("continue") {
                    if let Some(&(r, c)) = open.get(&col) {
                        let rows: &mut Vec<Vec<Cell>> = &mut tab.rows;
                        rows[r][c].rows += 1;
                        col += span;
                        continue;
                    }
                }
                if merge == Some("restart") { open.insert(col, (tab.rows.len(), row.len())); } else { open.remove(&col); }
                let blocks = self.body(tc);
                let mut al: Vec<Option<String>> = blocks.iter().map(|b| match b { Block::Para(_, a) => a.clone(), _ => None }).collect();
                al.dedup();
                let same = if al.len() == 1 { al.remove(0) } else { None };
                let blocks = if same.is_some() { blocks.into_iter().map(|b| match b { Block::Para(s, _) => Block::Para(s, None), b => b }).collect() } else { blocks };
                let v = match get("vAlign").and_then(|v| at(v, "val")) { Some("center") => Some("horizon"), Some("bottom") => Some("bottom"), _ => None };
                let align = match (same.as_deref(), v) { (Some(a), Some(b)) => Some(format!("{a} + {b}")), (Some(a), None) => Some(a.into()), (None, Some(b)) => Some(b.into()), _ => None };
                row.push(Cell { body: render(blocks), cols: span, rows: 1, fill: get("shd").and_then(|s| at(s, "fill")).and_then(hex).filter(|f| f != "ffffff"), align });
                col += span;
            }
            n = n.max(col);
            if pr.and_then(|p| child(p, "tblHeader")).is_some_and(on) && tab.header == tab.rows.len() { tab.header += 1 }
            tab.rows.push(row);
        }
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
        tab.widths = if widths.len() == n { widths } else { vec![0.0; n] };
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
                "tbl" => { let t = self.table(c); out.push(Block::Table(t)) }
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

    /// End of a Word section: the next one may have another orientation or other columns.
    fn section_end(&mut self, _s: Node<'_, '_>, out: &mut Vec<Block>) {
        let (Some(now), Some(next)) = (self.sections.get(self.section).cloned(), self.sections.get(self.section + 1).cloned()) else { return };
        self.section += 1;
        self.room = next.w - next.m[1] - next.m[3];
        let same = Page { kind: String::new(), ..now } == Page { kind: String::new(), ..next.clone() };
        if !same {
            out.push(Block::Code(format!("#set page(width: {}, height: {}, margin: (top: {}, right: {}, bottom: {}, left: {}), columns: {})", typ::cm(next.w), typ::cm(next.h), typ::cm(next.m[0]), typ::cm(next.m[1]), typ::cm(next.m[2]), typ::cm(next.m[3]), next.cols)));
        } else if next.kind != "continuous" {
            out.push(Block::Break("#pagebreak()"));
        }
    }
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
    let mut it = blocks.into_iter().peekable();
    while let Some(b) = it.next() {
        match b {
            Block::Heading(n, s) => out.push(format!("{} {s}", "=".repeat(n))),
            Block::Title(s) => out.push(format!("#title[{s}]")),
            Block::Subtitle(s) => out.push(format!("#subtitle[{s}]")),
            Block::Para(s, a) => {
                let s = typ::line_start(&s);
                out.push(match a { Some(a) => format!("#align({a}){}", typ::content(&s)), None => s });
            }
            Block::Quote(s) => out.push(format!("#quote(block: true)[{s}]")),
            Block::Math(m) => out.push(if m.contains('\n') { format!("$\n  {m}\n$") } else { format!("$ {m} $") }),
            Block::Code(c) => out.push(c),
            Block::Break(c) => { if !out.is_empty() && out.last().is_none_or(|l| l != c) { out.push(c.into()) } }
            Block::Shade(fill, first) => {
                let mut l = vec![first];
                while let Some(Block::Shade(f, _)) = it.peek() { if *f != fill { break } if let Some(Block::Shade(_, s)) = it.next() { l.push(s) } }
                out.push(format!("#block(width: 100%, fill: rgb(\"#{fill}\"), inset: 5pt){}", typ::content(&l.join("\n\n"))));
            }
            Block::Mono(first) => {
                let mut l = vec![first];
                while let Some(Block::Mono(_)) = it.peek() { if let Some(Block::Mono(m)) = it.next() { l.push(m) } }
                let code = l.join("\n");
                let fence = if code.contains("```") { "`````" } else { "```" };
                out.push(format!("{fence}\n{code}\n{fence}"));
            }
            Block::Picture(p) => match it.peek() {
                Some(Block::Caption(_)) => {
                    let Some(Block::Caption(c)) = it.next() else { continue };
                    out.push(figure(&p, &c));
                }
                _ => out.push(format!("#align(center, {p})")),
            },
            Block::Table(t) => match it.peek() {
                Some(Block::Caption(_)) => {
                    let Some(Block::Caption(c)) = it.next() else { continue };
                    out.push(figure(t.trim_start_matches('#'), &c));
                }
                _ => out.push(t),
            },
            Block::Caption(c) => match it.peek() {
                // Word often puts a table's caption above it.
                Some(Block::Table(_)) => {
                    let Some(Block::Table(t)) = it.next() else { continue };
                    out.push(figure(t.trim_start_matches('#'), &c));
                }
                _ => out.push(format!("#align(center)[_{}_]", c.replace('_', "\\_"))),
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
    format!("#figure(\n{},\n  caption: [{caption}],\n)", typ::indent(body, 2))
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

pub fn read(bytes: Vec<u8>) -> Result<Imported> {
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
    let first = sections.first().cloned().unwrap_or(Page { w: 595.3, h: 841.9, m: [70.9; 4], cols: 1, kind: String::new() });
    let mut r = Reader {
        pack: &mut pack, styles, base, theme, levels, counters: HashMap::new(), rels: rels.clone(), foot: HashMap::new(), end: HashMap::new(), pics: Pictures::default(), fields: vec![], toc: false,
        room: (first.w - first.m[1] - first.m[3]) / first.cols as f64, default_style, notes: HashMap::new(), in_header: false, section: 0, sections, aside: vec![],
    };
    for (kind, tag) in [("footnotes", "footnote"), ("endnotes", "endnote")] {
        let Some(p) = part(kind) else { continue };
        let Some(t) = r.pack.text(&p) else { continue };
        let x = parse(&t)?;
        let own = r.pack.rels(&p);
        let saved = std::mem::replace(&mut r.rels, own);
        let mut found = HashMap::new();
        for n in kids_named(x.root_element(), tag) {
            if at(n, "type").is_some_and(|t| t != "normal") { continue }
            let blocks = r.body(n);
            let s = render(blocks);
            if let Some(id) = at(n, "id") { found.insert(id.to_string(), s.trim().to_string()); }
        }
        r.rels = saved;
        if tag == "footnote" { r.foot = found } else { r.end = found }
    }

    // Header and footer of the first section.
    let margin_text = |r: &mut Reader<'_>, kind: &str| -> Option<String> {
        let s = sects.first()?;
        let id = kids_named(*s, kind).find(|h| at(*h, "type") == Some("default")).and_then(|h| rel_at(h, "id"))?;
        let p = rels.get(id)?.target.clone();
        let t = r.pack.text(&p)?;
        let x = parse(&t).ok()?;
        let own = r.pack.rels(&p);
        let saved = std::mem::replace(&mut r.rels, own);
        r.in_header = true;
        let b = r.body(x.root_element());
        r.in_header = false;
        r.rels = saved;
        let s = render(b.into_iter().map(|b| match b { Block::Picture(p) => Block::Para(format!("#{p}"), None), b => b }).collect());
        (!s.trim().is_empty()).then_some(s)
    };
    let header = margin_text(&mut r, "headerReference");
    let footer = margin_text(&mut r, "footerReference");
    r.fields.clear();
    r.counters.clear();
    let blocks = r.body(body);
    let written_title = blocks.iter().find_map(|b| match b { Block::Title(t) => Some(t.clone()), _ => None });
    let main = render(blocks);

    let normal = r.style_run(r.default_style.as_deref());
    let chain = r.chain(r.default_style.as_deref());
    let mut look = Look {
        page: (first.w, first.h), margin: first.m, columns: first.cols, font: normal.font.clone(), size: normal.fmt.size.unwrap_or(10.0), color: normal.fmt.color.clone(),
        after: chain.iter().rev().find_map(|s| s.after).unwrap_or(after), line: chain.iter().rev().find_map(|s| s.line).unwrap_or(line), header, footer, ..Default::default()
    };
    // Look of body text: justified if most paragraphs are.
    let paras: Vec<Node<'_, '_>> = kids(body, "p").filter(|p| p.descendants().filter(|t| is(*t, "t")).filter_map(|t| t.text()).map(str::len).sum::<usize>() > 80).collect();
    let both = paras.iter().filter(|p| down(**p, &["pPr", "jc"]).and_then(|j| at(j, "val")).or_else(|| r.chain(down(**p, &["pPr", "pStyle"]).and_then(|s| at(s, "val")).or(r.default_style.as_deref())).into_iter().rev().find_map(|s| s.align.as_deref())) == Some("both")).count();
    look.justify = both * 2 > paras.len();
    let by_name = |n: &str| r.styles.iter().find(|(_, s)| s.paragraph && s.name.eq_ignore_ascii_case(n)).map(|(k, _)| k.clone());
    for n in 1..=4 {
        let Some(id) = by_name(&format!("heading {n}")) else { break };
        let s = r.style_run(Some(&id));
        let c = r.chain(Some(&id));
        look.headings.push(super::Head { size: s.fmt.size.unwrap_or(look.size), bold: s.fmt.bold, italic: s.fmt.italic, color: s.fmt.color, before: c.iter().rev().find_map(|s| s.before).unwrap_or(12.0), after: c.iter().rev().find_map(|s| s.after).unwrap_or(6.0), fill: c.iter().rev().find_map(|s| s.fill.clone()).filter(|f| !f.is_empty()) });
        if n == 1 { look.head_font = s.font }
    }
    if let Some(id) = by_name("title") {
        let s = r.style_run(Some(&id));
        look.title = Some(super::Head { size: s.fmt.size.unwrap_or(28.0), bold: s.fmt.bold, italic: s.fmt.italic, color: s.fmt.color, before: 0.0, after: 12.0, fill: None });
        look.title_center = r.chain(Some(&id)).iter().rev().find_map(|s| s.align.as_deref()) == Some("center");
    }
    // Headings numbered by Word.
    if let Some((id, _)) = by_name("heading 1").and_then(|h| r.chain(Some(&h)).iter().rev().find_map(|s| s.num.clone())) {
        if let Some(l) = r.levels.get(&id) {
            let mut p = l.values().take(3).map(pattern).collect::<Vec<_>>().join("").trim_end_matches('.').to_string();
            if p == "1.1.1" { p = "1.1".into() } // Typst repeats the last level by itself.
            if !p.is_empty() { look.numbering = Some(p) }
        }
    }
    look.lang = find(doc.root_element(), "lang").and_then(|l| at(l, "val")).map(str::to_string);

    let mut notes = vec![];
    for (k, n) in std::mem::take(&mut r.notes) { notes.push((k.to_string(), n)) }
    notes.extend(r.pics.lost.drain(..).map(|f| (format!("format:{f}"), 1)));
    let files = std::mem::take(&mut r.pics.files);
    let plain_title = written_title.filter(|t| !t.contains(['#', '*', '_', '$', '\\']));
    Ok(Imported { main, look, files, notes, title: plain_title.or(title), author, slides: None })
}

fn kids_named<'a, 'i: 'a>(n: Node<'a, 'i>, name: &'a str) -> impl Iterator<Item = Node<'a, 'i>> + 'a {
    n.children().filter(move |c| is(*c, name))
}
