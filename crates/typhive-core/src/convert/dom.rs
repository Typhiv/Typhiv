//! Document compiled into a tree (headings, paragraphs, tables, formulas) for the Word and Excel exports.
//! What this tree cannot express (drawings, diagrams) becomes an image; columns and frames keep their text.
use std::collections::HashMap;
use std::io::Write;
use std::path::Path;

use typst::layout::Frame;
use typst_html::{HtmlDocument, HtmlElement, HtmlNode};

use crate::engine::CompileRequest;
use crate::error::{Error, Result};
use crate::world::ProjectWorld;

const FILE: &str = "typhiv-export-office.typ";

/// Rules placed around the document. `width`: text width, for drawings that take the whole line.
/// `size`: body text size.
fn wrapper(main: &str, width: f64, colours: bool, size: f64) -> String {
    let colours = if colours {
        r##"
#let _plain(f) = type(f) == color and (f == black or f == luma(0))
#show text: it => context {
  let math = lower(repr(text.font)).contains("math")
  let other = calc.abs(text.size.pt() - _size) > 0.6
  let strong = type(text.weight) == int and text.weight >= 600 or text.weight in ("semibold", "bold", "extrabold", "black")
  if target() != "html" or math or (not strong and not other and text.style == "normal" and (_plain(text.fill) or type(text.fill) != color)) { it } else {
    html.elem("span", attrs: (class: "look", style: (
      if strong { "b" } else { "" }, if text.style != "normal" { "i" } else { "" },
      if _plain(text.fill) or type(text.fill) != color { "" } else { text.fill.to-hex() },
      if other { str(calc.round(text.size.pt() / _size * 11, digits: 1)) } else { "" },
    ).join("|")), it)
  }
}
"##
    } else { "" };
    format!(
        r##"#let _pic(it) = html.frame(block(width: {width}pt, it))
#let _side(it) = {{
  let x = if type(it.alignment) == alignment {{ it.alignment.x }}
  if x in (center, right, end) {{ html.elem("div", attrs: (class: if x == center {{ "center" }} else {{ "right" }}), it.body) }} else {{ it.body }}
}}
// Couleur unie d'un fond ou d'un trait (transparente : mélangée au blanc ; dégradé : celle du milieu).
#let _hex(p) = if type(p) == gradient {{ _hex(p.sample(50%)) }} else if type(p) == color {{
  let c = rgb(p).components()
  rgb(..c.slice(0, 3).map(v => 100% - (100% - v) * (c.at(3) / 100%))).to-hex()
}} else {{ "" }}
#let _line(s) = if s == none or s == auto {{ "" }} else {{
  let s = stroke(s)
  let w = if s.thickness == auto {{ 1.0 }} else {{ s.thickness.to-absolute().pt() }}
  if w > 0 {{ _hex(if s.paint == auto {{ black }} else {{ s.paint }}) + "," + str(w) }} else {{ "" }}
}}
#let _lines(s) = ("top", "right", "bottom", "left").map(k => _line(if type(s) == dictionary {{ s.at(k, default: none) }} else {{ s }})).join("|")
#let _wide(w) = if type(w) == ratio {{ str(w / 1%) + "r" }} else if type(w) == length {{ str(w.to-absolute().pt()) + "p" }} else if type(w) == relative {{ str(w.ratio / 1%) + "r" }} else {{ "" }}
// Frame or background colour around a text: recorded, so that Word makes it again with real text inside.
#let _boxed(it, line) = html.elem("div", attrs: (class: "box", style: _hex(it.fill) + "|" + _lines(line) + "|" + _wide(it.width)), it.body)
#let _full(it) = it.has("body") and type(it.body) == content
#let _web(f) = it => context if target() == "html" {{ f(it) }} else {{ it }}
#let _body = _web(it => it.body)
#let _draw = _web(_pic)
#let _none = _web(it => none)
#let _cells(it) = for c in it.children {{ if c.has("children") {{ for d in c.children {{ if d.has("body") {{ block(d.body) }} }} }} else if c.has("body") {{ block(c.body) }} }}
#let _gap(g) = {{ let g = if type(g) == array and g.len() > 0 {{ g.at(0) }} else {{ g }}; if type(g) == length {{ str(g.to-absolute().pt()) }} else if type(g) in (relative, fraction) {{ "10" }} else {{ "0" }} }}
// Grille à plusieurs colonnes (CV, deux textes côte à côte) : un tableau sans traits. Même façon de placer les cases que Typst.
#let _grid(it) = {{
  let cols = if type(it.columns) == int {{ (auto,) * it.columns }} else if type(it.columns) == array {{ it.columns }} else {{ (it.columns,) }}
  let n = cols.len()
  if n < 2 {{ return _cells(it) }}
  let list = ()
  for c in it.children {{ if c.has("children") {{ list += c.children }} else {{ list.push(c) }} }}
  let taken = (:)
  let rows = (:)
  let (k, last) = (0, 0)
  for c in list.filter(c => c.has("body") and not c.has("start")) {{
    let get(f, d) = if c.has(f) and c.at(f) != auto {{ c.at(f) }} else {{ d }}
    let (w, h) = (calc.min(get("colspan", 1), n), get("rowspan", 1))
    let (x, y) = (get("x", none), get("y", none))
    let free(x, y) = x + w <= n and range(w).all(i => range(h).all(j => str((y + j) * n + x + i) not in taken))
    if x != none and y == none {{ y = 0; while not free(x, y) {{ y += 1 }} }}
    else if x == none and y != none {{ x = 0; while x + w < n and not free(x, y) {{ x += 1 }} }}
    else if x == none {{ while not free(calc.rem(k, n), calc.quo(k, n)) {{ k += 1 }}; (x, y) = (calc.rem(k, n), calc.quo(k, n)); k += w }}
    for i in range(w) {{ for j in range(h) {{ taken.insert(str((y + j) * n + x + i), true) }} }}
    last = calc.max(last, y + h)
    let of(v) = if type(v) == function {{ v(x, y) }} else if type(v) == array {{ if v.len() == 0 {{ none }} else {{ v.at(calc.rem(x, v.len())) }} }} else {{ v }}
    let (a, f) = (get("align", of(it.align)), get("fill", of(it.fill)))
    let mark = _hex(f) + "|" + (if type(a) == alignment and a.x != none {{ repr(a.x) }} else {{ "" }}) + "|" + _lines(get("stroke", of(it.stroke)))
    let td = html.elem("td", attrs: (colspan: str(w), rowspan: str(h)), c.body + html.elem("i", attrs: (class: "cell", style: mark)))
    rows.insert(str(y), rows.at(str(y), default: ()) + ((x, td),))
  }}
  for y in range(last) {{ for x in range(n) {{ if str(y * n + x) not in taken {{ rows.insert(str(y), rows.at(str(y), default: ()) + ((x, html.elem("td", [])),)) }} }} }}
  let size(c) = if type(c) == fraction {{ str(c / 1fr) + "f" }} else if type(c) == ratio {{ str(c / 1%) + "r" }} else if type(c) == length {{ str(c.to-absolute().pt()) + "p" }} else if type(c) == relative and c.ratio != 0% {{ str(c.ratio / 1%) + "r" }} else if type(c) == relative {{ str(c.length.to-absolute().pt()) + "p" }} else {{ "a" }}
  html.elem("table", attrs: (class: "grid", style: cols.map(size).join(";") + "#" + _gap(it.column-gutter) + "#" + _gap(it.row-gutter)), for y in range(last) {{ html.elem("tr", for r in rows.at(str(y), default: ()).sorted(key: r => r.at(0)) {{ r.at(1) }}) }})
}}
#show grid: _web(_grid)
// Shapes put side by side by hand (bars of a chart…): a single picture, otherwise each bar would go alone on its line.
#let _shape(x) = {{
  if type(x) == array {{ x.any(_shape) }}
  else if type(x) != content {{ false }}
  else if x.func() in (rect, square, circle, ellipse) {{ not _full(x) }}
  else if x.func() in (polygon, curve, line) {{ true }}
  else {{ x.fields().values().any(_shape) }}
}}
#show stack: _web(it => if it.dir in (ltr, rtl) and _shape(it.children) {{ _pic(it) }} else {{ for c in it.children {{ if type(c) == content {{ block(c) }} }} }})
#show columns: _body
#show pad: _body
#show align: _web(_side)
#show place: _body
#show move: _body
#show rotate: _body
#show scale: _body
#show skew: _body
#show hide: _none
#show v: _web(it => parbreak())
#show h: _web(it => if type(it.amount) == fraction or it.amount.to-absolute() > 1pt {{ if type(it.amount) != fraction and it.amount.to-absolute() > 0.9em.to-absolute() {{ [\u{{2003}}] }} else {{ [ ] }} }})
// Diagrams (cetz, fletcher, schemas.typ, videos): a single image, not pieces.
// Also a box of a given height with shapes in it: only the box knows that the bars of a chart stand on its bottom.
#let _drawn(it) = it.width != auto or it.func() == box and _full(it) and _shape(it.body)
#let _fixed = _web(it => if it.height != auto and type(it.height) != fraction and _drawn(it) {{ html.frame(it) }}
  else if not _full(it) or _hex(it.fill) + _lines(it.stroke) == "|||" {{ it }}
  else if it.func() == box and it.width == auto {{ html.elem("span", attrs: (class: "back", style: _hex(it.fill) + "|" + _lines(it.stroke)), it.body) }}
  else {{ _boxed(it, it.stroke) }})
