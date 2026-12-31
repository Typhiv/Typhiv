//! PDF → Typst. A PDF contains neither paragraphs nor headings, only letters placed on a page: they are recovered
//! from sizes, spacing and alignment. Drawings and formulas, impossible to rewrite reliably, are shown as an
//! excerpt of the original page (never a wrong formula).
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Arc;

use hayro::hayro_interpret::font::Glyph;
use hayro::hayro_interpret::hayro_cmap::BfString;
use hayro::hayro_interpret::util::TransformExt;
use hayro::hayro_interpret::{interpret_page, BlendMode, CacheKey, ClipPath, Context, Device, GlyphDrawMode, Image, ImageData, InterpreterCache, Paint, PathDrawMode, SoftMask};
use hayro::hayro_syntax::object::{Array, Dict, Name, Rect as PdfRect, String as PdfString};
use hayro::hayro_syntax::page::Page;
use hayro::hayro_syntax::Pdf;
use hayro::vello_cpu::kurbo::{Affine, BezPath, Point, Rect, Shape};

use super::typ::{self, Cell, Fmt, Piece, Table};
use super::{Head, Imported, Look, Pictures};
use crate::error::{Error, Result};

const MAX_PAGES: usize = 600;

#[derive(Clone, Debug, Default)]
struct Font {
    name: String,
    bold: bool,
    italic: bool,
    mono: bool,
    math: bool,
}

/// Letter placed on the page (points, from the top left; `y` = baseline).
#[derive(Clone, Debug)]
struct Letter {
    t: String,
    x: f64,
    end: f64,
    y: f64,
    size: f64,
    font: usize,
    color: [u8; 3],
    link: usize,
}

#[derive(Default)]
struct Sheet {
    letters: Vec<Letter>,
    hidden: usize,
    /// Strokes and backgrounds: rectangle, and whether it is a "straight line or rectangle".
    paths: Vec<(Rect, bool)>,
    pictures: Vec<(Rect, u128, Vec<u8>)>,
    size: (f64, f64),
    turned: usize,
}

struct Reader<'s> {
    sheet: Sheet,
    fonts: &'s mut Vec<Font>,
    keys: &'s mut HashMap<u128, usize>,
    seen: &'s mut HashMap<u128, Vec<u8>>,
    clips: Vec<Rect>,
}

impl Reader<'_> {
    fn clip(&self) -> Rect { self.clips.last().copied().unwrap_or(Rect::new(0.0, 0.0, self.sheet.size.0, self.sheet.size.1)) }
}

