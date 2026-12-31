//! Document → PowerPoint, one slide per page.
//! "Faithful": the page as an image, identical to the PDF. "Editable": texts and photos become real PowerPoint
//! objects, in their place, like simple shapes and tables; formulas and complex drawings stay in the background image.
use std::collections::{HashMap, HashSet};
use std::path::Path;

use typst::introspection::Tag;
use typst::layout::{Frame, FrameItem, Point};
use typst::model::{Destination, HeadingElem, TableCell, TableElem, TitleElem};
use typst::visualize::{ImageFormat, ImageKind, Paint, RasterFormat, ExchangeFormat};

use super::dom::{core, save, xml, HEAD};
use super::pptx_draw::{leader, draw, grid, spot, Draw, Map, Spot};
use super::Exported;
use crate::engine::CompileRequest;
use crate::error::{Error, Result};
use crate::slides::VideoMark;
use crate::video::{State, Videos};
use crate::world::ProjectWorld;

#[derive(Clone, Copy, Debug, PartialEq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Slides { Exact, Editable }

const EMU: f64 = 12700.0;

/// Piece of text placed on the page: (x, y) = start of the baseline, in points.
#[derive(Clone, Debug)]
struct Bit { text: String, x: f64, y: f64, w: f64, size: f64, font: String, bold: bool, italic: bool, color: String, alpha: f64, up: f64, down: f64, link: Option<String>, head: bool }
struct Photo { bytes: Vec<u8>, ext: &'static str, x: f64, y: f64, w: f64, h: f64, alt: String }

#[derive(Default)]
struct Found {
    texts: Vec<(usize, Bit)>, photos: Vec<(usize, Photo)>, draws: Vec<(usize, Draw)>, others: Vec<(usize, [f64; 4], bool)>, links: Vec<([f64; 4], String)>,
    /// Table cells, and the cell of each item that has one.
    spots: Vec<Spot>, inside: HashMap<usize, usize>, open: Vec<Option<usize>>, tables: usize,
    /// Inside a heading.
    heads: usize,
    marks: Vec<(typst::introspection::Location, char)>,
}

/// Stable numbering of items (same order in `scan` and `strip`).
/// `map`: exact position, rotations included; `clear`: nothing clips this group; `zoom`: page → slide.
fn scan(frame: &Frame, at: (f64, f64, f64), map: Map, clear: bool, free: bool, zoom: f64, n: &mut usize, out: &mut Found) {
    let (ox, oy, k) = at;
    for (p, item) in frame.items() {
        let (x, y) = (ox + p.x.to_pt() * k, oy + p.y.to_pt() * k);
        let id = *n;
        *n += 1;
        let here = map.moved(p.x.to_pt(), p.y.to_pt());
        if let Some(Some(c)) = out.open.last() { out.inside.insert(id, *c); }
        match item {
            FrameItem::Group(g) => {
                let t = g.transform;
                let simple = t.kx.is_zero() && t.ky.is_zero() && (t.sx.get() - t.sy.get()).abs() < 1e-6 && t.sx.get() > 0.0 && g.clip.is_none();
                scan(&g.frame, (x + t.tx.to_pt() * k, y + t.ty.to_pt() * k, k * if simple { t.sx.get() } else { 1.0 }), here.then(&t), clear && g.clip.is_none(), free && simple, zoom, n, out);
            }
            FrameItem::Text(t) => {
                let info = t.font.font().info();
                let w = t.width().to_pt() * k;
                let size = t.size.to_pt() * k;
                let solid = match &t.fill { Paint::Solid(c) => Some(c.to_rgb()), _ => None };
                match solid {
                    Some(c) if free && t.stroke.is_none() && !info.family.contains("Math") && !t.text.trim().is_empty() => {
                        let (r, g, b, a) = c.into_format::<u8, f32>().into_components();
                        // Heights used by Windows and PowerPoint, not Typst's.
                        let face = t.font.ttf();
                        let tall = |v: i16| f64::from(v).abs() / t.font.units_per_em();
                        let (up, down) = face.tables().os2.map(|o| (tall(o.windows_ascender()), tall(o.windows_descender()))).filter(|m| m.0 > 0.3).unwrap_or((tall(face.ascender()), tall(face.descender())));
                        let heavy = t.font.variations().0.iter().find(|v| v.0.to_bytes() == *b"wght").map_or(info.variant.weight.to_number() as f64, |v| v.1.0 as f64);
                        out.texts.push((id, Bit { text: t.text.to_string(), x, y, w, size, font: info.family.clone(), bold: heavy >= 600.0, italic: info.variant.style != typst::text::FontStyle::Normal, color: format!("{r:02X}{g:02X}{b:02X}"), alpha: a as f64, up, down, link: None, head: out.heads > 0 }));
                    }
                    _ if t.text.trim().is_empty() => {}
                    _ => out.others.push((id, [x, y - size, x + w, y + size * 0.3], false)),
                }
            }
            FrameItem::Image(img, size, _) => {
                let (w, h) = (size.x.to_pt() * k, size.y.to_pt() * k);
                let ready = match (img.kind(), img.format()) {
                    (ImageKind::Raster(r), ImageFormat::Raster(RasterFormat::Exchange(f))) if free => match f { ExchangeFormat::Png => Some((r.data().to_vec(), "png")), ExchangeFormat::Jpg => Some((r.data().to_vec(), "jpg")), ExchangeFormat::Gif => Some((r.data().to_vec(), "gif")), _ => None },
                    _ => None,
                };
                match ready {
                    // A photo rotated by its EXIF would lie on its side in PowerPoint: it stays in the background.
                    Some((bytes, ext)) if !turned(&bytes, img.width() / img.height()) => out.photos.push((id, Photo { bytes, ext, x, y, w, h, alt: img.alt().unwrap_or_default().to_string() })),
                    _ => out.others.push((id, [x, y, x + w, y + h], true)),
                }
            }
            FrameItem::Shape(s, _) => match draw(s, here, zoom).filter(|_| clear) {
                Some(d) if d.invisible() => {}
                Some(d) => out.draws.push((id, d)),
                None => {
                let b = s.bbox(true);
                out.others.push((id, [x + b.min.x.to_pt() * k, y + b.min.y.to_pt() * k, x + b.max.x.to_pt() * k, y + b.max.y.to_pt() * k], s.fill.is_some()));
                }
            },
            FrameItem::Link(d, size) => if let (Destination::Url(u), true) = (d, free) { out.links.push(([x, y, size.x.to_pt() * k, size.y.to_pt() * k], u.to_string())) },
            FrameItem::Tag(Tag::Start(c, _)) => {
                let kind = if c.is::<HeadingElem>() || c.is::<TitleElem>() { Some('h') } else if c.is::<TableElem>() { Some('t') } else if c.is::<TableCell>() { Some('c') } else { None };
                if let (Some(k), Some(l)) = (kind, c.location()) { out.marks.push((l, k)) }
                if c.is::<HeadingElem>() || c.is::<TitleElem>() { out.heads += 1 }
                if c.is::<TableElem>() { out.tables += 1; out.open.push(None) }
                if let Some(cell) = c.to_packed::<TableCell>() {
                    if out.open.is_empty() { out.open.push(None) } // rest of a table started on the previous page
                    let k = spot(cell, if free { out.tables } else { usize::MAX }, x, y).map(|s| { out.spots.push(s); out.spots.len() - 1 });
                    *out.open.last_mut().unwrap() = k;
                }
            }
            FrameItem::Tag(Tag::End(..)) => out.ended(item),
        }
    }
}

impl Found {
    /// End of a heading or table: end tags do not say of what, hence the stack of locations.
    fn ended(&mut self, item: &FrameItem) {
        let FrameItem::Tag(Tag::End(loc, ..)) = item else { return };
        if let Some(k) = self.marks.iter().rposition(|m| m.0 == *loc) {
            match self.marks.remove(k).1 { 'h' => self.heads -= 1, 't' => { self.open.pop(); } _ => if let Some(o) = self.open.last_mut() { *o = None } }
        }
    }
}

fn turned(bytes: &[u8], ratio: f64) -> bool {
    image::ImageReader::new(std::io::Cursor::new(bytes)).with_guessed_format().ok().and_then(|r| r.into_dimensions().ok()).is_none_or(|(w, h)| (w as f64 / h as f64 / ratio - 1.0).abs() > 0.02)
}

fn strip(frame: &Frame, gone: &HashSet<usize>, n: &mut usize) -> Frame {
    let mut out = Frame::soft(frame.size());
    for (p, item) in frame.items() {
        let id = *n;
        *n += 1;
        if let FrameItem::Group(g) = item {
            let mut g = g.clone();
            g.frame = strip(&g.frame, gone, n);
            out.push(*p, FrameItem::Group(g));
        } else if !gone.contains(&id) { out.push(*p, item.clone()) }
    }
    out
}

/// Line written in one piece.
#[derive(Clone, Debug)]
struct Line { bits: Vec<Bit>, x: f64, y: f64, right: f64, size: f64 }
#[derive(Clone, Debug)]
struct Para { lines: Vec<Line>, marker: Option<(String, f64, f64)> }
#[derive(Clone, Debug)]
struct Block { paras: Vec<Para>, center: bool }

fn marker(s: &str) -> bool {
    let s = s.trim();
    ["•", "‣", "–", "◦", "▪", "-", "∙", "●", "■", "➤", "→"].contains(&s) || s.len() <= 4 && s.ends_with(['.', ')']) && s[..s.len() - 1].parse::<u16>().is_ok()
}

fn blocks(bits: Vec<Bit>) -> Vec<Block> {
    // Words of one line, in the order Typst places them.
    let mut lines: Vec<Line> = vec![];
    for b in bits {
        let near = lines.iter_mut().rev().take(6).find(|l| {
            let last = &l.bits[l.bits.len() - 1];
            (l.y - b.y).abs() < 0.4 * l.size.max(b.size) && ((l.y - b.y).abs() < 0.5 || b.size < 0.85 * l.size) && b.x - l.right > -1.0 && b.x - l.right < 0.15 * l.size && !(l.bits.len() == 1 && marker(&last.text))
        });
        match near {
            Some(l) => {
                if b.x - l.right > 0.1 * l.size && !l.bits[l.bits.len() - 1].text.ends_with(' ') && !b.text.starts_with(' ') { let k = l.bits.len() - 1; l.bits[k].text.push(' ') }
                l.right = b.x + b.w;
                l.bits.push(b);
            }
            None => lines.push(Line { x: b.x, y: b.y, right: b.x + b.w, size: b.size, bits: vec![b] }),
        }
    }
    // Bullet or number: with the line that follows.
    let mut paras: Vec<Para> = vec![];
    let mut it = lines.into_iter().peekable();
    while let Some(l) = it.next() {
        if l.bits.len() == 1 && marker(&l.bits[0].text) {
            if let Some(n) = it.next_if(|n| (n.y - l.y).abs() < 0.2 * n.size && n.x > l.right && n.x - l.x < 4.0 * n.size) {
                let text = l.bits[0].text.trim().to_string();
                paras.push(Para { marker: Some((text, n.x - l.x, l.size / n.size)), lines: vec![n] });
                continue;
            }
        }
        // Rest of the same paragraph: same edge (or same centre), same size, just below.
        if let Some(p) = paras.last_mut() {
            let last = &p.lines[p.lines.len() - 1];
            let gap = l.y - last.y;
            let usual = if p.lines.len() > 1 { last.y - p.lines[p.lines.len() - 2].y } else { 1.45 * l.size };
            let same = (l.size - last.size).abs() < 0.3 && l.bits[0].color == last.bits[0].color && gap > 0.8 * l.size && gap < usual + 0.12 * l.size;
            let edge = (l.x - last.x).abs() < 1.0;
            let middle = ((l.x + l.right) - (last.x + last.right)).abs() < 2.0;
            if same && (edge || middle) { p.lines.push(l); continue }
        }
        paras.push(Para { lines: vec![l], marker: None });
    }
    let mut out: Vec<Block> = vec![];
    for p in paras {
        if let Some(b) = out.last_mut() {
            let q = &b.paras[b.paras.len() - 1];
            let (a, z) = (&p.lines[0], &q.lines[q.lines.len() - 1]);
            let gap = a.y - z.y;
            let list = p.marker.is_some() && q.marker.is_some() && (a.size - z.size).abs() < 2.5;
            let plain = p.marker.is_none() && q.marker.is_none() && (a.size - z.size).abs() < 0.3 && (a.x - z.x).abs() < 1.0 && q.lines.len() + p.lines.len() > 2;
            if (list && (a.x - z.x).abs() < 6.0 * a.size || plain) && gap > 0.8 * a.size && gap < 2.6 * a.size { b.paras.push(p); continue }
        }
        out.push(Block { paras: vec![p], center: false });
    }
    out
}

/// Typst fonts that PowerPoint lacks: the closest on Windows and Mac.
fn font(name: &str) -> (&str, bool) {
    match name {
        "Libertinus Serif" | "New Computer Modern" => ("Times New Roman", true),
        "DejaVu Sans Mono" => ("Consolas", true),
        n => (n, false),
    }
}

struct Deck {
    media: Vec<(String, Vec<u8>)>,
    movies: Vec<(String, std::path::PathBuf)>,
    notes: Vec<(String, usize)>,
}
impl Deck {
    fn note(&mut self, k: &str) { match self.notes.iter_mut().find(|n| n.0 == k) { Some(n) => n.1 += 1, None => self.notes.push((k.into(), 1)) } }
    fn put(&mut self, bytes: Vec<u8>, ext: &str) -> String {
        if let Some(m) = self.media.iter().find(|m| m.1 == bytes) { return m.0.clone() }
        let name = format!("image{}.{ext}", self.media.len() + 1);
        self.media.push((name.clone(), bytes));
        name
    }
}

/// Rendered page; if very heavy (photos): JPEG.
fn paint(page: &typst_layout::Page) -> Option<(Vec<u8>, &'static str)> {
    let w = page.frame.width().to_pt().max(page.frame.height().to_pt());
    let pix = typst_render::render(page, &typst_render::RenderOptions { pixel_per_pt: (2400.0 / w).clamp(1.0, 6.0).into(), render_bleed: false });
    let png = pix.encode_png().ok()?;
    if png.len() < 1_500_000 { return Some((png, "png")) }
    let img = image::load_from_memory(&png).ok()?.to_rgb8();
    let mut out = std::io::Cursor::new(vec![]);
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 90).encode_image(&img).ok()?;
    Some((out.into_inner(), "jpg"))
}