#show box: _fixed
#show block: _fixed
// Highlighter in another colour than the usual yellow.
#show highlight: _web(it => if _hex(it.fill) in ("", _hex(rgb("#fffd11a1"))) {{ it }} else {{ html.elem("span", attrs: (class: "back", style: _hex(it.fill) + "||||"), it.body) }})
#show table.cell: _web(it => {{
  let side = if type(it.align) == alignment and it.align.x != none {{ repr(it.align.x) }} else {{ "" }}
  let fill = _hex(it.fill)
  it.body
  if side + fill != "" {{ html.elem("i", attrs: (class: "cell", style: fill + "|" + side)) }}
}})
#show math.overline: _web(it => math.accent(it.body, "\u{{0304}}"))
#show colbreak: _none
#show pagebreak: _web(it => html.elem("hr", attrs: (class: "page")))
#show line: _web(it => html.elem("hr"))
#show rect: _web(it => if _full(it) and it.height == auto {{ _boxed(it, if it.stroke == auto {{ if it.fill == none {{ 1pt }} else {{ none }} }} else {{ it.stroke }}) }} else {{ _pic(it) }})
#show square: _draw
#show circle: _draw
#show ellipse: _draw
#show polygon: _draw
#show curve: _draw
#show image: _web(it => if type(it.source) == bytes or lower(it.source).ends-with(regex("svg|pdf")) {{ _pic(it) }} else {{ it }})
#let _size = {size}
{colours}
#include {}
"##,
        super::typ::string(&format!("/{main}"))
    )
}

