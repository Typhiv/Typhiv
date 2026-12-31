//! A presentation seen as a list of slides: where each one starts and ends in the text, which ones do not fit on their
//! page, and how to reorder, hide, repeat or split them.
//!
//! The text is read with Typst's own parser, never with a search for `=`: a heading inside a comment or a code sample is
//! not a slide. When a place is not certain, nothing is changed and the reason is given.
use std::collections::HashMap;
use std::ops::Range;
use std::path::Path;

use serde::{Deserialize, Serialize};
use typst::layout::{Frame, FrameItem};
use typst::syntax::{ast, FileId, LinkedNode, Span, SyntaxKind, VirtualRoot};
use typst::World;
use typst_layout::PagedDocument;

use crate::engine::CompileRequest;
use crate::error::{Error, Result};
use crate::slides::PageMark;
use crate::world::{file_label, ProjectWorld};

/// First line of a hidden slide: the whole slide is a comment, one can also show it again by hand.
const HIDDEN: [&str; 3] = ["[diapositive cachée]", "[hidden slide]", "[ausgeblendete Folie]"];
const CONTINUED: [&str; 3] = ["(suite)", "(continued)", "(Fortsetzung)"];

fn lang_index(lang: &str) -> usize {
    match lang {
        "en" => 1,
        "de" => 2,
        _ => 0,
    }
}

/// How the content of a slide opens its page.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Opens {
    /// Level 1 heading.
    Heading,
    /// `#page(…)[…]`
    Page,
    /// `#pas-a-pas[= …]`
    Steps,
    /// Nothing: a page break has to come before it.
    Nothing,
}

/// A slide in the text (bytes). `from`..`body`: its page break and the comment above it, if any.
#[derive(Debug, Clone)]
pub(crate) struct Piece {
    pub from: usize,
    pub body: usize,
    pub to: usize,
    opens: Opens,
    pub hidden: bool,
    /// Contains a `#set`, `#show`… that the next slides depend on: the other slides cannot cross it.
    pub settings: bool,
    /// Definitions (`#let`) with their comments, which can be moved before the first slide without changing anything.
    pub defs: Vec<Range<usize>>,
    /// The slide ends its page itself.
    ends: bool,
    title: String,
}

/// How a function of the document makes its slide.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Kind {
    /// `page(…)[…]`, once.
    Page,
    /// `set page(…)`, or several pages.
    Own,
    /// Starts with a page break.
    Break,
    /// Ends with a page break.
    Ends,
}

/// Functions of the document that make a slide (`#let slide(title, body) = page(…)[…]`), by name.
pub type Makers = HashMap<String, Kind>;

/// Definitions of `#let` at the top of a file: name, and what it is worth.
fn definitions<'a>(root: &LinkedNode<'a>, text: &str) -> Vec<(String, LinkedNode<'a>)> {
    let mut out = vec![];
    for n in root.children().filter(|n| n.kind() == SyntaxKind::LetBinding) {
        let Some(value) = n.children().filter(|c| !is_blank(c.kind())).last() else { continue };
        let owner = if value.kind() == SyntaxKind::Closure { value.clone() } else { n.clone() };
        let Some(name) = owner.children().find(|c| c.kind() == SyntaxKind::Ident) else { continue };
        let Some(body) = owner.children().filter(|c| !is_blank(c.kind())).last() else { continue };
        out.push((text[name.range()].to_string(), body));
    }
    out
}

fn kind_of(body: &LinkedNode, text: &str, known: &Makers) -> Option<Kind> {
    let (mut pages, mut own) = (0, false);
    fn walk(n: &LinkedNode, text: &str, known: &Makers, pages: &mut usize, own: &mut bool) {
        match n.kind() {
            // A rule for the headings does not make a page by itself.
            SyntaxKind::ShowRule => return,
            SyntaxKind::SetRule => {
                *own |= n.children().find(|c| c.kind() == SyntaxKind::Ident).is_some_and(|c| &text[c.range()] == "page");
                return;
            }
            // Called later, or never: too uncertain.
            SyntaxKind::ForLoop | SyntaxKind::WhileLoop => {
                let mut inner = 0;
                n.children().for_each(|c| walk(&c, text, known, &mut inner, own));
                *own |= inner > 0;
                return;
            }
            SyntaxKind::FuncCall => match (callee(n, text), known.get(callee(n, text))) {
                ("page", _) | (_, Some(Kind::Page)) => *pages += 1,
                (_, Some(_)) => *own = true,
                _ => {}
            },
            _ => {}
        }
        n.children().for_each(|c| walk(&c, text, known, pages, own));
    }
    walk(body, text, known, &mut pages, &mut own);
    if own || pages > 1 {
        return Some(Kind::Own);
    }
    if pages == 1 {
        return Some(Kind::Page);
    }
    // `{ pagebreak(); … }`, `[ #pagebreak() … ]`: first or last thing done.
    let mut inside = body.clone();
    while let Some(c) = matches!(inside.kind(), SyntaxKind::CodeBlock | SyntaxKind::ContentBlock).then(|| inside.children().find(|c| matches!(c.kind(), SyntaxKind::Code | SyntaxKind::Markup))).flatten() {
        inside = c;
    }
    let done: Vec<LinkedNode> = inside.children().filter(|c| !is_blank(c.kind()) && !is_setting(c.kind())).collect();
    if done.len() > 1 && done.first().is_some_and(|c| callee(c, text) == "pagebreak") {
        Some(Kind::Break)
    } else if done.len() > 1 && done.last().is_some_and(|c| callee(c, text) == "pagebreak") {
        Some(Kind::Ends)
    } else {
        None
    }
}

