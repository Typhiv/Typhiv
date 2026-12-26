//! Click in the preview: go back to where the user wrote what they see.
//!
//! Typst gives the place that *drew* the text. When it is inside a function (`#let song(…) = …`), that is
//! not where one wants to correct lyrics. Typst does not keep the chain of calls: we recover it by looking for
//! 1. where the displayed text (or the image name) is written in the project;
//! 2. otherwise, where the function or variable is used;
//!
//! and, if there are several places, the one whose neighbours on screen are also its neighbours in the code.
//! When in doubt, nothing is guessed: several places are returned, or none (the click then behaves as before).

use std::collections::{HashMap, HashSet};
use std::ops::Range;

use typst::foundations::Bytes;
use typst::layout::{Frame, FrameItem, Point};
use typst::visualize::{FillRule, ImageKind};
use typst::World;
use typst_syntax::{FileId, LinkedNode, Side, Source, Span, SyntaxKind, SyntaxNode};

use crate::world::{file_label, ProjectWorld};

/// A place in the project: file and position in bytes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) struct Place {
    pub file: FileId,
    pub offset: usize,
}

/// Beyond this, choosing from a list no longer helps.
const MAX_CHOICES: usize = 12;
/// Neighbours examined on each side, on the page.
const NEIGHBOURS: usize = 8;
/// Distance (in bytes) beyond which two places are unrelated.
const FAR: usize = 20_000;
/// A word found everywhere tells nothing: stop counting.
const MAX_FOUND: usize = 3000;

/// What is drawn on the page, in order.
struct Shown {
    text: String,
    image: Option<Bytes>,
    span: Span,
    /// Under the click: position (in bytes) of the character hit in `text`.
    hit: Option<usize>,
}

/// `jump`: the place given by Typst. Empty list: nothing better to offer than that place.
pub(crate) fn climb(world: &ProjectWorld, page: &Frame, click: Point, jump: Option<Place>) -> Vec<Place> {
    let texts = Texts::of(world);
    let inside = match jump {
        Some(at) => match texts.enclosing(at) {
            // Written directly in the document: it is already the right place.
            None if texts.get(at.file).is_some() => return vec![],
            found => found,
        },
        None => None,
    };
    let mut shown = vec![];
    collect(page, Some(click), &mut shown);
    // The last one drawn is on top. If Typst pointed at something else (a background, a line), its text is not concerned.
    let hit = shown.iter().rposition(|s| s.hit.is_some()).filter(|&i| match jump {
        Some(at) => texts.at_span(world, shown[i].span).is_some_and(|(id, r)| id == at.file && r.start <= at.offset && at.offset <= r.end),
        None => true,
    });
    let near = hit.map(|i| texts.neighbours(world, &shown, i)).unwrap_or_default();

    if let Some(i) = hit {
        let item = &shown[i];
        let (written, sure) = match &item.image {
            Some(data) => (texts.image_places(world, data), true),
            None => texts.text_places(&item.text, item.hit.unwrap_or(0)),
        };
        // A very short text ("1.", "A1") is found anywhere: the neighbours must confirm it.
        let best = choose(written, &near, sure);
        if !best.is_empty() {
            return best;
        }
    }
    if let (Some(at), Some(Some(name))) = (jump, inside) {
        return choose(texts.uses(&name, at.file), &near, true);
    }
    vec![]
}

fn collect(frame: &Frame, click: Option<Point>, out: &mut Vec<Shown>) {
    for (pos, item) in frame.items() {
        let at = click.map(|c| c - *pos);
        match item {
            FrameItem::Group(g) => {
                let inner = at
                    .filter(|p| g.clip.as_ref().is_none_or(|clip| clip.contains(FillRule::NonZero, *p)))
                    .and_then(|p| Some(p.transform_inf(g.transform.invert()?)));
                collect(&g.frame, inner, out);
            }
            FrameItem::Text(t) => {
                let mut hit = None;
                let mut span = t.glyphs.first().map_or(Span::detached(), |g| g.span.0);
                if let Some(p) = at.filter(|p| p.y.to_pt() <= 0.0 && p.y >= -t.size) {
                    let mut x = 0.0;
                    for g in &t.glyphs {
                        let w = g.x_advance.at(t.size).to_pt();
                        if p.x.to_pt() >= x && p.x.to_pt() <= x + w {
                            hit = Some(g.range().start);
                            span = g.span.0;
                            break;
                        }
                        x += w;
                    }
                }
                out.push(Shown { text: t.text.to_string(), image: None, span, hit });
            }
            FrameItem::Image(image, size, span) => {
                let over = at.is_some_and(|p| p.x.to_pt() >= 0.0 && p.y.to_pt() >= 0.0 && p.x <= size.x && p.y <= size.y);
                let data = match image.kind() {
                    ImageKind::Raster(r) => Some(r.data().clone()),
                    ImageKind::Svg(s) => Some(s.data().clone()),
                    ImageKind::Pdf(_) => None,
                };
                out.push(Shown { text: String::new(), image: data, span: *span, hit: over.then_some(0) });
            }
            _ => {}
        }
    }
}