struct Slide { shapes: String, rels: String, bg: String, notes: Option<String>, timing: String, next: usize, links: usize }

impl Slide {
    fn id(&mut self) -> usize { self.next += 1; self.next }
    fn rel(&mut self, kind: &str, target: &str, outside: bool) -> String {
        self.links += 1;
        let id = format!("r{}", self.links + 10);
        self.rels += &format!("<Relationship Id=\"{id}\" Type=\"{kind}\" Target=\"{}\"{}/>", xml(target), if outside { " TargetMode=\"External\"" } else { "" });
        id
    }
}
const R: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS: &str = "xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" xmlns:p=\"http://schemas.openxmlformats.org/presentationml/2006/main\"";

/// Page → slide: scale and offset if the document mixes several formats.
#[derive(Clone, Copy)]
struct Fit { k: f64, dx: f64, dy: f64 }
impl Fit {
    fn xfrm(&self, x: f64, y: f64, w: f64, h: f64) -> String {
        let e = |v: f64| (v * EMU).round() as i64;
        format!("<a:xfrm><a:off x=\"{}\" y=\"{}\"/><a:ext cx=\"{}\" cy=\"{}\"/></a:xfrm>", e(x * self.k + self.dx), e(y * self.k + self.dy), e(w * self.k).max(1), e(h * self.k).max(1))
    }
}