/// Functions that make a slide: those of this text, and those of the project files it imports. `load`: text of a file, from its
/// path in the project.
pub(crate) fn makers(text: &str, file: &str, load: &dyn Fn(&str) -> Option<String>) -> Makers {
    fn read(text: &str, file: &str, load: &dyn Fn(&str) -> Option<String>, depth: usize, out: &mut Makers) {
        let root = typst_syntax::parse(text);
        let root = LinkedNode::new(&root);
        if depth < 4 {
            for n in root.children().filter(|n| n.kind() == SyntaxKind::ModuleImport) {
                let Some(path) = n.children().find_map(|c| Some(c.cast::<ast::Str>()?.get().to_string())).filter(|p| p.ends_with(".typ") && !p.starts_with('@')) else { continue };
                let path = join(file, &path);
                // Typhiv's own files make no slide (`diapo.typ` is known by name).
                if HELPERS.contains(&path.as_str()) || path.starts_with("schema/") {
                    continue;
                }
                if let Some(t) = load(&path) {
                    read(&t, &path, load, depth + 1, out);
                }
            }
        }
        // A function can call the ones defined before it.
        for (name, body) in definitions(&root, text) {
            match kind_of(&body, text, out) {
                Some(k) => { out.insert(name, k); }
                None => { out.remove(&name); }
            }
        }
    }
    let mut out = Makers::new();
    read(text, file, load, 0, &mut out);
    out
}

/// Path written in `file`, from the root of the project.
fn join(file: &str, path: &str) -> String {
    let mut parts: Vec<&str> = if path.starts_with('/') { vec![] } else { file.split('/').collect() };
    parts.pop();
    for p in path.split('/').filter(|p| !p.is_empty() && *p != ".") {
        if p == ".." { parts.pop(); } else { parts.push(p) }
    }
    parts.join("/")
}

pub(crate) const HELPERS: [&str; 5] = [crate::slides::DIAPO_FILE, crate::slides::VIDEO_FILE, crate::slides::SCHEMAS_FILE, crate::slides::CHARTS_FILE, crate::theme::FILE];

#[derive(Debug, Clone)]
pub(crate) struct Deck {
    pub pieces: Vec<Piece>,
    /// Level 1 headings open a slide.
    heads: bool,
    /// The document breaks its pages itself: a page that starts anywhere else is an overflow.
    sure: bool,
}

pub(crate) fn callee<'a>(node: &LinkedNode, text: &'a str) -> &'a str {
    if node.kind() == SyntaxKind::Ident {
        // `#ending`, defined by `#let ending = page[…]`.
        return &text[node.range()];
    }
    if node.kind() != SyntaxKind::FuncCall {
        return "";
    }
    // `#page(…)[…]` is a single call; `#counter(page).update(0)` is not `counter`.
    node.children().next().filter(|c| c.kind() == SyntaxKind::Ident).map_or("", |c| &text[c.range()])
}

pub(crate) fn is_steps(name: &str) -> bool {
    matches!(name, "pas-a-pas" | "step-by-step")
}

pub(crate) fn is_setting(kind: SyntaxKind) -> bool {
    matches!(kind, SyntaxKind::SetRule | SyntaxKind::ShowRule | SyntaxKind::LetBinding | SyntaxKind::ModuleImport)
}

/// Nothing drawn.
pub(crate) fn is_blank(kind: SyntaxKind) -> bool {
    matches!(kind, SyntaxKind::Space | SyntaxKind::Parbreak | SyntaxKind::LineComment | SyntaxKind::BlockComment | SyntaxKind::Hash | SyntaxKind::Semicolon)
}

pub(crate) fn is_title(node: &LinkedNode) -> bool {
    node.cast::<ast::Heading>().is_some_and(|h| h.depth().get() == 1)
}

pub(crate) fn find<'a>(node: &LinkedNode<'a>, ok: &dyn Fn(&LinkedNode) -> bool) -> Option<LinkedNode<'a>> {
    if ok(node) {
        return Some(node.clone());
    }
    node.children().find_map(|c| find(&c, ok))
}

/// Text of the brackets of a call: `#pas-a-pas[…]`.
pub(crate) fn bracket<'a>(call: &LinkedNode<'a>) -> Option<LinkedNode<'a>> {
    let args = call.children().find(|c| c.kind() == SyntaxKind::Args)?;
    let block = args.children().find(|c| c.kind() == SyntaxKind::ContentBlock)?;
    let found = block.children().find(|c| c.kind() == SyntaxKind::Markup);
    found
}

/// Heading without its `=` signs.
fn heading_text(node: &LinkedNode, text: &str) -> String {
    text[node.range()].trim_start_matches('=').trim().to_string()
}

fn hidden_inner(comment: &str) -> Option<&str> {
    let inner = comment.strip_prefix("/*")?.strip_suffix("*/")?;
    let (first, rest) = inner.split_once('\n').unwrap_or((inner, ""));
    HIDDEN.contains(&first.trim()).then_some(rest)
}

/// Title to show for a slide: its heading, otherwise its first words.
pub(crate) fn title_of(node: &LinkedNode, text: &str) -> Option<String> {
    if let Some(h) = find(node, &|n| n.kind() == SyntaxKind::Heading) {
        return Some(heading_text(&h, text));
    }
    // `#slide("My title")[…]`
    let named = find(node, &|n| n.kind() == SyntaxKind::FuncCall).and_then(|c| {
        let args = c.children().find(|c| c.kind() == SyntaxKind::Args)?;
        let first = args.children().find(|c| !is_blank(c.kind()) && !matches!(c.kind(), SyntaxKind::LeftParen | SyntaxKind::Named | SyntaxKind::Comma))?;
        Some(first.cast::<ast::Str>()?.get().to_string()).filter(|t| t.contains(char::is_alphabetic) && !t.contains(['/', '\\', '#']) && !t.contains(".png") && !t.contains(".jpg") && !t.contains(".svg"))
    });
    if named.is_some() {
        return named;
    }
    words_of(node, text)
}

