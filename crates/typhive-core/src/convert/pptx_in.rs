//! PowerPoint → Typst. "Like the original": every item in its place (`#pose`), template backgrounds and logos in
//! `style.typ`. "Typhiv layout": titles, texts and images poured into a brand new presentation.
use std::collections::HashMap;

use super::office::*;
use super::typ::{self, cm, num, pt, Cell, Fmt, Piece, Table};
use super::{Imported, Look, Pictures};
use crate::error::{Error, Result};

#[derive(Clone, Debug, Default, PartialEq)]
enum Bullet {
    #[default]
    None,
    Dot,
    Number(String),
}

#[derive(Clone, Debug, Default)]
struct TextStyle {
    size: f64,
    bold: bool,
    italic: bool,
    under: bool,
    strike: bool,
    base: f64,
    color: Option<String>,
    font: Option<String>,
    align: Option<&'static str>,
    bullet: Bullet,
    /// All caps.
    upper: bool,
}

/// Rectangle in points.
#[derive(Clone, Copy, Debug, Default)]
struct Frame {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    angle: f64,
    flip: (bool, bool),
}

/// From a group (scale and offset) to slide points.
#[derive(Clone, Copy)]
struct Map {
    sx: f64,
    sy: f64,
    dx: f64,
    dy: f64,
}

struct Sheet {
    text: String,
    rels: HashMap<String, Rel>,
}

struct Deck<'p> {
    pack: &'p mut Package,
    theme: Theme,
    map: HashMap<String, String>,
    pics: Pictures,
    notes: HashMap<&'static str, usize>,
    /// Theme backgrounds (`bgFillStyleLst`), and their image folder.
    backs: Option<Sheet>,
    videos: HashMap<String, String>,
    base_font: Option<String>,
    fonts: HashMap<String, usize>,
    /// "phClr" colour of the current fill.
    ph: Option<String>,
    /// Template bullet.
    dot: std::cell::RefCell<Option<String>>,
}

/// What a slide contains, for the new layout.
enum Item {
    Text(String, Frame),
    Picture(String, Frame),
    Other(String, Frame),
}

fn frame(x: Node<'_, '_>, m: Map) -> Option<Frame> {
    let (o, e) = (child(x, "off")?, child(x, "ext")?);
    let g = |n, k| float(at(n, k)).unwrap_or(0.0) / EMU;
    Some(Frame {
        x: g(o, "x") * m.sx + m.dx, y: g(o, "y") * m.sy + m.dy, w: g(e, "cx") * m.sx, h: g(e, "cy") * m.sy,
        angle: float(at(x, "rot")).unwrap_or(0.0) / 60000.0, flip: (at(x, "flipH") == Some("1"), at(x, "flipV") == Some("1")),
    })
}