pub struct Page {
    pub width: f64,
    pub height: f64,
    /// Paper colour.
    pub fill: Option<String>,
}

/// Paper colour, if all pages share the same one.
fn paper(d: &typst_layout::PagedDocument) -> Option<String> {
    let one = |p: &typst_layout::Page| match &p.fill { typst::foundations::Smart::Custom(Some(typst::visualize::Paint::Solid(c))) => super::office::hex(&c.to_hex()).filter(|c| c != "ffffff"), _ => None };
    let first = one(d.pages().first()?)?;
    d.pages().iter().all(|p| one(p).as_ref() == Some(&first)).then_some(first)
}

/// Most frequent size, by number of letters.
fn usual<'a>(pages: impl Iterator<Item = &'a Frame>) -> f64 {
    fn go(f: &Frame, n: &mut std::collections::BTreeMap<i64, usize>) {
        for (_, i) in f.items() {
            match i {
                typst::layout::FrameItem::Text(t) => *n.entry((t.size.to_pt() * 10.0).round() as i64).or_default() += t.glyphs.len(),
                typst::layout::FrameItem::Group(g) => go(&g.frame, n),
                _ => {}
            }
        }
    }
    let mut n = std::collections::BTreeMap::new();
    for p in pages { go(p, &mut n) }
    n.into_iter().max_by_key(|p| p.1).map_or(11.0, |p| p.0 as f64 / 10.0)
}

/// Borders (top, right, bottom, left): colour and thickness in points.
pub type Lines = [Option<(String, f64)>; 4];

/// "background|top|right|bottom|left|width" written by the rules above.
pub fn frame(style: &str) -> (Option<String>, Lines, String) {
    let p: Vec<&str> = style.split('|').collect();
    let line = |k: usize| p.get(k).and_then(|s| s.split_once(',')).and_then(|(c, w)| Some((super::office::hex(c)?, w.parse::<f64>().ok()?)));
    (p.first().and_then(|c| super::office::hex(c)), [line(1), line(2), line(3), line(4)], p.get(5).unwrap_or(&"").to_string())
}

/// Borders of a grid cell.
pub fn cell_lines(td: &HtmlElement) -> Lines {
    let mut l = vec![];
    find(&td.children, &|e| name(e) == "i" && attr(e, "class").as_deref() == Some("cell"), &mut l);
    let s = l.last().and_then(|e| attr(e, "style")).unwrap_or_default();
    frame(s.split_once('|').map_or("", |x| x.1)).1
}