/// First sentence written in it, bold and italics included.
pub(crate) fn words_of(node: &LinkedNode, text: &str) -> Option<String> {
    fn write(n: &LinkedNode, text: &str, out: &mut String) {
        match n.kind() {
            SyntaxKind::Text | SyntaxKind::SmartQuote | SyntaxKind::Shorthand => out.push_str(&text[n.range()]),
            SyntaxKind::Escape => out.push_str(text[n.range()].trim_start_matches('\\')),
            SyntaxKind::Space | SyntaxKind::Parbreak | SyntaxKind::Linebreak => out.push(' '),
            SyntaxKind::Strong | SyntaxKind::Emph | SyntaxKind::Markup => n.children().for_each(|c| write(&c, text, out)),
            _ => {}
        }
    }
    let read = |n: &LinkedNode| { let mut s = String::new(); write(n, text, &mut s); s.split_whitespace().collect::<Vec<_>>().join(" ") };
    let found = find(node, &|n| n.kind() == SyntaxKind::Markup && read(n).chars().any(char::is_alphanumeric))?;
    Some(read(&found))
}

/// How this node, first of its slide, opens a page.
fn opens_as(n: &LinkedNode, text: &str, heads: bool, makers: &Makers) -> (Opens, bool) {
    let name = callee(n, text);
    match makers.get(name) {
        Some(Kind::Page | Kind::Own) => return (Opens::Page, true),
        Some(Kind::Break) => return (Opens::Heading, false),
        Some(Kind::Ends) => return (Opens::Nothing, true),
        None => {}
    }
    if name == "page" {
        return (Opens::Page, true);
    }
    if heads && is_title(n) {
        return (Opens::Heading, false);
    }
    if is_steps(name) {
        if let Some(first) = bracket(n).and_then(|b| b.children().find(|c| !is_blank(c.kind()))) {
            if heads && is_title(&first) {
                return (Opens::Steps, false);
            }
            if !is_steps(callee(&first, text)) && opens_as(&first, text, false, makers).0 == Opens::Page {
                return (Opens::Page, true);
            }
        }
    }
    (Opens::Nothing, false)
}

pub(crate) fn split(text: &str, makers: &Makers) -> Deck {
    let root = typst_syntax::parse(text);
    let root = LinkedNode::new(&root);
    let nodes: Vec<LinkedNode> = root.children().collect();
    let breaks = nodes.iter().any(|n| callee(n, text) == "pagebreak");
    let rule = nodes.iter().any(|n| {
        let t = &text[n.range()];
        n.kind() == SyntaxKind::ShowRule && ((t.contains("heading") && t.contains("pagebreak")) || t.trim_end() == "show: theme")
    });
    let made = nodes.iter().any(|n| opens_as(n, text, false, makers).1 && callee(n, text) != "page");
    let heads = rule || !breaks;
    let sure = rule || breaks || made || nodes.iter().any(|n| callee(n, text) == "page" || is_steps(callee(n, text)));

    let mut pieces: Vec<Piece> = vec![];
    let mut hash = None;
    // Comments right above a slide go with it.
    let mut lead: Option<usize> = None;
    // The slide being read is complete (`#page(…)[…]`, hidden slide): what follows is another one.
    let mut closed = false;
    // Definitions between the slides: names, place.
    let mut lets: Vec<(usize, Vec<String>, Range<usize>)> = vec![];
    for n in &nodes {
        let r = n.range();
        let kind = n.kind();
        if kind == SyntaxKind::Hash {
            hash = Some(r.start);
            continue;
        }
        let start = hash.take().unwrap_or(r.start);
        let hidden = kind == SyntaxKind::BlockComment && hidden_inner(&text[r.clone()]).is_some();
        if is_blank(kind) && !hidden {
            match kind {
                SyntaxKind::LineComment => {
                    let line = text[..r.start].rfind('\n').map_or(0, |k| k + 1);
                    if text[line..r.start].trim().is_empty() { lead = lead.or(Some(r.start)) } else { lead = None }
                }
                SyntaxKind::Space => {}
                // The effects chosen for a slide stay with it, even after an empty line.
                SyntaxKind::Parbreak if lead.is_some_and(|l| text[l..r.start].lines().any(|x| crate::deck_look::read_line(x).is_some())) => {}
                _ => lead = None,
            }
            continue;
        }
        let from = lead.take().unwrap_or(start);
        let name = callee(n, text);
        let (opens, ends) = opens_as(n, text, heads, makers);
        let new = |from: usize, body: usize, opens: Opens| Piece { from, body, to: text.len(), opens, hidden, settings: false, defs: vec![], ends: false, title: String::new() };
        if hidden {
            pieces.push(new(from, start, Opens::Nothing));
            closed = true;
        } else if name == "pagebreak" {
            pieces.push(new(from, r.end, Opens::Nothing));
            closed = false;
        } else if opens != Opens::Nothing {
            // `#pagebreak()` then `= Title`: a single slide.
            match pieces.last_mut().filter(|p| !p.hidden && p.body > p.from && text[p.body..from].trim().is_empty() && p.opens == Opens::Nothing) {
                Some(p) => p.opens = opens,
                None => pieces.push(new(from, from, opens)),
            }
            closed = ends;
        } else if is_setting(kind) {
            // Before the first slide: the settings of the document.
            if let Some(p) = pieces.last_mut() {
                if kind == SyntaxKind::LetBinding {
                    lets.push((pieces.len() - 1, names_of(n, text), from..r.end));
                } else {
                    p.settings = true;
                }
            }
        } else if closed || pieces.is_empty() {
            pieces.push(new(from, from, Opens::Nothing));
            closed = false;
        }
        if ends && opens == Opens::Nothing {
            closed = true;
            if let Some(p) = pieces.last_mut() { p.ends = true }
        }
    }
    // A definition can be moved to the top if nothing before it uses this name, and if it does not depend on one that stays.
    if !lets.is_empty() {
        let mut words: Vec<(usize, &str)> = vec![];
        fn walk<'t>(n: &LinkedNode, text: &'t str, out: &mut Vec<(usize, &'t str)>) {
            if matches!(n.kind(), SyntaxKind::Ident | SyntaxKind::MathIdent) { out.push((n.offset(), &text[n.range()])) } else { n.children().for_each(|c| walk(&c, text, out)) }
        }
        walk(&root, text, &mut words);
        let mut stay: Vec<String> = vec![];
        for (k, names, range) in lets {
            let used = words.iter().any(|(at, w)| *at < range.start && names.iter().any(|n| n == w));
            let needs = words.iter().any(|(at, w)| range.contains(at) && stay.iter().any(|n| n == w));
            if used || needs || names.is_empty() {
                pieces[k].settings = true;
                stay.extend(names);
            } else {
                pieces[k].defs.push(range);
            }
        }
    }
    let ends: Vec<usize> = pieces.iter().skip(1).map(|p| p.from).chain([text.len()]).collect();
    for (p, end) in pieces.iter_mut().zip(ends) {
        p.to = end;
        let title = if p.hidden {
            let inner = hidden_inner(text[p.body..end].trim_end()).unwrap_or_default();
            title_of(&LinkedNode::new(&typst_syntax::parse(inner)), inner)
        } else {
            title_of(&LinkedNode::new(&typst_syntax::parse(&text[p.body..end])), &text[p.body..end])
        };
        p.title = title.unwrap_or_default().chars().take(120).collect();
    }
    Deck { pieces, heads, sure }
}