impl<'a> Device<'a> for Reader<'_> {
    fn draw_glyph(&mut self, glyph: &Glyph<'a>, transform: Affine, glyph_transform: Affine, paint: &Paint<'a>, mode: &GlyphDrawMode) {
        let text = match glyph.as_unicode() { Some(BfString::Char(c)) => c.to_string(), Some(BfString::String(s)) => s, None => return };
        if matches!(mode, GlyphDrawMode::Invisible) { self.sheet.hidden += 1 }
        let m = transform * glyph_transform;
        let mut font = 0;
        let mut wide = 500.0;
        if let Glyph::Outline(g) = glyph {
            if let Some(w) = g.advance_width() { wide = f64::from(w) }
            let k = g.font_cache_key();
            font = *self.keys.entry(k).or_insert_with(|| {
                let d = g.font_data();
                let name = d.as_ref().and_then(|d| d.postscript_name.clone()).unwrap_or_default();
                let name = name.split_once('+').map_or(name.as_str(), |(a, b)| if a.len() == 6 { b } else { name.as_str() }).to_string();
                let l = name.to_lowercase();
                let has = |w: &[&str]| w.iter().any(|x| l.contains(x));
                self.fonts.push(Font {
                    bold: has(&["bold", "black", "heavy", "semibold", "cmbx", "-bd"]) || d.as_ref().and_then(|d| d.weight).is_some_and(|w| w >= 600), italic: has(&["italic", "oblique", "cmti", "-it"]) || d.as_ref().is_some_and(|d| d.is_italic) && !has(&["cmmi", "math"]),
                    mono: has(&["mono", "courier", "consol", "cmtt", "code"]) || d.as_ref().is_some_and(|d| d.is_monospace), math: has(&["cmmi", "cmsy", "cmex", "msbm", "msam", "math", "cmbsy"]), name,
                });
                self.fonts.len() - 1
            });
        }
        let (at, end, top) = (m * Point::ORIGIN, m * Point::new(wide, 0.0), m * Point::new(0.0, 1000.0));
        if (end.y - at.y).abs() > (end.x - at.x).abs() * 0.2 && !text.trim().is_empty() { self.sheet.turned += 1; return }
        let (w, h) = self.sheet.size;
        if at.x < -5.0 || at.x > w + 5.0 || at.y < -5.0 || at.y > h + 5.0 { return }
        let color = match paint { Paint::Color(c) => { let c = c.to_rgba().to_rgba8(); [c[0], c[1], c[2]] } _ => [0; 3] };
        self.sheet.letters.push(Letter { t: text, x: at.x, end: end.x, y: at.y, size: (top - at).hypot(), font, color, link: 0 });
    }
    fn draw_path(&mut self, path: &BezPath, t: Affine, paint: &Paint<'a>, _: &PathDrawMode) {
        // White on the page: a background, not a drawing.
        if let Paint::Color(c) = paint { let c = c.to_rgba().to_rgba8(); if c[3] < 5 || c[..3].iter().all(|v| *v > 250) { return } }
        let b = t.transform_rect_bbox(path.bounding_box()).intersect(self.clip());
        if b.width() < 0.0 || b.height() < 0.0 || !b.is_finite() { return }
        let straight = path.elements().iter().all(|e| !matches!(e, hayro::vello_cpu::kurbo::PathEl::QuadTo(..) | hayro::vello_cpu::kurbo::PathEl::CurveTo(..)));
        let slim = b.width() < 2.5 || b.height() < 2.5;
        let boxy = straight && (slim || (path.area().abs() * t.determinant().abs() - b.area()).abs() < b.area() * 0.02 + 0.5);
        self.sheet.paths.push((b, boxy));
    }
    fn draw_image(&mut self, image: Image<'a, '_>, t: Affine) {
        let b = t.transform_rect_bbox(Rect::new(0.0, 0.0, image.width() as f64, image.height() as f64)).intersect(self.clip());
        if b.width() < 8.0 || b.height() < 8.0 { return }
        let c = t.as_coeffs();
        let Image::Raster(r) = image else { self.sheet.paths.push((b, false)); return };
        let key = r.cache_key();
        // Tilted or upside down: an excerpt of the page is safer.
        if c[1].abs() > 1e-3 || c[2].abs() > 1e-3 || c[0] < 0.0 || c[3] < 0.0 { self.sheet.paths.push((b, false)); return }
        let bytes = self.seen.entry(key).or_insert_with(|| {
            let mut out = vec![];
            r.with_rgba(|d, a| { out = encode(d, a).unwrap_or_default() }, None);
            out
        });
        if bytes.is_empty() { self.sheet.paths.push((b, false)) } else { self.sheet.pictures.push((b, key, bytes.clone())) }
    }
    fn push_clip_path(&mut self, c: &ClipPath) { let r = self.clip().intersect(c.path.bounding_box()); self.clips.push(r) }
    fn pop_clip_path(&mut self) { self.clips.pop(); }
    fn set_soft_mask(&mut self, _: Option<SoftMask<'a>>) {}
    fn set_blend_mode(&mut self, _: BlendMode) {}
    fn push_transparency_group(&mut self, _: f32, _: Option<SoftMask<'a>>, _: BlendMode) {}
    fn pop_transparency_group(&mut self) {}
}

/// PNG, or JPEG for a photo (much lighter).
fn encode(d: ImageData, alpha: Option<hayro::hayro_interpret::LumaData>) -> Option<Vec<u8>> {
    use image::{DynamicImage, GrayImage, ImageFormat, RgbImage, RgbaImage};
    let (w, h) = (d.width(), d.height());
    let alpha = alpha.filter(|a| (a.width, a.height) == (w, h) && a.data.iter().any(|v| *v < 250));
    let opaque = alpha.is_none();
    let img = match (d, alpha) {
        (ImageData::Rgb(c), None) => DynamicImage::ImageRgb8(RgbImage::from_raw(w, h, c.data)?),
        (ImageData::Luma(c), None) => DynamicImage::ImageLuma8(GrayImage::from_raw(w, h, c.data)?),
        (ImageData::Rgb(c), Some(a)) => DynamicImage::ImageRgba8(RgbaImage::from_raw(w, h, c.data.chunks_exact(3).zip(&a.data).flat_map(|(c, a)| [c[0], c[1], c[2], *a]).collect())?),
        (ImageData::Luma(c), Some(a)) => DynamicImage::ImageRgba8(RgbaImage::from_raw(w, h, c.data.iter().zip(&a.data).flat_map(|(c, a)| [*c, *c, *c, *a]).collect())?),
    };
    let mut out = std::io::Cursor::new(vec![]);
    img.write_to(&mut out, ImageFormat::Png).ok()?;
    let png = out.into_inner();
    if opaque && png.len() > 300_000 {
        let mut j = std::io::Cursor::new(vec![]);
        if image::codecs::jpeg::JpegEncoder::new_with_quality(&mut j, 88).encode_image(&img).is_ok() && j.get_ref().len() < png.len() / 2 { return Some(j.into_inner()) }
    }
    Some(png)
}

/// A written line.
#[derive(Clone, Debug)]
struct Line {
    l: Vec<Letter>,
    x: f64,
    end: f64,
    y: f64,
    size: f64,
    /// Start of each piece separated by a large gap.
    cuts: Vec<usize>,
}

impl Line {
    fn text(&self) -> String {
        let mut s = String::new();
        for (k, l) in self.l.iter().enumerate() { if self.cuts.contains(&k) { s.push(' ') } s.push_str(&l.t) }
        s.trim().to_string()
    }
    fn all(&self, f: impl Fn(&Letter) -> bool) -> bool { self.l.iter().filter(|l| !l.t.trim().is_empty()).all(f) }
}

fn lines(letters: Vec<Letter>) -> Vec<Line> {
    let mut out: Vec<Line> = vec![];
    for mut l in letters {
        l.t = l.t.chars().filter(|c| !c.is_control() || *c == '\u{ad}').map(|c| match c { '\u{a0}' => ' ', c => c }).collect::<String>().replace('ﬁ', "fi").replace('ﬂ', "fl").replace('ﬀ', "ff").replace('ﬃ', "ffi").replace('ﬄ', "ffl");
        if l.t.is_empty() { continue }
        if let Some(p) = out.last_mut() {
            let last = p.l.last().cloned().unwrap_or_else(|| l.clone());
            let s = p.size.max(l.size).max(1.0);
            let (gap, dy) = (l.x - last.end, (l.y - p.y).abs());
            // Same text drawn twice (fake bold).
            if l.t == last.t && (l.x - last.x).abs() < 0.12 * s && dy < 0.12 * s { continue }
            // Superscript or subscript: smaller and slightly shifted.
            let small = l.size < p.size * 0.85 || last.size < l.size * 0.85;
            if (dy < s * 0.15 || small && dy < s * 0.55) && gap > -s * 0.7 && gap < s * 25.0 {
                if gap > s * 1.6 && !last.t.trim().is_empty() || gap > s * 2.5 { p.cuts.push(p.l.len()) }
                else if gap > s * 0.16 && !last.t.ends_with(' ') && !l.t.starts_with(' ') { p.l.push(Letter { t: " ".into(), x: last.end, end: l.x, ..last.clone() }) }
                if l.size > p.size && !l.t.trim().is_empty() { p.y = l.y; p.size = l.size }
                p.end = p.end.max(l.end);
                p.l.push(l);
                continue;
            }
        }
        if l.t.trim().is_empty() { continue }
        out.push(Line { x: l.x, end: l.end, y: l.y, size: l.size, cuts: vec![], l: vec![l] });
    }
    for p in &mut out {
        // Accent placed separately, on or before its letter (old LaTeX PDFs): "´e" → "é".
        let mut k = 0;
        while k + 1 < p.l.len() {
            let m = match p.l[k].t.as_str() { "´" | "\u{301}" => '\u{301}', "`" | "\u{300}" => '\u{300}', "ˆ" | "\u{302}" => '\u{302}', "¨" | "\u{308}" => '\u{308}', "˜" => '\u{303}', "¸" => '\u{327}', _ => { k += 1; continue } };
            if (p.l[k + 1].x - p.l[k].x).abs() < p.size * 0.5 {
                let t = super::latex_in::compose(&format!("{}{m}", p.l[k + 1].t));
                p.l[k + 1].t = t;
                p.l.remove(k);
                for c in &mut p.cuts { if *c > k { *c -= 1 } }
            } else { k += 1 }
        }
        while p.l.last().is_some_and(|l| l.t.trim().is_empty()) { p.l.pop(); }
        p.end = p.l.iter().map(|l| l.end).fold(p.x, f64::max);
        let n = p.l.len();
        p.cuts.retain(|c| *c < n && *c > 0);
    }
    out.retain(|p| !p.l.is_empty());
    out
}

fn common(v: impl Iterator<Item = (f64, usize)>, step: f64) -> Option<f64> {
    let mut m: BTreeMap<i64, usize> = BTreeMap::new();
    for (x, n) in v { *m.entry((x / step).round() as i64).or_default() += n }
    m.into_iter().max_by_key(|(k, n)| (*n, -*k)).map(|(k, _)| k as f64 * step)
}

#[derive(Clone, Debug)]
struct Para { lines: Vec<Line>, center: bool }
impl Para {
    /// Size of most letters: a single big word does not change that of the paragraph.
    fn size(&self) -> f64 {
        let mut n: std::collections::BTreeMap<i64, usize> = Default::default();
        for l in self.lines.iter().flat_map(|l| &l.l).filter(|l| !l.t.trim().is_empty()) { *n.entry((l.size * 10.0).round() as i64).or_default() += 1 }
        n.into_iter().max_by_key(|x| x.1).map_or(self.lines[0].size, |x| x.0 as f64 / 10.0)
    }
}

enum Item {
    Para(Para),
    Code(String, Rect),
    Picture(Rect, String),
}

impl Item {
    fn area(&self) -> Rect {
        match self {
            Item::Code(_, r) | Item::Picture(r, _) => *r,
            Item::Para(p) => p.lines.iter().map(|l| Rect::new(l.x, l.y - l.size * 0.75, l.end, l.y + l.size * 0.25)).reduce(|a, b| a.union(b)).unwrap_or(Rect::ZERO),
        }
    }
}

/// Neighbouring drawings merged.
fn regions(list: &[(Rect, bool)], near: f64) -> Vec<(Rect, usize, bool)> {
    let mut out: Vec<(Rect, usize, bool)> = vec![];
    for (r, b) in list.iter().take(20_000) {
        let mut one = (*r, 1, *b);
        loop {
            let Some(k) = out.iter().position(|o| { let g = o.0.inflate(near, near); g.x0 <= one.0.x1 && g.x1 >= one.0.x0 && g.y0 <= one.0.y1 && g.y1 >= one.0.y0 }) else { break };
            let o = out.swap_remove(k);
            one = (o.0.union(one.0), o.1 + one.1, o.2 && one.2);
        }
        out.push(one);
    }
    out
}

fn inside(l: &Letter, r: Rect) -> bool {
    r.contains(Point::new((l.x + l.end) / 2.0, l.y - l.size * 0.25))
}

struct Doc {
    fonts: Vec<Font>,
    links: Vec<String>,
    /// Hyphenated words written in full somewhere: "peut-être" split at the end of a line keeps its hyphen.
    joined: HashSet<String>,
    body: f64,
    notes: BTreeMap<String, usize>,
    crops: usize,
    full: (f64, f64),
    mono: bool,
}

impl Doc {
    fn note(&mut self, k: &str) { *self.notes.entry(k.into()).or_default() += 1 }

    fn crop(&mut self, page: usize, size: (f64, f64), r: Rect) -> String {
        self.crops += 1;
        let r = r.inflate(2.0, 2.0).intersect(Rect::new(0.0, 0.0, size.0, size.1));
        use typ::pt;
        let full = if (size.0 - self.full.0).abs() + (size.1 - self.full.1).abs() < 1.0 { String::new() } else { format!(", full: ({}, {})", pt(size.0), pt(size.1)) };
        format!("#extract({}, {}, {}, {}, {}{full})", page + 1, pt(r.x0), pt(r.y0), pt(r.width()), pt(r.height()))
    }

    fn fmt(&self, l: &Letter, line: &Line, heading: bool) -> Fmt {
        let f = &self.fonts[l.font];
        let small = l.size < line.size * 0.85;
        Fmt { bold: f.bold && !heading, italic: f.italic || math_letter(&l.t).is_some(), mono: f.mono && !self.mono, sup: small && l.y < line.y - line.size * 0.12, sub: small && l.y > line.y + line.size * 0.06, ..Default::default() }
    }

    /// Text of a paragraph; `skip`: first letters to remove (bullet, number).
    fn text(&self, p: &Para, heading: bool, mut skip: usize) -> String {
        let base = if p.lines.is_empty() { 0.0 } else { p.size() };
        let mut out: Vec<Piece> = vec![];
        let mut link = (0, vec![]);
        let close = |out: &mut Vec<Piece>, link: &mut (usize, Vec<Piece>), links: &[String]| {
            let v = std::mem::take(&mut link.1);
            if link.0 > 0 && !v.is_empty() {
                let t = typ::pieces(&v);
                let u = &links[link.0 - 1];
                out.push(Piece::Code(if t.starts_with("#link(") { format!("#link({})", typ::string(u)) } else { format!("#link({})[{}]", typ::string(u), t.trim()) }, true));
                if t.ends_with(' ') { out.push(Piece::Text(" ".into(), Fmt::default())) }
            }
            link.0 = 0;
        };
        for (n, line) in p.lines.iter().enumerate() {
            let next = p.lines.get(n + 1).map(|l| l.text());
            let whole = line.text();
            // Word split at the end of a line.
            let mut drop = false;
            if let (Some(nx), true) = (&next, whole.ends_with(['-', '\u{ad}', '\u{2010}'])) {
                let a: String = whole.trim_end_matches(['-', '\u{ad}', '\u{2010}']).chars().rev().take_while(|c| c.is_alphabetic()).collect::<Vec<_>>().into_iter().rev().collect();
                let b: String = nx.chars().take_while(|c| c.is_alphabetic()).collect();
                drop = whole.ends_with('\u{ad}') || !a.is_empty() && b.starts_with(char::is_lowercase) && !self.joined.contains(&format!("{a}-{b}").to_lowercase());
                if !drop { /* the hyphen stays, without a space */ }
            }
            let glued = whole.ends_with(['-', '\u{ad}', '\u{2010}']) && next.is_some() && whole.chars().rev().nth(1).is_some_and(char::is_alphabetic);
            let count = line.l.len();
            for (k, l) in line.l.iter().enumerate() {
                if skip > 0 { skip -= 1; continue }
                if drop && k + 1 == count { continue }
                let t = math_letter(&l.t).map(String::from).unwrap_or_else(|| l.t.replace('\u{ad}', ""));
                if l.link != link.0 { close(&mut out, &mut link, &self.links); link.0 = l.link }
                let gap = line.cuts.contains(&k);
                let to = if link.0 > 0 { &mut link.1 } else { &mut out };
                if gap { to.push(Piece::Text(" ".into(), Fmt::default())) }
                let mut f = self.fmt(l, line, heading);
                if !heading && l.size > base * 1.15 { f.size = Some((l.size * 2.0).round() / 2.0) }
                to.push(Piece::Text(t, f));
            }
            if next.is_some() && !glued { let to = if link.0 > 0 { &mut link.1 } else { &mut out }; to.push(Piece::Text(" ".into(), Fmt::default())) }
        }
        close(&mut out, &mut link, &self.links);
        typ::pieces(&out).trim().to_string()
    }

    /// Ruled table: a grid of lines, with the letters sorted into the cells.
    fn grid(&self, r: Rect, paths: &[(Rect, bool)], letters: &[Letter]) -> Option<String> {
        let mine: Vec<Rect> = paths.iter().map(|p| p.0).filter(|p| r.inflate(1.0, 1.0).contains(p.center())).collect();
        let edges = |v: Vec<f64>| { let mut v = v; v.sort_by(f64::total_cmp); let mut o: Vec<f64> = vec![]; for x in v { if o.last().is_none_or(|l| x - l > 4.0) { o.push(x) } } o };
        let slim = |p: &Rect, up: bool| if up { p.width() < 2.5 && p.height() > 5.0 } else { p.height() < 2.5 && p.width() > 8.0 };
        let mut xs: Vec<f64> = mine.iter().filter(|p| slim(p, true)).map(|p| p.center().x).collect();
        let mut ys: Vec<f64> = mine.iter().filter(|p| slim(p, false)).map(|p| p.center().y).collect();
        // Coloured or framed cells: their edges count, if there are no lines.
        let few = edges(xs.clone()).len() < 3 || edges(ys.clone()).len() < 3;
        for p in mine.iter().filter(|p| few && p.width() > 12.0 && p.height() > 7.0) { xs.extend([p.x0, p.x1]); ys.extend([p.y0, p.y1]) }
        let (xs, ys) = (edges(xs), edges(ys));
        if ys.len() > 2 && xs.len() < 3 { // horizontal lines only
            let ls = lines(letters.iter().filter(|l| inside(l, r)).cloned().collect());
            return if ls.len() > 1 && ls.iter().all(|l| !l.cuts.is_empty()) { self.aligned(&ls) } else { None };
        }
        if ys.len() < 3 || xs.len() < 3 || xs.len() > 40 || ys.len() > 400 { return None }
        let (nc, nr) = (xs.len() - 1, ys.len() - 1);
        if few {
            // Highlighted text: the background edges cut through words, this is not a table.
            let cut = letters.windows(2).filter(|w| inside(&w[0], r) && inside(&w[1], r) && (w[0].y - w[1].y).abs() < 1.0 && w[1].x - w[0].end < w[0].size * 0.7 && !w.iter().any(|l| l.t.trim().is_empty() && l.end - l.x > l.size * 0.7))
                .filter(|w| { let (a, b) = ((w[0].x + w[0].end) / 2.0, (w[1].x + w[1].end) / 2.0); xs[1..nc].iter().any(|e| *e > a && *e <= b) }).count();
            if cut * 3 > nr { return None }
        }
        let mut cells: Vec<Vec<Vec<Letter>>> = vec![vec![vec![]; nc]; nr];
        let mut inner = 0;
        for l in letters.iter().filter(|l| inside(l, r)) {
            let (x, y) = ((l.x + l.end) / 2.0, l.y - l.size * 0.25);
            let c = xs.iter().rposition(|e| *e <= x + 0.5)?.min(nc - 1);
            let w = ys.iter().rposition(|e| *e <= y + 0.5)?.min(nr - 1);
            cells[w][c].push(l.clone());
            inner += 1;
        }
        let used = cells.iter().flatten().filter(|c| !c.is_empty()).count();
        // A chart has lines too: a table is mostly made of filled cells.
        if inner == 0 || used * 5 < nc * nr * 2 { return None }
        let wall = |x: f64, y: f64| mine.iter().any(|p| (p.y0 <= y && p.y1 >= y) && (slim(p, true) && (p.center().x - x).abs() < 3.0 || p.width() > 12.0 && p.height() > 7.0 && ((p.x0 - x).abs() < 3.0 || (p.x1 - x).abs() < 3.0)));
        let any_walls = mine.iter().any(|p| slim(p, true));
        let mut t = Table { widths: xs.windows(2).map(|w| w[1] - w[0]).collect(), borders: true, ..Default::default() };
        for (k, row) in cells.into_iter().enumerate() {
            let y = (ys[k] + ys[k + 1]) / 2.0;
            let mut out: Vec<Cell> = vec![];
            // Merged cells: their letters are grouped first.
            let mut wide: Vec<(usize, usize, Vec<Letter>)> = vec![];
            for (c, l) in row.into_iter().enumerate() {
                match wide.last_mut().filter(|_| any_walls && c > 0 && !wall(xs[c], y)) { Some(p) => { p.1 += 1; p.2.extend(l) } None => wide.push((c, 1, l)) }
            }
            for (c, span, l) in wide {
                let (mut min, mut max) = (f64::MAX, f64::MIN);
                for x in l.iter().filter(|x| !x.t.trim().is_empty()) { min = min.min(x.x); max = max.max(x.end) }
                let ls = lines(l);
                let bold = !ls.is_empty() && ls.iter().all(|x| x.all(|l| self.fonts[l.font].bold));
                let body = self.text(&Para { lines: ls, center: false }, k == 0 && bold, 0);
                let (a, b) = (min - xs[c], xs[c + span] - max);
                let align = if min == f64::MAX { None } else if (a - b).abs() < 3.0 && a > 8.0 { Some("center") } else if b < a - 6.0 && b < 9.0 { Some("right") } else { None };
                out.push(Cell { body: if k == 0 && bold { format!("*{body}*") } else { body }, cols: span, rows: 1, fill: None, stroke: None, align: align.map(String::from) });
            }
            t.rows.push(out);
        }
        if t.rows.len() > 1 && t.rows[0].iter().all(|c| c.body.is_empty() || c.body.starts_with('*')) { t.header = 1 }
        Some(typ::table(&t))
    }

    /// Rows aligned in columns, without lines.
    fn aligned(&self, rows: &[Line]) -> Option<String> {
        let part = |l: &Line| -> Vec<Vec<Letter>> { let mut c = vec![0]; c.extend(&l.cuts); c.push(l.l.len()); c.windows(2).map(|w| l.l[w[0]..w[1]].to_vec()).collect() };
        let mut cols: Vec<(f64, f64)> = vec![];
        for l in rows { for p in part(l) {
            let (a, b) = (p[0].x, p.last()?.end);
            let hit: Vec<usize> = (0..cols.len()).filter(|k| cols[*k].0 < b && cols[*k].1 > a).collect();
            if hit.len() > 1 { return None }
            match hit.first() { Some(k) => cols[*k] = (cols[*k].0.min(a), cols[*k].1.max(b)), None => cols.push((a, b)) }
        } }
        cols.sort_by(|a, b| a.0.total_cmp(&b.0));
        if cols.len() < 2 || cols.len() > 20 || cols.windows(2).any(|w| w[0].1 > w[1].0) { return None }
        let mut t = Table { widths: vec![0.0; cols.len()], ..Default::default() };
        for l in rows {
            let mut row = vec![Cell { cols: 1, rows: 1, ..Default::default() }; cols.len()];
            for p in part(l) {
                let k = cols.iter().position(|c| c.0 < p.last().map_or(0.0, |x| x.end) && c.1 > p[0].x)?;
                let right = (p.last()?.end - cols[k].1).abs() < 1.5 && p[0].x - cols[k].0 > 3.0;
                row[k].body = self.text(&Para { lines: lines(p), center: false }, false, 0);
                if right { row[k].align = Some("right".into()) }
            }
            t.rows.push(row);
        }
        if rows[0].all(|l| self.fonts[l.font].bold) && !rows[1].all(|l| self.fonts[l.font].bold) { t.header = 1 }
        Some(typ::table(&t))
    }
}

/// "•", "-", "1.", "a)": (numbered, letters to remove).
fn marker(l: &Line) -> Option<(bool, usize)> {
    let t: String = l.l.iter().take(8).map(|x| x.t.as_str()).collect();
    if l.l.iter().take(8).any(|x| x.t.chars().count() != 1) { return None }
    let c: Vec<char> = t.chars().collect();
    let after = |n: usize| { let s = c.get(n) == Some(&' ') || l.cuts.contains(&n); s.then(|| n + c[n.min(c.len())..].iter().take_while(|x| **x == ' ').count()) };
    if "•◦▪‣●○■▶►∙⁃".contains(c[0]) || ('\u{F000}'..='\u{F0FF}').contains(&c[0]) { return Some((false, after(1).unwrap_or(1))) }
    if "–-*".contains(c[0]) { return after(1).map(|n| (false, n)) }
    if c.len() > 3 && c[0] == '(' && c[2] == ')' && c[1].is_ascii_alphanumeric() { return after(3).map(|n| (true, n)) }
    let d = c.iter().take_while(|x| x.is_ascii_digit()).count();
    let d = if d == 0 && c.len() > 1 && c[0].is_ascii_lowercase() && c[1] == ')' { 1 } else { d };
    if (1..=2).contains(&d) && matches!(c.get(d), Some('.' | ')')) { return after(d + 1).map(|n| (true, n)) }
    None
}

/// "2.1 Title" → (depth, letters to remove).
fn number(t: &str) -> Option<(usize, usize)> {
    let head = &t[..t.find(|c: char| !(c.is_ascii_digit() || c == '.'))?];
    let n = head.trim_end_matches('.');
    let parts: Vec<&str> = n.split('.').collect();
    if parts.len() > 4 || !parts.iter().all(|p| !p.is_empty() && p.len() < 3 && p.chars().all(|c| c.is_ascii_digit())) || !t[head.len()..].trim_start().starts_with(char::is_alphabetic) || !t[head.len()..].starts_with([' ', '\u{2003}']) && !t[head.len()..].starts_with(char::is_uppercase) { return None }
    Some((parts.len(), t.chars().take_while(|c| !c.is_alphabetic()).count()))
}

fn annotations(page: &Page<'_>, t: Affine, links: &mut Vec<String>) -> Vec<(Rect, usize)> {
    let mut out = vec![];
    let Some(list) = page.raw().get::<Array<'_>>("Annots") else { return out };
    for a in list.iter::<Dict<'_>>() {
        if a.get::<Name<'_>>("Subtype").map(|s| s.as_ref() != b"Link").unwrap_or(true) { continue }
        let Some(u) = a.get::<Dict<'_>>("A").and_then(|d| d.get::<PdfString<'_>>("URI")) else { continue };
        let u = String::from_utf8_lossy(u.as_bytes()).into_owned();
        if !(u.starts_with("http") || u.starts_with("mailto:")) { continue }
        let Some(r) = a.get::<PdfRect>("Rect") else { continue };
        links.push(u);
        out.push((t.transform_rect_bbox(Rect::new(r.x0, r.y0, r.x1, r.y1)), links.len()));
    }
    out
}

