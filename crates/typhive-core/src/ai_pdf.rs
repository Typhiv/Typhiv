//! PDF attached to a question. For a service that cannot read PDFs, its pages are sent as images, WITH the comments added
//! on top (highlights, ink, notes). For all, the text of the comments is written in the question: a closed bubble is not
//! visible on the page. Everything happens on the computer, with the PDF reader already contained in Typst (hayro).
use super::*;
use hayro::hayro_interpret::font::{FontQuery, StandardFont};
use hayro::hayro_interpret::font::Glyph;
use hayro::hayro_interpret::hayro_cmap::BfString;
use hayro::hayro_interpret::{interpret_page, BlendMode, ClipPath, Context, Device, GlyphDrawMode, Image, InterpreterCache, InterpreterSettings, Paint, PathDrawMode, SoftMask};
use hayro::vello_cpu::kurbo::{Affine, BezPath, Point, Rect as KurboRect};
use hayro::hayro_syntax::object::{Array, Dict, Name, Rect, String as PdfString};
use hayro::hayro_syntax::page::Page;
use hayro::hayro_syntax::Pdf;
use std::sync::Arc;
use std::time::SystemTime;

/// Maximum pages sent, and maximum total weight (in base64 letters): beyond this, services refuse the request.
const MAX_PAGES: usize = 20;
const MAX_TOTAL: usize = 12 * 1024 * 1024;
/// Maximum letters of comments sent.
const MAX_COMMENTS: usize = 12_000;
/// Maximum letters of a PDF sent as text (each AI step sends them again).
const MAX_TEXT: usize = 60_000;
/// Longest side of an image: fine enough to read the text, small enough not to cost many tokens.
const SIDE: f32 = 1400.0;

/// Does this service read PDFs itself? (According to their documentation; NVIDIA refuses them, seen in December
/// 2026.)
pub fn reads_pdf(kind: Kind, base: Option<&str>) -> bool {
    match kind {
        Kind::Gemini | Kind::Claude => true,
        Kind::Openai => base.is_some_and(|b| ["api.openai.com", "openrouter.ai"].iter().any(|s| b.contains(s))),
        Kind::Ollama => false,
    }
}

type Key = (String, u64, Option<SystemTime>);
type Pages = (Vec<Attachment>, String);
/// Last PDFs drawn: the AI works in steps, and each one sends their pages again.
static LAST: std::sync::Mutex<Vec<(Key, Pages)>> = std::sync::Mutex::new(vec![]);

fn standard_font(f: StandardFont) -> &'static [u8] {
    use typst_assets::pdf::*;
    match f {
        StandardFont::Helvetica => SANS,
        StandardFont::HelveticaBold => SANS_BOLD,
        StandardFont::HelveticaOblique => SANS_ITALIC,
        StandardFont::HelveticaBoldOblique => SANS_BOLD_ITALIC,
        StandardFont::Courier => FIXED,
        StandardFont::CourierBold => FIXED_BOLD,
        StandardFont::CourierOblique => FIXED_ITALIC,
        StandardFont::CourierBoldOblique => FIXED_BOLD_ITALIC,
        StandardFont::TimesRoman => SERIF,
        StandardFont::TimesBold => SERIF_BOLD,
        StandardFont::TimesItalic => SERIF_ITALIC,
        StandardFont::TimesBoldItalic => SERIF_BOLD_ITALIC,
        StandardFont::ZapfDingBats => DING_BATS,
        StandardFont::Symbol => SYMBOL,
    }
}

pub(crate) fn settings(render_annotations: bool) -> InterpreterSettings {
    InterpreterSettings {
        font_resolver: Arc::new(|q| {
            let f = match q { FontQuery::Standard(s) => *s, FontQuery::Fallback(f) => f.pick_standard_font() };
            Some((Arc::new(standard_font(f)), 0))
        }),
        cmap_resolver: Arc::new(|_| None),
        warning_sink: Arc::new(|_| {}),
        render_annotations,
    }
}

/// Letter written on a page: where it starts, where it ends, and its size (in points, from the bottom of the page).
struct Letter {
    text: String,
    x: f64,
    y: f64,
    end: f64,
    size: f64,
}

/// Collects the letters of a page instead of drawing them.
#[derive(Default)]
struct Letters(Vec<Letter>);