/// The project's `.typ` files read by the document.
struct Texts {
    sources: Vec<Source>,
    plain: Vec<(String, Vec<u32>)>,
}

impl Texts {
    fn of(world: &ProjectWorld) -> Self {
        let sources: Vec<Source> = world
            .read_files()
            .iter()
            .filter(|f| f.ends_with(".typ"))
            .filter_map(|f| world.source(world.project_file(f)?).ok())
            .collect();
        let plain = sources.iter().map(|s| simplify(s.text(), false)).collect();
        Self { sources, plain }
    }

    fn get(&self, id: FileId) -> Option<&Source> {
        self.sources.iter().find(|s| s.id() == id)
    }

    /// File and range of the code that produced an element of the page.
    fn at_span(&self, world: &ProjectWorld, span: Span) -> Option<(FileId, Range<usize>)> {
        let id = span.id()?;
        Some((id, world.source(id).ok()?.find(span)?.range()))
    }

    /// `None`: the place is in the document itself. `Some(name)`: in the `#let name` definition (without a name if it
    /// defines several at once).
    fn enclosing(&self, at: Place) -> Option<Option<String>> {
        let leaf = LinkedNode::new(self.get(at.file)?.root()).leaf_at(at.offset, Side::After)?;
        enclosing_let(&leaf)
    }

    /// Places where this text is written (outside comments and names). Written in a `#let`: where this `#let` is used.
    fn find(&self, needle: &str, lower: bool, strings_only: bool) -> Vec<(Place, Option<String>)> {
        let mut out = vec![];
        if needle.is_empty() {
            return out;
        }
        for (i, source) in self.sources.iter().enumerate() {
            let lowered;
            let (text, map) = if lower {
                lowered = simplify(source.text(), true);
                &lowered
            } else {
                &self.plain[i]
            };
            let root = LinkedNode::new(source.root());
            for (at, _) in text.match_indices(needle) {
                let offset = map[at] as usize;
                let Some(leaf) = root.leaf_at(offset, Side::After) else { continue };
                let kind = leaf.kind();
                let named = matches!(kind, SyntaxKind::LineComment | SyntaxKind::BlockComment | SyntaxKind::Ident | SyntaxKind::MathIdent) || kind.is_keyword();
                if named || (strings_only && kind != SyntaxKind::Str) {
                    continue;
                }
                match enclosing_let(&leaf) {
                    None => out.push((Place { file: source.id(), offset }, None)),
                    Some(Some(name)) => out.push((Place { file: source.id(), offset }, Some(name))),
                    Some(None) => {}
                }
                if out.len() >= MAX_FOUND {
                    return out;
                }
            }
        }
        out
    }

    /// Replaces what is written in a `#let` with the places where this `#let` is used.
    fn follow(&self, found: Vec<(Place, Option<String>)>) -> Vec<Place> {
        let mut out = vec![];
        let mut seen = HashSet::new();
        for (place, name) in found {
            match name {
                None => out.push(place),
                Some(name) => self.uses_from(&name, place.file, &mut seen, &mut out),
            }
        }
        out
    }