pub fn read(bytes: Vec<u8>) -> Result<Imported> {
    let data = Arc::new(bytes);
    let pdf = Pdf::new(data.clone()).map_err(|_| Error::msg("Ce PDF n'a pas pu être lu : il est abîmé ou protégé par un mot de passe."))?;
    let (mut fonts, mut keys, mut seen) = (vec![Font::default()], HashMap::new(), HashMap::new());
    let mut d = Doc { fonts: vec![], links: vec![], joined: HashSet::new(), body: 11.0, notes: BTreeMap::new(), crops: 0, full: common_size(&[]), mono: false };
    let cache = InterpreterCache::new();
    let mut sheets: Vec<Sheet> = vec![];
    for page in pdf.pages().iter().take(MAX_PAGES) {
        let (w, h) = page.render_dimensions();
        let t = page.initial_transform(true).to_kurbo();
        let mut r = Reader { sheet: Sheet { size: (w as f64, h as f64), ..Default::default() }, fonts: &mut fonts, keys: &mut keys, seen: &mut seen, clips: vec![] };
        let mut cx = Context::new(t, Rect::new(-1e5, -1e5, 1e5, 1e5), &cache, page.xref(), crate::ai::pdf_settings(false));
        interpret_page(page, &mut cx, &mut r);
        let mut s = r.sheet;
        for (r, k) in annotations(page, t, &mut d.links) { for l in s.letters.iter_mut().filter(|l| inside(l, r)) { l.link = k } }
        sheets.push(s);
    }
    d.fonts = fonts;
    if sheets.is_empty() { return Err(Error::msg("Ce PDF ne contient aucune page.")) }
    if pdf.pages().len() > MAX_PAGES { d.note("cut") }
    d.full = common_size(&sheets);
    if sheets.iter().any(|s| s.turned > 0) { d.note("turned") }

    // Body text size and lines of each page.
    let letters = || sheets.iter().flat_map(|s| &s.letters).filter(|l| !l.t.trim().is_empty());
    d.body = common(letters().map(|l| (l.size, 1)), 0.25).unwrap_or(11.0).clamp(4.0, 60.0);
    let (mono, total) = letters().fold((0, 0), |a, l| (a.0 + usize::from(d.fonts[l.font].mono), a.1 + 1));
    d.mono = mono * 2 > total;
    let math = letters().filter(|l| d.fonts[l.font].math || math_letter(&l.t).is_some()).count();
    if math > 0 { d.note("formula_text") }
    let mut pages: Vec<Vec<Line>> = sheets.iter().map(|s| lines(s.letters.clone())).collect();
    for l in pages.iter().flatten() {
        for w in l.text().split(|c: char| !c.is_alphabetic() && c != '-') { if w.trim_matches('-').contains('-') { d.joined.insert(w.to_lowercase()); } }
    }

    // Headers, footers and numbers: what recurs at the top or bottom of pages.
    let bare = |l: &Line| l.text().chars().filter(|c| !c.is_ascii_digit()).collect::<String>().trim().to_string();
    let edge = |l: &Line, h: f64| l.y < h * 0.1 || l.y > h * 0.9;
    let mut count: HashMap<String, usize> = HashMap::new();
    for (p, s) in pages.iter().zip(&sheets) { for k in p.iter().filter(|l| edge(l, s.size.1)).map(&bare).collect::<HashSet<_>>() { *count.entry(k).or_default() += 1 } }
    let n = pages.len();
    // Chapter title repeated at the top of each page: the text changes, the place does not.
    let mut spots: HashMap<i64, usize> = HashMap::new();
    for (p, s) in pages.iter().zip(&sheets) { for k in p.iter().filter(|l| edge(l, s.size.1) && l.size < d.body * 0.95).map(|l| l.y.round() as i64).collect::<HashSet<_>>() { *spots.entry(k).or_default() += 1 } }
    let (mut header, mut footer) = (None, None);
    for (p, s) in pages.iter_mut().zip(&sheets) {
        p.retain(|l| {
            if !edge(l, s.size.1) { return true }
            let t = l.text();
            let page_number = t.chars().any(|c| c.is_ascii_digit()) && t.chars().count() < 12 && t.chars().all(|c| c.is_ascii_digit() || " /-–—|".contains(c));
            let again = count.get(&bare(l)).is_some_and(|c| *c > 1 && *c * 2 >= n && (n > 2 || l.size < d.body * 1.05));
            if again && !page_number && !t.chars().any(|c| c.is_ascii_digit()) { if l.y < s.size.1 / 2.0 { header.get_or_insert(t); } else { footer.get_or_insert(t); } }
            let place = n > 3 && l.size < d.body * 0.95 && spots.get(&(l.y.round() as i64)).is_some_and(|c| *c * 2 >= n);
            !(page_number || again || place)
        });
    }

    // Margins, columns, justification.
    let mut look = Look { size: (d.body * 2.0).round() / 2.0, page: common_size(&sheets), ..Default::default() };
    let all: Vec<&Line> = pages.iter().flatten().collect();
    if !all.is_empty() {
        let pick = |mut v: Vec<f64>, q: f64| { v.sort_by(f64::total_cmp); v[((v.len() - 1) as f64 * q) as usize] };
        let (left, right) = (pick(all.iter().map(|l| l.x).collect(), 0.05), pick(all.iter().map(|l| l.end).collect(), 0.95));
        let side = left.min(look.page.0 - right).clamp(20.0, 130.0);
        let top = pages.iter().filter_map(|p| p.iter().map(|l| l.y - l.size).reduce(f64::min)).fold(f64::MAX, f64::min).clamp(20.0, 130.0);
        let bottom = (look.page.1 - pages.iter().flatten().map(|l| l.y).fold(0.0, f64::max)).clamp(30.0, 130.0);
        look.margin = [top, side, bottom, left.clamp(20.0, 130.0)];
        let mid = look.page.0 / 2.0;
        let (mut l2, mut r2, mut both) = (0, 0, 0);
        for l in &all { if l.end < mid + 4.0 && l.x < mid - 30.0 { l2 += 1 } else if l.x > mid - 4.0 { r2 += 1 } else { both += 1 } }
        let t = all.len();
        // Real two-column text: lines at the same height on both sides.
        if t > 20 && l2 * 10 > t * 3 && r2 * 10 > t * 3 && both * 4 < t { look.columns = 2 }
        let full: Vec<&&Line> = all.iter().filter(|l| (l.size - d.body).abs() < 0.6 && l.end - l.x > (right - left) / look.columns as f64 * 0.8).collect();
        let ends = common(full.iter().map(|l| (l.end, 1)), 1.0).unwrap_or(right);
        look.justify = full.len() > 3 && full.iter().filter(|l| (l.end - ends).abs() < 2.0 || look.columns == 2 && l.end < mid).count() * 10 > full.len() * 7;
    }
    let mut steps = vec![];
    for p in &pages { for w in p.windows(2) { let dy = w[1].y - w[0].y; if dy > d.body * 0.9 && dy < d.body * 3.0 && (w[0].size - w[1].size).abs() < 0.6 && (w[0].size - d.body).abs() < 0.6 { steps.push((dy, 1)) } } }
    let step = common(steps.iter().copied(), 0.5).unwrap_or(d.body * 1.3);
    look.line = (step / d.body / 1.2).clamp(0.8, 2.2);
    let family = common_font(&sheets, &d.fonts);
    look.font = family.clone();
    look.head_font = family;

    // Page by page: drawings, tables, images, paragraphs.
    let mut pics = Pictures::default();
    let mut body: Vec<Item> = vec![];
    let mut spaced = vec![];
    let mut outlined = false;
    for (n, (ls, s)) in pages.into_iter().zip(&sheets).enumerate() {
        let (w, h) = s.size;
        let page = Rect::new(0.0, 0.0, w, h);
        let covers = |r: &Rect| r.area() > page.area() * 0.8;
        let seen = s.letters.iter().filter(|l| !l.t.trim().is_empty()).count();
        let scan = s.pictures.iter().any(|p| covers(&p.0));
        if scan && seen < 20 {
            d.note("scan");
            let code = match s.pictures.iter().find(|p| covers(&p.0)).and_then(|p| pics.add(&format!("{:x}", p.1), p.2.clone(), [0.0; 4])) { Some(f) => format!("#image({}, width: 100%)", typ::string(&f)), None => d.crop(n, s.size, page) };
            body.push(Item::Code(code, page));
            continue;
        }
        if scan && s.hidden * 2 > seen { d.note("ocr") }
        let mut extra: Vec<Item> = vec![];
        let mut gone: Vec<Rect> = vec![];
        for (r, k, bytes) in &s.pictures {
            if covers(r) || r.area() < 200.0 { continue }
            if let Some(f) = pics.add(&format!("{k:x}"), bytes.clone(), [0.0; 4]) { extra.push(Item::Picture(*r, format!("image({}, width: {})", typ::string(&f), typ::pt(r.width())))) }
        }
        let shapes: Vec<(Rect, bool)> = s.paths.iter().filter(|p| !covers(&p.0)).copied().collect();
        for (r, count, boxy) in regions(&shapes, 3.0) {
            if r.height() < 14.0 || r.width() < 20.0 { continue } // rule, underline, fraction bar
            if s.pictures.iter().any(|p| p.0.inflate(3.0, 3.0).union(r).area() < p.0.inflate(3.0, 3.0).area() * 1.05) { continue } // image frame
            if let Some(t) = d.grid(r, &shapes, &s.letters) { d.note("tables"); extra.push(Item::Code(t, r)); gone.push(r); continue }
            let text = s.letters.iter().filter(|l| inside(l, r) && !l.t.trim().is_empty()).count();
            // Highlighted words: only backgrounds one line high, each with its text.
            if text > 0 && shapes.iter().filter(|p| r.inflate(1.0, 1.0).contains(p.0.center())).all(|p| p.0.height() < d.body * 3.0 && p.0.width() > 2.0 && s.letters.iter().any(|l| p.0.inflate(1.0, 1.0).contains(Point::new((l.x + l.end) / 2.0, l.y - l.size * 0.25)))) { continue }
            // A simple frame or background around a text: the text matters more than the frame.
            if boxy && (count < 6 || text * 3 > count * 20) || !boxy && count < 3 && text > 40 { continue }
            // Drawing: with the letters close by (tick labels, axis titles).
            let (mut r, wide) = (r, r.inflate(d.body * 1.2, d.body * 1.2));
            for l in s.letters.iter().filter(|l| l.size < d.body * 1.05 && inside(l, wide)) { r = r.union(Rect::new(l.x, l.y - l.size * 0.8, l.end, l.y + l.size * 0.25)) }
            d.note("drawing");
            let c = d.crop(n, s.size, r);
            extra.push(Item::Picture(r, c[1..].to_string()));
            gone.push(r);
        }
        // Table of contents: Typst rebuilds it.
        let dotted = |l: &Line| { let t = l.text(); t.ends_with(|c: char| c.is_ascii_digit()) && (t.contains(".....") || t.contains(". . . .") || t.contains("……")) };
        let mut ls: Vec<Line> = ls.into_iter().filter_map(|mut l| {
            if gone.iter().any(|g| l.l.iter().any(|x| inside(x, *g))) { let v: Vec<Letter> = l.l.into_iter().filter(|x| !gone.iter().any(|g| inside(x, *g))).collect(); return lines(v).into_iter().next().filter(|l| !l.text().is_empty()) }
            l.cuts.dedup();
            Some(l)
        }).collect();

        // Formulas on their own line: shown as they are.
        let is_math = |l: &Line| { let v: Vec<&Letter> = l.l.iter().filter(|x| !x.t.trim().is_empty()).collect(); let m = v.iter().filter(|x| d.fonts[x.font].math).count(); m * 10 > v.len() * 3 && (l.x > look.margin[3] + d.body * 1.5 || v.len() < 4) && !l.text().split_whitespace().any(|w| w.chars().filter(|c| c.is_alphabetic()).count() > 6) };
        let flags: Vec<bool> = ls.iter().map(is_math).collect();
        let mut keep = vec![];
        let mut k = 0;
        while k < ls.len() {
            if !flags[k] { keep.push(ls[k].clone()); k += 1; continue }
            let mut r = Item::Para(Para { lines: vec![ls[k].clone()], center: false }).area();
            let mut e = k + 1;
            while e < ls.len() {
                let q = Item::Para(Para { lines: vec![ls[e].clone()], center: false }).area();
                // An equation number or a small piece (index, bound) at the same height belongs to it.
                let near = q.y0 < r.y1 + d.body * 0.9 && q.y1 > r.y0 - d.body * 0.9;
                if !(near && (flags[e] || ls[e].l.len() < 8)) { break }
                r = r.union(q);
                e += 1;
            }
            let r = Rect::new(r.x0 - 3.0, r.y0 - d.body * 0.3, r.x1 + 3.0, r.y1 + d.body * 0.3);
            d.note("formula_image");
            let c = d.crop(n, s.size, r);
            keep.push(Line { l: vec![], x: r.x0, end: r.x1, y: r.y0, size: -(extra.len() as f64) - 1.0, cuts: vec![] });
            extra.push(Item::Code(format!("#align(center, {})", &c[1..]), r));
            k = e;
        }
        ls = keep;
        if let Some(at) = ls.iter().position(dotted).filter(|_| ls.iter().filter(|l| dotted(l)).count() > 2) {
            let r = Rect::new(ls[at].x, ls[at].y - 10.0, ls[at].end, ls[at].y);
            // Entries without dots (bold chapters) between two entries: they belong to it.
            let last = ls.iter().rposition(dotted).unwrap_or(at);
            let from = if at > 0 && ls[at - 1].text().ends_with(|c: char| c.is_ascii_digit()) { at - 1 } else { at };
            ls.drain(from..=last);
            if !outlined {
                outlined = true;
                ls.insert(from, Line { l: vec![], x: r.x0, end: r.x1, y: r.y0, size: -(extra.len() as f64) - 1.0, cuts: vec![] });
                extra.push(Item::Code("#outline()".into(), r));
            }
        }

        // Lines → paragraphs.
        let mut flow: Vec<Item> = vec![];
        let mut cur: Vec<Line> = vec![];
        let right_of = |l: &Line| ls.iter().filter(|o| o.size > 0.0 && o.x < l.end && o.end > l.x).map(|o| o.end).fold(l.end, f64::max);
        let left_of = |l: &Line| ls.iter().filter(|o| o.size > 0.0 && o.x < l.end && o.end > l.x).map(|o| o.x).fold(l.x, f64::min);
        let end = |cur: &mut Vec<Line>, flow: &mut Vec<Item>| {
            if cur.is_empty() { return }
            let v = std::mem::take(cur);
            let (a, b) = (left_of(&v[0]), right_of(&v[0]).max(w - look.margin[1] - if look.columns > 1 { w } else { 0.0 }));
            let center = v.iter().all(|l| { let (x, y) = (l.x - a, b - l.end); (x - y).abs() < d.body * 1.2 && x > d.body * 2.0 });
            flow.push(Item::Para(Para { lines: v, center }));
        };
        let mut k = 0;
        while k < ls.len() {
            let l = &ls[k];
            if l.size < 0.0 { // formula set aside
                end(&mut cur, &mut flow);
                let i = (-l.size) as usize - 1;
                let r = extra[i].area();
                flow.push(std::mem::replace(&mut extra[i], Item::Code(String::new(), r)));
                k += 1;
                continue;
            }
            // Columns aligned without lines (at least three rows).
            let run = ls[k..].iter().take_while(|x| x.size > 0.0 && !x.cuts.is_empty() && marker(x).is_none()).count();
            if run >= 3 { if let Some(t) = d.aligned(&ls[k..k + run]) {
                end(&mut cur, &mut flow);
                let r = Item::Para(Para { lines: ls[k..k + run].to_vec(), center: false }).area();
                flow.push(Item::Code(t, r));
                *d.notes.entry("guess_table".into()).or_default() += 1;
                k += run;
                continue;
            } }
            if let Some(p) = cur.last() {
                let dy = l.y - p.y;
                let bold = |l: &Line| l.all(|x| d.fonts[x.font].bold);
                let short = p.end < right_of(p) - (right_of(p) - left_of(p)) * 0.12 && { // the next first word would have fitted
                    let first = l.l.iter().take_while(|x| !x.t.trim().is_empty()).map(|x| x.end).fold(l.x, f64::max) - l.x;
                    p.end + first + d.body * 0.4 < right_of(p)
                };
                let other = (l.size - p.size).abs() > 0.6 || bold(l) != bold(p) && (short || p.size > d.body * 1.05);
                let below = dy > 0.0 && dy < (step * l.size / d.body).max(step) * 1.28;
                // Continues at the top of the next column.
                let jump = dy < 0.0 && !p.text().ends_with(['.', '!', '?', ':']) && l.text().starts_with(char::is_lowercase);
                let hang = marker(&cur[0]).is_some();
                let indented = !hang && cur.len() > 1 && l.x > p.x + d.body * 0.8 || !hang && cur.len() == 1 && l.x > p.x + d.body * 0.8;
                let centered = ((l.x + l.end) - (p.x + p.end)).abs() < d.body && (l.x - p.x).abs() > d.body * 0.8;
                if other || !(below || jump) || marker(l).is_some() && (short || hang) || indented && !centered || short && !centered || hang && l.x < cur[0].x - 2.0 {
                    if !other && dy > 0.0 && dy < d.body * 4.0 { spaced.push((dy - step, 1)) }
                    end(&mut cur, &mut flow);
                }
            }
            cur.push(l.clone());
            k += 1;
        }
        end(&mut cur, &mut flow);

        // Images and drawings at their height.
        for x in extra {
            let r = x.area();
            if matches!(&x, Item::Code(c, _) if c.is_empty()) { continue }
            let at = flow.iter().rposition(|f| { let a = f.area(); a.y1 <= r.y0 + d.body && (look.columns < 2 || a.x0 < r.x1 && a.x1 > r.x0) }).map_or(0, |k| k + 1);
            flow.insert(at, x);
        }
        // Paragraph that continues on the next page.
        if let (Some(Item::Para(a)), Some(Item::Para(b))) = (body.last_mut(), flow.first()) {
            let (l, f) = (a.lines.last().map(Line::text).unwrap_or_default(), b.lines[0].text());
            if !l.ends_with(['.', '!', '?', ':', ';']) && f.starts_with(char::is_lowercase) && (a.lines[0].size - b.lines[0].size).abs() < 0.6 && marker(&b.lines[0]).is_none() {
                a.lines.extend(b.lines.clone());
                flow.remove(0);
            }
        }
        body.extend(flow);
    }
    look.after = common(spaced.into_iter().filter(|s: &(f64, usize)| s.0 > -1.0), 1.0).unwrap_or(4.0).clamp(0.0, 20.0);

    // Headings: larger than the text, or a line entirely in bold.
    let few = |p: &Para| p.lines[0].all(|x| d.fonts[x.font].mono);
    // A single big word in a sentence does not make it a heading.
    let most = |p: &Para| { let v: Vec<&Letter> = p.lines.iter().flat_map(|l| &l.l).filter(|x| !x.t.trim().is_empty()).collect(); v.iter().filter(|x| x.size > d.body * 1.12).count() * 2 > v.len() };
    let is_head = |p: &Para| {
        let t: String = p.lines.iter().map(Line::text).collect::<Vec<_>>().join(" ");
        let s = p.lines[0].size;
        let bold = p.lines.iter().all(|l| l.all(|x| d.fonts[x.font].bold));
        let chars = t.chars().count();
        !few(p) && (p.lines[0].cuts.is_empty() || number(&t).is_some()) && t.chars().any(char::is_alphabetic) && p.lines.len() <= 3 && chars < 200 && (s > d.body * 1.12 && most(p) || bold && s > d.body * 0.95 && p.lines.len() == 1 && chars < 100 && !t.ends_with(['.', ',', ':', ';']))
            && (marker(&p.lines[0]).is_none() || number(&t).is_some())
    };
    let kind = |p: &Para| ((p.lines[0].size * 2.0).round() as i64, p.lines[0].all(|x| d.fonts[x.font].bold));
    let first_head = body.iter().position(|i| matches!(i, Item::Para(p) if is_head(p)));
    let heads: Vec<&Para> = body.iter().filter_map(|i| match i { Item::Para(p) if is_head(p) => Some(p), _ => None }).collect();
    // The largest one, alone in its size, at the start: the document title.
    let biggest = heads.iter().map(|p| kind(p)).max();
    let title_at = first_head.filter(|k| *k < 4 && matches!(&body[*k], Item::Para(p) if Some(kind(p)) == biggest && kind(p).0 as f64 > d.body * 2.3) && heads.iter().filter(|p| Some(kind(p)) == biggest).count() == 1);
    let mut kinds: Vec<(i64, bool)> = heads.iter().map(|p| kind(p)).filter(|k| title_at.is_none() || Some(*k) != biggest).collect();
    kinds.sort_by(|a, b| b.cmp(a));
    kinds.dedup();
    let real: Vec<String> = heads.iter().filter(|p| title_at.is_none() || Some(kind(p)) != biggest).map(|p| p.lines[0].text()).collect();
    let numbers = real.iter().filter(|t| number(t).is_some()).count();
    let numbered = numbers * 10 >= real.len() * 6 && numbers > 0 || numbers > 2 && numbers * 10 >= real.len() * 3 || numbers > 1 && real.iter().any(|t| t.starts_with("1.1"));
    if numbered { look.numbering = Some("1.1".into()) }
    let mut styles: BTreeMap<usize, Head> = BTreeMap::new();
    let tone = |p: &Para| p.lines[0].l.iter().find(|l| !l.t.trim().is_empty()).map(|l| l.color).filter(|c| c.iter().any(|v| *v > 40) && c.iter().any(|v| *v < 215)).map(|c| format!("{:02x}{:02x}{:02x}", c[0], c[1], c[2]));

    let mut marks: Vec<f64> = vec![];
    for i in &body { if let Item::Para(p) = i { if marker(&p.lines[0]).is_some() && !marks.iter().any(|m| (m - p.lines[0].x).abs() < 6.0) { marks.push(p.lines[0].x) } } }
    marks.sort_by(f64::total_cmp);

    let mut out: Vec<String> = vec![];
    let mut title = None;
    let mut stack: Vec<f64> = vec![];
    let mut k = 0;
    while k < body.len() {
        let next_caption = |k: usize| match body.get(k) { Some(Item::Para(p)) if !is_head(p) => { let t: String = p.lines.iter().map(Line::text).collect::<Vec<_>>().join(" "); let c = super::docx_in::caption_text(&t); (c > 0 && t.len() < 400).then_some((t[..c].chars().count(), t[..c].to_string())) } _ => None };
        match &body[k] {
            Item::Picture(_, code) => {
                stack.clear();
                if let Some((n, _)) = next_caption(k + 1) {
                    let Item::Para(p) = &body[k + 1] else { unreachable!() };
                    let c = d.text(p, false, letters_for(&p.lines[0], n));
                    out.push(format!("#figure(\n  {code},\n  caption: [{c}],\n)"));
                    k += 2;
                    continue;
                }
                out.push(format!("#align(center, {code})"));
            }
            Item::Code(c, _) => {
                stack.clear();
                // "Contents" written just before: Typst's outline already has its title.
                if c == "#outline()" && k > 0 && matches!(&body[k - 1], Item::Para(p) if is_head(p) && p.lines[0].l.len() < 25) { out.pop(); }
                if let (true, Some((n, _)), Some(Item::Para(p))) = (c.starts_with("#table("), next_caption(k + 1), body.get(k + 1)) {
                    let cap = d.text(p, false, letters_for(&p.lines[0], n));
                    out.push(format!("#figure(\n{},\n  caption: [{cap}],\n)", typ::indent(&c[1..], 2)));
                    k += 2;
                    continue;
                }
                if !c.is_empty() { out.push(c.clone()) }
            }
            Item::Para(p) => {
                // Caption above a table.
                if let (Some((n, _)), Some(Item::Code(c, _))) = (next_caption(k), body.get(k + 1)) {
                    if c.starts_with("#table(") {
                        let cap = d.text(p, false, letters_for(&p.lines[0], n));
                        out.push(format!("#figure(\n{},\n  caption: [{cap}],\n)", typ::indent(&c[1..], 2)));
                        k += 2;
                        continue;
                    }
                }
                if title_at == Some(k) {
                    let t = d.text(p, true, 0);
                    title = Some(p.lines.iter().map(Line::text).collect::<Vec<_>>().join(" "));
                    look.title = Some(Head { size: p.lines[0].size, bold: kind(p).1, color: tone(p), after: 10.0, ..Default::default() });
                    look.title_center = p.center;
                    out.push(format!("#title[{t}]"));
                } else if out.len() < 5 && out.last().is_some_and(|o| o.starts_with("#title[") || o.starts_with("#subtitle[")) && matches!(body.get(title_at.unwrap_or(0) + 1), Some(Item::Para(s)) if kind(s) == kind(p)) && p.lines[0].size > d.body * 1.05 && !kind(p).1 && number(&p.lines[0].text()).is_none_or(|_| p.lines[0].text().ends_with(|c: char| c.is_ascii_digit())) && title.is_some() {
                    let t = d.text(p, true, 0);
                    match out.last_mut().filter(|o| o.starts_with("#subtitle[")) { Some(o) => { o.pop(); o.push_str(&format!(" \\\n  {t}]")) } None => out.push(format!("#subtitle[{t}]")) }
                } else if is_head(p) {
                    stack.clear();
                    let t = p.lines[0].text();
                    let num = number(&t).filter(|_| numbered);
                    let level = num.map(|n| n.0).unwrap_or_else(|| kinds.iter().position(|x| *x == kind(p)).unwrap_or(0) + 1).min(5);
                    styles.entry(level).or_insert_with(|| Head { size: p.lines[0].size, bold: kind(p).1, italic: p.lines[0].all(|x| d.fonts[x.font].italic), color: tone(p), before: 12.0, after: 4.0, ..Default::default() });
                    let body = d.text(p, true, num.map_or(0, |n| letters_for(&p.lines[0], n.1)));
                    if numbered && num.is_none() { out.push(format!("#heading(level: {level}, numbering: none)[{body}]")) } else { out.push(format!("{} {body}", "=".repeat(level))) }
                } else if let Some((num, skip)) = marker(&p.lines[0]) {
                    let x = p.lines[0].x;
                    while stack.last().is_some_and(|l| x < l - 5.0) { stack.pop(); }
                    let fresh = stack.is_empty();
                    if stack.last().is_none_or(|l| x > l + 5.0) { stack.push(x) }
                    let t = typ::line_start(&d.text(p, false, skip));
                    let depth = 2 * (stack.len() - 1);
                    let item = typ::indent(&format!("{} {t}", if num { "+" } else { "-" }), depth);
                    match out.last_mut().filter(|_| !fresh) { Some(l) => { l.push('\n'); l.push_str(&item) } None => out.push(item) }
                } else {
                    stack.clear();
                    // Code lines: kept as they are, in one block.
                    let coded = |i: &Item| matches!(i, Item::Para(p) if !d.mono && p.lines.iter().all(|l| l.text().chars().count() > 1 && l.all(|x| d.fonts[x.font].mono)));
                    if coded(&body[k]) {
                        let mut rows = vec![];
                        while let Some(Item::Para(p)) = body.get(k).filter(|i| coded(i)) { rows.extend(p.lines.iter().map(|l| (l.x, l.text(), l.size))); k += 1 }
                        let left = rows.iter().map(|r| r.0).fold(f64::MAX, f64::min);
                        let t: Vec<String> = rows.iter().map(|r| format!("{}{}", " ".repeat(((r.0 - left) / (r.2 * 0.6)).round().clamp(0.0, 60.0) as usize), r.1)).collect();
                        out.push(typ::fence(&t.join("\n"), ""));
                        continue;
                    }
                    let t = d.text(p, false, 0);
                    if t.is_empty() { k += 1; continue }
                    let small = p.size();
                    // Footnote: put back where its number is.
                    if small < d.body * 0.95 {
                        let (n, rest) = match t.strip_prefix("#super[").and_then(|r| r.split_once(']')) { Some((n, r)) => (n.to_string(), r.to_string()), None => { let n: String = t.chars().take_while(char::is_ascii_digit).collect(); let r = t[n.len()..].to_string(); (n, r) } };
                        if (1..=3).contains(&n.len()) && n.chars().all(|c| c.is_ascii_digit()) && rest.trim_start_matches(';').trim_start().starts_with(char::is_alphabetic) {
                            let mark = format!("#super[{n}]");
                            let rest = rest.trim_start_matches(';').trim();
                            if let Some((o, at)) = out.iter_mut().rev().take(60).find_map(|o| o.rfind(&mark).map(|a| (o, a))) { o.replace_range(at..at + mark.len(), &format!("#footnote[{rest}]")); k += 1; continue }
                        }
                    }
                    let t = typ::line_start(&t);
                    let t = if small < d.body * 0.88 || small > d.body * 1.15 { format!("#text(size: {})[{t}]", typ::pt((small * 2.0).round() / 2.0)) } else { t };
                    out.push(if p.center { format!("#align(center)[{t}]") } else { t });
                }
            }
        }
        k += 1;
    }
    if out.is_empty() { return Err(Error::msg("Ce PDF ne contient rien qui puisse être converti.")) }
    let deepest = styles.keys().max().copied().unwrap_or(0);
    look.headings = (1..=deepest).map(|k| styles.get(&k).cloned().unwrap_or(Head { size: d.body, bold: true, before: 10.0, after: 4.0, ..Default::default() })).collect();
    look.header = header.map(|h| typ::esc(&h));
    look.footer = footer.map(|f| format!("{} #h(1fr) #context counter(page).display()", typ::esc(&f)));
    let mut files = pics.files;
    if d.crops > 0 {
        files.push(("images/original.pdf".into(), data.to_vec()));
        look.extra = Some("\n// Extrait d'une page du PDF d'origine : numéro de page, gauche, haut, largeur, hauteur.\n#let extract(page, x, y, width, height, full: (FULLW, FULLH)) = box(\n  width: width, height: height, clip: true,\n  place(top + left, dx: -x, dy: -y, image(\"images/original.pdf\", page: page, width: full.at(0), height: full.at(1))),\n)\n".replace("FULLW", &typ::pt(d.full.0)).replace("FULLH", &typ::pt(d.full.1)));
    }
    let mut notes: Vec<(String, usize)> = d.notes.into_iter().filter(|(k, _)| k != "tables").collect();
    notes.push(("pdf".into(), 1));
    Ok(Imported { main: out.join("\n\n"), look, files, notes, title, author: None, slides: None })
}