fn pic(s: &mut Slide, media: &str, alt: &str, xfrm: &str, more: &str, nv: &str) -> usize {
    let rel = s.rel(&format!("{R}/image"), &format!("../media/{media}"), false);
    let id = s.id();
    s.shapes += &format!("<p:pic><p:nvPicPr><p:cNvPr id=\"{id}\" name=\"Image {id}\" descr=\"{}\">{more}</p:cNvPr><p:cNvPicPr><a:picLocks noChangeAspect=\"1\"/></p:cNvPicPr><p:nvPr>{nv}</p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed=\"{rel}\"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>{xfrm}<a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></p:spPr></p:pic>", xml(alt));
    id
}

/// Paragraphs of a block, and the space they take. `cell`: edges of the table cell.
struct Body { xml: String, x: f64, y: f64, w: f64, h: f64, several: bool }

fn text_box(s: &mut Slide, b: &Body, fit: Fit, host: Option<&Draw>, title: bool) {
    let id = s.id();
    if let Some((d, (name, adj))) = host.and_then(|d| Some((d, d.preset()?))) {
        let e = |v: f64| (v * fit.k * EMU).round().max(0.0) as i64;
        let [l, t, r, _] = d.bbox;
        // The text is inside the shape: it moves with it.
        let round = name != "rect";
        let (inl, inr) = if round { (0, 0) } else { (e(b.x - l), e(r - b.x - b.w)) };
        s.shapes += &format!("<p:sp><p:nvSpPr><p:cNvPr id=\"{id}\" name=\"Forme {id}\"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>{}<a:prstGeom prst=\"{name}\"><a:avLst>{adj}</a:avLst></a:prstGeom>{}</p:spPr><p:txBody><a:bodyPr wrap=\"square\" lIns=\"{inl}\" tIns=\"{}\" rIns=\"{inr}\" bIns=\"0\" anchor=\"{}\"><a:noAutofit/></a:bodyPr><a:lstStyle/>{}</p:txBody></p:sp>", fit.xfrm(l, t, r - l, d.bbox[3] - t), d.paints(), if round { 0 } else { e(b.y - t) }, if round { "ctr" } else { "t" }, b.xml);
        return;
    }
    s.shapes += &format!("<p:sp><p:nvSpPr><p:cNvPr id=\"{id}\" name=\"{} {id}\"/>{}</p:nvSpPr><p:spPr>{}<a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap=\"{}\" lIns=\"0\" tIns=\"0\" rIns=\"0\" bIns=\"0\" anchor=\"t\"><a:noAutofit/></a:bodyPr><a:lstStyle/>{}</p:txBody></p:sp>", if title { "Titre" } else { "Texte" }, if title { "<p:cNvSpPr><a:spLocks noGrp=\"1\"/></p:cNvSpPr><p:nvPr><p:ph type=\"title\"/></p:nvPr>" } else { "<p:cNvSpPr txBox=\"1\"/><p:nvPr/>" }, fit.xfrm(b.x, b.y, b.w, b.h), if b.several { "square" } else { "none" }, b.xml);
}

fn shape(s: &mut Slide, d: &Draw, fit: Fit) {
    let id = s.id();
    let [l, t, r, b] = d.bbox;
    if let Some(((x0, y0), (x1, y1))) = d.straight() {
        let flip = format!("{}{}", if x1 < x0 { " flipH=\"1\"" } else { "" }, if y1 < y0 { " flipV=\"1\"" } else { "" });
        let place = fit.xfrm(l, t, r - l, b - t).replacen("<a:xfrm", &format!("<a:xfrm{flip}"), 1);
        s.shapes += &format!("<p:cxnSp><p:nvCxnSpPr><p:cNvPr id=\"{id}\" name=\"Trait {id}\"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>{place}<a:prstGeom prst=\"line\"><a:avLst/></a:prstGeom>{}</p:spPr></p:cxnSp>", d.line().unwrap_or(""));
        return;
    }
    let geo = d.preset().map(|(n, a)| format!("<a:prstGeom prst=\"{n}\"><a:avLst>{a}</a:avLst></a:prstGeom>")).unwrap_or_else(|| d.free());
    s.shapes += &format!("<p:sp><p:nvSpPr><p:cNvPr id=\"{id}\" name=\"Forme {id}\"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>{}{geo}{}</p:spPr></p:sp>", fit.xfrm(l, t, r - l, b - t), d.paints());
}

/// Real table. `false`: cannot be done cleanly, nothing is written.
fn table(s: &mut Slide, spots: &[(usize, Spot)], bits: &HashMap<usize, Vec<Bit>>, draws: &[&Draw], fit: Fit, deck: &mut Deck) -> bool {
    let list: Vec<Spot> = spots.iter().map(|p| p.1.clone()).collect();
    let text = |f: fn(f64, f64) -> f64, of: &dyn Fn(&Bit) -> f64| spots.iter().filter_map(|p| bits.get(&p.0)).flatten().map(of).fold(0.0, f);
    let right = draws.iter().map(|d| d.bbox[2]).fold(text(f64::max, &|b| b.x + b.w) + 4.0, f64::max);
    let bottom = draws.iter().map(|d| d.bbox[3]).fold(text(f64::max, &|b| b.y + b.size * 0.3) + 4.0, f64::max);
    let Some(g) = grid(&list, right, bottom) else { return false };
    let e = |v: f64| (v * fit.k * EMU).round() as i64;
    let near = |a: f64, b: f64| (a - b).abs() < 0.6;
    let (nc, nr) = (g.xs.len() - 1, g.ys.len() - 1);
    let mut rows = String::new();
    for r in 0..nr {
        rows += &format!("<a:tr h=\"{}\">", e(g.ys[r + 1] - g.ys[r]));
        for c in 0..nc {
            let k = g.cells.iter().position(|x| (x.row..x.row + x.rows).contains(&r) && (x.col..x.col + x.cols).contains(&c)).unwrap();
            let x = &g.cells[k];
            if (x.row, x.col) != (r, c) {
                rows += &format!("<a:tc{}{}><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang=\"fr-FR\"/></a:p></a:txBody><a:tcPr/></a:tc>", if c > x.col { " hMerge=\"1\"" } else { "" }, if r > x.row { " vMerge=\"1\"" } else { "" });
                continue;
            }
            let (l, t, rr, bb) = (g.xs[c], g.ys[r], g.xs[c + x.cols], g.ys[r + x.rows]);
            let mut inner = blocks(bits.get(&spots[k].0).cloned().unwrap_or_default());
            // One cell = one text: separate pieces become paragraphs.
            let one = Block { paras: inner.drain(..).flat_map(|b| b.paras).collect(), center: false };
            let (txt, sides) = if one.paras.is_empty() { ("<a:p><a:endParaRPr lang=\"fr-FR\" sz=\"1200\"/></a:p>".to_string(), (3.6, 1.8, 3.6)) } else {
                let b = body(s, &one, fit, rr - l, deck, Some((l, rr)));
                let end = one.paras.iter().flat_map(|p| &p.lines).map(|l| l.right).fold(0.0, f64::max);
                (b.xml, ((b.x - l).clamp(0.0, 8.0), (b.y - t).max(0.0), (rr - end).clamp(0.0, 8.0)))
            };
            let side = |tag: &str, x0: f64, y0: f64, x1: f64, y1: f64| {
                let hit = draws.iter().rev().find_map(|d| {
                    let ln = d.line()?;
                    let on = if let Some((a, b)) = d.straight() { let (lx, hx, ly, hy) = (a.0.min(b.0), a.0.max(b.0), a.1.min(b.1), a.1.max(b.1)); if near(x0, x1) { near(lx, x0) && near(hx, x0) && ly < y0 + 1.0 && hy > y1 - 1.0 } else { near(ly, y0) && near(hy, y0) && lx < x0 + 1.0 && hx > x1 - 1.0 } }
                        else { let q = d.bbox; q[0] < x0 + 1.0 && q[2] > x1 - 1.0 && q[1] < y0 + 1.0 && q[3] > y1 - 1.0 && if near(x0, x1) { near(q[0], x0) || near(q[2], x0) } else { near(q[1], y0) || near(q[3], y0) } };
                    on.then(|| ln.to_string())
                });
                match hit { Some(ln) => ln.replacen("<a:ln ", &format!("<a:{tag} "), 1).replace("</a:ln>", &format!("</a:{tag}>")), None => format!("<a:{tag} w=\"0\"><a:noFill/></a:{tag}>") }
            };
            let lines = side("lnL", l, t, l, bb) + &side("lnR", rr, t, rr, bb) + &side("lnT", l, t, rr, t) + &side("lnB", l, bb, rr, bb);
            let (mx, my) = ((l + rr) / 2.0, (t + bb) / 2.0);
            let fill = draws.iter().rev().filter(|d| d.bbox[0] < mx && d.bbox[2] > mx && d.bbox[1] < my && d.bbox[3] > my).find_map(|d| d.fill.clone()).unwrap_or_else(|| "<a:noFill/>".into());
            rows += &format!("<a:tc{}{}><a:txBody><a:bodyPr/><a:lstStyle/>{txt}</a:txBody><a:tcPr marL=\"{}\" marR=\"{}\" marT=\"{}\" marB=\"0\" anchor=\"t\">{lines}{fill}</a:tcPr></a:tc>", if x.cols > 1 { format!(" gridSpan=\"{}\"", x.cols) } else { String::new() }, if x.rows > 1 { format!(" rowSpan=\"{}\"", x.rows) } else { String::new() }, e(sides.0), e(sides.2), e(sides.1));
        }
        rows += "</a:tr>";
    }
    let cols: String = (0..nc).map(|c| format!("<a:gridCol w=\"{}\"/>", e(g.xs[c + 1] - g.xs[c]))).collect();
    let id = s.id();
    let place = fit.xfrm(g.xs[0], g.ys[0], g.xs[nc] - g.xs[0], g.ys[nr] - g.ys[0]).replace("a:xfrm", "p:xfrm");
    s.shapes += &format!("<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id=\"{id}\" name=\"Tableau {id}\"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp=\"1\"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>{place}<a:graphic><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/table\"><a:tbl><a:tblPr firstRow=\"1\"/><a:tblGrid>{cols}</a:tblGrid>{rows}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>");
    true
}