/// Frame that is the only content of a cell: the cell itself takes its background.
pub fn only(nodes: &[HtmlNode]) -> Option<&HtmlElement> {
    let mut found = None;
    for n in nodes {
        match n {
            HtmlNode::Tag(typst::introspection::Tag::Start(c, _)) if c.is::<typst::model::HeadingElem>() => return None,
            HtmlNode::Tag(_) => {}
            HtmlNode::Text(t, _) if t.trim().is_empty() => {}
            HtmlNode::Element(e) if name(e) == "i" && attr(e, "class").as_deref() == Some("cell") => {}
            HtmlNode::Element(e) if found.is_none() => found = Some(e),
            _ => return None,
        }
    }
    let e = found?;
    match (name(e).as_str(), attr(e, "class").as_deref()) { ("div", Some("box")) => Some(e), ("div" | "p", None) => only(&e.children), _ => None }
}

/// Background and side of a table cell, recorded by the rules above.
pub fn cell(td: &HtmlElement) -> (Option<String>, Option<&'static str>) {
    let mut l = vec![];
    find(&td.children, &|e| name(e) == "i" && attr(e, "class").as_deref() == Some("cell"), &mut l);
    let s = l.last().and_then(|e| attr(e, "style")).unwrap_or_default();
    let mut p = s.split('|');
    let (fill, side) = (p.next().unwrap_or_default(), p.next().unwrap_or_default());
    (super::office::hex(fill), match side { "center" => Some("center"), "right" | "end" => Some("right"), _ => None })
}

/// Compiles the document into a tree. Drawings made with cetz, fletcher… go through laid-out pages: images too.
pub fn tree(req: &CompileRequest) -> Result<(HtmlDocument, Page)> {
    let world = |main: &str, overlay: HashMap<String, String>| ProjectWorld::new(Path::new(&req.root), main, overlay);
    let built = crate::engine::build(world(&req.main, req.overlay.clone())?, req);
    let page = built.output.as_ref().ok().and_then(|d| d.pages().first().map(|p| Page { width: p.frame.width().to_pt(), height: p.frame.height().to_pt(), fill: paper(d) }));
    let size = built.output.as_ref().ok().map_or(11.0, |d| usual(d.pages().iter().take(60).map(|p| &p.frame)));
    let first = |e: &typst::ecow::EcoVec<typst::diag::SourceDiagnostic>| e.first().map(|d| d.message.to_string()).unwrap_or_default();
    let page = match (page, &built.output) {
        (Some(p), _) => p,
        (_, Err(e)) => return Err(Error::msg(format!("Le document ne compile pas : {}", first(e)))),
        _ => Page { width: 595.28, height: 841.89, fill: None },
    };
    let mut why = String::new();
    // Colours go through a rule set on all the text: if a document cannot take it, do without them.
    for colours in [true, false] {
        let mut overlay = built.world.overlay().clone();
        overlay.insert(FILE.into(), wrapper(&req.main, (page.width - 140.0).clamp(150.0, 500.0), colours, size));
        let w = world(FILE, overlay)?.for_html();
        let watch = crate::guard::watch(Path::new(&req.root));
        let done = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| typst::compile::<HtmlDocument>(&w).output));
        if watch.stopped() { return Err(Error::msg(crate::guard::TOO_MUCH)) }
        comemo::evict(3);
        match done {
            Ok(Ok(d)) => return Ok((d, page)),
            Ok(Err(e)) => why = first(&e),
            Err(_) => why = "erreur interne".into(),
        }
    }
    Err(Error::msg(format!("Ce document ne peut pas être converti : {why}")))
}

pub fn name(e: &HtmlElement) -> String {
    e.tag.resolve().as_str().to_string()
}
pub fn attr(e: &HtmlElement, k: &str) -> Option<String> {
    e.attrs.0.iter().find(|(a, _)| a.resolve().as_str() == k).map(|(_, v)| v.to_string())
}
pub fn text(nodes: &[HtmlNode]) -> String {
    let mut s = String::new();
    for n in nodes {
        match n {
            HtmlNode::Text(t, _) => s.push_str(t),
            HtmlNode::Element(e) if name(e) == "br" => s.push('\n'),
            HtmlNode::Element(e) => s.push_str(&text(&e.children)),
            _ => {}
        }
    }
    s
}
pub fn find<'a>(nodes: &'a [HtmlNode], want: &dyn Fn(&HtmlElement) -> bool, out: &mut Vec<&'a HtmlElement>) {
    for n in nodes {
        if let HtmlNode::Element(e) = n {
            if want(e) { out.push(e) } else { find(&e.children, want, out) }
        }
    }
}

