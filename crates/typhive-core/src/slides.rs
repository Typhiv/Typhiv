//! Slides: speaker notes, steps (gradual reveal) and annotation layer.
//!
//! - `diapo.typ` (added to the project by Typhiv): `#notes[…]`, `#pas-a-pas[…]`, `#apparait(k)[…]`, found through the labels
//!   `<typhiv-notes>` and `<typhiv-etape>`. The notes of touying / polylux (`<pdfpc>`, pdfpc format) are read too,
//!   from their documentation: never tried with these packages.
//! - `annotations.typ` + `annotations.json`: the annotation layer added during the presentation (see `calque.typ`).
use serde::Serialize;
use std::path::Path;
use std::ops::ControlFlow;
use typst::foundations::{Content, Label, Selector, Value};
use typst::syntax::{LinkedNode, SyntaxKind, VirtualRoot};
use typst::introspection::{Introspector, MetadataElem};
use typst::utils::PicoStr;
use typst::layout::{Frame, FrameItem};
use typst_layout::PagedDocument;

use crate::error::{Error, Result};

/// `diapo.typ` file added to the project.
pub const DIAPO_TYP: &str = include_str!("diapo.typ");
/// Boxes of Typst annotations (`#important-box[…]`…), shared by the layer and the preview of an annotation.
pub const ENCADRES_TYP: &str = include_str!("encadres.typ");
/// `annotations.typ` file (the layer), which reads `annotations.json`.
pub const ANNOTATIONS_TYP: &str = concat!(
    "// Annotations posées dans Typhiv pendant la présentation (fichier écrit par Typhiv).\n",
    include_str!("encadres.typ"),
    include_str!("calque.typ")
);
pub const DIAPO_FILE: &str = "diapo.typ";
/// Videos (`#video("…")`), in a separate file: a project that already has its `diapo.typ` gets it without losing its edits.
pub const VIDEO_TYP: &str = include_str!("video.typ");
pub const VIDEO_FILE: &str = "video.typ";
/// Ready-made diagrams (like SmartArt), added to the project by the "Diagram" window.
pub const SCHEMAS_TYP: &str = include_str!("schemas.typ");
pub const SCHEMAS_FILE: &str = "schemas.typ";
/// Since 26 Dec 2026 (requested by the user): one file per diagram in this folder, easy to edit.
pub const SCHEMAS_DIR: &str = "schema";
/// Charts (lines, bars, pie) drawn from a CSV file, added to the project by the "Chart" window.
pub const CHARTS_TYP: &str = include_str!("graphiques.typ");
pub const CHARTS_FILE: &str = "graphiques.typ";
/// Fingerprints of the earlier versions of `graphiques.typ` (see `outdated_charts`): the one before error bars.
const CHARTS_OLD: [u64; 1] = [0x5d04f7ef7b0781ab];
/// The layer and its data are kept in a folder of the project (requested by the user on 24 Dec 2026).
pub const ANNOTATIONS_FILE: &str = "annotations/annotations.typ";
pub const ANNOTATIONS_DATA: &str = "annotations/annotations.json";
/// Before 0.6.1: at the root. Still read, and moved to the folder the next time annotations are kept.
pub const OLD_ANNOTATIONS_FILE: &str = "annotations.typ";
pub const OLD_ANNOTATIONS_DATA: &str = "annotations.json";

/// What the presenter screen knows about a page.
#[derive(Debug, Clone, Default, Serialize, PartialEq)]
pub struct PageMark {
    /// Speaker notes placed on this page (several: one after the other).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    /// Pages of one slide in several steps: same number (`None`: the page is a slide on its own).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group: Option<u64>,
    /// Place of the note in the text, to edit it from the presenter screen (`None`: no note,
    /// several notes on the page, or note that does not come from a `#notes[…]` of the project).
    #[serde(skip_serializing_if = "Option::is_none", rename = "noteAt")]
    pub note_at: Option<NotePlace>,
    /// Videos placed on the page, in document order (see `video.typ`).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub videos: Vec<VideoMark>,
    /// Step whose whole content is still there at the last step of its slide: the preview does not show it (see `fold_steps`).
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub folded: bool,
    /// The slide does not fit: `overflow` (this page only holds the end of the previous one) or `small` (see `deck`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub full: Option<&'static str>,
    /// Effects written above this slide (see `deck_look`): when it arrives, and when its points appear.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub enter: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reveal: Option<&'static str>,
}