fn body(s: &mut Slide, b: &Block, fit: Fit, page_w: f64, deck: &mut Deck, cell: Option<(f64, f64)>) -> Body {
    let all: Vec<&Line> = b.paras.iter().flat_map(|p| &p.lines).collect();
    let left = b.paras.iter().map(|p| p.lines.iter().map(|l| l.x).fold(f64::MAX, f64::min) - p.marker.as_ref().map_or(0.0, |m| m.1)).fold(f64::MAX, f64::min);
    let right = all.iter().map(|l| l.right).fold(0.0, f64::max);
    let mid = (left + right) / 2.0;
    let several = all.len() > 1;
    let uneven = all.iter().any(|l| (l.x - all[0].x).abs() > 1.0);
    let centred = b.center || b.paras.iter().all(|p| p.marker.is_none()) && all.iter().all(|l| ((l.x + l.right) / 2.0 - mid).abs() < 1.5) && (uneven || !several && (mid - page_w / 2.0).abs() < 1.5);
    let ends = !centred && several && uneven && b.paras.iter().all(|p| p.marker.is_none());
    // Inside a cell, we compare with its edges.
    let (centred, ends) = match cell {
        Some((l, r)) if b.paras.iter().all(|p| p.marker.is_none()) => {
            let (a, z) = (left - l, r - right);
            ((a - z).abs() < 1.5 && a > 9.0 || several && centred, a > z + 4.0 && (z < 12.0 || several && uneven && all.iter().all(|x| (x.right - right).abs() < 1.0)))
        }
        Some(_) => (false, false),
        None => (centred, ends),
    };
    let first = all[0];
    // Height of a normal line in PowerPoint: 1.2 times the size, whatever the font (measured).
    let tall = |l: &Line| { let b = l.bits.iter().max_by(|a, b| a.size.total_cmp(&b.size)).unwrap(); let (_, other) = font(&b.font); let (u, d) = if other { (0.891, 0.216) } else { (b.up, b.down) }; (1.2 * u / (u + d), 1.2 * d / (u + d)) };
    let mut body = String::new();
    let mut before: Option<&Line> = None;
    let mut top = first.y;
    for (n, p) in b.paras.iter().enumerate() {
        let (up, down) = tall(&p.lines[0]);
        let size = p.lines[0].size;
        let gap = if p.lines.len() > 1 { (p.lines[p.lines.len() - 1].y - p.lines[0].y) / (p.lines.len() - 1) as f64 } else { b.paras.iter().find(|q| q.lines.len() > 1).map_or((up + down) * size, |q| (q.lines[1].y - q.lines[0].y) * size / q.lines[0].size) };
        let pct = (gap / ((up + down) * size)).clamp(0.5, 3.0);
        if n == 0 { top = first.y - (pct * (up + down) - down) * size }
        let space = before.map_or(0.0, |l| (p.lines[0].y - l.y - gap).max(0.0));
        before = p.lines.last();
        let (mut attrs, mut bullet) = (String::new(), "<a:buNone/>".to_string());
        if let Some((m, dx, ratio)) = &p.marker {
            let e = |v: f64| (v * fit.k * EMU).round() as i64;
            attrs = format!(" marL=\"{}\" indent=\"{}\"", e(p.lines[0].x - left), -e(*dx));
            bullet = match m[..m.len() - m.chars().last().map_or(0, char::len_utf8)].parse::<u16>() {
                Ok(k) => format!("<a:buFont typeface=\"+mj-lt\"/><a:buAutoNum type=\"{}\" startAt=\"{}\"/>", if m.ends_with(')') { "arabicParenR" } else { "arabicPeriod" }, k.max(1)),
                Err(_) => format!("<a:buSzPct val=\"{}\"/><a:buFont typeface=\"Arial\"/><a:buChar char=\"{}\"/>", (ratio.clamp(0.25, 4.0) * 100_000.0) as i64, xml(m)),
            };
        }
        if centred { attrs += " algn=\"ctr\"" } else if ends { attrs += " algn=\"r\"" }
        body += &format!("<a:p><a:pPr{attrs}><a:lnSpc><a:spcPct val=\"{}\"/></a:lnSpc><a:spcBef><a:spcPts val=\"{}\"/></a:spcBef>{bullet}</a:pPr>", (pct * 100_000.0) as i64, (space * fit.k * 100.0) as i64);
        let edge = cell.map_or(p.lines.iter().map(|l| l.right).fold(0.0, f64::max), |(_, r)| r - 8.0);
        for (k, l) in p.lines.iter().enumerate() {
            for (j, bit) in l.bits.iter().enumerate() {
                let (f, other) = font(&bit.font);
                if other { deck.note(&format!("fontswap:{}", bit.font)) }
                let mut t = bit.text.clone();
                if j + 1 == l.bits.len() {
                    if let Some(next) = p.lines.get(k + 1) {
                        // The next first word would have fitted on this line: the author wanted a line break.
                        let word = next.bits[0].text.split(' ').next().unwrap_or("").chars().count() as f64;
                        let letters: usize = next.bits.iter().map(|b| b.text.chars().count()).sum();
                        let need = (word + 1.0) * (next.right - next.x) / letters.max(1) as f64;
                        if t.ends_with('\u{ad}') || t.ends_with('-') && l.right > edge - 2.0 { t.pop(); } else if l.right + need < edge { t.push('\u{b}') } else if !t.ends_with(' ') { t.push(' ') }
                    }
                }
                let sz = (bit.size * fit.k * 100.0).round().clamp(100.0, 400_000.0) as i64;
                let lift = if (bit.y - l.y).abs() > 0.5 { format!(" baseline=\"{}\"", ((l.y - bit.y) / l.size * 100_000.0) as i64) } else { String::new() };
                // PowerPoint shrinks a subscript itself: it is given the size of the line.
                let sz = if lift.is_empty() { sz } else { (l.size * fit.k * 100.0).round() as i64 };
                let pr = format!("lang=\"fr-FR\" sz=\"{sz}\"{}{}{lift} dirty=\"0\"", if bit.bold { " b=\"1\"" } else { "" }, if bit.italic { " i=\"1\"" } else { "" });
                let fill = format!("<a:solidFill><a:srgbClr val=\"{}\">{}</a:srgbClr></a:solidFill><a:latin typeface=\"{f}\"/><a:cs typeface=\"{f}\"/>", bit.color, if bit.alpha < 0.995 { format!("<a:alpha val=\"{}\"/>", (bit.alpha * 100_000.0) as i64) } else { String::new() }, f = xml(f));
                let fill = match &bit.link {
                    // Real link, with the text colour rather than PowerPoint's blue.
                    Some(u) => { let rel = s.rel(&format!("{R}/hyperlink"), u, true); format!("{fill}<a:hlinkClick r:id=\"{rel}\"><a:extLst><a:ext uri=\"{{A12FA001-AC4F-418D-AE19-62706E023703}}\"><ahyp:hlinkClr xmlns:ahyp=\"http://schemas.microsoft.com/office/drawing/2018/hyperlinkcolor\" val=\"tx\"/></a:ext></a:extLst></a:hlinkClick>") }
                    None => fill,
                };
                for (q, piece) in t.split('\u{b}').enumerate() {
                    if q > 0 { body += &format!("<a:br><a:rPr {pr}>{fill}</a:rPr></a:br>") }
                    if !piece.is_empty() { body += &format!("<a:r><a:rPr {pr}>{fill}</a:rPr><a:t>{}</a:t></a:r>", xml(piece)) }
                }
            }
        }
        body += "</a:p>";
    }
    let bottom = all[all.len() - 1].y + 0.3 * first.size;
    // A little extra room: a replacement font is sometimes wider.
    let room = ((right - left) * 0.04).max(first.size * 0.4);
    let (x, w) = if centred { (left - room, right - left + 2.0 * room) } else if ends { (left - room, right - left + room) } else { (left, right - left + room) };
    Body { xml: body, x, y: top, w, h: bottom - top, several }
}