/// Names given by a `#let`.
fn names_of(node: &LinkedNode, text: &str) -> Vec<String> {
    if let Some(c) = node.children().find(|c| c.kind() == SyntaxKind::Closure) {
        return c.children().find(|c| c.kind() == SyntaxKind::Ident).map(|c| text[c.range()].to_string()).into_iter().collect();
    }
    let mut out = vec![];
    fn walk(n: &LinkedNode, text: &str, out: &mut Vec<String>) {
        if n.kind() == SyntaxKind::Ident { out.push(text[n.range()].to_string()) } else { n.children().for_each(|c| walk(&c, text, out)) }
    }
    for c in node.children().take_while(|c| c.kind() != SyntaxKind::Eq) {
        walk(&c, text, &mut out);
    }
    out
}

// ───────────────────────── pages ─────────────────────────

/// What a page draws, seen from the text: `from`..`to` in bytes, in `file`.
#[derive(Debug, Clone, Copy)]
struct Place {
    file: FileId,
    from: usize,
    to: usize,
    letters: usize,
    /// Letters too small to be read from the back of the room.
    small: usize,
}

struct Text {
    text: String,
    deck: Deck,
    makers: Makers,
    /// Settings and definitions: what they draw (footer, repeated element) says nothing about the slide.
    rules: Vec<Range<usize>>,
    /// Code at the top level: functions called, by name, loops, conditions (without a name).
    calls: Vec<(Range<usize>, String)>,
}

fn read(world: &dyn World, id: FileId) -> Option<Text> {
    let name = file_label(id);
    let folder = [crate::slides::SCHEMAS_DIR, "annotations"];
    if !matches!(id.root(), VirtualRoot::Project) || !name.ends_with(".typ") || HELPERS.contains(&name.as_str()) || folder.iter().any(|f| name.starts_with(&format!("{f}/"))) {
        return None;
    }
    let source = world.source(id).ok()?;
    let text = source.text().to_string();
    let root = LinkedNode::new(source.root());
    let mut rules = vec![];
    fn walk(n: &LinkedNode, out: &mut Vec<Range<usize>>) {
        if matches!(n.kind(), SyntaxKind::SetRule | SyntaxKind::ShowRule | SyntaxKind::LetBinding) {
            out.push(n.range());
        } else {
            n.children().for_each(|c| walk(&c, out));
        }
    }
    walk(&root, &mut rules);
    let mut calls = vec![];
    let mut code = false;
    for n in root.children() {
        if code {
            calls.push((n.range(), callee(&n, &text).to_string()));
        }
        code = n.kind() == SyntaxKind::Hash;
    }
    let makers = makers(&text, &name, &|path| {
        let id = typst::syntax::RootedPath::new(VirtualRoot::Project, typst::syntax::VirtualPath::new(path).ok()?).intern();
        Some(world.source(id).ok()?.text().to_string())
    });
    Some(Text { deck: split(&text, &makers), makers, text, rules, calls })
}

/// Smallest readable size: 13 pt on a 16:9 slide of Typst (473 pt high), what 15 pt is in PowerPoint.
const SMALL: f64 = 0.0275;
/// Fewer small letters than this: a source, a caption, a date.
const SMALL_LETTERS: usize = 80;

/// A page made to be projected, not a sheet of paper on its side.
fn projected(w: f64, h: f64) -> bool {
    let r = w / h.max(1.0);
    r > 1.2 && !(1.40..1.43).contains(&r)
}

struct Pages<'a> {
    world: &'a dyn World,
    texts: HashMap<FileId, Option<Text>>,
    places: Vec<Option<Place>>,
}

impl<'a> Pages<'a> {
    fn new(doc: &PagedDocument, world: &'a dyn World) -> Self {
        let mut out = Pages { world, texts: HashMap::new(), places: vec![] };
        for page in doc.pages() {
            let (w, h) = (page.frame.width().to_pt(), page.frame.height().to_pt());
            // The lines of a table that goes on belong to the whole table: the text says better where the page starts.
            let (mut words, mut shapes) = (None, None);
            if projected(w, h) {
                out.look(&page.frame, h, 1.0, &mut words, &mut shapes);
            }
            out.places.push(words.or(shapes));
        }
        out
    }

