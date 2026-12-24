//! Note du présentateur ajoutée depuis l'écran du présentateur : où l'écrire dans le document ?
//!
//! `note_spots` propose des endroits d'après ce qui est dessiné sur la diapositive ; `note_fits` essaie l'un d'eux en
//! mémoire. Il n'est gardé que si la note tombe sur la bonne diapositive et si AUCUNE page ne change d'aspect.
//! Rien n'est écrit ici : l'interface écrit l'endroit retenu (src/actions/notes.ts).
use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::Path;

use serde::Serialize;
use typst::layout::{Frame, FrameItem};
use typst::syntax::{LinkedNode, Span, SyntaxKind, VirtualRoot};
use typst::World;
use typst_layout::PagedDocument;

use crate::engine::CompileRequest;
use crate::error::{Error, Result};
use crate::slides::{page_marks_in, NotePlace, ANNOTATIONS_FILE, DIAPO_FILE, DIAPO_TYP, SCHEMAS_FILE};
use crate::world::{file_label, ProjectWorld};

/// Un endroit possible : `before` + `#notes[…]` + `after` s'insère à la position `at` (UTF-16, comme dans l'éditeur).
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct NoteSpot {
    pub file: String,
    pub at: usize,
    pub before: String,
    pub after: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct NoteSpots {
    /// La diapositive a déjà une note du projet : c'est elle qu'il faut changer.
    pub note: Option<NotePlace>,
    pub spots: Vec<NoteSpot>,
}

const MOST: usize = 12;

fn compiled(req: &CompileRequest, changed: HashMap<String, String>) -> Result<(ProjectWorld, PagedDocument)> {
    let mut overlay = req.overlay.clone();
    overlay.extend(changed);
    let root = Path::new(&req.root);
    if !root.join(DIAPO_FILE).exists() {
        overlay.entry(DIAPO_FILE.into()).or_insert_with(|| DIAPO_TYP.into()); // il sera ajouté au projet avec la note
    }
    let world = ProjectWorld::new(root, &req.main, overlay)?;
    let built = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| crate::engine::build(world, req)))
        .map_err(|_| Error::msg("Le document ne compile pas."))?;
    let doc = built.output.map_err(|_| Error::msg("Le document ne compile pas."))?;
    Ok((built.world, doc))
}

/// Endroits où écrire la note des pages `first` à `last` (à partir de 0, une seule diapositive), du plus simple au moins simple.
pub fn note_spots(req: &CompileRequest, first: usize, last: usize) -> Result<NoteSpots> {
    let (world, doc) = compiled(req, HashMap::new())?;
    let marks = page_marks_in(&doc, Some(&world));
    let slide = marks.get(first..=last).ok_or_else(|| Error::msg("Cette diapositive n'existe plus."))?;
    let note = slide.iter().find_map(|m| m.note_at.clone());

    let mut spans = vec![];
    for page in &doc.pages()[first..=last] {
        spans_of(&page.frame, &mut spans);
    }
    let (mut after, mut later, mut before) = (vec![], vec![], vec![]);
    // Le dernier élément de la page d'abord : une note posée après lui ne peut rien séparer.
    for (rank, span) in spans.iter().rev().enumerate() {
        let Some(id) = span.id().filter(|id| matches!(id.root(), VirtualRoot::Project)) else { continue };
        let file = file_label(id);
        if !file.ends_with(".typ") || [DIAPO_FILE, SCHEMAS_FILE, ANNOTATIONS_FILE].contains(&file.as_str()) {
            continue;
        }
        let Ok(source) = world.source(id) else { continue };
        let root = LinkedNode::new(source.root());
        let Some(leaf) = root.find(*span) else { continue };
        let mut inside_style = false;
        let mut around = vec![];
        let mut at = Some(&leaf);
        while let Some(n) = at {
            inside_style |= matches!(n.kind(), SyntaxKind::LetBinding | SyntaxKind::SetRule | SyntaxKind::ShowRule);
            if let Some(p) = n.parent() {
                if p.kind() == SyntaxKind::Markup && p.parent().is_none_or(|b| b.kind() == SyntaxKind::ContentBlock) {
                    around.push(n);
                }
            }
            at = n.parent();
        }
        let text = source.text();
        let utf16 = |byte: usize| text[..byte].encode_utf16().count();
        // Du plus extérieur (le document) au plus intérieur (le contenu de `#diapo[…]`).
        for (depth, n) in around.iter().rev().enumerate() {
            let (byte, lead, tail) = after_line(n, text);
            let spot = NoteSpot { file: file.clone(), at: utf16(byte), before: lead, after: tail };
            let list = if inside_style { &mut later } else { &mut after };
            if !list.contains(&spot) {
                list.push(spot);
            }
            if depth == 0 && !inside_style && rank + 1 == spans.len() {
                let start = n.offset();
                let indent = indent_at(text, start);
                let tail = if indent.is_some() { format!("\n{}", indent.unwrap_or_default()) } else { String::new() };
                before.push(NoteSpot { file: file.clone(), at: utf16(start), before: String::new(), after: tail });
            }
        }
        if after.len() >= MOST {
            break;
        }
    }
    after.truncate(MOST);
    later.truncate(3);
    after.extend(before);
    after.extend(later);
    Ok(NoteSpots { note, spots: after })
}

