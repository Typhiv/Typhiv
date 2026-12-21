//! Diapositives : notes du présentateur, étapes (apparition pas à pas) et calque d'annotations.
//!
//! - `diapo.typ` (ajouté au projet par Typhiv) : `#notes[…]`, `#pas-a-pas[…]`, `#apparait(k)[…]`, repérés par les étiquettes
//!   `<typhiv-notes>` et `<typhiv-etape>`. Les notes de touying / polylux (`<pdfpc>`, format de pdfpc) sont lues aussi,
//!   d'après leur documentation : jamais essayé avec ces paquets.
//! - `annotations.typ` + `annotations.json` : le calque d'annotations posé pendant la présentation (voir `calque.typ`).
use serde::Serialize;
use std::path::Path;
use typst::foundations::{Content, Label, Selector, Value};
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
pub const ANNOTATIONS_FILE: &str = "annotations.typ";
pub const ANNOTATIONS_DATA: &str = "annotations.json";

/// Ce que l'écran du présentateur sait d'une page.
#[derive(Debug, Clone, Default, Serialize, PartialEq)]
pub struct PageMark {
    /// Notes du présentateur posées sur cette page (plusieurs : à la suite).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    /// Pages d'une même diapositive en plusieurs étapes : même numéro (`None` : la page est une diapositive à elle seule).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group: Option<u64>,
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

/// Notes et étapes de chaque page du document.
pub fn page_marks(doc: &PagedDocument) -> Vec<PageMark> {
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
    for (page, v) in metadata_on_pages(doc, "typhiv-notes") {
        add_note(&mut marks, page, text_of(&v));
    }
    for (page, v) in metadata_on_pages(doc, "typhiv-etape") {
        if let (Some(id), Some(m)) = (int(field(&v, "diapo")), marks.get_mut(page)) {
            m.group = Some(id as u64);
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

/// Annotations gardées (contenu de `annotations.json`), ou `None` s'il n'y en a pas.
pub fn read_annotations(root: &Path) -> Result<Option<String>> {
    match std::fs::read_to_string(root.join(ANNOTATIONS_DATA)) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}

/// Garde les annotations : `annotations.json` (les données) et `annotations.typ` (le calque, réécrit s'il manque
/// ou s'il vient d'une ancienne version de Typhiv sans modification à la main).
pub fn write_annotations(root: &Path, json: &str) -> Result<()> {
    let v: serde_json::Value = serde_json::from_str(json).map_err(|e| Error::msg(format!("Annotations illisibles : {e}")))?;
    if !v.get("pages").map(|p| p.is_object()).unwrap_or(false) {
        return Err(Error::msg("Annotations illisibles : « pages » manque."));
    }
    let pretty = serde_json::to_string_pretty(&v).map_err(|e| Error::msg(e.to_string()))?;
    let typ = root.join(ANNOTATIONS_FILE);
    let old = std::fs::read_to_string(&typ).ok();
    let ours = old.as_deref().map(|s| s.starts_with("// Annotations posées dans Typhiv")).unwrap_or(true);
    if ours && old.as_deref() != Some(ANNOTATIONS_TYP) {
        std::fs::write(&typ, ANNOTATIONS_TYP)?;
    }
    std::fs::write(root.join(ANNOTATIONS_DATA), pretty + "\n")?;
    Ok(())
}

/// Code d'une annotation Typst seule, sur une page à sa taille (aperçu pendant la présentation).
pub fn sticker_source(code: &str, width_pt: Option<f64>) -> String {
    let w = width_pt.filter(|w| w.is_finite() && *w > 4.0).map(|w| format!("{w:.1}pt")).unwrap_or_else(|| "auto".into());
    format!(
        "{ENCADRES_TYP}\n#set page(width: auto, height: auto, margin: 0pt, fill: none)\n#set text(size: 14pt)\n#block(width: {w}, eval({}, mode: \"markup\", scope: typhiv-encadres))\n",
        typst_string(code)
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