    fn look(&mut self, frame: &Frame, height: f64, scale: f64, words: &mut Option<Place>, shapes: &mut Option<Place>) {
        for (_, item) in frame.items() {
            match item {
                FrameItem::Group(g) => {
                    // Text inside a `scale(…)`: its real size on the screen.
                    let k = (g.transform.sx.get() * g.transform.sy.get() - g.transform.kx.get() * g.transform.ky.get()).abs().sqrt();
                    self.look(&g.frame, height, scale * k, words, shapes);
                }
                FrameItem::Text(t) => {
                    let letters = t.text.chars().filter(|c| c.is_alphabetic()).count();
                    let small = if t.size.to_pt() * scale < height * SMALL { letters } else { 0 };
                    for (n, g) in [(0, t.glyphs.first()), (letters, t.glyphs.last())] {
                        if let Some(g) = g {
                            self.add(g.span.0, g.span.1 as usize, n, if n > 0 { small } else { 0 }, words);
                        }
                    }
                }
                FrameItem::Shape(_, span) | FrameItem::Image(_, _, span) => self.add(*span, 0, 0, 0, shapes),
                _ => {}
            }
        }
    }

    fn add(&mut self, span: Span, offset: usize, letters: usize, small: usize, at: &mut Option<Place>) {
        let Some(id) = span.id() else { return };
        let world = self.world;
        let Some(t) = self.texts.entry(id).or_insert_with(|| read(world, id)) else { return };
        let Some(r) = typst::WorldExt::range(world, span) else { return };
        let pos = (r.start + offset).min(r.end);
        if t.rules.iter().any(|x| x.contains(&pos)) {
            return;
        }
        let p = at.get_or_insert(Place { file: id, from: pos, to: pos, letters: 0, small: 0 });
        if p.file == id {
            p.from = p.from.min(pos);
            p.to = p.to.max(pos);
            p.letters += letters;
            p.small += small;
        }
    }

    fn text(&self, id: FileId) -> Option<&Text> {
        self.texts.get(&id)?.as_ref()
    }

    fn piece(&self, p: &Place) -> Option<usize> {
        self.text(p.file)?.deck.pieces.iter().rposition(|x| !x.hidden && x.from <= p.from && p.from < x.to)
    }

    /// Page `i` only holds what did not fit on the previous one.
    fn spills(&self, i: usize) -> bool {
        let (Some(a), Some(b)) = (i.checked_sub(1).and_then(|k| self.places[k]), self.places[i]) else { return false };
        if a.file != b.file || a.to > b.from || self.piece(&a) != self.piece(&b) {
            return false;
        }
        let Some(t) = self.text(b.file).filter(|t| t.deck.sure) else { return false };
        // One call that makes several pages on purpose.
        if t.calls.iter().any(|(r, name)| r.contains(&b.from) && t.makers.get(name).is_some_and(|k| *k != Kind::Page)) {
            return false;
        }
        // A function of the document may make its own page (`#my-slide[…]`): only what is known is reported.
        !t.calls.iter().any(|(r, name)| r.contains(&b.from) && r.start > a.to && !KNOWN.contains(&name.as_str()) && !name.starts_with("schema-"))
    }
}

/// Functions that never open a page by themselves.
const KNOWN: [&str; 38] = [
    "align", "block", "box", "circle", "columns", "cbor", "emph", "enum", "figure", "footnote", "grid", "h", "highlight", "image", "line", "link", "list", "move", "pad", "par", "place", "quote",
    "raw", "rect", "scale", "square", "stack", "strike", "strong", "table", "text", "underline", "v", "video", "important-box", "pas-a-pas", "step-by-step", "graphique",
];

/// Marks the slides that do not fit: `overflow` on a page holding only the end of the previous one, `small` on a page
/// written too small. Nothing on an ordinary document.
pub(crate) fn mark_full(doc: &PagedDocument, world: &dyn World, marks: &mut [PageMark]) {
    let sizes = doc.pages().iter().map(|p| (p.frame.width().to_pt(), p.frame.height().to_pt()));
    if doc.pages().len() > 600 || !sizes.into_iter().any(|(w, h)| projected(w, h)) {
        return;
    }
    let pages = Pages::new(doc, world);
    for (i, m) in marks.iter_mut().enumerate() {
        let Some(p) = pages.places.get(i).copied().flatten() else { continue };
        if let (Some(t), Some(k)) = (pages.text(p.file), pages.piece(&p)) {
            let look = crate::deck_look::look_of(&t.text, &t.deck.pieces[k]);
            (m.enter, m.reveal) = (look.enter, look.reveal);
        }
        if pages.spills(i) {
            m.full = Some("overflow");
        } else if p.small >= SMALL_LETTERS && p.small * 3 > p.letters && pages.text(p.file).is_some_and(|t| t.deck.sure) {
            m.full = Some("small");
        }
    }
}

// ───────────────────────── reading, arranging ─────────────────────────

/// A slide shown by the slide sorter.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct DeckSlide {
    pub title: String,
    pub hidden: bool,
    /// See `Piece::settings`: the slides around cannot cross it.
    pub settings: bool,
    /// Page where it is complete (from 0), and number of pages. `None`: nothing drawn, or hidden.
    pub page: Option<usize>,
    pub pages: usize,
    /// Effects of this slide only (`None`: those of the whole presentation).
    pub enter: Option<&'static str>,
    pub reveal: Option<&'static str>,
    /// What can appear one after the other, in the order of the text.
    pub points: Vec<crate::deck_look::Point>,
    /// Why the order of appearance cannot be set here.
    pub why: Option<&'static str>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DeckView {
    pub file: String,
    /// Text that was read: the change is refused if the document is no longer the same.
    pub text: String,
    pub slides: Vec<DeckSlide>,
    /// Given back as is to `arrange`.
    pub makers: Makers,
}