/// A video of the document: what the author wrote, and its place on the page (in points), given by Typst.
#[derive(Debug, Clone, Default, Serialize, PartialEq)]
pub struct VideoMark {
    pub source: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub autoplay: bool,
    pub looped: bool,
    pub muted: bool,
    /// Passage to show, in seconds.
    pub start: f64,
    pub end: Option<f64>,
}

/// The `[…]` of a `#notes[…]`: file, and text between the brackets. Positions in UTF-16 units (those of JavaScript
/// strings), so that the interface replaces exactly this passage, after checking that it has not changed (`text`).
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct NotePlace {
    pub file: String,
    pub from: usize,
    pub to: usize,
    pub text: String,
}

fn label(name: &str) -> Option<Selector> {
    Label::new(PicoStr::intern(name)).map(Selector::Label)
}

fn text_of(v: &Value) -> String {
    match v {
        Value::Str(s) => s.to_string(),
        Value::Content(c) => plain(c),
        Value::None => String::new(),
        other => other.clone().display().plain_text().to_string(),
    }
}

/// Text of a note, paragraphs and list items included.
fn plain(c: &Content) -> String {
    use typst::model::{EnumItem, ListItem, ParbreakElem, TermItem};
    let mut t = String::new();
    let _ = c.traverse(&mut |e: Content| -> ControlFlow<()> {
        // Without this, two paragraphs were glued together: "end.Start".
        if e.is::<ParbreakElem>() || e.is::<ListItem>() || e.is::<EnumItem>() || e.is::<TermItem>() { if !t.is_empty() && !t.ends_with('\n') { t.push('\n') } }
        else if let Some(p) = e.with::<dyn typst::foundations::PlainText>() { let mut s = typst::ecow::EcoString::new(); p.plain_text(&mut s); t.push_str(&s) }
        ControlFlow::Continue(())
    });
    t.lines().map(str::trim_end).collect::<Vec<_>>().join("\n").trim().to_string()
}

fn metadata_on_pages(doc: &PagedDocument, name: &str) -> Vec<(usize, Value)> {
    let Some(sel) = label(name) else { return vec![] };
    let intro = doc.introspector();
    intro
        .query(&sel)
        .iter()
        .filter_map(|c| {
            let page = intro.page(c.location()?)?.get() - 1;
            let m = c.to_packed::<MetadataElem>()?;
            Some((page, m.value.clone()))
        })
        .collect()
}

fn field(v: &Value, key: &str) -> Option<Value> {
    match v {
        Value::Dict(d) => d.get(key).ok().cloned(),
        _ => None,
    }
}

fn int(v: Option<Value>) -> Option<i64> {
    match v? {
        Value::Int(i) => Some(i),
        _ => None,
    }
}

fn number(v: Option<Value>) -> Option<f64> {
    match v? {
        Value::Int(i) => Some(i as f64),
        Value::Float(f) => Some(f),
        _ => None,
    }
    .filter(|n| n.is_finite() && *n >= 0.0)
}

/// Videos of the document: (page, video). Each `<typhiv-video>` (top left corner) goes with the `<typhiv-video-fin>` of
/// the same rank (bottom right corner), as `video.typ` always places both together.
fn videos_on_pages(doc: &PagedDocument) -> Vec<(usize, VideoMark)> {
    let intro = doc.introspector();
    let found = |name: &str| -> Vec<(usize, f64, f64, Value)> {
        let Some(sel) = label(name) else { return vec![] };
        intro
            .query(&sel)
            .iter()
            .filter_map(|c| {
                let at = intro.elements().position(c.location()?)?;
                let m = c.to_packed::<MetadataElem>()?;
                Some((at.page.get() - 1, at.point.x.to_pt(), at.point.y.to_pt(), m.value.clone()))
            })
            .collect()
    };
    let (starts, ends) = (found("typhiv-video"), found("typhiv-video-fin"));
    if starts.len() != ends.len() {
        return vec![];
    }
    let yes = |v: &Value, key: &str| matches!(field(v, key), Some(Value::Bool(true)));
    starts
        .into_iter()
        .zip(ends)
        .filter(|(a, b)| a.0 == b.0)
        .filter_map(|((page, x, y, v), (_, x2, y2, _))| {
            let Some(Value::Str(source)) = field(&v, "source") else { return None };
            let start = number(field(&v, "debut")).unwrap_or(0.0);
            let mark = VideoMark {
                source: source.to_string(),
                x: x.min(x2),
                y: y.min(y2),
                width: (x2 - x).abs(),
                height: (y2 - y).abs(),
                autoplay: yes(&v, "automatique"),
                looped: yes(&v, "boucle"),
                muted: yes(&v, "muet"),
                start,
                end: number(field(&v, "fin")).filter(|e| *e > start),
            };
            Some((page, mark))
        })
        .collect()
}

