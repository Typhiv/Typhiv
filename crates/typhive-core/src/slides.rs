//! Diapositives : notes du présentateur, étapes (apparition pas à pas) et calque d'annotations.
//!
//! - `diapo.typ` (ajouté au projet par Typhiv) : `#notes[…]`, `#pas-a-pas[…]`, `#apparait(k)[…]`, repérés par les étiquettes
//!   `<typhiv-notes>` et `<typhiv-etape>`. Les notes de touying / polylux (`<pdfpc>`, format de pdfpc) sont lues aussi,
//!   d'après leur documentation : jamais essayé avec ces paquets.
//! - `annotations.typ` + `annotations.json` : le calque d'annotations posé pendant la présentation (voir `calque.typ`).
use serde::Serialize;
use std::path::Path;
use std::ops::ControlFlow;
use typst::foundations::{Content, Label, Selector, Value};
use typst::syntax::{LinkedNode, SyntaxKind, VirtualRoot};
use typst::introspection::{Introspector, MetadataElem};
use typst::utils::PicoStr;
use typst_layout::PagedDocument;

use crate::error::{Error, Result};

/// Fichier `diapo.typ` ajouté au projet.
pub const DIAPO_TYP: &str = include_str!("diapo.typ");
/// Encadrés des annotations Typst (`#important-box[…]`…), communs au calque et à l'aperçu d'une annotation.
pub const ENCADRES_TYP: &str = include_str!("encadres.typ");
/// Fichier `annotations.typ` (le calque), qui lit `annotations.json`.
pub const ANNOTATIONS_TYP: &str = concat!(
    "// Annotations posées dans Typhiv pendant la présentation (fichier écrit par Typhiv).\n",
    include_str!("encadres.typ"),
    include_str!("calque.typ")
);
pub const DIAPO_FILE: &str = "diapo.typ";
/// Vidéos (`#video("…")`), dans un fichier à part : un projet qui a déjà son `diapo.typ` le reçoit sans perdre ses retouches.
pub const VIDEO_TYP: &str = include_str!("video.typ");
pub const VIDEO_FILE: &str = "video.typ";
/// Schémas tout faits (comme SmartArt), ajoutés au projet par la fenêtre « Schéma ».
pub const SCHEMAS_TYP: &str = include_str!("schemas.typ");
pub const SCHEMAS_FILE: &str = "schemas.typ";
/// Le calque et ses données sont rangés dans un dossier du projet (demandé par l'utilisateur, 24.12.2026).
pub const ANNOTATIONS_FILE: &str = "annotations/annotations.typ";
pub const ANNOTATIONS_DATA: &str = "annotations/annotations.json";
/// Avant la 0.6.1 : à la racine. Toujours lus, et rangés dans le dossier la prochaine fois qu'on garde des annotations.
pub const OLD_ANNOTATIONS_FILE: &str = "annotations.typ";
pub const OLD_ANNOTATIONS_DATA: &str = "annotations.json";

/// Ce que l'écran du présentateur sait d'une page.
#[derive(Debug, Clone, Default, Serialize, PartialEq)]
pub struct PageMark {
    /// Notes du présentateur posées sur cette page (plusieurs : à la suite).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    /// Pages d'une même diapositive en plusieurs étapes : même numéro (`None` : la page est une diapositive à elle seule).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group: Option<u64>,
    /// Endroit de la note dans le texte, pour la retoucher depuis l'écran du présentateur (`None` : pas de note,
    /// plusieurs notes sur la page, ou note qui ne vient pas d'un `#notes[…]` du projet).
    #[serde(skip_serializing_if = "Option::is_none", rename = "noteAt")]
    pub note_at: Option<NotePlace>,
    /// Vidéos posées sur la page, dans l'ordre du document (voir `video.typ`).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub videos: Vec<VideoMark>,
}

/// Une vidéo du document : ce que l'auteur a écrit, et sa place sur la page (en points), donnée par Typst.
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
    /// Passage à montrer, en secondes.
    pub start: f64,
    pub end: Option<f64>,
}

/// Le `[…]` d'un `#notes[…]` : fichier, et texte entre les crochets. Positions en unités UTF-16 (celles des textes du
/// JavaScript), pour que l'interface remplace exactement ce passage, après avoir vérifié qu'il n'a pas changé (`text`).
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

/// Texte d'une note, paragraphes et éléments de liste compris.
fn plain(c: &Content) -> String {
    let t = c.plain_text().to_string();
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

/// Vidéos du document : (page, vidéo). Chaque `<typhiv-video>` (coin haut gauche) va avec le `<typhiv-video-fin>` de même
/// rang (coin bas droit), les deux étant toujours posés ensemble par `video.typ`.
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

/// Notes et étapes de chaque page du document.
pub fn page_marks(doc: &PagedDocument) -> Vec<PageMark> {
    page_marks_in(doc, None)
}

/// Comme `page_marks`, avec l'endroit de chaque note dans le texte quand le monde (les fichiers du projet) est donné.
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
            marks[page].note_at = if *n == 1 { note_place(&v, w) } else { None }; // deux notes sur une page : laquelle ? aucune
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
    // pdfpc (touying, polylux) : (t: "Note", v: …) et (t: "LogicalSlide", v: n). Rangé à part pour ne pas mélanger les numéros.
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
    marks
}

/// Écrit `diapo.typ` dans le projet s'il n'y est pas. Renvoie vrai s'il vient d'être écrit.
pub fn ensure_diapo(root: &Path) -> Result<bool> {
    let p = root.join(DIAPO_FILE);
    if p.exists() {
        return Ok(false);
    }
    std::fs::write(&p, DIAPO_TYP)?;
    Ok(true)
}