impl Deck<'_> {
    fn note(&mut self, k: &'static str) {
        *self.notes.entry(k).or_default() += 1;
    }

    /// Colour of a node containing `srgbClr`, `schemeClr`…: `rrggbb`, or `rrggbbaa` if it lets the background show.
    fn color(&self, n: Node<'_, '_>) -> Option<String> {
        self.one_color(n.children().find(|c| c.is_element() && c.tag_name().name().ends_with("Clr"))?)
    }
    fn one_color(&self, c: Node<'_, '_>) -> Option<String> {
        let v = at(c, "val").unwrap_or_default();
        let base = match c.tag_name().name() {
            "srgbClr" => hex(v)?,
            "sysClr" => at(c, "lastClr").and_then(hex)?,
            "schemeClr" if v == "phClr" => self.ph.clone()?,
            "schemeClr" => {
                let k = self.map.get(v).map(String::as_str).unwrap_or(v);
                self.theme.colors.get(k)?.clone()
            }
            "prstClr" => match v { "white" => "ffffff", "red" => "ff0000", "blue" => "0000ff", "green" => "008000", "yellow" => "ffff00", "gray" | "grey" => "808080", "orange" => "ffa500", _ => "000000" }.to_string(),
            "scrgbClr" => { let p = |k| (float(at(c, k)).unwrap_or(0.0) / 100_000.0 * 255.0) as u8; format!("{:02x}{:02x}{:02x}", p("r"), p("g"), p("b")) }
            _ => return None,
        };
        let part = |k: usize| u8::from_str_radix(&base[k..k + 2], 16).unwrap_or(0) as f64 / 255.0;
        let mut rgb = [part(0), part(2), part(4)];
        let mut alpha = 1.0;
        for m in c.children().filter(Node::is_element) {
            let v = float(at(m, "val")).unwrap_or(100_000.0) / 100_000.0;
            match m.tag_name().name() {
                "lumMod" => rgb = light(rgb, |l| l * v),
                "lumOff" => rgb = light(rgb, |l| l + v),
                "shade" => rgb = rgb.map(|c| c * v),
                "tint" => rgb = rgb.map(|c| c * v + 1.0 - v),
                "alpha" => alpha = v,
                "satMod" => rgb = saturate(rgb, v),
                _ => {}
            }
        }
        let b = rgb.map(|c| (c.clamp(0.0, 1.0) * 255.0).round() as u8);
        let a = if alpha < 0.995 { format!("{:02x}", (alpha.clamp(0.0, 1.0) * 255.0).round() as u8) } else { String::new() };
        Some(format!("{:02x}{:02x}{:02x}{a}", b[0], b[1], b[2]))
    }

    /// Fill in Typst.
    fn fill(&self, n: Node<'_, '_>) -> Option<String> {
        self.fill_of(n.children().find(|c| ["solidFill", "gradFill", "pattFill"].contains(&c.tag_name().name()))?)
    }
    fn fill_of(&self, g: Node<'_, '_>) -> Option<String> {
        if is(g, "solidFill") { return self.color(g).map(|c| format!("rgb(\"#{c}\")")) }
        if is(g, "gradFill") {
            let mut stops: Vec<(f64, String)> = child(g, "gsLst").map(|l| kids(l, "gs").filter_map(|s| Some((float(at(s, "pos"))? / 1000.0, self.color(s)?))).collect()).unwrap_or_default();
            stops.sort_by(|a, b| a.0.total_cmp(&b.0));
            if stops.len() < 2 { return stops.first().map(|s| format!("rgb(\"#{}\")", s.1)) }
            stops[0].0 = 0.0;
            if let Some(l) = stops.last_mut() { l.0 = 100.0 }
            let list = stops.iter().map(|s| format!("(rgb(\"#{}\"), {}%)", s.1, num(s.0))).collect::<Vec<_>>().join(", ");
            if let Some(p) = child(g, "path") {
                let r = child(p, "fillToRect").map(|r| ["l", "t", "r", "b"].map(|k| float(at(r, k)).unwrap_or(0.0) / 1000.0)).unwrap_or([50.0; 4]);
                let (x, y) = ((r[0] + 100.0 - r[2]) / 2.0, (r[1] + 100.0 - r[3]) / 2.0);
                let far = x.max(100.0 - x).max(y.max(100.0 - y)).max(50.0);
                return Some(format!("gradient.radial({list}, center: ({}%, {}%), radius: {}%)", num(x), num(y), num(far)));
            }
            let angle = child(g, "lin").and_then(|l| float(at(l, "ang"))).unwrap_or(0.0) / 60000.0;
            return Some(format!("gradient.linear({list}, angle: {}deg)", num(angle)));
        }
        child(g, "fgClr").and_then(|c| self.color(c)).map(|c| format!("rgb(\"#{c}\")"))
    }

    fn stroke(&self, n: Node<'_, '_>, style: Option<Node<'_, '_>>) -> Option<String> {
        let ln = child(n, "ln");
        if ln.is_some_and(|l| child(l, "noFill").is_some()) { return None }
        let color = ln.and_then(|l| child(l, "solidFill")).and_then(|s| self.color(s))
            .or_else(|| style.and_then(|s| child(s, "lnRef")).filter(|r| at(*r, "idx") != Some("0")).and_then(|r| self.color(r)))?;
        let w = ln.and_then(|l| float(at(l, "w"))).unwrap_or(9525.0) / EMU;
        let dash = ln.and_then(|l| child(l, "prstDash")).and_then(|d| at(d, "val")).unwrap_or("solid");
        Some(if dash.to_lowercase().contains("dash") || dash.to_lowercase().contains("dot") {
            format!("(paint: rgb(\"#{color}\"), thickness: {}, dash: \"{}\")", pt(w), if dash.to_lowercase().contains("dash") { "dashed" } else { "dotted" })
        } else { format!("{} + rgb(\"#{color}\")", pt(w)) })
    }

    fn apply(&self, t: &mut TextStyle, n: Node<'_, '_>) {
        if let Some(v) = float(at(n, "sz")) { t.size = v / 100.0 }
        let flag = |k: &str| at(n, k).map(|v| v == "1" || v == "true");
        if let Some(b) = flag("b") { t.bold = b }
        if let Some(b) = flag("i") { t.italic = b }
        if let Some(u) = at(n, "u") { t.under = u != "none" }
        if let Some(s) = at(n, "strike") { t.strike = s != "noStrike" }
        if let Some(c) = at(n, "cap") { t.upper = c == "all" }
        if let Some(b) = float(at(n, "baseline")) { t.base = b }
        if let Some(c) = child(n, "solidFill").and_then(|s| self.color(s)) { t.color = Some(c) }
        if let Some(f) = child(n, "latin").and_then(|l| at(l, "typeface")) {
            t.font = match f { "+mj-lt" => self.theme.major.clone(), "+mn-lt" => self.theme.minor.clone(), f => Some(f.to_string()) };
        }
    }
    fn apply_par(&self, t: &mut TextStyle, n: Node<'_, '_>) {
        match at(n, "algn") { Some("ctr") => t.align = Some("center"), Some("r") => t.align = Some("right"), Some("l") => t.align = Some("left"), Some("just") => t.align = None, _ => {} }
        if child(n, "buNone").is_some() { t.bullet = Bullet::None }
        if child(n, "buChar").is_some() || child(n, "buBlip").is_some() { t.bullet = Bullet::Dot }
        let unset = self.dot.borrow().is_none();
        if let Some(c) = child(n, "buChar").and_then(|c| at(c, "char")).and_then(|c| c.chars().next()).filter(|_| unset) {
            let font = child(n, "buFont").and_then(|f| at(f, "typeface")).unwrap_or("");
            let sign = if font.to_lowercase().contains("wingdings") || font == "Symbol" { super::docx_in::symbol(font, c as u32).to_string() } else { c.to_string() };
            let color = child(n, "buClr").and_then(|c| self.color(c)).map(|c| format!("fill: rgb(\"#{c}\"), ")).unwrap_or_default();
            let size = float(child(n, "buSzPct").and_then(|b| at(b, "val"))).unwrap_or(100_000.0) / 100_000.0;
            *self.dot.borrow_mut() = Some(format!("text({color}size: {}em)[{}]", num(size), typ::esc(&sign)));
        }
        if let Some(b) = child(n, "buAutoNum") {
            let k = at(b, "type").unwrap_or("arabicPeriod");
            let sign = if k.starts_with("alphaLc") { "a" } else if k.starts_with("alphaUc") { "A" } else if k.starts_with("romanLc") { "i" } else if k.starts_with("romanUc") { "I" } else { "1" };
            t.bullet = Bullet::Number(if k.ends_with("ParenBoth") { format!("({sign})") } else if k.ends_with("ParenR") { format!("{sign})") } else { format!("{sign}.") });
        }
        if let Some(r) = child(n, "defRPr") { self.apply(t, r) }
    }

    /// Paragraphs of a text box. Returns (Typst text, shared settings).
    fn text(&mut self, body: Node<'_, '_>, styles: &[Node<'_, '_>], rels: &HashMap<String, Rel>, start: &TextStyle, clean: bool) -> (String, TextStyle) {
        let scale = down(body, &["bodyPr", "normAutofit"]).and_then(|a| float(at(a, "fontScale"))).unwrap_or(100_000.0) / 100_000.0;
        struct Par { level: usize, style: TextStyle, runs: Vec<(Piece, TextStyle)> }
        let mut pars: Vec<Par> = vec![];
        for p in kids(body, "p") {
            let ppr = child(p, "pPr");
            let level = ppr.and_then(|p| float(at(p, "lvl"))).unwrap_or(0.0).clamp(0.0, 8.0) as usize;
            let mut st = start.clone();
            let name = format!("lvl{}pPr", level + 1);
            for s in styles.iter().copied().chain(child(body, "lstStyle")) {
                if let Some(l) = child(s, "defPPr") { self.apply_par(&mut st, l) }
                if let Some(l) = child(s, &name) { self.apply_par(&mut st, l) }
            }
            if let Some(p) = ppr { self.apply_par(&mut st, p) }
            let mut runs = vec![];
            for r in p.children().filter(Node::is_element) {
                let mut rs = st.clone();
                if let Some(x) = child(r, "rPr") { self.apply(&mut rs, x) }
                rs.size = (rs.size * scale * 10.0).round() / 10.0;
                match r.tag_name().name() {
                    "r" => {
                        let t = child(r, "t").and_then(|t| t.text()).unwrap_or_default().to_string();
                        let t = if rs.upper { t.to_uppercase() } else { t };
                        let url = down(r, &["rPr", "hlinkClick"]).and_then(|h| rel_at(h, "id")).and_then(|i| rels.get(i)).filter(|r| r.outside).map(|r| r.target.clone());
                        match url {
                            Some(u) if !t.trim().is_empty() => runs.push((Piece::Code(if t.trim() == u { format!("#link({})", typ::string(&u)) } else { format!("#link({})[{}]", typ::string(&u), typ::esc(&t)) }, true), rs)),
                            _ => runs.push((Piece::Text(t, Fmt::default()), rs)),
                        }
                    }
                    "br" => runs.push((Piece::Break, rs)),
                    "fld" => {
                        let t = child(r, "t").and_then(|t| t.text()).unwrap_or_default().to_string();
                        runs.push((if at(r, "type") == Some("slidenum") { Piece::Code("#context counter(page).display()".into(), true) } else { Piece::Text(t, Fmt::default()) }, rs));
                    }
                    "m" => for m in r.descendants().filter(|d| is(*d, "oMath")) {
                        let f = super::math::omml(m);
                        if !f.is_empty() { runs.push((Piece::Code(if find(r, "oMathPara").is_some() { format!("$ {f} $") } else { format!("${f}$") }, false), rs.clone())) }
                    },
                    _ => {}
                }
            }
            st.size = (st.size * scale * 10.0).round() / 10.0;
            pars.push(Par { level, style: st, runs });
        }
        // Settings of most letters: stated once for the whole box.
        let weigh = |get: &dyn Fn(&TextStyle) -> String| {
            let mut c: HashMap<String, usize> = HashMap::new();
            for (p, s) in pars.iter().flat_map(|p| &p.runs) { if let Piece::Text(t, _) = p { *c.entry(get(s)).or_default() += t.trim().chars().count() } }
            c.into_iter().max_by(|a, b| a.1.cmp(&b.1).then(b.0.cmp(&a.0))).map(|c| c.0)
        };
        let first = pars.iter().flat_map(|p| p.runs.iter().map(|r| &r.1)).next().cloned().unwrap_or_else(|| pars.first().map(|p| p.style.clone()).unwrap_or_else(|| start.clone()));
        let mut common = first.clone();
        common.size = weigh(&|s| format!("{}", s.size)).and_then(|s| s.parse().ok()).unwrap_or(first.size);
        common.bold = weigh(&|s| s.bold.to_string()).map(|s| s == "true").unwrap_or(first.bold);
        common.color = match weigh(&|s| s.color.clone().unwrap_or_default()) { Some(c) if c.is_empty() => None, Some(c) => Some(c), None => first.color.clone() };
        common.font = match weigh(&|s| s.font.clone().unwrap_or_default()) { Some(c) if c.is_empty() => None, Some(c) => Some(c), None => first.font.clone() };
        let written: Vec<&Par> = pars.iter().filter(|p| p.runs.iter().any(|r| !matches!(&r.0, Piece::Text(t, _) if t.trim().is_empty()))).collect();
        common.align = if !written.is_empty() && written.iter().all(|p| p.style.align == written[0].style.align) { written[0].style.align } else { None };
        if let Some(f) = &common.font { *self.fonts.entry(f.clone()).or_default() += 1 }
        let mut out: Vec<String> = vec![];
        let mut was_list = false;
        let mut kind = String::new();
        for p in &pars {
            let list: Vec<Piece> = p.runs.iter().map(|(piece, s)| match piece {
                Piece::Text(t, _) => Piece::Text(t.clone(), Fmt {
                    bold: s.bold != common.bold && s.bold, italic: s.italic, under: s.under, strike: s.strike, sup: s.base > 0.0, sub: s.base < 0.0,
                    color: if clean { None } else { s.color.clone().filter(|_| s.color != common.color) },
                    size: if clean || (s.size - common.size).abs() < 0.3 || s.base != 0.0 { None } else { Some(s.size) }, ..Default::default()
                }),
                p => p.clone(),
            }).collect();
            let s = typ::pieces(&list);
            let s = s.trim();
            if s.is_empty() {
                if !clean && !out.is_empty() { out.push(format!("\n#v({})", pt(p.style.size * 0.6))); was_list = false }
                continue;
            }
            let line = typ::line_start(s);
            if p.style.bullet == Bullet::None {
                let a = p.style.align.filter(|_| common.align.is_none() && !clean);
                out.push(format!("{}{}", if out.is_empty() { "" } else { "\n" }, match a { Some(a) => format!("#align({a}){}", typ::content(&line)), None => line }));
                was_list = false;
            } else {
                let (sign, shape) = match &p.style.bullet { Bullet::Number(n) => ("+", n.clone()), _ => ("-", String::new()) };
                let pad = "  ".repeat(p.level);
                if !was_list && !out.is_empty() { out.push(String::new()) }
                if !shape.is_empty() && shape != "1." && shape != kind { out.push(format!("#set enum(numbering: {})", typ::string(&shape))); kind = shape }
                out.push(format!("{pad}{sign} {}", typ::indent(&line, pad.len() + 2).trim_start()));
                was_list = true;
            }
        }
        while out.last().is_some_and(|l| l.trim().is_empty() || l.trim().starts_with("#v(")) { out.pop(); }
        (out.join("\n"), common)
    }

    /// Same placeholder in the template: by number, otherwise by kind.
    fn holder<'a, 'i>(tree: Option<Node<'a, 'i>>, kind: &str, idx: Option<&str>) -> Option<Node<'a, 'i>> {
        let all: Vec<(Node<'a, 'i>, &str, Option<&str>)> = kids(tree?, "sp").filter_map(|s| { let p = ph(s)?; Some((s, at(p, "type").unwrap_or("obj"), at(p, "idx"))) }).collect();
        let same = |a: &str, b: &str| a == b || matches!((a, b), ("title", "ctrTitle") | ("ctrTitle", "title") | ("obj", "body") | ("body", "obj") | ("subTitle", "body") | ("body", "subTitle"));
        all.iter().find(|(_, k, i)| idx.is_some() && *i == idx && same(k, kind)).or_else(|| all.iter().find(|(_, k, i)| idx.is_some() && *i == idx && !k.is_empty())).or_else(|| all.iter().find(|(_, k, _)| *k == kind)).or_else(|| all.iter().find(|(_, k, _)| same(k, kind))).map(|x| x.0)
    }

    /// Shapes of a tree, in order. `holders`: placeholders count (false for a template: they are not displayed).
    #[allow(clippy::too_many_arguments)]
    fn shapes(&mut self, tree: Node<'_, '_>, rels: &HashMap<String, Rel>, m: Map, up: [Option<Node<'_, '_>>; 2], master: Option<Node<'_, '_>>, holders: bool, clean: bool, out: &mut Vec<Item>, title: &mut Option<String>) {
        for s in tree.children().filter(Node::is_element) {
            match s.tag_name().name() {
                "AlternateContent" => if let Some(c) = choice(s) { self.shapes(c, rels, m, up, master, holders, clean, out, title) },
                "grpSp" => {
                    let Some(x) = down(s, &["grpSpPr", "xfrm"]) else { self.shapes(s, rels, m, up, master, holders, clean, out, title); continue };
                    let Some(f) = frame(x, m) else { continue };
                    let g = |n: &str, a: &str| child(x, n).and_then(|c| float(at(c, a))).unwrap_or(0.0) / EMU;
                    let (sx, sy) = (f.w / g("chExt", "cx").max(0.01), f.h / g("chExt", "cy").max(0.01));
                    self.shapes(s, rels, Map { sx, sy, dx: f.x - g("chOff", "x") * sx, dy: f.y - g("chOff", "y") * sy }, up, master, holders, clean, out, title);
                }
                "sp" | "cxnSp" => self.shape(s, rels, m, up, master, holders, clean, out, title),
                "pic" => self.picture(s, rels, m, up, clean, out),
                "graphicFrame" => {
                    let Some(f) = child(s, "xfrm").and_then(|x| frame(x, m)) else { continue };
                    if let Some(t) = find(s, "tbl") {
                        let code = self.table(t, rels, f, clean);
                        out.push(Item::Other(code, f));
                    } else if find(s, "relIds").is_some() {
                        // SmartArt: PowerPoint keeps the finished drawing next to it.
                        let Some(d) = rels.values().find(|r| r.kind == "diagramDrawing").cloned() else { self.note("smartart"); continue };
                        let (Some(t), r) = (self.pack.text(&d.target), self.pack.rels(&d.target)) else { self.note("smartart"); continue };
                        let Ok(x) = parse(&t) else { continue };
                        if let Some(tree) = child(x.root_element(), "spTree") {
                            self.shapes(tree, &r, Map { sx: 1.0, sy: 1.0, dx: f.x, dy: f.y }, [None, None], master, holders, clean, out, title);
                        }
                    } else if s.descendants().any(|d| is(d, "chart")) { self.note("chart") } else { self.note("shape") }
                }
                _ => {}
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn shape(&mut self, s: Node<'_, '_>, rels: &HashMap<String, Rel>, m: Map, up: [Option<Node<'_, '_>>; 2], master: Option<Node<'_, '_>>, holders: bool, clean: bool, out: &mut Vec<Item>, title: &mut Option<String>) {
        let p = ph(s);
        if p.is_some() && !holders { return }
        let kind = p.map(|p| at(p, "type").unwrap_or("obj")).unwrap_or("");
        if clean && ["sldNum", "dt", "ftr"].contains(&kind) { return }
        let parents: Vec<Node<'_, '_>> = if p.is_some() { up.iter().filter_map(|t| Self::holder(*t, kind, p.and_then(|p| at(p, "idx")))).collect() } else { vec![] };
        let sp = child(s, "spPr");
        let whole = Map { sx: 1.0, sy: 1.0, dx: 0.0, dy: 0.0 };
        let Some(f) = sp.and_then(|p| child(p, "xfrm")).and_then(|x| frame(x, m)).or_else(|| parents.iter().find_map(|p| down(*p, &["spPr", "xfrm"]).and_then(|x| frame(x, whole)))) else { return };
        let style = child(s, "style");
        let own_fill = |n: Node<'_, '_>, d: &Self| ["noFill", "solidFill", "gradFill", "pattFill", "blipFill"].iter().any(|k| child(n, k).is_some()).then(|| d.fill(n));
        let fill = sp.and_then(|n| own_fill(n, self)).or_else(|| parents.iter().find_map(|p| child(*p, "spPr").and_then(|n| own_fill(n, self)))).unwrap_or_else(|| style.and_then(|s| child(s, "fillRef")).filter(|r| at(*r, "idx") != Some("0")).and_then(|r| self.color(r)).map(|c| format!("rgb(\"#{c}\")")));
        let stroke = sp.and_then(|n| self.stroke(n, style));
        if let Some(b) = sp.and_then(|p| child(p, "blipFill")) {
            if let Some(c) = self.blip(b, rels) { out.push(Item::Picture(format!("image({c}, width: 100%, height: 100%, fit: \"stretch\")"), f)) }
        }
        // Text.
        let body = child(s, "txBody");
        let mut st = TextStyle { size: 18.0, color: self.map.get("tx1").and_then(|k| self.theme.colors.get(k)).cloned(), font: self.theme.minor.clone(), align: Some("left"), ..Default::default() };
        if let Some(c) = style.and_then(|s| child(s, "fontRef")).and_then(|r| self.color(r)) { st.color = Some(c) }
        let mut styles: Vec<Node<'_, '_>> = vec![];
        if p.is_some() {
            let k = match kind { "title" | "ctrTitle" => "titleStyle", "sldNum" | "dt" | "ftr" => "otherStyle", _ => "bodyStyle" };
            styles.extend(master.and_then(|m| down(m, &["txStyles", k])));
        }
        styles.extend(parents.iter().rev().filter_map(|p| down(*p, &["txBody", "lstStyle"])));
        let (text, common) = match body { Some(b) => self.text(b, &styles, rels, &st, clean), None => (String::new(), st) };
        let is_title = matches!(kind, "title" | "ctrTitle");
        if is_title && title.is_none() && !text.is_empty() {
            let one = text.replace(" \\\n", " ").split_whitespace().collect::<Vec<_>>().join(" ");
            *title = Some(one);
            if clean { return }
        }
        if clean {
            if !text.is_empty() { out.push(Item::Text(text, f)) }
            return;
        }
        let place = |f: Frame| format!("{}, {}, {}, {}", cm(f.x), cm(f.y), cm(f.w), cm(f.h));
        let turn = if f.angle != 0.0 { format!(", angle: {}deg", num(f.angle)) } else { String::new() };
        let geom = sp.and_then(|p| child(p, "prstGeom")).and_then(|g| at(g, "prst")).unwrap_or("rect").to_string();
        let custom = sp.and_then(|p| child(p, "custGeom"));
        if is(s, "cxnSp") || geom == "line" || geom.contains("Connector") {
            let (a, b) = (if f.flip.0 { (f.w, 0.0) } else { (0.0, f.w) }, if f.flip.1 { (f.h, 0.0) } else { (0.0, f.h) });
            let l = stroke.unwrap_or_else(|| "1pt".into());
            let tip = |k: &str| sp.and_then(|p| child(p, "ln")).and_then(|l| child(l, k)).and_then(|e| at(e, "type")).is_some_and(|t| t != "none");
            let tips = match (tip("headEnd"), tip("tailEnd")) { (false, false) => "", (false, true) => "end", (true, false) => "start", _ => "both" };
            if !tips.is_empty() {
                out.push(Item::Other(format!("#pose({}{turn}, inset: 0pt, arrow-line(({}, {}), ({}, {}), stroke: {l}, tip: \"{tips}\"))", place(f), cm(a.0), cm(b.0), cm(a.1), cm(b.1)), f));
                return;
            }
            out.push(Item::Other(format!("#pose({}{turn}, line(start: ({}, {}), end: ({}, {}), stroke: {l}))", place(f), cm(a.0), cm(b.0), cm(a.1), cm(b.1)), f));
            return;
        }
        let mut args = String::new();
        let mut boxed = true;
        if fill.is_some() || stroke.is_some() {
            let paint = format!("{}{}", fill.as_ref().map(|c| format!(", fill: {c}")).unwrap_or_default(), stroke.as_ref().map(|c| format!(", stroke: {c}")).unwrap_or_default());
            match (geom.as_str(), custom.and_then(|c| path(c, f)), polygon(&geom, f.w / f.h.max(0.01))) {
                (_, Some(c), _) => { boxed = false; out.push(Item::Other(format!("#pose({}{turn}, curve({}{c}))", place(f), paint.trim_start_matches(", ").to_string() + ", "), f)) }
                ("ellipse", ..) => { boxed = false; out.push(Item::Other(format!("#pose({}{turn}, ellipse(width: 100%, height: 100%{paint}))", place(f)), f)) }
                (_, _, Some(pts)) => {
                    boxed = false;
                    let l = pts.iter().map(|(x, y)| { let x = if f.flip.0 { 1.0 - x } else { *x }; format!("({}%, {}%)", num(x * 100.0), num(if f.flip.1 { 1.0 - y } else { *y } * 100.0)) }).collect::<Vec<_>>().join(", ");
                    out.push(Item::Other(format!("#pose({}{turn}, polygon({}, {l}))", place(f), paint.trim_start_matches(", ")), f));
                }
                (g, ..) => {
                    args += &paint;
                    if g.starts_with("round") {
                        let adj = sp.and_then(|p| find(p, "gd")).and_then(|g| at(g, "fmla")).and_then(|v| float(v.strip_prefix("val "))).unwrap_or(16667.0) / 100_000.0;
                        args += &format!(", radius: {}", pt(adj.min(0.5) * f.w.min(f.h)));
                    }
                }
            }
        }
        if text.is_empty() {
            if boxed && !args.is_empty() { out.push(Item::Other(format!("#pose({}{turn}{args})[]", place(f)), f)) }
            return;
        }
        let bp: Vec<Node<'_, '_>> = body.and_then(|b| child(b, "bodyPr")).into_iter().chain(parents.iter().filter_map(|p| down(*p, &["txBody", "bodyPr"]))).collect();
        let bodyp = |k: &str| bp.iter().find_map(|n| at(*n, k));
        let side = |k: &str, d: f64| float(bodyp(k)).map(|v| v / EMU).unwrap_or(d);
        let inset = [side("lIns", 7.2), side("tIns", 3.6), side("rIns", 7.2), side("bIns", 3.6)];
        if inset.iter().all(|v| (v - inset[0]).abs() < 0.05) { args += &format!(", inset: {}", pt(inset[0])) } else if inset != [7.2, 3.6, 7.2, 3.6] { args += &format!(", inset: (left: {}, top: {}, right: {}, bottom: {})", pt(inset[0]), pt(inset[1]), pt(inset[2]), pt(inset[3])) }
        let v = match bodyp("anchor") { Some("ctr") => Some("horizon"), Some("b") => Some("bottom"), _ => None };
        match (common.align.filter(|a| *a != "left"), v) { (Some(a), Some(v)) => args += &format!(", at: {a} + {v}"), (Some(a), None) => args += &format!(", at: {a} + top"), (None, Some(v)) => args += &format!(", at: left + {v}"), _ => {} }
        args += &format!(", size: {}", pt(common.size));
        if common.bold { args += ", weight: \"bold\"" }
        if let Some(c) = common.color.as_ref().filter(|c| *c != "000000") { args += &format!(", color: rgb(\"#{c}\")") }
        if let Some(fo) = &common.font { if Some(fo) != self.base_font.as_ref() { args += &format!(", font: {}", typ::string(fo)) } }
        let text = if is_title { match title { Some(t) => format!("= {t}"), None => text } } else { text };
        out.push(Item::Text(format!("#pose({}{turn}{args}){}", place(f), typ::content(&text)), f));
    }

    fn blip(&mut self, b: Node<'_, '_>, rels: &HashMap<String, Rel>) -> Option<String> {
        let rel = child(b, "blip").and_then(|b| rel_at(b, "embed").or_else(|| rel_at(b, "link"))).and_then(|i| rels.get(i))?.clone();
        let crop = child(b, "srcRect").map(|r| ["l", "t", "r", "b"].map(|k| float(at(r, k)).unwrap_or(0.0) / 100_000.0)).unwrap_or_default();
        let bytes = if rel.outside { None } else { self.pack.bytes(&rel.target) };
        let got = bytes.and_then(|x| self.pics.add(&rel.target, x, crop));
        if got.is_none() { self.note("image") }
        got.map(|f| typ::string(&f))
    }

    fn picture(&mut self, s: Node<'_, '_>, rels: &HashMap<String, Rel>, m: Map, up: [Option<Node<'_, '_>>; 2], clean: bool, out: &mut Vec<Item>) {
        let whole = Map { sx: 1.0, sy: 1.0, dx: 0.0, dy: 0.0 };
        let holder = ph(s).and_then(|p| up.iter().find_map(|t| Self::holder(*t, at(p, "type").unwrap_or("obj"), at(p, "idx"))));
        let Some(f) = down(s, &["spPr", "xfrm"]).and_then(|x| frame(x, m)).or_else(|| holder.and_then(|h| down(h, &["spPr", "xfrm"])).and_then(|x| frame(x, whole))) else { return };
        let place = format!("{}, {}, {}, {}", cm(f.x), cm(f.y), cm(f.w), cm(f.h));
        // Video stored in the file: carried over to `videos/`.
        if s.descendants().any(|d| is(d, "videoFile")) {
            let rel = s.descendants().filter(|d| is(*d, "media") || is(*d, "videoFile")).filter_map(|d| rel_at(d, "embed").or_else(|| rel_at(d, "link"))).filter_map(|i| rels.get(i)).find(|r| !r.outside && ["mp4", "webm", "m4v"].iter().any(|e| r.target.to_lowercase().ends_with(e))).cloned();
            if let Some((file, r)) = rel.and_then(|r| {
                if let Some(v) = self.videos.get(&r.target) { return Some((v.clone(), r)) }
                let b = self.pack.bytes(&r.target)?;
                let name = format!("videos/video-{}.{}", self.videos.len() + 1, if r.target.to_lowercase().ends_with("webm") { "webm" } else { "mp4" });
                self.pics.files.push((name.clone(), b));
                Some((name, r))
            }) {
                self.videos.insert(r.target, file.clone());
                let v = format!("video({}, width: 100%, height: {})", typ::string(&file), cm(f.h));
                out.push(if clean { Item::Other(format!("#{v}"), f) } else { Item::Other(format!("#pose({place}, {v})"), f) });
                return;
            }
            self.note("video");
        }
        let Some(b) = child(s, "blipFill") else { return };
        let Some(file) = self.blip(b, rels) else { return };
        let alt = down(s, &["nvPicPr", "cNvPr"]).and_then(|p| at(p, "descr")).filter(|d| !d.trim().is_empty()).map(|d| format!(", alt: {}", typ::string(d))).unwrap_or_default();
        if clean { out.push(Item::Picture(format!("{file}{alt}"), f)); return }
        let turn = if f.angle != 0.0 { format!(", angle: {}deg", num(f.angle)) } else { String::new() };
        let round = match down(s, &["spPr", "prstGeom"]).and_then(|g| at(g, "prst")) { Some("ellipse") => ", radius: 50%", Some(g) if g.starts_with("round") => ", radius: 8%", _ => "" };
        out.push(Item::Picture(format!("#pose({place}{turn}{round}, image({file}, width: 100%, height: 100%, fit: \"stretch\"{alt}))"), f));
    }

    fn table(&mut self, t: Node<'_, '_>, rels: &HashMap<String, Rel>, f: Frame, clean: bool) -> String {
        let widths: Vec<f64> = child(t, "tblGrid").map(|g| kids(g, "gridCol").map(|c| float(at(c, "w")).unwrap_or(0.0) / EMU).collect()).unwrap_or_default();
        let first = child(t, "tblPr").and_then(|p| at(p, "firstRow")) == Some("1");
        let accent = self.theme.colors.get("accent1").cloned().unwrap_or_else(|| "4472c4".into());
        let total: f64 = widths.iter().sum();
        let mut tab = Table { room: total, widths, borders: true, header: first as usize, ..Default::default() };
        let mut size: f64 = 18.0;
        for (k, tr) in kids(t, "tr").enumerate() {
            let mut row = vec![];
            for tc in kids(tr, "tc") {
                if at(tc, "hMerge") == Some("1") || at(tc, "vMerge") == Some("1") { continue }
                let head = first && k == 0;
                let st = TextStyle { size: 18.0, bold: head, color: Some(if head { "ffffff".into() } else { self.theme.colors.get("dk1").cloned().unwrap_or_else(|| "000000".into()) }), ..Default::default() };
                let (mut body, common) = match child(tc, "txBody") { Some(b) => self.text(b, &[], rels, &st, clean), None => (String::new(), st) };
                if !body.is_empty() { size = size.min(common.size) }
                if !clean && !body.is_empty() {
                    let mut a = vec![];
                    if let Some(c) = common.color.as_ref().filter(|c| *c != "000000") { a.push(format!("fill: rgb(\"#{c}\")")) }
                    if common.bold { a.push("weight: \"bold\"".into()) }
                    if !a.is_empty() { body = format!("#text({}){}", a.join(", "), typ::content(&body)) }
                }
                let pr = child(tc, "tcPr");
                let fill = pr.and_then(|p| child(p, "solidFill")).and_then(|s| self.color(s)).or_else(|| (head && !clean).then(|| accent.clone()));
                let n = |k: &str| float(at(tc, k)).unwrap_or(1.0).clamp(1.0, 200.0) as usize;
                row.push(Cell { body, stroke: None, cols: n("gridSpan"), rows: n("rowSpan"), fill: if clean { None } else { fill }, align: common.align.filter(|a| *a != "left").map(str::to_string) });
            }
            tab.rows.push(row);
        }
        let mut code = typ::table(&tab);
        let tall: Vec<String> = kids(t, "tr").map(|r| cm(float(at(r, "h")).unwrap_or(0.0) / EMU)).collect();
        if !clean && !tall.iter().any(|h| h == "0cm") { code = code.replacen("#table(\n", &format!("#table(\n  rows: ({},),\n", tall.join(", ")), 1) }
        if clean { code } else { format!("#pose({}, {}, {}, auto, inset: 0pt, size: {}){}", cm(f.x), cm(f.y), cm(f.w), pt(size), typ::content(&code)) }
    }

    /// Background of a slide or template: (fill, image).
    fn background(&mut self, root: Node<'_, '_>, rels: &HashMap<String, Rel>) -> Option<(Option<String>, Option<String>)> {
        let bg = down(root, &["cSld", "bg"])?;
        if let Some(p) = child(bg, "bgPr") {
            if let Some(b) = child(p, "blipFill") { return Some((None, self.blip(b, rels))) }
            return Some((self.fill(p), None));
        }
        let r = child(bg, "bgRef")?;
        let color = self.color(r)?;
        let plain = Some((Some(format!("rgb(\"#{color}\")")), None));
        // Background defined in the theme: gradient or image, in the colour requested here.
        let n = float(at(r, "idx")).unwrap_or(0.0) as usize;
        let Some(theme) = self.backs.take().filter(|_| n > 1000) else { return plain };
        let mut got = None;
        if let Ok(x) = parse(&theme.text) {
            if let Some(b) = find(x.root_element(), "bgFillStyleLst").and_then(|l| l.children().filter(Node::is_element).nth(n - 1001)) {
                self.ph = Some(color[..6].to_string());
                got = match b.tag_name().name() {
                    // A theme image is grey and tinted by PowerPoint: its average colour is enough.
                    "blipFill" => find(b, "duotone").and_then(|d| { let c: Vec<String> = d.children().filter(Node::is_element).filter_map(|c| self.one_color(c)).collect(); (c.len() == 2).then(|| format!("gradient.radial(rgb(\"#{}\"), rgb(\"#{}\"), center: (45%, 40%), radius: 75%)", c[1], c[0])) }).map(|f| (Some(f), None)),
                    _ => self.fill_of(b).map(|f| (Some(f), None)),
                };
                self.ph = None;
            }
        }
        self.backs = Some(theme);
        got.or(plain)
    }
}

/// More or less vivid colour, keeping its lightness.
fn saturate(c: [f64; 3], k: f64) -> [f64; 3] {
    let l = (c.iter().cloned().fold(0.0, f64::max) + c.iter().cloned().fold(1.0, f64::min)) / 2.0;
    c.map(|x| (l + (x - l) * k).clamp(0.0, 1.0))
}

/// Lightness changed, keeping the hue.
fn light(c: [f64; 3], f: impl Fn(f64) -> f64) -> [f64; 3] {
    let (max, min) = (c.iter().cloned().fold(0.0, f64::max), c.iter().cloned().fold(1.0, f64::min));
    let l = (max + min) / 2.0;
    let d = max - min;
    let s = if d == 0.0 { 0.0 } else { d / (1.0 - (2.0 * l - 1.0).abs()).max(1e-9) };
    let h = if d == 0.0 { 0.0 } else if max == c[0] { ((c[1] - c[2]) / d).rem_euclid(6.0) } else if max == c[1] { (c[2] - c[0]) / d + 2.0 } else { (c[0] - c[1]) / d + 4.0 };
    let l = f(l).clamp(0.0, 1.0);
    let k = (1.0 - (2.0 * l - 1.0).abs()) * s;
    let x = k * (1.0 - (h.rem_euclid(2.0) - 1.0).abs());
    let m = l - k / 2.0;
    let (r, g, b) = match h as u8 { 0 => (k, x, 0.0), 1 => (x, k, 0.0), 2 => (0.0, k, x), 3 => (0.0, x, k), 4 => (x, 0.0, k), _ => (k, 0.0, x) };
    [r + m, g + m, b + m]
}

fn ph<'a, 'i>(s: Node<'a, 'i>) -> Option<Node<'a, 'i>> {
    s.children().find(|c| c.is_element() && c.tag_name().name().starts_with("nv"))?.descendants().find(|d| is(*d, "ph"))
}

fn polygon(g: &str, ratio: f64) -> Option<Vec<(f64, f64)>> {
    // Arrowheads: half of their short side, like PowerPoint.
    let (h, v) = ((0.5 / ratio.max(1.0)).min(1.0), (0.5 * ratio.min(1.0)).min(1.0));
    Some(match g {
        "triangle" => vec![(0.5, 0.0), (1.0, 1.0), (0.0, 1.0)],
        "rtTriangle" => vec![(0.0, 0.0), (1.0, 1.0), (0.0, 1.0)],
        "diamond" | "flowChartDecision" => vec![(0.5, 0.0), (1.0, 0.5), (0.5, 1.0), (0.0, 0.5)],
        "parallelogram" => vec![(0.2, 0.0), (1.0, 0.0), (0.8, 1.0), (0.0, 1.0)],
        "trapezoid" => vec![(0.2, 0.0), (0.8, 0.0), (1.0, 1.0), (0.0, 1.0)],
        "hexagon" => vec![(0.2, 0.0), (0.8, 0.0), (1.0, 0.5), (0.8, 1.0), (0.2, 1.0), (0.0, 0.5)],
        "homePlate" => vec![(0.0, 0.0), (1.0 - h, 0.0), (1.0, 0.5), (1.0 - h, 1.0), (0.0, 1.0)],
        "chevron" => vec![(0.0, 0.0), (1.0 - h, 0.0), (1.0, 0.5), (1.0 - h, 1.0), (0.0, 1.0), (h, 0.5)],
        "rightArrow" => vec![(0.0, 0.25), (1.0 - h, 0.25), (1.0 - h, 0.0), (1.0, 0.5), (1.0 - h, 1.0), (1.0 - h, 0.75), (0.0, 0.75)],
        "leftArrow" => vec![(1.0, 0.25), (h, 0.25), (h, 0.0), (0.0, 0.5), (h, 1.0), (h, 0.75), (1.0, 0.75)],
        "downArrow" => vec![(0.25, 0.0), (0.25, 1.0 - v), (0.0, 1.0 - v), (0.5, 1.0), (1.0, 1.0 - v), (0.75, 1.0 - v), (0.75, 0.0)],
        "upArrow" => vec![(0.25, 1.0), (0.25, v), (0.0, v), (0.5, 0.0), (1.0, v), (0.75, v), (0.75, 1.0)],
        _ => return None,
    })
}

/// Freeform → elements of a `curve`.
fn path(c: Node<'_, '_>, f: Frame) -> Option<String> {
    let p = find(c, "path")?;
    let (w, h) = (float(at(p, "w")).unwrap_or(0.0), float(at(p, "h")).unwrap_or(0.0));
    if w <= 0.0 || h <= 0.0 { return None }
    let xy = |n: Node<'_, '_>| -> Option<String> { Some(format!("({}, {})", cm(float(at(n, "x"))? / w * f.w), cm(float(at(n, "y"))? / h * f.h))) };
    let mut out = vec![];
    for s in p.children().filter(Node::is_element) {
        let pts: Vec<String> = kids(s, "pt").filter_map(xy).collect();
        out.push(match (s.tag_name().name(), &pts[..]) {
            ("moveTo", [a]) => format!("curve.move({a})"),
            ("lnTo", [a]) => format!("curve.line({a})"),
            ("quadBezTo", [a, b]) => format!("curve.quad({a}, {b})"),
            ("cubicBezTo", [a, b, c]) => format!("curve.cubic({a}, {b}, {c})"),
            ("close", _) => "curve.close()".into(),
            _ => return None,
        });
    }
    (out.len() > 1).then(|| out.join(", "))
}

pub fn read(bytes: Vec<u8>, clean: bool, lang: &str) -> Result<Imported> {
    let mut pack = Package::open(bytes)?;
    let main = pack.rels("").into_values().find(|r| r.kind == "officeDocument").map(|r| r.target).unwrap_or_else(|| "ppt/presentation.xml".into());
    let wrong = || Error::msg("Ce fichier n'est pas une présentation PowerPoint (.pptx).");
    let text = pack.text(&main).ok_or_else(wrong)?;
    let doc = parse(&text)?;
    let root = doc.root_element();
    if !is(root, "presentation") { return Err(wrong()) }
    let rels = pack.rels(&main);
    let size = child(root, "sldSz").and_then(|s| Some((float(at(s, "cx"))? / EMU, float(at(s, "cy"))? / EMU))).unwrap_or((960.0, 540.0));
    let (title, author) = properties(&mut pack);
    let mut d = Deck { pack: &mut pack, theme: Theme::default(), map: HashMap::new(), pics: Pictures::default(), notes: HashMap::new(), backs: None, ph: None, dot: Default::default(), videos: HashMap::new(), base_font: None, fonts: HashMap::new() };
    let load = |d: &mut Deck<'_>, path: &str| Some(Sheet { text: d.pack.text(path)?, rels: d.pack.rels(path) });
    let target = |s: &Sheet, k: &str| s.rels.values().find(|r| r.kind == k).map(|r| r.target.clone());
    let whole = Map { sx: 1.0, sy: 1.0, dx: 0.0, dy: 0.0 };

    let mut layouts: Vec<(String, String)> = vec![]; // template path → name in style.typ
    let mut decor = String::new();
    let (mut out, mut any_notes, mut look_bg, mut first) = (vec![], false, HashMap::<String, usize>::new(), true);
    for id in child(root, "sldIdLst").map(|l| kids(l, "sldId").collect::<Vec<_>>()).unwrap_or_default() {
        let Some(path) = rel_at(id, "id").and_then(|i| rels.get(i)).map(|r| r.target.clone()) else { continue };
        let Some(slide) = load(&mut d, &path) else { continue };
        let sx = parse(&slide.text)?;
        if at(sx.root_element(), "show") == Some("0") { d.note("hidden"); continue }
        let layout_path = target(&slide, "slideLayout").unwrap_or_default();
        let layout = load(&mut d, &layout_path);
        let master = layout.as_ref().and_then(|l| target(l, "slideMaster")).and_then(|p| load(&mut d, &p));
        let lx = match &layout { Some(l) => Some(parse(&l.text)?), None => None };
        let mx = match &master { Some(l) => Some(parse(&l.text)?), None => None };
        d.backs = master.as_ref().and_then(|m| target(m, "theme")).and_then(|p| load(&mut d, &p));
        d.theme = theme(d.backs.as_ref().map(|t| t.text.clone()));
        d.map = HashMap::from([("bg1", "lt1"), ("tx1", "dk1"), ("bg2", "lt2"), ("tx2", "dk2")].map(|(a, b)| (a.to_string(), b.to_string())));
        if let Some(m) = mx.as_ref().and_then(|m| child(m.root_element(), "clrMap")) { for a in m.attributes() { d.map.insert(a.name().to_string(), a.value().to_string()); } }
        if d.base_font.is_none() { d.base_font = d.theme.minor.clone() }
        let (lr, mr) = (lx.as_ref().map(|x| x.root_element()), mx.as_ref().map(|x| x.root_element()));
        let tree = |r: Option<Node<'_, '_>>| -> Option<roxmltree::NodeId> { r.and_then(|r| down(r, &["cSld", "spTree"])).map(|n| n.id()) };
        let lt = tree(lr).and_then(|i| lx.as_ref()?.get_node(i));
        let mt = tree(mr).and_then(|i| mx.as_ref()?.get_node(i));
        // Template drawings (logos, bands): only once, in style.typ.
        let layout_name = if clean { String::new() } else if let Some(l) = layouts.iter().find(|l| l.0 == layout_path) { l.1.clone() } else {
            let mut items = vec![];
            if let (Some(t), Some(m)) = (mt, &master) { if lr.is_none_or(|l| at(l, "showMasterSp") != Some("0")) { d.shapes(t, &m.rels.clone(), whole, [None, None], mr, false, false, &mut items, &mut None) } }
            if let (Some(t), Some(l)) = (lt, &layout) { d.shapes(t, &l.rels.clone(), whole, [None, None], mr, false, false, &mut items, &mut None) }
            let mut code = String::new();
            let back = match (lr, &layout) { (Some(r), Some(l)) => d.background(r, &l.rels), _ => None }.or_else(|| match (mr, &master) { (Some(r), Some(m)) => d.background(r, &m.rels), _ => None });
            if let Some((_, Some(img))) = &back { code += &format!("  #place(top + left, image({img}, width: 100%, height: 100%, fit: \"cover\"))\n") }
            for i in items { let (Item::Text(c, _) | Item::Picture(c, _) | Item::Other(c, _)) = i; code += &format!("{}\n", typ::indent(&c, 2)) }
            let fill = back.and_then(|b| b.0).unwrap_or_else(|| "white".into());
            let name = format!("fond-{}", layouts.len() + 1);
            decor += &format!("\n#let {name} = (fill: {fill}, decor: [\n{code}])\n");
            layouts.push((layout_path.clone(), name.clone()));
            name
        };
        *look_bg.entry(layout_name.clone()).or_default() += 1;
        let Some(st) = down(sx.root_element(), &["cSld", "spTree"]) else { continue };
        let (mut items, mut head) = (vec![], None);
        d.shapes(st, &slide.rels, whole, [lt, mt], mr, true, clean, &mut items, &mut head);
        if find(sx.root_element(), "timing").is_some_and(|t| t.descendants().any(|x| is(x, "animEffect") || is(x, "anim") || is(x, "set"))) { d.note("animation") }
        let own = d.background(sx.root_element(), &slide.rels);
        // Speaker notes.
        let mut said = String::new();
        if let Some(n) = target(&slide, "notesSlide").and_then(|p| d.pack.text(&p)) {
            let x = parse(&n)?;
            if let Some(b) = x.root_element().descendants().filter(|s| is(*s, "sp")).find(|s| ph(*s).is_some_and(|p| at(p, "type") == Some("body"))).and_then(|s| child(s, "txBody")) {
                let (t, _) = d.text(b, &[], &HashMap::new(), &TextStyle::default(), true);
                if !t.trim().is_empty() { said = format!("#notes{}\n", typ::content(&t)); any_notes = true }
            }
        }
        if clean {
            let kind = lr.and_then(|l| at(l, "type")).unwrap_or("");
            out.push(fresh(items, head, kind == "title" || first, &said, size));
        } else {
            let mut args = vec![layout_name];
            let mut code = said;
            if let Some((fill, img)) = own {
                if let Some(f) = fill { args.push(format!("fill: {f}")) }
                if let Some(i) = img { code += &format!("#place(top + left, image({i}, width: 100%, height: 100%, fit: \"cover\"))\n") }
            }
            for i in items { let (Item::Text(c, _) | Item::Picture(c, _) | Item::Other(c, _)) = i; code += &c; code.push('\n') }
            out.push(format!("#slide({})[\n{}\n]", args.join(", "), typ::indent(code.trim_end(), 2)));
        }
        first = false;
    }
    if out.is_empty() { return Err(Error::msg("Cette présentation est vide.")) }
    let mut main = String::new();
    if any_notes {
        d.pics.files.push((crate::slides::DIAPO_FILE.into(), crate::slides::DIAPO_TYP.as_bytes().to_vec()));
        main += "#import \"diapo.typ\": *\n";
    }
    if !d.videos.is_empty() {
        d.pics.files.push((crate::slides::VIDEO_FILE.into(), crate::slides::VIDEO_TYP.as_bytes().to_vec()));
        main += "#import \"video.typ\": video\n";
    }
    if !main.is_empty() { main.push('\n') }
    main += &out.join("\n\n");
    let mut notes: Vec<(String, usize)> = d.notes.iter().map(|(k, n)| (k.to_string(), *n)).collect();
    notes.extend(d.pics.lost.iter().map(|f| (format!("format:{f}"), 1)));
    // Fonts missing from the computer: Typst uses the document's.
    let known: Vec<String> = crate::world::font_families(std::path::Path::new(".")).into_iter().map(|f| f.0).collect();
    let has = |f: &str| known.iter().any(|k| k.eq_ignore_ascii_case(f));
    if !clean {
        let mut lost: Vec<&String> = d.fonts.keys().filter(|f| !has(f)).collect();
        lost.sort();
        notes.extend(lost.iter().map(|f| (format!("font:{f}"), 1)));
    }
    let font = d.base_font.clone().filter(|f| has(f)).unwrap_or_else(|| "Libertinus Serif".into());
    let accent = d.theme.colors.get("accent1").cloned().unwrap_or_else(|| "1f5f8b".into());
    let slides = if clean { fresh_style(size, lang) } else { style(size, &font, &accent, &decor, lang, d.dot.borrow().as_deref().unwrap_or("[•]")) };
    let files = std::mem::take(&mut d.pics.files);
    Ok(Imported { main, look: Look::default(), files, notes, title, author, slides: Some(slides) })
}

/// A slide in Typhiv's layout.
fn fresh(mut items: Vec<Item>, title: Option<String>, cover: bool, notes: &str, size: (f64, f64)) -> String {
    let at = |i: &Item| match i { Item::Text(_, f) | Item::Picture(_, f) | Item::Other(_, f) => ((f.y / size.1 * 8.0).round() as i64, (f.x / size.0 * 100.0) as i64) };
    items.sort_by_key(at);
    // Very small images (bullets, logos): decoration.
    let pics: Vec<&String> = items.iter().filter_map(|i| match i { Item::Picture(p, f) if f.w * f.h > size.0 * size.1 * 0.01 => Some(p), _ => None }).collect();
    let texts: Vec<String> = items.iter().filter_map(|i| match i { Item::Text(t, _) | Item::Other(t, _) => Some(t.clone()), _ => None }).collect();
    let t = title.unwrap_or_default();
    if cover && pics.is_empty() && !t.is_empty() {
        return format!("#cover[{t}]{}\n{notes}", if texts.is_empty() { "[]".into() } else { typ::content(&texts.join("\n\n")) });
    }
    let image = |p: &String, h: usize| format!("image({p}, width: 100%, height: {h}%, fit: \"contain\")");
    let body = texts.join("\n\n");
    let mut s = if t.is_empty() { "#pagebreak(weak: true)\n".to_string() } else { format!("= {}\n", t) };
    s += notes;
    s.push('\n');
    s += &match (body.trim().is_empty(), pics.len()) {
        (_, 0) => body,
        (true, 1) => format!("#block(height: 1fr, align(center + horizon, {}))", image(pics[0], 100)),
        (true, n) => format!("#block(height: 1fr, grid(columns: (1fr,) * {}, rows: 1fr, gutter: 0.6em,\n  {},\n))", n.min(3), pics.iter().map(|p| image(p, 100)).collect::<Vec<_>>().join(",\n  ")),
        (false, n) => format!("#block(height: 1fr, grid(columns: (1.2fr, 1fr), rows: 1fr, gutter: 1.2em,\n  {},\n  {},\n))", typ::content(&body),
            if n == 1 { image(pics[0], 100) } else { format!("grid(rows: (1fr,) * {n}, gutter: 0.5em,\n    {},\n  )", pics.iter().map(|p| image(p, 100)).collect::<Vec<_>>().join(",\n    ")) }),
    };
    s.trim_end().to_string()
}

fn words(lang: &str) -> [&'static str; 3] {
    match lang {
        "en" => ["Look of the slides, kept apart from the content: change fonts and colours here.", "One element at its place: left, top, width, height.", "Backgrounds of the original template"],
        "de" => ["Aussehen der Folien, getrennt vom Inhalt: Schriften und Farben hier ändern.", "Ein Element an seinem Platz: links, oben, Breite, Höhe.", "Hintergründe der ursprünglichen Vorlage"],
        _ => ["Aspect des diapositives, séparé du contenu : changez ici les polices et les couleurs.", "Un élément à sa place : gauche, haut, largeur, hauteur.", "Fonds du modèle d'origine"],
    }
}

fn style(size: (f64, f64), font: &str, accent: &str, decor: &str, lang: &str, dot: &str) -> String {
    let w = words(lang);
    format!(
        r##"// {}
#let font = {}
#let main-color = rgb("#{accent}")

#let modele(title: none, author: none, body) = {{
  set document(title: title, author: if author == none {{ () }} else {{ author }})
  set page(width: {}, height: {}, margin: 0pt)
  set text(font: font, size: 18pt, lang: "{}")
  set par(leading: 0em, spacing: 0.3em)
  set list(indent: 0.2em, body-indent: 0.6em, spacing: 0.45em, marker: {dot})
  set enum(indent: 0.2em, body-indent: 0.6em, spacing: 0.45em)
  set table(stroke: 0.6pt + white, fill: (x, y) => if calc.odd(y) {{ main-color.lighten(80%) }} else {{ main-color.lighten(90%) }}, inset: 5pt)
  show heading: set block(above: 0pt, below: 0pt)
  body
}}

#let slide(base, fill: auto, body) = page(
  fill: if fill == auto {{ base.fill }} else {{ fill }},
  background: base.decor,
  body,
)

// {}
#let arrow-line(start, end, stroke: 1pt, tip: "end") = {{
  let s = std.stroke(stroke)
  let w = if s.thickness == auto {{ 1pt }} else {{ s.thickness }}
  let (dx, dy) = (end.at(0) - start.at(0), end.at(1) - start.at(1))
  let len = calc.max(0.01pt, calc.sqrt(dx.pt() * dx.pt() + dy.pt() * dy.pt()) * 1pt)
  let (ux, uy) = (dx / len, dy / len)
  let size = calc.min(calc.max(3 * w, 5pt), len / 2)
  let head(p, k) = place(polygon(fill: s.paint, stroke: none, p,
    (p.at(0) - k * ux * size - uy * size / 2, p.at(1) - k * uy * size + ux * size / 2),
    (p.at(0) - k * ux * size + uy * size / 2, p.at(1) - k * uy * size - ux * size / 2)))
  let cut(p, k) = (p.at(0) - k * ux * size * 0.9, p.at(1) - k * uy * size * 0.9)
  let (a, b) = (tip in ("start", "both"), tip in ("end", "both"))
  place(line(start: if a {{ cut(start, -1) }} else {{ start }}, end: if b {{ cut(end, 1) }} else {{ end }}, stroke: stroke))
  if a {{ head(start, -1) }}
  if b {{ head(end, 1) }}
}}