/// Notes and steps of each page of the document.
pub fn page_marks(doc: &PagedDocument) -> Vec<PageMark> {
    page_marks_in(doc, None)
}

/// Like `page_marks`, with the place of each note in the text when the world (the project files) is given.
pub fn page_marks_in(doc: &PagedDocument, world: Option<&dyn typst::World>) -> Vec<PageMark> {
    let mut marks = vec![PageMark::default(); doc.pages().len()];
    let add_note = |marks: &mut Vec<PageMark>, page: usize, text: String| {
        if text.is_empty() || page >= marks.len() {
            return;
        }
        let n = marks[page].notes.get_or_insert_with(String::new);
        if !n.is_empty() {
            n.push_str("\n\n");
        }
        n.push_str(&text);
    };
    let mut seen = vec![0usize; marks.len()];
    for (page, v) in metadata_on_pages(doc, "typhiv-notes") {
        if let (Some(w), Some(n)) = (world, seen.get_mut(page)) {
            *n += 1;
            marks[page].note_at = if *n == 1 { note_place(&v, w) } else { None }; // two notes on a page: which one? none
        }
        add_note(&mut marks, page, text_of(&v));
    }
    for (page, v) in metadata_on_pages(doc, "typhiv-etape") {
        if let (Some(id), Some(m)) = (int(field(&v, "diapo")), marks.get_mut(page)) {
            m.group = Some(id as u64);
        }
    }
    for (page, v) in videos_on_pages(doc) {
        if let Some(m) = marks.get_mut(page) {
            m.videos.push(v);
        }
    }
    // pdfpc (touying, polylux): (t: "Note", v: …) and (t: "LogicalSlide", v: n). Stored separately so as not to mix numbers.
    for (page, v) in metadata_on_pages(doc, "pdfpc") {
        let kind = field(&v, "t").map(|t| text_of(&t)).unwrap_or_default();
        if kind == "Note" {
            if let Some(text) = field(&v, "v") {
                add_note(&mut marks, page, text_of(&text));
            }
        } else if kind == "LogicalSlide" {
            if let (Some(n), Some(m)) = (int(field(&v, "v")), marks.get_mut(page)) {
                if m.group.is_none() {
                    m.group = Some(1_000_000 + n as u64);
                }
            }
        }
    }
    fold_steps(doc, &mut marks);
    if let Some(w) = world {
        crate::deck::mark_full(doc, w, &mut marks);
    }
    marks
}

/// Drawn text of a page (without digits: page and step numbers differ from one step to the next), images and shapes.
fn drawn(frame: &Frame, texts: &mut Vec<String>, others: &mut usize) {
    for (_, item) in frame.items() {
        match item {
            FrameItem::Group(g) => drawn(&g.frame, texts, others),
            FrameItem::Text(t) => texts.push(t.text.chars().filter(|c| !c.is_numeric() && !c.is_whitespace()).collect()),
            FrameItem::Image(..) | FrameItem::Shape(..) => *others += 1,
            _ => {}
        }
    }
}

/// The preview shows a slide in several steps once, complete (requested by the user on 26 Dec 2026): the earlier steps are marked
/// `folded`, but only if the last one shows all they show. A text left above `#pas-a-pas` (the title is repeated), an annotation kept on a step or
/// an `#only(1)` of touying therefore stay visible: the preview never hides something found nowhere else.
fn fold_steps(doc: &PagedDocument, marks: &mut [PageMark]) {
    let mut first = 0;
    while first < marks.len() {
        let group = marks[first].group;
        let mut last = first;
        while group.is_some() && last + 1 < marks.len() && marks[last + 1].group == group {
            last += 1;
        }
        if last > first {
            let look = |i: usize| {
                let (mut texts, mut others) = (vec![], 0);
                drawn(&doc.pages()[i].frame, &mut texts, &mut others);
                (texts, others)
            };
            let (all, shapes) = look(last);
            let all = all.concat();
            for (i, mark) in marks.iter_mut().enumerate().take(last).skip(first) {
                let (texts, others) = look(i);
                mark.folded = others <= shapes && texts.iter().all(|t| all.contains(t.as_str()));
            }
        }
        first = last + 1;
    }
}