impl<'a> Device<'a> for Letters {
    fn draw_glyph(&mut self, glyph: &Glyph<'a>, transform: Affine, glyph_transform: Affine, _: &Paint<'a>, _: &GlyphDrawMode) {
        let text = match glyph.as_unicode() {
            Some(BfString::Char(c)) => c.to_string(),
            Some(BfString::String(s)) => s,
            None => return,
        };
        let m = transform * glyph_transform;
        let wide = match glyph {
            Glyph::Outline(g) => g.advance_width().map(f64::from).unwrap_or(500.0),
            Glyph::Type3(_) => 500.0,
        };
        let (at, end, top) = (m * Point::ORIGIN, m * Point::new(wide, 0.0), m * Point::new(0.0, 1000.0));
        self.0.push(Letter { text, x: at.x, y: at.y, end: end.x, size: (top - at).hypot() });
    }
    fn set_soft_mask(&mut self, _: Option<SoftMask<'a>>) {}
    fn set_blend_mode(&mut self, _: BlendMode) {}
    fn draw_path(&mut self, _: &BezPath, _: Affine, _: &Paint<'a>, _: &PathDrawMode) {}
    fn push_clip_path(&mut self, _: &ClipPath) {}
    fn push_transparency_group(&mut self, _: f32, _: Option<SoftMask<'a>>, _: BlendMode) {}
    fn draw_image(&mut self, _: Image<'a, '_>, _: Affine) {}
    fn pop_clip_path(&mut self) {}
    fn pop_transparency_group(&mut self) {}
}

fn letters(page: &Page<'_>) -> Vec<Letter> {
    let mut out = Letters::default();
    let all = KurboRect::new(-1e5, -1e5, 1e5, 1e5);
    let mut cx = Context::new(Affine::IDENTITY, all, &InterpreterCache::new(), page.xref(), settings(false));
    interpret_page(page, &mut cx, &mut out);
    out.0
}

/// Letters → text: new line when the height changes, space when there is a gap (some PDFs do not write spaces).
fn join<'l>(letters: impl Iterator<Item = &'l Letter>) -> String {
    let (mut out, mut before): (String, Option<&Letter>) = (String::new(), None);
    for l in letters {
        if let Some(b) = before {
            let size = b.size.max(l.size).max(1.0);
            if (l.y - b.y).abs() > size * 0.6 || l.x < b.x - size * 2.0 {
                out.push('\n');
            } else if l.x - b.end > size * 0.15 && !out.ends_with(' ') && !l.text.starts_with(' ') {
                out.push(' ');
            }
        }
        out.push_str(&l.text);
        before = Some(l);
    }
    out.lines().map(str::trim).filter(|l| !l.is_empty()).collect::<Vec<_>>().join("\n")
}

/// Text under a highlight (one rectangle per highlighted line).
fn marked(a: &Dict<'_>, letters: &[Letter]) -> String {
    let n: Vec<f64> = a.get::<Array<'_>>("QuadPoints").map(|q| q.iter::<f32>().map(f64::from).collect()).unwrap_or_default();
    let mut boxes: Vec<[f64; 4]> = n
        .chunks_exact(8)
        .map(|q| {
            let (xs, ys) = ([q[0], q[2], q[4], q[6]], [q[1], q[3], q[5], q[7]]);
            let (min, max) = (|v: [f64; 4]| v.into_iter().fold(f64::MAX, f64::min), |v: [f64; 4]| v.into_iter().fold(f64::MIN, f64::max));
            [min(xs), min(ys), max(xs), max(ys)]
        })
        .collect();
    if boxes.is_empty() {
        boxes.extend(a.get::<Rect>("Rect").map(|r| [r.x0, r.y0, r.x1, r.y1]));
    }
    let inside = |l: &&Letter| {
        let (x, y) = ((l.x + l.end) / 2.0, l.y + l.size * 0.25);
        boxes.iter().any(|b| x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3])
    };
    let s = join(letters.iter().filter(inside)).replace('\n', " ");
    if s.chars().count() > 300 { format!("{}…", s.chars().take(300).collect::<String>()) } else { s }
}

/// Text of the whole document, page by page. "": no letters (scanned pages).
fn whole_text(pdf: &Pdf) -> String {
    let (mut out, mut some) = (String::new(), false);
    for (n, page) in pdf.pages().iter().enumerate() {
        let text = join(letters(page).iter());
        some |= !text.is_empty();
        if out.chars().count() + text.chars().count() > MAX_TEXT {
            out.push_str(&format!("--- à partir de la page {} : pas joint, trop long (dis-le à l'utilisateur si cela compte pour sa demande)\n", n + 1));
            break;
        }
        out.push_str(&format!("--- page {} ---\n{text}\n", n + 1));
    }
    if some { out } else { String::new() }
}

/// A page as an image: PNG, or JPEG when lighter (scanned page).
fn draw(page: &Page<'_>) -> Option<(&'static str, String)> {
    let (w, h) = page.render_dimensions();
    let scale = (SIDE / w.max(h).max(1.0)).clamp(0.02, 4.0);
    let (pw, ph) = (((w * scale).round() as u16).max(1), ((h * scale).round() as u16).max(1));
    let render = hayro::RenderSettings { x_scale: scale, y_scale: scale, width: Some(pw), height: Some(ph), bg_color: hayro::vello_cpu::color::palette::css::WHITE };
    let pix = hayro::render(page, &hayro::RenderCache::new(), &settings(true), &render);
    // White background: no transparency, the colours are directly right.
    let rgb: Vec<u8> = pix.take().into_iter().flat_map(|p| [p.r, p.g, p.b]).collect();
    let img = image::RgbImage::from_raw(pw as u32, ph as u32, rgb)?;
    let (mut png, mut jpg) = (vec![], vec![]);
    img.write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).ok()?;
    let smaller = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpg, 85).encode_image(&img).is_ok() && jpg.len() < png.len();
    use base64::Engine as _;
    let b64 = base64::engine::general_purpose::STANDARD;
    Some(if smaller { ("image/jpeg", b64.encode(jpg)) } else { ("image/png", b64.encode(png)) })
}