    /// Places of the displayed text, at the clicked character, and whether the text is long enough to be recognised
    /// without its neighbours.
    fn text_places(&self, text: &str, hit: usize) -> (Vec<Place>, bool) {
        let clean = simplify(text, false).0;
        let needle = clean.trim();
        let letters = needle.chars().filter(|c| c.is_alphanumeric()).count();
        if letters < 2 {
            return (vec![], false);
        }
        let mut found = self.find(needle, false, false);
        if found.is_empty() {
            // Word split at the end of a line, then heading put in capitals by the layout.
            let shorter = needle.trim_end_matches(['-', '\u{ad}', '\u{2010}']);
            if shorter.len() < needle.len() {
                found = self.find(shorter, false, false);
            }
        }
        if found.is_empty() {
            found = self.find(simplify(needle, true).0.trim(), true, false);
        }
        // From the start of the passage to the clicked character.
        let lead = clean.len() - clean.trim_start().len();
        let before = simplify(text.get(..hit).unwrap_or(""), false).0.len().saturating_sub(lead);
        for (place, name) in &mut found {
            if name.is_none() {
                if let Some(s) = self.get(place.file) {
                    let moved = (place.offset + before).min(s.text().len());
                    if s.text().is_char_boundary(moved) && !s.text()[place.offset..moved].contains('\n') {
                        place.offset = moved;
                    }
                }
            }
        }
        (self.follow(found), letters >= 4)
    }

    /// Places where the name of this image is written.
    fn image_places(&self, world: &ProjectWorld, data: &Bytes) -> Vec<Place> {
        let mut out = vec![];
        for file in world.read_files() {
            let Some(id) = world.project_file(&file).filter(|_| !file.ends_with(".typ")) else { continue };
            if !world.file(id).is_ok_and(|b| b.len() == data.len() && b == *data) {
                continue;
            }
            let name = file.rsplit('/').next().unwrap_or(&file);
            let mut found = self.find(name, false, true);
            if found.is_empty() {
                // `photo("montagne")`, whose function adds ".jpg".
                let stem = name.rsplit_once('.').map_or(name, |(s, _)| s);
                found = self.find(&format!("\"{stem}\""), false, true);
            }
            out.extend(self.follow(found));
        }
        out
    }

    /// Places where a function or variable is used in the document, going up through the other `#let`s.
    fn uses(&self, name: &str, defined_in: FileId) -> Vec<Place> {
        let mut out = vec![];
        self.uses_from(name, defined_in, &mut HashSet::new(), &mut out);
        out
    }

    fn uses_from(&self, name: &str, defined_in: FileId, seen: &mut HashSet<(FileId, String)>, out: &mut Vec<Place>) {
        if !seen.insert((defined_in, name.to_string())) {
            return;
        }
        let label = file_label(defined_in);
        let module = label.rsplit('/').next().unwrap_or(&label).trim_end_matches(".typ");
        for source in &self.sources {
            if !source.text().contains(name) {
                continue;
            }
            let mut found = vec![];
            let mut other = false;
            walk(&LinkedNode::new(source.root()), &mut |leaf| {
                if !matches!(leaf.kind(), SyntaxKind::Ident | SyntaxKind::MathIdent) || leaf.leaf_text() != name {
                    return;
                }
                match role(leaf, module) {
                    Role::Use => found.push(leaf.clone()),
                    Role::Definition => other |= source.id() != defined_in,
                    Role::Other => {}
                }
            });
            if other {
                continue; // the same name, defined differently in this file
            }
            for leaf in found {
                if out.len() >= MAX_FOUND {
                    return;
                }
                match enclosing_let(&leaf) {
                    None => out.push(Place { file: source.id(), offset: leaf.offset() }),
                    Some(Some(outer)) => self.uses_from(&outer, source.id(), seen, out),
                    Some(None) => {}
                }
            }
        }
    }