/// Slides of the document last compiled, from the file that holds the most of them.
pub(crate) fn view(doc: &PagedDocument, world: &dyn World) -> Result<DeckView> {
    let pages = Pages::new(doc, world);
    let mut count: HashMap<FileId, usize> = HashMap::new();
    for p in pages.places.iter().flatten() {
        *count.entry(p.file).or_default() += 1;
    }
    let id = count.into_iter().max_by_key(|(id, n)| (*n, *id == world.main())).map(|x| x.0).ok_or_else(|| Error::msg("Aucune diapositive trouvée dans ce document."))?;
    let t = pages.text(id).ok_or_else(|| Error::msg("Aucune diapositive trouvée dans ce document."))?;
    let mut slides: Vec<DeckSlide> = t.deck.pieces.iter().map(|p| {
        let look = crate::deck_look::look_of(&t.text, p);
        let (points, why) = match crate::deck_look::points(&t.text, p, &t.makers) { Ok(x) => (x, None), Err(e) => (vec![], Some(e)) };
        DeckSlide { title: p.title.clone(), hidden: p.hidden, settings: p.settings, page: None, pages: 0, enter: look.enter, reveal: look.reveal, points, why }
    }).collect();
    for (i, p) in pages.places.iter().enumerate() {
        if let Some(s) = p.filter(|p| p.file == id).and_then(|p| pages.piece(&p)).and_then(|k| slides.get_mut(k)) {
            // Overflow: the first page tells more than the end alone.
            if s.page.is_none() || !pages.spills(i) {
                s.page = Some(i);
            }
            s.pages += 1;
        }
    }
    Ok(DeckView { file: file_label(id), text: t.text.clone(), slides, makers: t.makers.clone() })
}

/// A slide of the new order: `piece`, its place in the old one. Twice the same: it is repeated.
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct Slot {
    pub piece: usize,
    pub hidden: bool,
}

/// Without its `<labels>`: a repeated slide must not define them twice.
fn without_labels(s: &str) -> String {
    let mut cuts = vec![];
    fn walk(n: &LinkedNode, out: &mut Vec<Range<usize>>) {
        if n.kind() == SyntaxKind::Label { out.push(n.range()) } else { n.children().for_each(|c| walk(&c, out)) }
    }
    let root = typst_syntax::parse(s);
    walk(&LinkedNode::new(&root), &mut cuts);
    let mut out = s.to_string();
    for r in cuts.into_iter().rev() {
        let start = r.start - usize::from(out[..r.start].ends_with(' '));
        out.replace_range(start..r.end, "");
    }
    out
}

/// The definitions of the slides up to `last`, moved just before the first slide, in the same order.
fn hoist(text: &str, deck: &Deck, last: usize) -> String {
    let mut out = text.to_string();
    let mut taken = String::new();
    let defs: Vec<Range<usize>> = deck.pieces[..=last].iter().flat_map(|p| p.defs.iter().cloned()).collect();
    for r in &defs {
        taken += text[r.clone()].trim_end();
        taken.push('\n');
    }
    for r in defs.into_iter().rev() {
        let end = r.end + text[r.end..].len() - text[r.end..].trim_start_matches([' ', '\t', '\r']).len();
        let end = if text[end..].starts_with('\n') { end + 1 } else { r.end };
        out.replace_range(r.start..end, "");
    }
    out.insert_str(deck.pieces[0].from, &format!("{taken}\n"));
    out
}

/// The document with its slides in this order.
pub fn arrange(text: &str, order: &[Slot], makers: &Makers, lang: &str) -> Result<String> {
    let deck = split(text, makers);
    let pieces = &deck.pieces;
    let n = pieces.len();
    if order.iter().any(|s| s.piece >= n) || (0..n).any(|k| !order.iter().any(|s| s.piece == k)) {
        return Err(Error::msg("Le texte a changé entre-temps : rouvrez la fenêtre."));
    }
    if order.len() == n && order.iter().enumerate().all(|(k, s)| s.piece == k && s.hidden == pieces[k].hidden) {
        return Ok(text.to_string());
    }
    // Definitions between two slides (`#let stages = …`) that this order would cross: moved before the first slide.
    let crossed = |at: usize, s: &Slot| order[..at].iter().any(|x| x.piece > s.piece) || order[at + 1..].iter().any(|x| x.piece < s.piece) || s.hidden != pieces[s.piece].hidden;
    if let Some(last) = order.iter().enumerate().filter(|(at, s)| !pieces[s.piece].defs.is_empty() && crossed(*at, s)).map(|(_, s)| s.piece).max() {
        let moved = hoist(text, &deck, last);
        if split(&moved, makers).pieces.len() != n {
            return Err(Error::msg("Le texte a changé entre-temps : rouvrez la fenêtre."));
        }
        return arrange(&moved, order, makers, lang);
    }
    // A setting applies to what follows it: the same slides must stay before and after it.
    for (at, s) in order.iter().enumerate().filter(|(_, s)| pieces[s.piece].settings) {
        let moved = order[..at].iter().any(|x| x.piece > s.piece) || order[at + 1..].iter().any(|x| x.piece < s.piece);
        if moved || s.hidden != pieces[s.piece].hidden {
            return Err(Error::msg(format!("La diapositive « {} » contient un réglage (#set, #let…) dont les suivantes dépendent : elle ne peut pas être cachée, et les autres ne peuvent pas passer devant ou derrière elle.", pieces[s.piece].title)));
        }
    }
    let mut out = text[..pieces[0].from].to_string();
    if !out.is_empty() && !out.ends_with('\n') {
        out.push('\n');
    }
    let mut seen = vec![false; n];
    let mut before: Option<(Opens, bool)> = None;
    for s in order {
        let p = &pieces[s.piece];
        let raw = text[p.body..p.to].trim();
        // Comment above the slide, kept with it.
        let above = text[p.from..p.body].lines().take_while(|l| l.trim_start().starts_with("//")).collect::<Vec<_>>().join("\n");
        let written = text[p.from..p.body].lines().skip_while(|l| l.trim_start().starts_with("//")).collect::<Vec<_>>().join("\n");
        let mut body = if p.hidden { hidden_inner(raw).unwrap_or_default().trim().to_string() } else { raw.to_string() };
        if std::mem::replace(&mut seen[s.piece], true) {
            body = without_labels(&body);
        }
        let (inner, ends) = split_opens(&body, deck.heads, p, makers);
        if !out.is_empty() && !out.ends_with("\n\n") {
            out.push('\n');
        }
        if !above.is_empty() {
            out += &above;
            out.push('\n');
        }
        if s.hidden {
            let whole = format!("/* {}\n{body}\n*/", HIDDEN[lang_index(lang)]);
            // A stray `*/` in the slide would close the comment too early.
            let root = typst_syntax::parse(&whole);
            if root.children().len() != 1 || root.children().next().is_none_or(|c| c.kind() != SyntaxKind::BlockComment) {
                return Err(Error::msg("Une diapositive à cacher contient les signes « /* » ou « */ » : elle ne peut pas être cachée."));
            }
            out += &whole;
        } else {
            if let (Opens::Nothing, Some((last, ended))) = (inner, before) {
                // After `#page(…)[…]`, the page is already new.
                out += if last == Opens::Page || ended { "#pagebreak(weak: true)" } else if written.trim().is_empty() { "#pagebreak()" } else { written.trim() };
                out.push('\n');
            }
            out += &body;
            before = Some((inner, ends));
        }
        out.push('\n');
    }
    Ok(out)
}