/// How many PDF letters make `n` characters (a ligature counts for two).
fn letters_for(l: &Line, n: usize) -> usize {
    let mut got = 0;
    let lead = l.l.iter().take_while(|x| x.t.trim().is_empty()).count();
    // A large gap counts for nothing in the text of the line.
    lead + l.l[lead..].iter().take_while(|x| { got += x.t.chars().count(); got <= n }).count()
}

/// Formula letter "𝑓" → "f" (to be set in italics).
fn math_letter(t: &str) -> Option<char> {
    let c = t.chars().next()? as u32;
    let at = |k: u32| char::from_u32(if k < 26 { 65 + k } else { 71 + k });
    match c { 0x1D434..=0x1D467 => at(c - 0x1D434), 0x210E => Some('h'), 0x1D6FC..=0x1D714 => char::from_u32(0x3B1 + c - 0x1D6FC), _ => None }
}

fn common_size(s: &[Sheet]) -> (f64, f64) {
    let mut m: HashMap<(i64, i64), usize> = HashMap::new();
    for p in s { *m.entry((p.size.0.round() as i64, p.size.1.round() as i64)).or_default() += 1 }
    let k = m.into_iter().max_by_key(|x| x.1).map(|x| x.0).unwrap_or((595, 842));
    s.iter().map(|p| p.size).find(|p| (p.0.round() as i64, p.1.round() as i64) == k).unwrap_or((595.28, 841.89))
}

/// Text font: "TimesNewRomanPS-BoldMT" → "TimesNewRoman" (then matched with the computer's fonts).
fn common_font(s: &[Sheet], fonts: &[Font]) -> Option<String> {
    let mut m: HashMap<String, usize> = HashMap::new();
    for l in s.iter().flat_map(|s| &s.letters) {
        let f = &fonts[l.font];
        if f.math || l.t.trim().is_empty() || f.name.is_empty() { continue }
        *m.entry(f.name.split(['-', ',']).next().unwrap_or("").trim_end_matches("MT").trim_end_matches("PS").to_string()).or_default() += 1;
    }
    m.into_iter().max_by_key(|x| x.1).map(|x| x.0).filter(|n| !n.is_empty() && !n.starts_with("CMR") && !n.starts_with("SFRM") && !n.starts_with("LMRoman"))
}
