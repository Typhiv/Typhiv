//! Speaker note added from the presenter screen: where to write it in the document?
//!
//! `note_spots` offers places based on what is drawn on the slide; `note_fits` tries one of them in
//! memory. It is kept only if the note lands on the right slide and if NO page changes its look.
//! Nothing is written here: the interface writes the chosen place (src/actions/notes.ts).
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

/// A possible place: `before` + `#notes[…]` + `after` is inserted at position `at` (UTF-16, as in the editor).
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct NoteSpot {
    pub file: String,
    pub at: usize,
    pub before: String,
    pub after: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct NoteSpots {
    /// The slide already has a note from the project: that is the one to change.
    pub note: Option<NotePlace>,
    pub spots: Vec<NoteSpot>,
}

const MOST: usize = 12;

fn compiled(req: &CompileRequest, changed: HashMap<String, String>) -> Result<(ProjectWorld, PagedDocument)> {
    let mut overlay = req.overlay.clone();
    overlay.extend(changed);
    let root = Path::new(&req.root);
    if !root.join(DIAPO_FILE).exists() {
        overlay.entry(DIAPO_FILE.into()).or_insert_with(|| DIAPO_TYP.into()); // it will be added to the project with the note
    }
    let world = ProjectWorld::new(root, &req.main, overlay)?;
    let built = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| crate::engine::build(world, req)))
        .map_err(|_| Error::msg("Le document ne compile pas."))?;
    let doc = built.output.map_err(|_| Error::msg("Le document ne compile pas."))?;
    Ok((built.world, doc))
}

/// Places where to write the note of pages `first` to `last` (from 0, a single slide), from the simplest to the least simple.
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
    // The last element of the page first: a note placed after it cannot separate anything.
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
        // From the outermost (the document) to the innermost (the content of `#diapo[…]`).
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

/// Result of a trial: "ok", "error" (the text does not compile) or "moved" (a page changes, or the note lands elsewhere).
/// `wanted`: the slide must have a note after the trial (false when erasing it).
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

/// After this element, at the end of its line: never in the middle of a sentence.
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
        return (end, "\n".into(), "\n".into()); // end of the file
    }
    (end, if comment { "\n".into() } else { String::new() }, String::new()) // `[Bonjour]`: right before the bracket
}

/// Spaces at the start of the line, if nothing else precedes this position.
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

/// Fingerprint of what is SEEN: without the invisible marks (a note is one), nor the place of the text in the file.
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