fn movie(s: &mut Slide, v: &VideoMark, fit: Fit, poster: String, videos: &Videos, deck: &mut Deck, tmp: &Path, done: &mut HashMap<String, Option<String>>) {
    let st = videos.status(&v.source);
    if st.state == State::Web {
        let rel = s.rel(&format!("{R}/hyperlink"), &v.source, true);
        pic(s, &poster, &st.name, &fit.xfrm(v.x, v.y, v.width, v.height), &format!("<a:hlinkClick r:id=\"{rel}\"/>"), "");
        deck.note("video_web");
        return;
    }
    let file = done.entry(v.source.clone()).or_insert_with(|| {
        if st.state != State::Ready || !st.name.to_lowercase().ends_with(".mp4") && !st.name.to_lowercase().ends_with(".m4v") { return None }
        let to = tmp.join(format!("video{}.mp4", deck.movies.len() + 1));
        videos.open(&v.source).ok()?.save(&to).ok()?;
        let name = format!("media{}.mp4", deck.movies.len() + 1);
        deck.movies.push((name.clone(), to));
        Some(name)
    }).clone();
    let Some(file) = file else { deck.note("video_missing"); return };
    let link = s.rel(&format!("{R}/video"), &format!("../media/{file}"), false);
    let media = s.rel("http://schemas.microsoft.com/office/2007/relationships/media", &format!("../media/{file}"), false);
    let trim = if v.start > 0.0 { format!("<p14:trim st=\"{}\"/>", (v.start * 1000.0) as u64) } else { String::new() };
    let nv = format!("<a:videoFile r:link=\"{link}\"/><p:extLst><p:ext uri=\"{{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}}\"><p14:media xmlns:p14=\"http://schemas.microsoft.com/office/powerpoint/2010/main\" r:embed=\"{media}\">{trim}</p14:media></p:ext></p:extLst>");
    let id = pic(s, &poster, &st.name, &fit.xfrm(v.x, v.y, v.width, v.height), "<a:hlinkClick r:id=\"\" action=\"ppaction://media\"/>", &nv);
    let t = s.timing.matches("<p:video>").count() + 2;
    s.timing += &format!("<p:video><p:cMediaNode vol=\"80000\"{}><p:cTn id=\"{t}\"{} fill=\"hold\" display=\"0\"><p:stCondLst><p:cond delay=\"indefinite\"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid=\"{id}\"/></p:tgtEl></p:cMediaNode></p:video>", if v.muted { " mute=\"1\"" } else { "" }, if v.looped { " repeatCount=\"indefinite\"" } else { "" });
}