/// How the text of a slide opens its page (a hidden slide is read again: it was only a comment).
fn split_opens(body: &str, heads: bool, p: &Piece, makers: &Makers) -> (Opens, bool) {
    if !p.hidden {
        return (p.opens, p.ends);
    }
    let root = typst_syntax::parse(body);
    let root = LinkedNode::new(&root);
    let Some(first) = root.children().find(|c| !is_blank(c.kind())) else { return (Opens::Nothing, false) };
    opens_as(&first, body, heads, makers)
}

// ───────────────────────── splitting ─────────────────────────

/// File to change, before and after.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Rewrite {
    pub file: String,
    pub before: String,
    pub after: String,
}

/// Splits the slide in two just before the block of text that contains `at`. `None`: a single block, nothing to split.
fn cut_text(text: &str, at: usize, makers: &Makers, lang: &str) -> Option<String> {
    let deck = split(text, makers);
    let p = deck.pieces.iter().rfind(|p| !p.hidden && p.from <= at && at < p.to)?;
    // Made by a function: the text alone does not say how to make a second one.
    if p.opens == Opens::Page || p.ends || find(&LinkedNode::new(&typst_syntax::parse(&text[p.body..p.to])), &|n| makers.contains_key(callee(n, &text[p.body..p.to]))).is_some() {
        return None;
    }
    let root = typst_syntax::parse(text);
    let root = LinkedNode::new(&root);
    let inside = |n: &LinkedNode| is_steps(callee(n, text)) && n.range().contains(&at) && n.offset() >= p.body;
    let steps = root.children().find(|n| inside(n));
    let (nodes, end): (Vec<LinkedNode>, usize) = match &steps {
        Some(s) => { let b = bracket(s)?; (b.children().collect(), b.range().end) }
        None => (root.children().filter(|n| n.offset() >= p.body && n.offset() < p.to).collect(), p.to),
    };
    // Places where one can cut: start of a paragraph, of a list item, of a figure…
    let item = |k: SyntaxKind| matches!(k, SyntaxKind::ListItem | SyntaxKind::EnumItem | SyntaxKind::TermItem | SyntaxKind::Heading);
    let (mut places, mut hash, mut gap, mut last): (Vec<(usize, SyntaxKind)>, _, _, _) = (vec![], None, true, SyntaxKind::Heading);
    let mut content = false;
    let mut title = None;
    for n in &nodes {
        let kind = n.kind();
        match kind {
            SyntaxKind::Hash => { hash = Some(n.offset()); continue }
            SyntaxKind::Parbreak => { gap = true; continue }
            _ if is_blank(kind) => continue,
            _ => {}
        }
        let start = hash.take().unwrap_or(n.offset());
        if is_title(n) && title.is_none() && !content {
            title = Some(heading_text(n, text));
        } else if !matches!(callee(n, text), "notes" | "speaker-notes" | "pagebreak") && !is_setting(kind) && kind != SyntaxKind::Label {
            let line = text[..start].rfind('\n').map_or(0, |k| k + 1);
            if content && text[line..start].trim().is_empty() && (gap || item(kind) || item(last) || matches!(callee(n, text), "apparait" | "appear")) {
                places.push((start, kind));
            }
            content = true;
        }
        gap = false;
        last = kind;
    }
    let (cut, kind) = *places.iter().rfind(|(s, _)| *s <= at)?;
    // A subtitle alone at the bottom goes with what it announces.
    let k = places.iter().position(|x| x.0 == cut)?;
    let cut = if k > 0 && places[k - 1].1 == SyntaxKind::Heading { places[k - 1].0 } else { cut };

    let title = title.or_else(|| {
        let h = root.children().find(|n| n.offset() >= p.body && n.offset() < cut && is_title(n))?;
        Some(heading_text(&h, text))
    });
    let word = CONTINUED[lang_index(lang)];
    let title = title.map(|t| if CONTINUED.iter().any(|c| t.ends_with(c)) { t } else { format!("{t} {word}") });
    let head = &text[..cut].trim_end();
    let mut tail = text[cut..].to_string();
    // Numbered list: the count goes on.
    if kind == SyntaxKind::EnumItem && tail.starts_with('+') {
        let mut number = 1;
        for n in nodes.iter().rev().filter(|n| n.offset() < cut && !is_blank(n.kind())) {
            let Some(e) = n.cast::<ast::EnumItem>() else { break };
            if let Some(k) = e.number() { number += k; break }
            number += 1;
        }
        if number > 1 {
            tail.replace_range(..1, &format!("{number}."));
        }
    }
    let line = title.map(|t| format!("= {t}\n\n")).unwrap_or_default();
    let own_page = deck.heads && !line.is_empty();
    let break_ = if own_page { "" } else { "#pagebreak()\n" };
    let Some(_) = steps else { return Some(format!("{head}\n\n{break_}{line}{tail}")) };
    // The steps of the second half start again at 1.
    let size = end - cut + (tail.len() - (text.len() - cut));
    let (second, rest) = tail.split_at(size);
    let steps_of = |s: &str| -> Vec<(Range<usize>, usize)> {
        ["#apparait(", "#appear("].iter().flat_map(|f| s.match_indices(f).map(|(i, m)| i + m.len())).filter_map(|i| {
            let digits = s[i..].chars().take_while(char::is_ascii_digit).count();
            Some((i..i + digits, s[i..i + digits].parse().ok()?))
        }).collect()
    };
    let done = steps_of(&text[p.body..cut]).iter().map(|x| x.1).max().unwrap_or(1);
    let mut second = second.to_string();
    let mut found = steps_of(&second);
    found.sort_by_key(|x| std::cmp::Reverse(x.0.start));
    for (r, k) in found {
        second.replace_range(r, &k.saturating_sub(done).max(1).to_string());
    }
    let title = line.trim_end();
    let title = if title.is_empty() { String::new() } else { format!("  {title}\n\n") };
    Some(format!("{head}\n]\n\n{break_}#pas-a-pas[\n{title}  {second}{rest}"))
}