    /// What surrounds the click on the page, with the places in the project where it is written.
    fn neighbours(&self, world: &ProjectWorld, shown: &[Shown], hit: usize) -> Vec<Neighbour> {
        let same = &shown[hit].text;
        let mut out = vec![];
        for before in [true, false] {
            let items: Box<dyn Iterator<Item = &Shown>> = if before { Box::new(shown[..hit].iter().rev()) } else { Box::new(shown[hit + 1..].iter()) };
            let useful = items.filter(|s| s.text != *same && s.text.chars().filter(|c| c.is_alphanumeric()).count() >= 4);
            for (rank, s) in useful.take(NEIGHBOURS).enumerate() {
                let mut places: Vec<Place> = self.find(simplify(&s.text, false).0.trim(), false, false).into_iter().filter(|(_, n)| n.is_none()).map(|(p, _)| p).collect();
                if let Some((file, r)) = self.at_span(world, s.span) {
                    let at = Place { file, offset: r.start };
                    if self.get(file).is_some() && self.enclosing(at).is_none() {
                        places.push(at);
                    }
                }
                if places.is_empty() {
                    continue;
                }
                let mut by_file: HashMap<FileId, Vec<usize>> = HashMap::new();
                for p in places {
                    by_file.entry(p.file).or_default().push(p.offset);
                }
                out.push(Neighbour { before, weight: 1.0 / (1.0 + rank as f64), by_file });
            }
        }
        out
    }
}

struct Neighbour {
    before: bool,
    weight: f64,
    by_file: HashMap<FileId, Vec<usize>>,
}

/// The place with the best surroundings; several if they tie; none if there are too many, or if `sure` is false and nothing confirms
/// it.
fn choose(mut places: Vec<Place>, near: &[Neighbour], sure: bool) -> Vec<Place> {
    places.sort_by_cached_key(|p| (file_label(p.file), p.offset));
    places.dedup();
    let nothing: f64 = near.iter().map(|n| n.weight * FAR as f64).sum();
    let cost = |p: &Place| -> f64 {
        near.iter()
            .map(|n| {
                let d = n.by_file.get(&p.file).and_then(|all| all.iter().map(|&o| {
                    let wrong_side = if n.before { o > p.offset } else { o < p.offset };
                    let d = o.abs_diff(p.offset);
                    if wrong_side { d * 2 + 60 } else { d }
                }).min());
                n.weight * d.unwrap_or(FAR).min(FAR) as f64
            })
            .sum()
    };
    let mut ranked: Vec<(f64, Place)> = places.into_iter().map(|p| (cost(&p), p)).collect();
    ranked.sort_by(|a, b| a.0.total_cmp(&b.0));
    let Some(&(first, best)) = ranked.first() else { return vec![] };
    let confirmed = first < nothing * 0.9;
    if !confirmed && !sure {
        return vec![];
    }
    let tied: Vec<Place> = ranked.iter().take_while(|(c, _)| *c <= first * 1.02 + 0.5).map(|(_, p)| *p).collect();
    match tied.len() {
        1 => vec![best],
        n if n <= MAX_CHOICES => tied,
        _ => vec![],
    }
}

/// Same text on screen and in the code: typographic apostrophes and quotes, non-breaking spaces, line breaks.
/// With, for each byte of the result, its position in the original text.
fn simplify(text: &str, lower: bool) -> (String, Vec<u32>) {
    let mut out = String::with_capacity(text.len());
    let mut map = Vec::with_capacity(text.len());
    let mut push = |s: &str, at: usize, out: &mut String| {
        out.push_str(s);
        map.extend(std::iter::repeat_n(at as u32, s.len()));
    };
    let mut buf = [0u8; 4];
    for (at, c) in text.char_indices() {
        match c {
            c if c.is_whitespace() => {
                if !out.ends_with(' ') {
                    push(" ", at, &mut out);
                }
            }
            '\u{2018}' | '\u{2019}' => push("'", at, &mut out),
            '\u{201c}' | '\u{201d}' | '\u{201e}' => push("\"", at, &mut out),
            '\u{2026}' => push("...", at, &mut out),
            c if lower => {
                for l in c.to_lowercase() {
                    push(l.encode_utf8(&mut buf), at, &mut out);
                }
            }
            c => push(c.encode_utf8(&mut buf), at, &mut out),
        }
    }
    (out, map)
}

fn walk<'a>(node: &LinkedNode<'a>, each: &mut impl FnMut(&LinkedNode<'a>)) {
    let mut leaf = true;
    for child in node.children() {
        leaf = false;
        walk(&child, each);
    }
    if leaf {
        each(node);
    }
}

enum Role {
    Use,
    Definition,
    Other,
}