pub fn export_pptx(req: &CompileRequest, dest: &Path, mode: Slides, notes: bool, videos: &Videos) -> Result<Exported> {
    let world = ProjectWorld::new(Path::new(&req.root), &req.main, req.overlay.clone())?;
    let doc = crate::engine::build(world, req).output.map_err(|e| Error::msg(format!("Le document ne compile pas : {}", e.first().map(|d| d.message.to_string()).unwrap_or_default())))?;
    // Each slide once, complete, as in the preview (asked by the user on 31 Dec 2026).
    let marks = crate::slides::kept(&crate::slides::page_marks(&doc));
    let first = doc.pages().first().ok_or_else(|| Error::msg("Ce document est vide."))?;
    // PowerPoint accepts sides from 2.54 to 142 cm.
    let (pw, ph) = (first.frame.width().to_pt(), first.frame.height().to_pt());
    let big = if pw.min(ph) < 200.0 { 540.0 / pw.min(ph) } else if pw.max(ph) > 4000.0 { 960.0 / pw.max(ph) } else { 1.0 };
    let (sw, sh) = (pw * big, ph * big);
    static TURN: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    let tmp = std::env::temp_dir().join(format!("typhiv-pptx-{}-{}", std::process::id(), TURN.fetch_add(1, std::sync::atomic::Ordering::Relaxed)));
    std::fs::create_dir_all(&tmp)?;
    let made = (|| -> Result<Exported> {
        let mut deck = Deck { media: vec![], movies: vec![], notes: vec![] };
        let mut done = HashMap::new();
        let mut slides = vec![];
        for (page, mark) in marks.iter().map(|(i, m)| (&doc.pages()[*i], m)) {
            let (w, h) = (page.frame.width().to_pt(), page.frame.height().to_pt());
            let k = (sw / w).min(sh / h);
            let fit = Fit { k, dx: (sw - w * k) / 2.0, dy: (sh - h * k) / 2.0 };
            let mut s = Slide { shapes: String::new(), rels: String::new(), bg: String::new(), notes: mark.notes.clone().filter(|_| notes), timing: String::new(), next: 1, links: 0 };
            let mut found = Found::default();
            scan(&page.frame, (0.0, 0.0, 1.0), Map::ONE, true, true, k, &mut 0, &mut found);
            if mode == Slides::Exact {
                let alt: String = found.texts.iter().map(|t| t.1.text.trim()).collect::<Vec<_>>().join(" ").chars().take(2000).collect();
                if let Some((b, e)) = paint(page) { let m = deck.put(b, e); pic(&mut s, &m, &alt, &fit.xfrm(0.0, 0.0, w, h), "", ""); }
            } else {
                // Later covered by a solid drawing, or photo under a drawing: stays in the background, to keep the order.
                let hit = |b: &[f64; 4], x0: f64, y0: f64, x1: f64, y1: f64| b[0] < x1 && b[2] > x0 && b[1] < y1 && b[3] > y0;
                let near = |b: &[f64; 4], c: &[f64; 4]| hit(b, c[0] - 0.5, c[1] - 0.5, c[2] + 0.5, c[3] + 0.5);
                let mut others = std::mem::take(&mut found.others);
                let mut tips = vec![];
                // Hundreds of small strokes (chart, drawing): an image is better.
                let loose = found.draws.iter().filter(|d| !found.inside.contains_key(&d.0)).count();
                if loose > 250 { for (id, d) in std::mem::take(&mut found.draws) { others.push((id, d.bbox, d.fill.is_some())) } }
                let mut draws: Vec<(usize, Draw)> = vec![];
                for (id, d) in std::mem::take(&mut found.draws) { if !draws.iter_mut().rev().take(3).any(|p| p.1.tip(&d)) { draws.push((id, d)) } else { tips.push(id) } }
                let mut photos = std::mem::take(&mut found.photos);
                loop {
                    let before = others.len();
                    let mut down = vec![];
                    photos.retain(|(id, p)| { let b = [p.x + 1.5, p.y + 1.5, p.x + p.w - 1.5, p.y + p.h - 1.5]; let under = others.iter().any(|(o, q, _)| o > id && near(q, &b)); if under { down.push((*id, b, true)) } !under });
                    draws.retain(|(id, d)| { let under = others.iter().any(|(o, q, _)| o > id && near(q, &d.bbox)); if under { down.push((*id, d.bbox, d.fill.is_some())) } !under });
                    others.extend(down);
                    if others.len() == before { break }
                }
                let covers: Vec<(usize, [f64; 4])> = others.iter().filter(|o| o.2).map(|o| (o.0, o.1)).chain(draws.iter().filter(|d| d.1.fill.is_some()).map(|d| (d.0, d.1.bbox))).collect();
                let texts: Vec<_> = std::mem::take(&mut found.texts).into_iter().filter(|(id, t)| !covers.iter().any(|(o, b)| o > id && hit(b, t.x + t.w * 0.4, t.y - t.size * 0.4, t.x + t.w * 0.6, t.y - t.size * 0.2))).collect();
                let gone: HashSet<usize> = photos.iter().map(|p| p.0).chain(texts.iter().map(|t| t.0)).chain(draws.iter().map(|d| d.0)).chain(tips).collect();
                // Dot leaders of the table of contents.
                let mut texts = texts;
                let mut at = 0;
                while at < texts.len() {
                    let dot = |t: &Bit| !t.text.trim().is_empty() && t.text.chars().all(|c| c == '.' || c == ' ');
                    let mut e = at;
                    while e < texts.len() && dot(&texts[e].1) && (texts[e].1.y - texts[at].1.y).abs() < 0.1 && (e == at || texts[e].1.x - texts[e - 1].1.x - texts[e - 1].1.w < 2.0 * texts[at].1.size) { e += 1 }
                    if e - at > 5 {
                        let (a, z) = (&texts[at].1, &texts[e - 1].1);
                        draws.push((texts[at].0, leader(a.x, z.x + z.w, a.y - a.size * 0.05, a.size, &a.color, fit.k)));
                        texts.drain(at..e);
                    } else { at = e.max(at + 1) }
                }
                let plain = others.is_empty();
                let solid = match page.fill_or_white() { None => Some("FFFFFF".to_string()), Some(Paint::Solid(c)) => { let (r, g, b, _) = c.to_rgb().into_format::<u8, f32>().into_components(); Some(format!("{r:02X}{g:02X}{b:02X}")) } _ => None };
                match solid {
                    Some(c) if plain => s.bg = format!("<p:bg><p:bgPr><a:solidFill><a:srgbClr val=\"{c}\"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>"),
                    _ => {
                        let mut back = page.clone();
                        back.frame = strip(&page.frame, &gone, &mut 0);
                        if let Some((b, e)) = paint(&back) {
                            let m = deck.put(b, e);
                            if (sw - w * k).abs() < 0.5 && (sh - h * k).abs() < 0.5 {
                                let r = s.rel(&format!("{R}/image"), &format!("../media/{m}"), false);
                                s.bg = format!("<p:bg><p:bgPr><a:blipFill><a:blip r:embed=\"{r}\"/><a:stretch><a:fillRect/></a:stretch></a:blipFill><a:effectLst/></p:bgPr></p:bg>");
                            } else { pic(&mut s, &m, "", &fit.xfrm(0.0, 0.0, w, h), "", ""); }
                        }
                    }
                }
                // Links: on the words themselves when there are any.
                let mut texts = texts;
                found.links.retain(|(b, u)| {
                    let mut any = false;
                    for (_, t) in texts.iter_mut() { let (x, y) = (t.x + t.w / 2.0, t.y - t.size * 0.3); if x > b[0] && x < b[0] + b[2] && y > b[1] - 1.0 && y < b[1] + b[3] + 1.0 { t.link = Some(u.clone()); any = true } }
                    !any
                });
                // Tables: only if everything they contain is text.
                let mut done_tables = vec![];
                let mut boxes = String::new();
                for n in found.spots.iter().map(|p| p.table).collect::<std::collections::BTreeSet<_>>() {
                    if n == usize::MAX { continue }
                    let spots: Vec<(usize, Spot)> = found.spots.iter().cloned().enumerate().filter(|p| p.1.table == n).collect();
                    let mine = |id: &usize| found.inside.get(id).is_some_and(|c| spots.iter().any(|p| p.0 == *c));
                    let (l, t) = (spots.iter().map(|p| p.1.x).fold(f64::MAX, f64::min), spots.iter().map(|p| p.1.y).fold(f64::MAX, f64::min));
                    let mut cells: HashMap<usize, Vec<Bit>> = HashMap::new();
                    for (id, b) in &texts { if mine(id) { cells.entry(found.inside[id]).or_default().push(b.clone()) } }
                    // Backgrounds and borders placed by the table: rectangles and straight lines aligned with its
                    // cells.
                    let (r, b) = (spots.iter().map(|p| p.1.x).fold(l, f64::max), spots.iter().map(|p| p.1.y).fold(t, f64::max));
                    let on = |v: f64, x: bool| spots.iter().any(|p| (if x { p.1.x } else { p.1.y } - v).abs() < 0.6);
                    let own: Vec<usize> = draws.iter().enumerate().filter(|(_, (id, d))| !found.inside.contains_key(id) && d.bbox[0] > l - 1.0 && d.bbox[1] > t - 1.0 && match d.straight() {
                        Some((p, q)) if (p.0 - q.0).abs() < 0.1 => (on(p.0, true) || p.0 > r) && p.1.min(q.1) < b + 1.0 && on(p.1.min(q.1), false),
                        Some((p, q)) if (p.1 - q.1).abs() < 0.1 => (on(p.1, false) || p.1 > b) && p.0.min(q.0) < r + 1.0 && on(p.0.min(q.0), true),
                        Some(_) => false,
                        None => d.preset().is_some_and(|p| p.0 == "rect") && on(d.bbox[0], true) && on(d.bbox[1], false),
                    }).map(|p| p.0).collect();
                    // A bottom or right border belongs to the table only if it touches its last edge.
                    let odd = photos.iter().map(|p| &p.0).chain(others.iter().map(|p| &p.0)).chain(draws.iter().map(|p| &p.0)).any(|id| mine(id));
                    if odd { continue }
                    let part: Vec<&Draw> = own.iter().map(|k| &draws[*k].1).collect();
                    let before = std::mem::take(&mut s.shapes);
                    let ok = table(&mut s, &spots, &cells, &part, fit, &mut deck);
                    let made = std::mem::replace(&mut s.shapes, before);
                    if ok { boxes += &made; done_tables.extend(spots.iter().map(|p| p.0)); for k in own.into_iter().rev() { draws.remove(k); } }
                }
                let (_, texts): (Vec<_>, Vec<_>) = texts.into_iter().partition(|(id, _)| found.inside.get(id).is_some_and(|c| done_tables.contains(c)));
                // Text alone in a shape: it goes inside.
                let mut texts: Vec<Block> = blocks(texts.into_iter().map(|t| t.1).collect());
                let extent = |b: &Block| { let l: Vec<&Line> = b.paras.iter().flat_map(|p| &p.lines).collect(); [b.paras.iter().map(|p| p.lines[0].x - p.marker.as_ref().map_or(0.0, |m| m.1)).fold(f64::MAX, f64::min), l[0].y - l[0].size, l.iter().map(|l| l.right).fold(0.0, f64::max), l[l.len() - 1].y] };
                let holds = |d: &Draw, b: &[f64; 4]| d.bbox[0] <= b[0] + 0.5 && d.bbox[1] <= b[1] + 2.0 && d.bbox[2] >= b[2] - 0.5 && d.bbox[3] >= b[3] - 0.5;
                let mut order: Vec<(usize, std::result::Result<Photo, (Draw, Option<Block>)>)> = photos.into_iter().map(|(i, p)| (i, Ok(p))).collect();
                let all: Vec<[f64; 4]> = draws.iter().map(|d| d.1.bbox).collect();
                for (k, (id, d)) in draws.into_iter().enumerate() {
                    let inner: Vec<usize> = texts.iter().enumerate().filter(|(_, b)| holds(&d, &extent(b))).map(|p| p.0).collect();
                    let q = d.bbox;
                    let alone = inner.len() == 1 && d.preset().is_some() && (q[2] - q[0]) * (q[3] - q[1]) < 0.5 * w * h && !all.iter().enumerate().any(|(j, o)| j != k && holds(&d, o));
                    let middle = |b: &Block| { let e = extent(b); (e[1] + e[3] - q[1] - q[3]).abs() < 8.0 && (e[0] + e[2] - q[0] - q[2]).abs() < 4.0 };
                    let take = alone && (d.preset().is_some_and(|p| p.0 == "rect") || middle(&texts[inner[0]]));
                    let text = take.then(|| texts.remove(inner[0]));
                    order.push((id, Err((d, text))));
                }
                order.sort_by_key(|o| o.0);
                for (_, o) in order {
                    match o {
                        Ok(p) => { let x = fit.xfrm(p.x, p.y, p.w, p.h); let m = deck.put(p.bytes, p.ext); pic(&mut s, &m, &p.alt, &x, "", ""); }
                        Err((d, None)) => shape(&mut s, &d, fit),
                        Err((d, Some(t))) => { let b = body(&mut s, &t, fit, w, &mut deck, Some((d.bbox[0], d.bbox[2]))); text_box(&mut s, &b, fit, Some(&d), false) }
                    }
                }
                s.shapes += &boxes;
                // First heading of the page: the slide title (outline, search, screen readers).
                let mut titled = false;
                for b in texts {
                    let title = !titled && b.paras.iter().flat_map(|p| &p.lines).flat_map(|l| &l.bits).all(|b| b.head);
                    titled |= title;
                    let b = body(&mut s, &b, fit, w, &mut deck, None);
                    text_box(&mut s, &b, fit, None, title)
                }
            }
            for (b, u) in found.links {
                let rel = s.rel(&format!("{R}/hyperlink"), &u, true);
                let id = s.id();
                s.shapes += &format!("<p:sp><p:nvSpPr><p:cNvPr id=\"{id}\" name=\"Lien {id}\" descr=\"{}\"><a:hlinkClick r:id=\"{rel}\"/></p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>{}<a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val=\"FFFFFF\"><a:alpha val=\"0\"/></a:srgbClr></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>", xml(&u), fit.xfrm(b[0], b[1], b[2], b[3]));
            }
            for v in &mark.videos {
                // Starting image: what the page shows at that place.
                let mut cut = page.clone();
                let size = typst::layout::Size::new(typst::layout::Abs::pt(v.width.max(1.0)), typst::layout::Abs::pt(v.height.max(1.0)));
                cut.frame = Frame::soft(size);
                cut.frame.push_frame(Point::new(typst::layout::Abs::pt(-v.x), typst::layout::Abs::pt(-v.y)), page.frame.clone());
                let Some((b, e)) = paint(&cut) else { continue };
                let poster = deck.put(b, e);
                movie(&mut s, v, fit, poster, videos, &mut deck, &tmp, &mut done);
            }
            slides.push(s);
        }
        let bytes = write(dest, slides, &mut deck, (sw, sh))?;
        Ok(Exported { file: dest.to_string_lossy().into_owned(), bytes, count: marks.len(), notes: deck.notes })
    })();
    let _ = std::fs::remove_dir_all(&tmp); // temporary folder created just now
    made
}