#let pose(
  x, y, width, height, fill: none, stroke: none, radius: 0pt, inset: (x: 7.2pt, y: 3.6pt), at: left + top,
  size: 18pt, weight: "regular", color: black, font: font, angle: 0deg, body,
) = place(top + left, dx: x, dy: y, rotate(angle, block(
  width: width, height: height, fill: fill, stroke: stroke, radius: radius, clip: radius != 0pt,
  inset: if type(body) == content and body.func() in (image, line, curve, ellipse, polygon) {{ 0pt }} else {{ inset }},
  {{
    // Hauteur de ligne comme dans PowerPoint : lettres entières, sans espace en plus.
    set text(size: size, weight: weight, fill: color, font: font, top-edge: "ascender", bottom-edge: "descender")
    show heading: set text(size: size, weight: weight)
    align(at, body)
  }},
)))

// {}
{decor}"##,
        w[0], typ::string(font), cm(size.0), cm(size.1), super::lang_code(None, lang), w[1], w[2]
    )
}

fn fresh_style(size: (f64, f64), lang: &str) -> String {
    format!(
        r##"// {}
#let font = "Libertinus Serif"
#let main-color = rgb("#1f5f8b")

#let modele(title: none, author: none, body) = {{
  set document(title: title, author: if author == none {{ () }} else {{ author }})
  set page(
    width: {}, height: {}, margin: (x: 2cm, top: 1.6cm, bottom: 1.6cm), fill: rgb("#fbfcfd"),
    footer: context align(right, text(size: 11pt, fill: luma(120), counter(page).display())),
  )
  set text(font: font, size: 20pt, lang: "{}")
  set par(leading: 0.6em)
  set list(spacing: 0.8em, marker: text(fill: main-color)[•])
  set table(stroke: (x, y) => (bottom: if y == 0 {{ 1pt + main-color }} else {{ 0.4pt + luma(200) }}), inset: 7pt)
  show heading.where(level: 1): it => {{
    pagebreak(weak: true)
    block(below: 1em, stroke: (bottom: 2pt + main-color), inset: (bottom: 0.35em), width: 100%, text(size: 30pt, weight: "bold", fill: main-color, it.body))
  }}
  body
}}

#let cover(title, subtitle) = page(fill: main-color, footer: none, align(left + horizon, {{
  set text(fill: white)
  text(size: 42pt, weight: "bold", title)
  parbreak()
  text(size: 22pt, subtitle)
}}))
"##,
        words(lang)[0], cm(size.0), cm(size.1), super::lang_code(None, lang)
    )
}