/// Text written in a PDF: UTF-16 or UTF-8 announced at the start, otherwise one letter per byte.
fn pdf_text(b: &[u8]) -> String {
    let wide = |le: bool| String::from_utf16_lossy(&b[2..].chunks_exact(2).map(|c| if le { u16::from_le_bytes([c[0], c[1]]) } else { u16::from_be_bytes([c[0], c[1]]) }).collect::<Vec<_>>());
    let s = match b {
        [0xFE, 0xFF, ..] => wide(false),
        [0xFF, 0xFE, ..] => wide(true),
        [0xEF, 0xBB, 0xBF, rest @ ..] => String::from_utf8_lossy(rest).into_owned(),
        _ => b.iter().map(|&c| c as char).collect(),
    };
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Comments written on the pages (notes, commented highlights…), with their position.
fn comments(pdf: &Pdf) -> String {
    let mut out = String::new();
    for (n, page) in pdf.pages().iter().enumerate() {
        let Some(list) = page.raw().get::<Array<'_>>("Annots") else { continue };
        let mut written: Option<Vec<Letter>> = None;
        for a in list.iter::<Dict<'_>>() {
            let kind = a.get::<Name<'_>>("Subtype").map(|s| String::from_utf8_lossy(s.as_ref()).into_owned()).unwrap_or_default();
            // Links, form fields, note window (the text is in the note); and whatever is hidden.
            if ["Link", "Widget", "Popup"].contains(&kind.as_str()) || a.get::<u32>("F").unwrap_or(0) & 2 != 0 {
                continue;
            }
            let text = a.get::<PdfString<'_>>("Contents").map(|s| pdf_text(s.as_bytes())).unwrap_or_default();
            // Highlighted, struck or underlined passage: it tells what the comment is about, and counts even without a
            // comment.
            let on = if ["Highlight", "StrikeOut", "Underline", "Squiggly"].contains(&kind.as_str()) { marked(&a, written.get_or_insert_with(|| letters(page))) } else { String::new() };
            if text.is_empty() && on.is_empty() {
                continue;
            }
            let on = if on.is_empty() { on } else { format!(" sur « {on} »") };
            let text = if text.is_empty() { "(sans commentaire)".to_string() } else { text };
            let who = a.get::<PdfString<'_>>("T").map(|s| pdf_text(s.as_bytes())).filter(|s| !s.is_empty()).map(|s| format!(", {s}")).unwrap_or_default();
            let bounds = page.intersected_crop_box();
            let at = a.get::<Rect>("Rect").map(|r| 1.0 - ((r.y0 + r.y1) / 2.0 - bounds.y0) / (bounds.y1 - bounds.y0).max(1.0)).map(|y| if y < 0.34 { ", en haut" } else if y < 0.67 { ", au milieu" } else { ", en bas" }).unwrap_or("");
            let what = match kind.as_str() { "Highlight" => "surlignage", "StrikeOut" => "texte barré", "Underline" | "Squiggly" => "texte souligné", "FreeText" => "texte ajouté", _ => "note" };
            let line = format!("- page {}{at} ({what}{who}){on} : {text}\n", n + 1);
            if out.chars().count() + line.chars().count() > MAX_COMMENTS {
                out.push_str("- … (il y en a d'autres, pas joints : dis-le à l'utilisateur)\n");
                return out;
            }
            out.push_str(&line);
        }
    }
    out
}