/// Brings up to date what Typhiv wrote in a presentation, never what someone edited: an earlier `diapo.typ`, and the slide
/// number of `theme.typ`. Returns true if a file changed.
pub fn renew(root: &Path) -> Result<bool> {
    let mut changed = false;
    let p = root.join(DIAPO_FILE);
    if std::fs::read_to_string(&p).is_ok_and(|t| outdated_diapo(&t)) {
        crate::fsx::write_atomic(&p, DIAPO_TYP.as_bytes())?;
        changed = true;
    }
    let p = root.join(crate::theme::FILE);
    if let Some(text) = std::fs::read_to_string(&p).ok().and_then(|t| crate::theme::renewed(&t)) {
        crate::fsx::write_atomic(&p, text.as_bytes())?;
        changed = true;
    }
    Ok(changed)
}

/// Writes `diapo.typ` into the project if it is not there, or if it is an earlier version nobody edited. Returns true if it was just written.
pub fn ensure_diapo(root: &Path) -> Result<bool> {
    let p = root.join(DIAPO_FILE);
    if p.exists() && !std::fs::read_to_string(&p).is_ok_and(|t| outdated_diapo(&t)) {
        return Ok(false);
    }
    std::fs::write(&p, DIAPO_TYP)?;
    Ok(true)
}

/// Line of old `diapo.typ` files (up to 0.5.6) that hides a step, and today's, which tells `video.typ` about it.
const HIDE_OLD: &str = "else { hide(corps) }";
const HIDE_NEW: &str = "else { hide({ state(\"typhiv-cache\", 0).update(n => n + 1); corps; state(\"typhiv-cache\", 0).update(n => n - 1) }) }";

/// Writes `video.typ` into the project if it is not there (never overwritten). A `diapo.typ` from before videos gets a
/// single changed line, otherwise the player of a video still hidden by `apparait` would show too early; the rest of the
/// file, which may have been edited, is not modified. True if a file changed.
pub fn ensure_video(root: &Path) -> Result<bool> {
    let diapo = root.join(DIAPO_FILE);
    let mut changed = false;
    if let Ok(text) = std::fs::read_to_string(&diapo) {
        if text.matches(HIDE_OLD).count() == 1 && !text.contains("typhiv-cache") {
            crate::fsx::write_atomic(&diapo, text.replace(HIDE_OLD, HIDE_NEW).as_bytes())?;
            changed = true;
        }
    }
    let p = root.join(VIDEO_FILE);
    if !p.exists() {
        std::fs::write(&p, VIDEO_TYP)?;
        changed = true;
    }
    Ok(changed)
}

/// File drawing a diagram. `added`: it has just been written.
#[derive(Debug, Clone, serde::Serialize)]
pub struct SchemaFile {
    pub file: String,
    pub added: bool,
}

/// What all the diagrams share (`schema/commun.typ`).
const SCHEMA_COMMON: [&str; 7] = ["_sch-palettes", "_sch-trait", "_sch-couleur", "_sch-ecrit", "_sch-haut", "_sch-boite", "_sch-ajuste"];

/// Definitions of `schemas.typ`, each with its comments: (name, code).
fn schema_blocks() -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    let mut doc = String::new();
    for line in SCHEMAS_TYP.lines() {
        if line.starts_with("///") {
            doc += line;
            doc.push('\n');
        } else if let Some(rest) = line.strip_prefix("#let ") {
            let name: String = rest.chars().take_while(|c| c.is_alphanumeric() || *c == '-' || *c == '_').collect();
            out.push((name, std::mem::take(&mut doc) + line + "\n"));
        } else if !line.starts_with("//") && !line.is_empty() {
            if let Some(b) = out.last_mut() {
                b.1 += line;
                b.1.push('\n');
            }
        }
    }
    out
}

fn mentions(code: &str, name: &str) -> bool {
    code.match_indices(name).any(|(i, _)| !code[i + name.len()..].starts_with(|c: char| c.is_alphanumeric() || c == '-'))
}