const EMPTY: &str = "<p:nvGrpSpPr><p:cNvPr id=\"1\" name=\"\"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"0\" cy=\"0\"/><a:chOff x=\"0\" y=\"0\"/><a:chExt cx=\"0\" cy=\"0\"/></a:xfrm></p:grpSpPr>";
const MAP: &str = "<p:clrMap bg1=\"lt1\" tx1=\"dk1\" bg2=\"lt2\" tx2=\"dk2\" accent1=\"accent1\" accent2=\"accent2\" accent3=\"accent3\" accent4=\"accent4\" accent5=\"accent5\" accent6=\"accent6\" hlink=\"hlink\" folHlink=\"folHlink\"/>";

/// Most used font: it becomes the theme's, changed everywhere at once in PowerPoint.
fn main_font(slides: &mut [Slide]) -> String {
    let mut n: std::collections::BTreeMap<String, usize> = Default::default();
    for s in slides.iter() { for p in s.shapes.split("<a:latin typeface=\"").skip(1) { if let Some((f, rest)) = p.split_once('"') { let words = rest.split("<a:t>").nth(1).and_then(|t| t.split('<').next()).map_or(0, |t| t.chars().count()); *n.entry(f.to_string()).or_default() += words } } }
    let Some((f, _)) = n.into_iter().max_by_key(|p| p.1) else { return "Calibri".into() };
    for s in slides { s.shapes = s.shapes.replace(&format!("<a:latin typeface=\"{f}\"/><a:cs typeface=\"{f}\"/>"), "<a:latin typeface=\"+mn-lt\"/><a:cs typeface=\"+mn-lt\"/>") }
    f
}