/// Pages of a PDF as images (none if `draw_pages` is false), and the text presenting them to the AI, comments included.
pub fn pdf_pages(path: &str, draw_pages: bool) -> Result<Pages> {
    let meta = std::fs::metadata(path)?;
    let key: Key = (path.to_string(), meta.len(), meta.modified().ok());
    if draw_pages {
        if let Some((_, p)) = LAST.lock().unwrap_or_else(|e| e.into_inner()).iter().find(|(k, _)| *k == key) {
            return Ok(p.clone());
        }
    }
    let name = Path::new(path).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let bytes = std::fs::read(path)?;
    // A damaged PDF must never bring the application down.
    let made = std::panic::catch_unwind(|| {
        let pdf = Pdf::new(bytes).ok()?;
        let all = pdf.pages().len();
        let (mut pages, mut size) = (vec![], 0);
        for page in pdf.pages().iter().take(if draw_pages { MAX_PAGES } else { 0 }) {
            let (mime, data) = draw(page)?;
            size += data.len();
            if !pages.is_empty() && size > MAX_TOTAL {
                break;
            }
            pages.push(Attachment { name: format!("{name} p{}", pages.len() + 1), mime, data });
        }
        (all > 0).then(|| (pages, all, comments(&pdf)))
    });
    let Ok(Some((pages, all, said))) = made else {
        return Err(Error::msg(format!("Ce PDF ne peut pas être ouvert (protégé par un mot de passe, ou abîmé ?). Joignez plutôt des captures d'écran de ses pages.\n--\n{name}")));
    };
    let mut note = String::new();
    if draw_pages {
        let rest = if all > pages.len() { format!(" Les pages {} à {all} ne sont PAS jointes : dis-le à l'utilisateur si elles comptent pour sa demande.", pages.len() + 1) } else { String::new() };
        note = format!("\n\n[PDF « {name} » joint sous forme d'images : pages 1 à {}, dans l'ordre.{rest}]", pages.len());
    }
    if !said.is_empty() {
        note.push_str(&format!("\n\n[Commentaires ajoutés sur le PDF « {name} » :\n{said}]"));
    }
    if draw_pages {
        let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
        if last.len() >= 3 {
            last.remove(0);
        }
        last.push((key, (pages.clone(), note.clone())));
    }
    Ok((pages, note))
}

/// PDF sent as text: for a model that cannot see images, or whose filter refused them.
fn pdf_as_text(path: &str) -> Result<String> {
    let name = Path::new(path).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let bytes = std::fs::read(path)?;
    let text = std::panic::catch_unwind(|| Pdf::new(bytes).ok().map(|pdf| whole_text(&pdf))).ok().flatten().unwrap_or_default();
    let said = pdf_pages(path, false).map(|p| p.1)?;
    if text.is_empty() && said.is_empty() {
        return Err(Error::msg(format!("Ce modèle d'IA ne peut pas lire ce PDF : il ne contient que des images (pages scannées ?). Choisissez Gemini avec ⚙ : il lit les PDF.\n--\n{name}")));
    }
    let body = if text.is_empty() { "(aucun texte : pages scannées)\n".to_string() } else { text };
    Ok(format!("\n\n[PDF « {name} » joint sous forme de TEXTE seulement : tu ne vois ni ses figures, ni sa mise en page. Si la demande en dépend, dis-le à l'utilisateur au lieu de deviner.\n{body}]{said}"))
}

/// Like `attachments_for`, without any image: the text of PDFs, and the name of images (which the model will not
/// see).
pub fn attachments_as_text(files: &[String]) -> Result<Pages> {
    let mut notes = String::new();
    for f in files {
        if attachment_mime(f) == Some("application/pdf") {
            notes.push_str(&pdf_as_text(f)?);
        } else {
            let name = Path::new(f).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            notes.push_str(&format!("\n\n[Image « {name} » jointe, mais tu ne peux pas la voir : dis-le à l'utilisateur si elle compte.]"));
        }
    }
    Ok((vec![], notes))
}

/// Attachments of a message, in a form the service can read, and the text to add to the message.
pub fn attachments_for(kind: Kind, base: Option<&str>, files: &[String]) -> Result<Pages> {
    let read = load_attachments(files)?;
    if kind == Kind::Ollama {
        return Ok((read, String::new())); // refusal of PDFs explained by `prepare_with`
    }
    let (mut out, mut notes) = (vec![], String::new());
    for (a, f) in read.into_iter().zip(files) {
        if a.mime != "application/pdf" {
            out.push(a);
        } else if reads_pdf(kind, base) {
            // The service reads the PDF: only its comments are added (PDF unreadable here: it will manage).
            notes.push_str(&pdf_pages(f, false).map(|p| p.1).unwrap_or_default());
            out.push(a);
        } else {
            let (pages, note) = pdf_pages(f, true)?;
            out.extend(pages);
            notes.push_str(&note);
        }
    }
    Ok((out, notes))
}