/// Is this word the use of the name, its definition, or something else spelled the same?
fn role(leaf: &LinkedNode, module: &str) -> Role {
    let first = leaf.prev_sibling().is_none();
    let Some(parent) = leaf.parent() else { return Role::Other };
    match parent.kind() {
        SyntaxKind::LetBinding if !leaf.prev_sibling().is_some_and(|p| p.kind() == SyntaxKind::Eq) => return defined(parent),
        SyntaxKind::Closure if first => {
            return parent.parent().filter(|p| p.kind() == SyntaxKind::LetBinding).map_or(Role::Other, defined);
        }
        SyntaxKind::Params | SyntaxKind::Destructuring => return Role::Other,
        SyntaxKind::Named if first => return Role::Other,
        // `info.titre` is a field; `mise-en-page.titre` really is the function of the file mise-en-page.typ.
        SyntaxKind::FieldAccess if !first && !parent.children().next().is_some_and(|m| m.leaf_text() == module) => return Role::Other,
        _ => {}
    }
    // `#import` shows nothing; `#show: carnet` applies to everything: going there would not help.
    let mut up = Some(parent);
    while let Some(n) = up {
        if matches!(n.kind(), SyntaxKind::ModuleImport | SyntaxKind::ImportItems | SyntaxKind::ShowRule) || shadows(n, leaf.leaf_text()) {
            return Role::Other;
        }
        up = n.parent();
    }
    Role::Use
}

/// A `let` inside a block does not redefine the name for the whole file.
fn defined(binding: &LinkedNode) -> Role {
    if enclosing_let(binding).is_some() && !inside_let(binding) { Role::Definition } else { Role::Other }
}

fn inside_let(binding: &LinkedNode) -> bool {
    let mut up = binding.parent();
    while let Some(n) = up {
        if n.kind() == SyntaxKind::LetBinding {
            return true;
        }
        up = n.parent();
    }
    false
}

/// Does this name refer to something else here: a function parameter, a loop variable, a `let` of the same block?
fn shadows(around: &LinkedNode, name: &str) -> bool {
    let names = |n: &SyntaxNode| match n.kind() {
        SyntaxKind::Ident => n.leaf_text() == name,
        _ => n.children().find(|c| c.kind() == SyntaxKind::Ident).is_some_and(|c| c.leaf_text() == name),
    };
    match around.kind() {
        SyntaxKind::Closure => around.get().children().filter(|c| c.kind() == SyntaxKind::Params).flat_map(|p| p.children()).any(|p| {
            if p.kind() == SyntaxKind::Destructuring { p.children().any(names) } else { names(p) }
        }),
        SyntaxKind::ForLoop => around.get().children().take_while(|c| c.kind() != SyntaxKind::In).any(|p| {
            if p.kind() == SyntaxKind::Destructuring { p.children().any(names) } else { names(p) }
        }),
        // The content of a { } or [ ] block; not that of the file, whose `#let`s are the ones we look for.
        SyntaxKind::Code | SyntaxKind::Markup if around.parent().is_some() => around.get().children().filter(|c| c.kind() == SyntaxKind::LetBinding).any(|l| {
            l.children().any(|c| match c.kind() {
                SyntaxKind::Closure => c.children().next().is_some_and(names),
                SyntaxKind::Destructuring => c.children().any(names),
                _ => false,
            }) || l.children().find(|c| c.kind() == SyntaxKind::Ident).is_some_and(names)
        }),
        _ => false,
    }
}

/// The outermost `#let` around a place, if it defines something for the whole file (a `let` inside
/// a block of the document is part of the document).
fn enclosing_let(leaf: &LinkedNode) -> Option<Option<String>> {
    let mut found: Option<&LinkedNode> = None;
    let mut local = false;
    let mut up = Some(leaf);
    while let Some(n) = up {
        match n.kind() {
            SyntaxKind::LetBinding => {
                found = Some(n);
                local = false;
            }
            SyntaxKind::CodeBlock | SyntaxKind::ContentBlock | SyntaxKind::Closure => local = true,
            _ => {}
        }
        up = n.parent();
    }
    let binding = found.filter(|_| !local)?;
    Some(binding.children().find_map(|c| match c.kind() {
        SyntaxKind::Ident => Some(c.leaf_text().to_string()),
        SyntaxKind::Closure => c.children().find(|n| n.kind() == SyntaxKind::Ident).map(|n| n.leaf_text().to_string()),
        _ => None,
    }))
}