/// Files of the `schema` folder for `schema-cycle`: its own, then `commun.typ`. Taken from `schemas.typ`: a single code to maintain.
pub fn schema_files(function: &str) -> Option<[(String, String); 2]> {
    let name = function.strip_prefix("schema-")?;
    let blocks = schema_blocks();
    let (_, public) = blocks.iter().find(|b| b.0 == function)?;
    let own = format!("_sch-{name}");
    let mut wanted = vec![own.clone()];
    let mut i = 0;
    while i < wanted.len() {
        let code = &blocks.iter().find(|b| b.0 == wanted[i])?.1;
        for (n, _) in &blocks {
            if n.starts_with("_sch-") && !SCHEMA_COMMON.contains(&n.as_str()) && !wanted.contains(n) && mentions(code, n) {
                wanted.push(n.clone());
            }
        }
        i += 1;
    }
    let colors = SCHEMAS_TYP.lines().find_map(|l| l.strip_prefix("  couleurs: ("))?.trim_end().trim_end_matches("),");
    let mut text = format!(
        "// Le schéma « {name} ». Ce fichier est à vous : changez ce que vous voulez, Typhiv ne l'écrase jamais.\n\
         // Tous les schémas de ce genre dans le document suivent. Pour repartir de l'original : supprimez ce fichier, puis insérez le schéma de nouveau.\n\
         #import \"commun.typ\": *\n\n\
         // LES COULEURS, dans l'ordre des éléments (après la dernière, on recommence au début). Un nom marche aussi : red, blue…\n\
         // Elles ne servent pas si le schéma demande un autre jeu dans le document (couleurs: \"bleu\") : ceux-là sont dans commun.typ.\n\
         #let mes-couleurs = (\n{}\n)\n\n\
         // LE DESSIN. Les tailles habituelles sont entre les parenthèses de _sch-{name} (1em = la taille du texte).\n",
        colors.split("), ").map(|c| format!("  {}),", c.trim_end_matches(')'))).collect::<Vec<_>>().join("\n"),
    );
    for (n, code) in blocks.iter().filter(|b| wanted.contains(&b.0)) {
        text += &if *n == own { code.replacen("couleurs: \"couleurs\"", "couleurs: mes-couleurs", 1) } else { code.clone() };
        text.push('\n');
    }
    text += "// La fonction à utiliser dans le document : réduit le schéma s'il est plus grand que la page.\n";
    text += public.lines().last()?;
    text.push('\n');
    let mut common = String::from("// Ce que tous les schémas de ce dossier partagent : jeux de couleurs, boîtes, texte. Une retouche ici les change tous.\n// Ce fichier est à vous : Typhiv ne l'écrase jamais.\n\n");
    for (_, code) in blocks.iter().filter(|b| SCHEMA_COMMON.contains(&b.0.as_str())) {
        common += code;
        common.push('\n');
    }
    Some([(format!("{SCHEMAS_DIR}/{name}.typ"), text), (format!("{SCHEMAS_DIR}/commun.typ"), common)])
}

/// Old `schemas.typ` of the project edited by the user: it is still used (its colours do not suddenly change).
pub(crate) fn own_schemas(root: &Path) -> bool {
    std::fs::read_to_string(root.join(SCHEMAS_FILE)).is_ok_and(|t| t.replace("\r\n", "\n").trim() != SCHEMAS_TYP.replace("\r\n", "\n").trim())
}

/// Writes into the `schema` folder what draws `function` (`schema-cycle`), never over a file already there.
pub fn ensure_schema(root: &Path, function: &str) -> Result<SchemaFile> {
    let files = schema_files(function).ok_or_else(|| Error::msg(format!("Schéma inconnu : {function}")))?;
    if own_schemas(root) {
        return Ok(SchemaFile { file: SCHEMAS_FILE.into(), added: false });
    }
    std::fs::create_dir_all(root.join(SCHEMAS_DIR))?;
    let mut added = false;
    for (path, text) in files.iter().rev() {
        let p = root.join(path);
        added = !p.exists();
        if added {
            crate::fsx::write_atomic(&p, text.as_bytes())?;
        }
    }
    let [(file, _), _] = files;
    Ok(SchemaFile { file, added })
}