/// Résultat d'un essai : « ok », « error » (le texte ne compile pas) ou « moved » (une page change, ou la note tombe ailleurs).
/// `wanted` : la diapositive doit avoir une note après l'essai (faux quand on l'efface).
pub fn note_fits(req: &CompileRequest, changed: HashMap<String, String>, first: usize, last: usize, wanted: bool) -> Result<&'static str> {
    let (_, base) = compiled(req, HashMap::new())?;
    let Ok((_, doc)) = compiled(req, changed) else { return Ok("error") };
    if doc.pages().len() != base.pages().len() || doc.pages().iter().zip(base.pages()).any(|(a, b)| drawn(&a.frame) != drawn(&b.frame)) {
        return Ok("moved");
    }
    let (old, new) = (page_marks_in(&base, None), page_marks_in(&doc, None));
    let elsewhere = old.iter().zip(&new).enumerate().any(|(i, (a, b))| if (first..=last).contains(&i) { a.group != b.group } else { a != b });
    let there = new.iter().enumerate().any(|(i, m)| (first..=last).contains(&i) && m.notes.is_some());
    Ok(if elsewhere || there != wanted { "moved" } else { "ok" })
}

/// Après cet élément, à la fin de sa ligne : jamais au milieu d'une phrase.
fn after_line(n: &LinkedNode, text: &str) -> (usize, String, String) {
    let Some(parent) = n.parent() else { return (n.range().end, String::new(), String::new()) };
    let mut end = n.range().end;
    let mut comment = false;
    for s in parent.children().filter(|s| s.offset() >= n.range().end) {
        let breaks = matches!(s.kind(), SyntaxKind::Space | SyntaxKind::Parbreak) && text[s.range()].contains('\n');
        if breaks {
            return (end, format!("\n{}", indent_at(text, n.offset()).unwrap_or_default()), String::new());
        }
        comment = s.kind() == SyntaxKind::LineComment;
        end = s.range().end;
    }
    if parent.parent().is_none() {
        return (end, "\n".into(), "\n".into()); // fin du fichier
    }
    (end, if comment { "\n".into() } else { String::new() }, String::new()) // `[Bonjour]` : juste avant le crochet
}

/// Espaces au début de la ligne, si rien d'autre ne précède cette position.
fn indent_at(text: &str, byte: usize) -> Option<String> {
    let line = &text[text[..byte].rfind('\n').map_or(0, |i| i + 1)..byte];
    line.chars().all(|c| c == ' ' || c == '\t').then(|| line.to_string())
}

fn spans_of(frame: &Frame, out: &mut Vec<Span>) {
    fn push(s: Span, out: &mut Vec<Span>) {
        if !s.is_detached() && out.last() != Some(&s) {
            out.push(s);
        }
    }
    for (_, item) in frame.items() {
        match item {
            FrameItem::Group(g) => spans_of(&g.frame, out),
            FrameItem::Text(t) => t.glyphs.iter().for_each(|g| push(g.span.0, out)),
            FrameItem::Shape(_, s) | FrameItem::Image(_, _, s) => push(*s, out),
            FrameItem::Link(..) | FrameItem::Tag(_) => {}
        }
    }
}

/// Empreinte de ce qu'on VOIT : sans les repères invisibles (une note en est un), ni la place du texte dans le fichier.
fn drawn(frame: &Frame) -> u64 {
    fn add(frame: &Frame, h: &mut DefaultHasher) {
        frame.size().hash(h);
        for (pos, item) in frame.items() {
            match item {
                FrameItem::Tag(_) => continue,
                FrameItem::Group(g) if !visible(&g.frame) => continue,
                _ => pos.hash(h),
            }
            match item {
                FrameItem::Group(g) => {
                    g.transform.hash(h);
                    g.clip.hash(h);
                    add(&g.frame, h);
                }
                FrameItem::Text(t) => {
                    (&t.text, t.size, &t.fill, &t.stroke, &t.font).hash(h);
                    for g in &t.glyphs {
                        (g.id, g.x_advance, g.x_offset, g.y_advance, g.y_offset).hash(h);
                    }
                }
                FrameItem::Shape(s, _) => s.hash(h),
                FrameItem::Image(i, size, _) => (i, size).hash(h),
                FrameItem::Link(_, size) => size.hash(h),
                FrameItem::Tag(_) => {}
            }
        }
    }
    let mut h = DefaultHasher::new();
    add(frame, &mut h);
    h.finish()
}

fn visible(frame: &Frame) -> bool {
    frame.items().any(|(_, i)| match i {
        FrameItem::Tag(_) => false,
        FrameItem::Group(g) => visible(&g.frame),
        _ => true,
    })
}