/// Ligne des anciens `diapo.typ` (jusqu'à la 0.5.6) qui cache une étape, et celle d'aujourd'hui, qui le dit à `video.typ`.
const HIDE_OLD: &str = "else { hide(corps) }";
const HIDE_NEW: &str = "else { hide({ state(\"typhiv-cache\", 0).update(n => n + 1); corps; state(\"typhiv-cache\", 0).update(n => n - 1) }) }";

/// Écrit `video.typ` dans le projet s'il n'y est pas (jamais écrasé). Un `diapo.typ` d'avant les vidéos reçoit une seule
/// ligne changée, sinon le lecteur d'une vidéo encore cachée par `apparait` se montrerait trop tôt ; le reste du fichier,
/// qu'on a pu retoucher, n'est pas modifié. Vrai si un fichier a changé.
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

/// Écrit `schemas.typ` dans le projet s'il n'y est pas (jamais écrasé : on a pu le modifier). Vrai s'il vient d'être écrit.
pub fn ensure_schemas(root: &Path) -> Result<bool> {
    let p = root.join(SCHEMAS_FILE);
    if p.exists() {
        return Ok(false);
    }
    std::fs::write(&p, SCHEMAS_TYP)?;
    Ok(true)
}

/// Annotations gardées (contenu de `annotations.json`), ou `None` s'il n'y en a pas.
pub fn read_annotations(root: &Path) -> Result<Option<String>> {
    match std::fs::read_to_string(root.join(places(root).1)) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}

/// Où est le calque de ce projet : (code, données). À la racine seulement s'il y est encore et pas dans le dossier.
fn places(root: &Path) -> (&'static str, &'static str) {
    let there = |f: &str| root.join(f).exists();
    if !there(ANNOTATIONS_FILE) && !there(ANNOTATIONS_DATA) && (there(OLD_ANNOTATIONS_FILE) || there(OLD_ANNOTATIONS_DATA)) {
        (OLD_ANNOTATIONS_FILE, OLD_ANNOTATIONS_DATA)
    } else {
        (ANNOTATIONS_FILE, ANNOTATIONS_DATA)
    }
}

/// Range dans le dossier `annotations` un calque encore à la racine, et met à jour les fichiers qui l'importent.
/// Renvoie `false` s'il n'y avait rien à ranger. Calque changé à la main : laissé où il est.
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
        // `rename` réécrit les `#import` du projet ; en cas d'échec, les données reviennent à côté du code.
        if let Err(e) = crate::project::rename(root, OLD_ANNOTATIONS_FILE, ANNOTATIONS_FILE) {
            if code.exists() && !data.exists() {
                let _ = std::fs::rename(root.join(ANNOTATIONS_DATA), &data);
            }
            return Err(e);
        }
        std::fs::write(root.join(ANNOTATIONS_FILE), ANNOTATIONS_TYP)?; // le code cherche ses données à côté de lui
    }
    Ok(true)
}

/// Première ligne du calque écrit par Typhiv.
const OURS: &str = "// Annotations posées dans Typhiv";

/// Garde les annotations : `annotations.json` (les données) et `annotations.typ` (le calque, réécrit s'il manque
/// ou s'il vient d'une ancienne version de Typhiv sans modification à la main).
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
        std::fs::write(&typ, ANNOTATIONS_TYP)?;
    }
    // Données abîmées (conflit Git, retouche à la main) : gardées à côté avant d'être remplacées.
    if let Ok(before) = std::fs::read_to_string(&data) {
        if serde_json::from_str::<serde_json::Value>(&before).is_err() {
            std::fs::write(data.with_file_name("annotations-abimees.json"), before)?;
        }
    }
    std::fs::write(&data, pretty + "\n")?;
    Ok(())
}

/// Code d'une annotation Typst seule, sur une page à sa taille (aperçu pendant la présentation).
/// Taille du texte d'un encadré Typst quand elle n'est pas donnée (même valeur dans calque.typ).
pub const STICKER_SIZE: f64 = 14.0;

/// Marge autour de l'image d'un encadré : un indice (`$x_2$`), un exposant ou une grande intégrale dépassent un peu
/// de la boîte du texte, et l'image les coupait (vu par l'utilisateur le 22.12.2026).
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

/// Chaîne Typst entre guillemets.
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

/// Le `[…]` du projet d'où vient le contenu d'une note : le premier morceau placé du contenu, puis le bloc `[…]` qui l'entoure.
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
        return None; // note écrite dans un paquet : pas à nous de la retoucher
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

/// Diapositives : pages qui se suivent avec le même `group` = une seule (mêmes règles que `slidesOf`, slides.ts).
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

/// Le document a-t-il des notes ou des étapes (sinon pas de fichier pdfpc) ?
pub fn has_slide_marks(marks: &[PageMark]) -> bool {
    marks.iter().any(|m| m.notes.is_some() || m.group.is_some())
}

/// Fichier `.pdfpc` (format 2) posé à côté du PDF : les notes et les étapes, lues par pdfpc et les lecteurs de
/// présentation qui le comprennent. Écrit d'après la documentation de pdfpc, jamais essayé avec le vrai programme.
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

/// Polycopié : la dernière étape de chaque diapositive (image `slide-<k>.svg`), deux par feuille A4, ou trois avec
/// les notes à côté. `sizes` : largeur et hauteur de chaque page (le cadre épouse la diapositive, quelle que soit sa forme).
/// Renvoie le document Typst et, pour chaque image, la page du document d'origine.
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
        // Largeur de l'image : la place disponible, ou moins si la diapositive est haute (4:3, portrait…).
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