/// `diapo.typ` files written by earlier versions, untouched since (up to 0.5.6, the same with videos, 0.6.3 before slides made by a function).
const DIAPO_OLD: [u64; 5] = [0xf6da03c0462bfd1b, 0x37645f8111a2df97, 0xb400f5d983c44d7d, 0x3bdfada280e7b87c, 0x55c8be50eeef7000];

/// This `diapo.typ` is exactly as an earlier Typhiv wrote it: it can be replaced, nobody edited it.
pub fn outdated_diapo(text: &str) -> bool {
    DIAPO_OLD.contains(&fingerprint(text))
}

/// FNV-1a, line endings aside (Git changes them on Windows).
fn fingerprint(text: &str) -> u64 {
    text.bytes().filter(|b| *b != b'\r').fold(0xcbf2_9ce4_8422_2325u64, |h, b| (h ^ b as u64).wrapping_mul(0x100_0000_01b3))
}

/// The project has an earlier `graphiques.typ`, exactly as Typhiv wrote it: it can be replaced, nobody edited it.
pub fn outdated_charts(root: &Path) -> bool {
    std::fs::read_to_string(root.join(CHARTS_FILE)).is_ok_and(|text| CHARTS_OLD.contains(&fingerprint(&text)))
}

/// Writes `graphiques.typ` into the project if it is not there, or if it is an earlier version nobody edited (an edited file
/// is never overwritten). True if just written.
pub fn ensure_charts(root: &Path) -> Result<bool> {
    let p = root.join(CHARTS_FILE);
    if p.exists() && !outdated_charts(root) {
        return Ok(false);
    }
    std::fs::write(&p, CHARTS_TYP)?;
    Ok(true)
}

/// Annotations kept (content of `annotations.json`), or `None` if there are none.
pub fn read_annotations(root: &Path) -> Result<Option<String>> {
    match std::fs::read_to_string(root.join(places(root).1)) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}

/// Where this project's layer is: (code, data). At the root only if it is still there and not in the folder.
fn places(root: &Path) -> (&'static str, &'static str) {
    let there = |f: &str| root.join(f).exists();
    if !there(ANNOTATIONS_FILE) && !there(ANNOTATIONS_DATA) && (there(OLD_ANNOTATIONS_FILE) || there(OLD_ANNOTATIONS_DATA)) {
        (OLD_ANNOTATIONS_FILE, OLD_ANNOTATIONS_DATA)
    } else {
        (ANNOTATIONS_FILE, ANNOTATIONS_DATA)
    }
}

/// Moves a layer still at the root into the `annotations` folder, and updates the files that import it.
/// Returns `false` if there was nothing to move. Layer changed by hand: left where it is.
pub fn tidy_annotations(root: &Path) -> Result<bool> {
    if places(root).0 != OLD_ANNOTATIONS_FILE {
        return Ok(false);
    }
    let code = root.join(OLD_ANNOTATIONS_FILE);
    if code.exists() && !std::fs::read_to_string(&code)?.starts_with(OURS) {
        return Ok(false);
    }
    let data = root.join(OLD_ANNOTATIONS_DATA);
    std::fs::create_dir_all(root.join(ANNOTATIONS_FILE).parent().unwrap_or(root))?;
    if data.exists() {
        std::fs::rename(&data, root.join(ANNOTATIONS_DATA))?;
    }
    if code.exists() {
        // `rename` rewrites the project's `#import`s; on failure, the data goes back next to the code.
        if let Err(e) = crate::project::rename(root, OLD_ANNOTATIONS_FILE, ANNOTATIONS_FILE) {
            if code.exists() && !data.exists() {
                let _ = std::fs::rename(root.join(ANNOTATIONS_DATA), &data);
            }
            return Err(e);
        }
        std::fs::write(root.join(ANNOTATIONS_FILE), ANNOTATIONS_TYP)?; // the code looks for its data next to it
    }
    Ok(true)
}

/// First line of the layer written by Typhiv.
const OURS: &str = "// Annotations posées dans Typhiv";