/// Drawing → PNG without empty margins: (image, width, height in points).
pub fn draw(frame: &Frame) -> Option<(Vec<u8>, f64, f64)> {
    let (w, h) = (frame.width().to_pt(), frame.height().to_pt());
    if !(w.is_finite() && h.is_finite()) || w < 0.5 || h < 0.5 { return None }
    // Some strokes go past their frame.
    let pad = 4.0;
    let mut around = Frame::soft(typst::layout::Size::new(typst::layout::Abs::pt(w + 2.0 * pad), typst::layout::Abs::pt(h + 2.0 * pad)));
    around.push_frame(typst::layout::Point::splat(typst::layout::Abs::pt(pad)), frame.clone());
    let scale = (3000.0 / w.max(h)).min(3.0);
    let page = typst_layout::Page { frame: around, bleed: Default::default(), fill: typst::foundations::Smart::Custom(None), numbering: None, supplement: Default::default(), number: 1 };
    let pix = typst_render::render(&page, &typst_render::RenderOptions { pixel_per_pt: scale.into(), render_bleed: false });
    let img = image::load_from_memory(&pix.encode_png().ok()?).ok()?.to_rgba8();
    let (mut x0, mut y0, mut x1, mut y1) = (u32::MAX, u32::MAX, 0, 0);
    for (x, y, p) in img.enumerate_pixels() { if p[3] > 4 { x0 = x0.min(x); y0 = y0.min(y); x1 = x1.max(x + 1); y1 = y1.max(y + 1) } }
    if x1 <= x0 || y1 <= y0 { return None }
    let cut = image::imageops::crop_imm(&img, x0, y0, x1 - x0, y1 - y0).to_image();
    let mut out = std::io::Cursor::new(vec![]);
    cut.write_to(&mut out, image::ImageFormat::Png).ok()?;
    Some((out.into_inner(), (x1 - x0) as f64 / scale, (y1 - y0) as f64 / scale))
}

/// Text inside XML.
pub fn xml(s: &str) -> String {
    let mut o = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => o.push_str("&amp;"),
            '<' => o.push_str("&lt;"),
            '>' => o.push_str("&gt;"),
            '"' => o.push_str("&quot;"),
            '\n' | '\t' => o.push(c),
            c if c.is_control() || ('\u{FFFE}'..='\u{FFFF}').contains(&c) => {}
            c => o.push(c),
        }
    }
    o
}

/// Writes the Office file: first next to it, then into place in one go (never a half-written file).
pub fn save(dest: &Path, parts: Vec<(String, Vec<u8>)>, streams: Vec<(String, std::path::PathBuf)>) -> Result<u64> {
    // A name of its own: two exports at the same time do not clash.
    static TURN: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    let turn = TURN.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let tmp = dest.with_file_name(format!("{}.{}-{turn}.tmp", dest.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), std::process::id()));
    let made = (|| -> Result<u64> {
        let mut z = zip::ZipWriter::new(std::io::BufWriter::new(std::fs::File::create(&tmp)?));
        let bad = |e: zip::result::ZipError| Error::msg(format!("Fichier impossible à écrire : {e}"));
        let small = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        let asis = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored).large_file(true);
        for (n, b) in parts {
            let packed = n.ends_with(".png") || n.ends_with(".jpg") || n.ends_with(".jpeg") || n.ends_with(".gif");
            z.start_file(n, if packed { asis } else { small }).map_err(bad)?;
            z.write_all(&b)?;
        }
        for (n, p) in streams {
            z.start_file(n, asis).map_err(bad)?;
            std::io::copy(&mut std::fs::File::open(p)?, &mut z)?;
        }
        z.finish().map_err(bad)?.flush()?;
        std::fs::rename(&tmp, dest).map_err(|e| Error::msg(format!("Ce fichier ne peut pas être remplacé : il est peut-être ouvert dans Office. Fermez-le et recommencez. ({e})")))?;
        Ok(std::fs::metadata(dest)?.len())
    })();
    if made.is_err() { let _ = std::fs::remove_file(&tmp); }
    made
}

pub const HEAD: &str = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n";

/// Title and author of the document (Office "Properties" window).
pub fn core(title: &str, author: &str) -> Vec<u8> {
    format!("{HEAD}<cp:coreProperties xmlns:cp=\"http://schemas.openxmlformats.org/package/2006/metadata/core-properties\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\"><dc:title>{}</dc:title><dc:creator>{}</dc:creator></cp:coreProperties>", xml(title), xml(author)).into_bytes()
}