/// "Split in two": the slide whose page `page` (from 0) holds what did not fit. Tried in memory, kept only if it fits better.
pub fn cut(req: &CompileRequest, page: usize, lang: &str) -> Result<Rewrite> {
    let compiled = |overlay: HashMap<String, String>| {
        let world = ProjectWorld::new(Path::new(&req.root), &req.main, overlay)?;
        let built = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| crate::engine::build(world, req))).map_err(|_| Error::msg("Le document ne compile pas."))?;
        Ok::<_, Error>((built.world, built.output.map_err(|_| Error::msg("Le document ne compile pas."))?))
    };
    let (world, doc) = compiled(req.overlay.clone())?;
    let pages = Pages::new(&doc, &world);
    if page >= pages.places.len() || !pages.spills(page) {
        return Err(Error::msg("Cette diapositive tient maintenant sur sa page."));
    }
    let at = pages.places[page].ok_or_else(|| Error::msg("Cette diapositive n'existe plus."))?;
    let slide = pages.piece(&at);
    // Pages that spill: in this slide, and in the whole document.
    let count = |p: &Pages| {
        let all: Vec<usize> = (0..p.places.len()).filter(|i| p.spills(*i)).collect();
        (all.iter().filter(|i| p.places[**i].is_some_and(|x| file_label(x.file) == file_label(at.file) && p.piece(&x) == slide)).count(), all.len())
    };
    let before = pages.text(at.file).map(|t| t.text.clone()).unwrap_or_default();
    let file = file_label(at.file);
    let known = pages.text(at.file).map(|t| t.makers.clone()).unwrap_or_default();
    let after = cut_text(&before, at.from, &known, lang).ok_or_else(|| Error::msg("Cette diapositive est faite d'un seul bloc : Typhiv ne sait pas où la couper. Raccourcissez-la ou coupez-la à la main."))?;
    let mut overlay = req.overlay.clone();
    overlay.insert(file.clone(), after.clone());
    let (own, all) = count(&pages);
    let fits = compiled(overlay).is_ok_and(|(w, d)| {
        let (own2, all2) = count(&Pages::new(&d, &w));
        own2 < own && all2 <= all
    });
    if !fits {
        return Err(Error::msg("Couper cette diapositive ne suffit pas : une image ou un tableau est plus grand que la page. Réduisez-le d'abord."));
    }
    Ok(Rewrite { file, before, after })
}

/// Settings at the start of the document, for the theme: end of these settings, and what they already define.
pub(crate) struct Head {
    pub end: usize,
    pub heads: bool,
    /// Names given to colours (`accent`, `fond`…).
    pub colours: Vec<String>,
}

pub(crate) fn head(text: &str, makers: &Makers) -> Option<Head> {
    let deck = split(text, makers);
    let end = deck.pieces.first()?.from;
    let root = typst_syntax::parse(&text[..end]);
    let root = LinkedNode::new(&root);
    let colours = root
        .children()
        .filter(|n| n.kind() == SyntaxKind::LetBinding)
        .filter_map(|n| {
            let (name, value) = text[n.range()].strip_prefix("let ")?.split_once('=')?;
            let value = value.trim();
            (value.starts_with("rgb(") || value.starts_with("luma(") || value.starts_with("oklch(")).then(|| name.trim().to_string())
        })
        .collect();
    // All the slides make their own page: a heading written inside one must not start another.
    let heads = deck.heads && deck.pieces.iter().any(|p| !p.hidden && p.opens != Opens::Page);
    Some(Head { end, heads, colours })
}