fn theme(font: &str) -> String {
    let c = |n: &str, v: &str| format!("<a:{n}><a:srgbClr val=\"{v}\"/></a:{n}>");
    let colours: String = [("dk1", "000000"), ("lt1", "FFFFFF"), ("dk2", "1F3A4D"), ("lt2", "EEF2F5"), ("accent1", "1F5F8B"), ("accent2", "2A9D8F"), ("accent3", "E9A03B"), ("accent4", "C8553D"), ("accent5", "7A5C99"), ("accent6", "6B8E4E"), ("hlink", "0563C1"), ("folHlink", "954F72")].iter().map(|(n, v)| c(n, v)).collect();
    let fill = "<a:solidFill><a:schemeClr val=\"phClr\"/></a:solidFill>";
    let line = format!("<a:ln w=\"9525\">{fill}</a:ln>");
    let font = format!("<a:latin typeface=\"{font}\"/><a:ea typeface=\"\"/><a:cs typeface=\"\"/>");
    format!("{HEAD}<a:theme xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" name=\"Typhiv\"><a:themeElements><a:clrScheme name=\"Typhiv\">{colours}</a:clrScheme><a:fontScheme name=\"Typhiv\"><a:majorFont>{font}</a:majorFont><a:minorFont>{font}</a:minorFont></a:fontScheme><a:fmtScheme name=\"Typhiv\"><a:fillStyleLst>{}</a:fillStyleLst><a:lnStyleLst>{}</a:lnStyleLst><a:effectStyleLst>{}</a:effectStyleLst><a:bgFillStyleLst>{}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>", fill.repeat(3), line.repeat(3), "<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3), fill.repeat(3))
}

fn write(dest: &Path, mut slides: Vec<Slide>, deck: &mut Deck, (w, h): (f64, f64)) -> Result<u64> {
    let font = main_font(&mut slides);
    let rels = |x: String| format!("{HEAD}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">{x}</Relationships>").into_bytes();
    let rel = |id: &str, kind: &str, to: &str| format!("<Relationship Id=\"{id}\" Type=\"{R}/{kind}\" Target=\"{to}\"/>");
    let noted = slides.iter().any(|s| s.notes.is_some());
    let mut parts: Vec<(String, Vec<u8>)> = vec![];
    let mut types = String::new();
    let mut add = |parts: &mut Vec<(String, Vec<u8>)>, name: String, kind: &str, body: String| {
        types += &format!("<Override PartName=\"/{name}\" ContentType=\"application/vnd.openxmlformats-officedocument.{kind}+xml\"/>");
        parts.push((name, body.into_bytes()));
    };
    let e = |v: f64| (v * EMU).round() as i64;
    let ids: String = (0..slides.len()).map(|k| format!("<p:sldId id=\"{}\" r:id=\"s{}\"/>", 256 + k, k + 1)).collect();
    add(&mut parts, "ppt/presentation.xml".into(), "presentationml.presentation.main", format!("{HEAD}<p:presentation {NS}><p:sldMasterIdLst><p:sldMasterId id=\"2147483648\" r:id=\"m1\"/></p:sldMasterIdLst>{}<p:sldIdLst>{ids}</p:sldIdLst><p:sldSz cx=\"{}\" cy=\"{}\"/><p:notesSz cx=\"6858000\" cy=\"9144000\"/></p:presentation>", if noted { "<p:notesMasterIdLst><p:notesMasterId r:id=\"n1\"/></p:notesMasterIdLst>" } else { "" }, e(w), e(h)));
    parts.push(("ppt/_rels/presentation.xml.rels".into(), rels(format!("{}{}{}{}", rel("m1", "slideMaster", "slideMasters/slideMaster1.xml"), rel("t1", "theme", "theme/theme1.xml"), if noted { rel("n1", "notesMaster", "notesMasters/notesMaster1.xml") } else { String::new() }, (1..=slides.len()).map(|k| rel(&format!("s{k}"), "slide", &format!("slides/slide{k}.xml"))).collect::<String>()))));
    let spot = |place: bool| format!("<p:sp><p:nvSpPr><p:cNvPr id=\"2\" name=\"Titre\"/><p:cNvSpPr><a:spLocks noGrp=\"1\"/></p:cNvSpPr><p:nvPr><p:ph type=\"title\"/></p:nvPr></p:nvSpPr><p:spPr>{}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang=\"fr-FR\"/></a:p></p:txBody></p:sp>", if place { format!("<a:xfrm><a:off x=\"{}\" y=\"{}\"/><a:ext cx=\"{}\" cy=\"{}\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom>", e(w * 0.07), e(h * 0.06), e(w * 0.86), e(h * 0.16)) } else { String::new() });
    let white = "<p:bg><p:bgPr><a:solidFill><a:schemeClr val=\"bg1\"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>";
    add(&mut parts, "ppt/slideMasters/slideMaster1.xml".into(), "presentationml.slideMaster", format!("{HEAD}<p:sldMaster {NS}><p:cSld>{white}<p:spTree>{EMPTY}{}</p:spTree></p:cSld>{MAP}<p:sldLayoutIdLst><p:sldLayoutId id=\"2147483649\" r:id=\"l1\"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>", spot(true)));
    parts.push(("ppt/slideMasters/_rels/slideMaster1.xml.rels".into(), rels(rel("l1", "slideLayout", "../slideLayouts/slideLayout1.xml") + &rel("t1", "theme", "../theme/theme1.xml"))));
    add(&mut parts, "ppt/slideLayouts/slideLayout1.xml".into(), "presentationml.slideLayout", format!("{HEAD}<p:sldLayout {NS} type=\"titleOnly\" preserve=\"1\"><p:cSld name=\"Titre\"><p:spTree>{EMPTY}{}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>", spot(false)));
    parts.push(("ppt/slideLayouts/_rels/slideLayout1.xml.rels".into(), rels(rel("m1", "slideMaster", "../slideMasters/slideMaster1.xml"))));
    add(&mut parts, "ppt/theme/theme1.xml".into(), "theme", theme(&font));
    let holder = |id: usize, kind: &str, xfrm: &str, body: &str| format!("<p:sp><p:nvSpPr><p:cNvPr id=\"{id}\" name=\"Notes {id}\"/><p:cNvSpPr><a:spLocks noGrp=\"1\"/></p:cNvSpPr><p:nvPr><p:ph type=\"{kind}\"{}/></p:nvPr></p:nvSpPr><p:spPr>{xfrm}</p:spPr>{body}</p:sp>", if kind == "body" { " idx=\"1\"" } else { "" });
    let box_ = |x: i64, y: i64, w: i64, h: i64| format!("<a:xfrm><a:off x=\"{x}\" y=\"{y}\"/><a:ext cx=\"{w}\" cy=\"{h}\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom>");
    if noted {
        add(&mut parts, "ppt/theme/theme2.xml".into(), "theme", theme(&font));
        add(&mut parts, "ppt/notesMasters/notesMaster1.xml".into(), "presentationml.notesMaster", format!("{HEAD}<p:notesMaster {NS}><p:cSld>{white}<p:spTree>{EMPTY}{}{}</p:spTree></p:cSld>{MAP}<p:notesStyle><a:lvl1pPr><a:defRPr sz=\"1200\"><a:solidFill><a:schemeClr val=\"tx1\"/></a:solidFill><a:latin typeface=\"+mn-lt\"/></a:defRPr></a:lvl1pPr></p:notesStyle></p:notesMaster>", holder(2, "sldImg", &box_(685800, 1143000, 5486400, 3086100), ""), holder(3, "body", &box_(685800, 4400550, 5486400, 3600450), "<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr/></a:p></p:txBody>")));
        parts.push(("ppt/notesMasters/_rels/notesMaster1.xml.rels".into(), rels(rel("t1", "theme", "../theme/theme2.xml"))));
    }
    for (k, s) in slides.into_iter().enumerate() {
        let k = k + 1;
        let timing = if s.timing.is_empty() { String::new() } else { format!("<p:timing><p:tnLst><p:par><p:cTn id=\"1\" dur=\"indefinite\" restart=\"never\" nodeType=\"tmRoot\"><p:childTnLst>{}</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>", s.timing) };
        add(&mut parts, format!("ppt/slides/slide{k}.xml"), "presentationml.slide", format!("{HEAD}<p:sld {NS}><p:cSld>{}<p:spTree>{EMPTY}{}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>{timing}</p:sld>", s.bg, s.shapes));
        let mut r = rel("l1", "slideLayout", "../slideLayouts/slideLayout1.xml") + &s.rels;
        if let Some(n) = &s.notes {
            r += &rel("n1", "notesSlide", &format!("../notesSlides/notesSlide{k}.xml"));
            let text: String = n.lines().map(|l| format!("<a:p><a:r><a:rPr lang=\"fr-FR\"/><a:t>{}</a:t></a:r></a:p>", xml(l))).collect();
            add(&mut parts, format!("ppt/notesSlides/notesSlide{k}.xml"), "presentationml.notesSlide", format!("{HEAD}<p:notes {NS}><p:cSld><p:spTree>{EMPTY}{}{}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>", holder(2, "sldImg", "", ""), holder(3, "body", "", &format!("<p:txBody><a:bodyPr/><a:lstStyle/>{text}</p:txBody>"))));
            parts.push((format!("ppt/notesSlides/_rels/notesSlide{k}.xml.rels"), rels(rel("m1", "notesMaster", "../notesMasters/notesMaster1.xml") + &rel("s1", "slide", &format!("../slides/slide{k}.xml")))));
        }
        parts.push((format!("ppt/slides/_rels/slide{k}.xml.rels"), rels(r)));
    }
    parts.push(("_rels/.rels".into(), rels(rel("rId1", "officeDocument", "ppt/presentation.xml") + "<Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties\" Target=\"docProps/core.xml\"/>")));
    parts.push(("docProps/core.xml".into(), core("", "")));
    parts.insert(0, ("[Content_Types].xml".into(), format!("{HEAD}<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Default Extension=\"png\" ContentType=\"image/png\"/><Default Extension=\"jpg\" ContentType=\"image/jpeg\"/><Default Extension=\"gif\" ContentType=\"image/gif\"/><Default Extension=\"mp4\" ContentType=\"video/mp4\"/><Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/>{types}</Types>").into_bytes()));
    for (n, b) in std::mem::take(&mut deck.media) { parts.push((format!("ppt/media/{n}"), b)) }
    save(dest, parts, deck.movies.iter().map(|(n, p)| (format!("ppt/media/{n}"), p.clone())).collect())
}