/// Keeps the annotations: `annotations.json` (the data) and `annotations.typ` (the layer, rewritten if missing
/// or if it comes from an older Typhiv without manual changes).
pub fn write_annotations(root: &Path, json: &str) -> Result<()> {
    let v: serde_json::Value = serde_json::from_str(json).map_err(|e| Error::msg(format!("Annotations illisibles : {e}")))?;
    if !v.get("pages").map(|p| p.is_object()).unwrap_or(false) {
        return Err(Error::msg("Annotations illisibles : « pages » manque."));
    }
    let pretty = serde_json::to_string_pretty(&v).map_err(|e| Error::msg(e.to_string()))?;
    let (code, data) = places(root);
    let (typ, data) = (root.join(code), root.join(data));
    if let Some(dir) = typ.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let old = std::fs::read_to_string(&typ).ok();
    let ours = old.as_deref().map(|s| s.starts_with(OURS)).unwrap_or(true);
    if ours && old.as_deref() != Some(ANNOTATIONS_TYP) {
        crate::fsx::write_atomic(&typ, ANNOTATIONS_TYP.as_bytes())?;
    }
    // Damaged data (Git conflict, manual edit): kept alongside before being replaced.
    if let Ok(before) = std::fs::read_to_string(&data) {
        if serde_json::from_str::<serde_json::Value>(&before).is_err() {
            std::fs::write(data.with_file_name("annotations-abimees.json"), before)?;
        }
    }
    crate::fsx::write_atomic(&data, (pretty + "\n").as_bytes())?;
    Ok(())
}

/// Code of a single Typst annotation, on a page of its size (preview during the presentation).
/// Text size of a Typst box when not given (same value in calque.typ).
pub const STICKER_SIZE: f64 = 14.0;

/// Margin around a box's image: a subscript (`$x_2$`), an exponent or a large integral go slightly past the
/// text box, and the image cut them off (seen by the user on 22 Dec 2026).
pub fn sticker_pad(size_pt: Option<f64>) -> f64 {
    size_pt.filter(|s| s.is_finite() && *s >= 2.0 && *s <= 400.0).unwrap_or(STICKER_SIZE) * 0.6
}

pub fn sticker_source(code: &str, width_pt: Option<f64>, size_pt: Option<f64>) -> String {
    let w = width_pt.filter(|w| w.is_finite() && *w > 4.0).map(|w| format!("{w:.1}pt")).unwrap_or_else(|| "auto".into());
    let s = size_pt.filter(|s| s.is_finite() && *s >= 2.0 && *s <= 400.0).unwrap_or(STICKER_SIZE);
    format!(
        "{ENCADRES_TYP}\n#set page(width: auto, height: auto, margin: {p:.2}pt, fill: none)\n#set text(size: {s:.1}pt)\n#block(width: {w}, eval({}, mode: \"markup\", scope: typhiv-encadres))\n",
        typst_string(code),
        p = sticker_pad(size_pt)
    )
}

/// Quoted Typst string.
pub fn typst_string(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{{{:x}}}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

/// The project's `[…]` a note's content comes from: the first placed piece of the content, then the surrounding `[…]` block.
fn note_place(v: &Value, world: &dyn typst::World) -> Option<NotePlace> {
    let Value::Content(c) = v else { return None };
    let mut span = None;
    let _ = c.traverse(&mut |x: Content| {
        let s = x.span();
        if s.is_detached() {
            ControlFlow::Continue(())
        } else {
            span = Some(s);
            ControlFlow::Break(())
        }
    });
    let span = span?;
    let id = span.id()?;
    if !matches!(id.root(), VirtualRoot::Project) {
        return None; // note written in a package: not ours to edit
    }
    let source = world.source(id).ok()?;
    let root = LinkedNode::new(source.root());
    let mut node = root.find(span)?;
    while node.kind() != SyntaxKind::ContentBlock {
        node = node.parent()?.clone();
    }
    let r = node.range();
    let text = source.text();
    let (a, b) = (r.start + 1, r.end.checked_sub(1)?);
    if b < a || text.get(r.start..a) != Some("[") || text.get(b..r.end) != Some("]") {
        return None;
    }
    let utf16 = |byte: usize| text[..byte].encode_utf16().count();
    Some(NotePlace { file: crate::world::file_label(id), from: utf16(a), to: utf16(b), text: text[a..b].to_string() })
}

/// Slides: consecutive pages with the same `group` = a single one (same rules as `slidesOf`, slides.ts).
pub fn slide_ranges(marks: &[PageMark]) -> Vec<std::ops::RangeInclusive<usize>> {
    let mut out: Vec<std::ops::RangeInclusive<usize>> = vec![];
    for (i, m) in marks.iter().enumerate() {
        if let (Some(last), Some(g)) = (out.last_mut(), m.group) {
            if *last.end() == i - 1 && marks[i - 1].group == Some(g) {
                *last = *last.start()..=i;
                continue;
            }
        }
        out.push(i..=i);
    }
    out
}

/// Does the document have notes or steps (otherwise no pdfpc file)?
pub fn has_slide_marks(marks: &[PageMark]) -> bool {
    marks.iter().any(|m| m.notes.is_some() || m.group.is_some())
}

/// Pages an export keeps (asked by the user on 31 Dec 2026): those of the preview, a slide in steps only once, complete.
/// A note written on a step that is not kept goes with the slide.
pub fn kept(marks: &[PageMark]) -> Vec<(usize, PageMark)> {
    let mut note = None;
    let mut out = vec![];
    for (i, m) in marks.iter().enumerate() {
        if m.folded {
            note = note.or_else(|| m.notes.clone());
            continue;
        }
        let mut m = m.clone();
        let before = note.take();
        m.notes = m.notes.or(before);
        out.push((i, m));
    }
    out
}

/// `.pdfpc` file (format 2) placed next to the PDF: notes and steps, read by pdfpc and the presentation
/// viewers that understand it. Written from pdfpc's documentation, never tried with the real program.
pub fn pdfpc_json(marks: &[PageMark]) -> String {
    let mut pages = vec![];
    for (k, r) in slide_ranges(marks).into_iter().enumerate() {
        for (step, i) in r.enumerate() {
            let mut p = serde_json::json!({ "idx": i, "label": (k + 1).to_string(), "overlay": step, "hidden": false });
            if let Some(n) = &marks[i].notes {
                p["note"] = serde_json::Value::String(n.clone());
            }
            pages.push(p);
        }
    }
    serde_json::to_string_pretty(&serde_json::json!({ "pdfpcFormat": 2, "disableMarkdown": true, "pages": pages })).unwrap_or_default()
}

/// Handout: the last step of each slide (image `slide-<k>.svg`), two per A4 sheet, or three with
/// the notes beside them. `sizes`: width and height of each page (the frame fits the slide, whatever its shape).
/// Returns the Typst document and, for each image, the page of the original document.
pub fn handout_source(marks: &[PageMark], sizes: &[(f64, f64)], title: &str, with_notes: bool) -> (String, Vec<usize>) {
    let ranges = slide_ranges(marks);
    let mut src = format!(
        "#set page(paper: \"a4\", margin: (x: 1.6cm, y: 1.5cm), header: align(right, text(size: 8pt, fill: gray, {})), footer: context align(center, text(size: 8pt, fill: gray, counter(page).display())))\n#set text(size: 10pt)\n",
        typst_string(title)
    );
    let per = if with_notes { 3 } else { 2 };
    let mut pages = vec![];
    for (k, r) in ranges.iter().enumerate() {
        let last = *r.end();
        pages.push(last);
        let notes = r.clone().find_map(|i| marks[i].notes.clone()).unwrap_or_default();
        if k > 0 && k % per == 0 {
            src.push_str("#pagebreak()\n");
        }
        let label = format!("#text(size: 8pt, fill: gray)[{}]", k + 1);
        // Image width: the available space, or less if the slide is tall (4:3, portrait…).
        let (w, h) = sizes.get(last).copied().filter(|(w, h)| *w > 0.0 && *h > 0.0).unwrap_or((16.0, 9.0));
        let (max_w, max_h): (f64, f64) = if with_notes { (10.0, 7.0) } else { (17.8, 11.4) };
        let width = max_w.min(max_h * w / h);
        if with_notes {
            src.push_str(&format!(
                "#block(breakable: false, below: 0.9cm, grid(columns: (10cm, 1fr), gutter: 0.6cm,\n  box(stroke: 0.5pt + gray, image(\"slide-{k}.svg\", width: {width:.2}cm)),\n  [{label} \\ #text({})],\n))\n",
                typst_string(&notes)
            ));
        } else {
            src.push_str(&format!(
                "#block(breakable: false, below: 0.8cm, align(center, box(stroke: 0.5pt + gray, image(\"slide-{k}.svg\", width: {width:.2}cm))))\n#v(-0.6cm) {label}\n"
            ));
        }
    }
    (src, pages)
}
