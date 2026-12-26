//! Settings of one slide, made in the slide sorter: its own effects, and the order in which its content appears.
//!
//! The effects are a comment above the slide (`// transition : fondu, points : balayage`): it follows the slide when it is
//! moved, changes nothing in the document, and can be edited by hand. The order uses `#pas-a-pas` and `#apparait(k)` of
//! `diapo.typ`, as if written by hand.
use std::ops::Range;
use std::path::Path;

use serde::{Deserialize, Serialize};
use typst::syntax::{ast, LinkedNode, SyntaxKind};

use crate::deck::{arrange, bracket, callee, find, is_blank, is_setting, is_steps, split, words_of, Kind, Makers, Piece, Rewrite, Slot};
use crate::error::{Error, Result};
use crate::slides::{outdated_diapo, DIAPO_FILE, DIAPO_TYP};

// ───────────────────────── effects ─────────────────────────

/// Name in the interface (transitions.ts), then in the text: French, English, German.
const EFFECTS: [[&str; 4]; 5] = [
    ["none", "aucun", "none", "ohne"],
    ["fade", "fondu", "fade", "überblenden"],
    ["slide", "glissement", "slide", "schieben"],
    ["wipe", "balayage", "wipe", "wischen"],
    ["zoom", "zoom", "zoom", "zoom"],
];
/// Name of the two settings, in the three languages.
const ENTER: [&str; 3] = ["transition", "transition", "übergang"];
const REVEAL: [&str; 3] = ["points", "points", "punkte"];

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Look {
    /// When the slide arrives.
    pub enter: Option<&'static str>,
    /// When its points appear.
    pub reveal: Option<&'static str>,
}

fn effect(word: &str) -> Option<&'static str> {
    let w = word.trim().to_lowercase();
    EFFECTS.iter().find(|e| e.contains(&w.as_str())).map(|e| e[0])
}

/// Reads `// transition : fondu, points : balayage`. `None`: an ordinary comment.
pub(crate) fn read_line(line: &str) -> Option<Look> {
    let mut look = Look::default();
    for part in line.trim().strip_prefix("//")?.split(',') {
        let (key, value) = part.split_once(':')?;
        let (key, value) = (key.trim().to_lowercase(), effect(value)?);
        if ENTER.contains(&key.as_str()) {
            look.enter = Some(value);
        } else if REVEAL.contains(&key.as_str()) {
            look.reveal = Some(value);
        } else {
            return None;
        }
    }
    Some(look)
}

fn write_line(look: Look, lang: &str) -> Option<String> {
    let l = match lang { "en" => 1, "de" => 2, _ => 0 };
    let colon = if l == 0 { " :" } else { ":" };
    let word = |id: &str| EFFECTS.iter().find(|e| e[0] == id).map_or("", |e| e[l + 1]);
    let parts: Vec<String> = [(ENTER[l], look.enter), (REVEAL[l], look.reveal)].into_iter().filter_map(|(k, v)| Some(format!("{k}{colon} {}", word(v?)))).collect();
    (!parts.is_empty()).then(|| format!("// {}", parts.join(", ")))
}

/// Comments above a slide.
fn above(text: &str, p: &Piece) -> Range<usize> {
    let mut end = p.from;
    for l in text[p.from..p.to].split_inclusive('\n') {
        if !l.trim().is_empty() && !l.trim_start().starts_with("//") {
            break;
        }
        end += l.len();
    }
    p.from..end
}

pub(crate) fn look_of(text: &str, p: &Piece) -> Look {
    text[above(text, p)].lines().filter_map(read_line).last().unwrap_or_default()
}

fn set_look(text: &str, p: &Piece, look: Look, lang: &str) -> String {
    let r = above(text, p);
    let mut kept: String = text[r.clone()].split_inclusive('\n').filter(|l| read_line(l).is_none()).collect();
    if let Some(line) = write_line(look, lang) {
        kept = kept.trim_end().to_string();
        if !kept.is_empty() {
            kept.push('\n');
        }
        kept += &line;
        kept.push('\n');
    }
    format!("{}{kept}{}", &text[..r.start], &text[r.end..])
}

// ───────────────────────── order of appearance ─────────────────────────

/// Something that can appear on its own.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Point {
    /// Its first words; empty if it has none.
    pub title: String,
    /// What it is, when nothing is written in it: `image`, `video`, `table`, `chart`, `formula`, `drawing`.
    pub kind: Option<&'static str>,
    /// 1: there from the start.
    pub step: usize,
}

struct Block {
    range: Range<usize>,
    /// Inside `{ … }` or the arguments of a function: written without `#`.
    code: bool,
    step: usize,
    /// Already in `#apparait(k)[…]`: place of `k`, and what appears.
    wrapped: Option<(Range<usize>, Range<usize>)>,
    title: String,
    kind: Option<&'static str>,
}

fn is_appear(name: &str) -> bool {
    matches!(name, "apparait" | "appear")
}

/// Draws nothing, or only makes room.
fn is_silent(n: &LinkedNode, text: &str) -> bool {
    let name = callee(n, text);
    matches!(name, "notes" | "speaker-notes" | "metadata" | "pagebreak" | "colbreak" | "v" | "h" | "linebreak" | "parbreak" | "state" | "counter")
        || is_setting(n.kind())
        || (n.kind() == SyntaxKind::FuncCall && n.children().next().is_some_and(|c| c.kind() == SyntaxKind::FieldAccess && (text[c.range()].ends_with(".update") || text[c.range()].ends_with(".step"))))
}

fn name_block(n: Range<usize>, code: bool, text: &str) -> (String, Option<&'static str>) {
    let s = &text[n];
    let root = if code { typst_syntax::parse_code(s) } else { typst_syntax::parse(s) };
    let node = LinkedNode::new(&root);
    // In a loop, a word or two is only a piece of what it writes ("km").
    let looped = |n: &LinkedNode| matches!(n.kind(), SyntaxKind::ForLoop | SyntaxKind::WhileLoop);
    let least = if find(&node, &looped).is_some() { 4 } else { 1 };
    let words = words_of(&node, s).filter(|t| t.chars().filter(|c| c.is_alphanumeric()).count() >= least);
    if let Some(t) = words {
        return (t.trim_start_matches(['•', '-', '–', ' ']).chars().take(90).collect(), None);
    }
    let uses = |names: &[&str]| find(&node, &|n| n.kind() == SyntaxKind::FuncCall && names.contains(&callee(n, s))).is_some();
    let kind = if uses(&["video"]) {
        "video"
    } else if uses(&["image", "img"]) {
        "image"
    } else if uses(&["table"]) {
        "table"
    } else if uses(&["graphique"]) {
        "chart"
    } else if find(&node, &|n| n.kind() == SyntaxKind::Equation).is_some() {
        "formula"
    } else {
        "drawing"
    };
    (String::new(), Some(kind))
}

/// `#apparait(2)[…]`, `apparait(2, …)`. `Err`: the step is computed.
fn appear<'a>(call: &LinkedNode<'a>, text: &str) -> Option<std::result::Result<(usize, Range<usize>, Range<usize>), ()>> {
    if !is_appear(callee(call, text)) || call.kind() != SyntaxKind::FuncCall {
        return None;
    }
    let read = || {
        let args = call.children().find(|c| c.kind() == SyntaxKind::Args)?;
        let mut given = args.children().filter(|c| !is_blank(c.kind()) && !matches!(c.kind(), SyntaxKind::LeftParen | SyntaxKind::RightParen | SyntaxKind::Comma));
        let k = given.next()?;
        let step = usize::try_from(k.cast::<ast::Int>()?.get()).ok()?.max(1);
        Some((step, k.range(), given.next()?.range()))
    };
    Some(read().ok_or(()))
}

/// Blocks inside a call, when it holds several: the points of a list in `#align(center)[…]`, the cells of a grid…
fn inside(call: &LinkedNode, text: &str) -> Option<Vec<Block>> {
    if call.kind() != SyntaxKind::FuncCall || is_appear(callee(call, text)) {
        return None;
    }
    let args = call.children().find(|c| c.kind() == SyntaxKind::Args)?;
    let content = |n: &LinkedNode| matches!(n.kind(), SyntaxKind::ContentBlock | SyntaxKind::FuncCall | SyntaxKind::ForLoop | SyntaxKind::WhileLoop | SyntaxKind::Conditional) && !is_silent(n, text);
    let worth = |b: &Vec<Block>| b.len() > 1 || b.iter().any(|x| x.wrapped.is_some());
    if matches!(callee(call, text), "grid" | "stack") {
        let cells: Vec<LinkedNode> = args.children().filter(|c| content(c)).collect();
        let found: Vec<Block> = cells.iter().flat_map(|c| in_code(c, text)).collect();
        return worth(&found).then_some(found);
    }
    if let Some(body) = args.children().filter(|c| c.kind() == SyntaxKind::CodeBlock).last() {
        let code = body.children().find(|c| c.kind() == SyntaxKind::Code)?;
        let found: Vec<Block> = code.children().filter(|c| content(c)).flat_map(|c| in_code(&c, text)).collect();
        return worth(&found).then_some(found);
    }
    let body = args.children().filter(|c| c.kind() == SyntaxKind::ContentBlock).last()?;
    let markup = body.children().find(|c| c.kind() == SyntaxKind::Markup)?;
    let nodes: Vec<LinkedNode> = markup.children().collect();
    let found = blocks(&nodes, text);
    worth(&found).then_some(found)
}

fn in_code(n: &LinkedNode, text: &str) -> Vec<Block> {
    if let Some(found) = inside(n, text) {
        return found;
    }
    vec![one(n.range(), true, n, text)]
}

fn one(range: Range<usize>, code: bool, n: &LinkedNode, text: &str) -> Block {
    match appear(n, text) {
        Some(Ok((step, at, inner))) => {
            let (title, kind) = name_block(inner.clone(), true, text);
            Block { title, kind, range, code, step, wrapped: Some((at, inner)) }
        }
        _ => {
            let (title, kind) = name_block(range.clone(), code, text);
            Block { title, kind, range, code, step: 1, wrapped: None }
        }
    }
}

/// Paragraphs, list items, images, boxes… of a text, in order.
fn blocks(nodes: &[LinkedNode], text: &str) -> Vec<Block> {
    let item = |k: SyntaxKind| matches!(k, SyntaxKind::ListItem | SyntaxKind::EnumItem | SyntaxKind::TermItem | SyntaxKind::Heading);
    let call = |n: &LinkedNode| matches!(n.kind(), SyntaxKind::FuncCall | SyntaxKind::Ident | SyntaxKind::ForLoop | SyntaxKind::WhileLoop | SyntaxKind::Conditional);
    // Nodes of each block, and where it starts (`#` included).
    let mut found: Vec<(usize, Vec<&LinkedNode>)> = vec![];
    let (mut hash, mut gap) = (None, true);
    for n in nodes {
        match n.kind() {
            SyntaxKind::Hash => { hash = Some(n.offset()); continue }
            SyntaxKind::Parbreak => { gap = true; continue }
            k if is_blank(k) => continue,
            _ => {}
        }
        let start = hash.take().unwrap_or(n.offset());
        if is_silent(n, text) {
            gap = true;
            continue;
        }
        let line = text[..start].rfind('\n').map_or(0, |k| k + 1).max(nodes[0].offset());
        let opens = text[line..start].trim().is_empty();
        let new = gap || match found.last().and_then(|b| b.1.last().map(|l| (&b.1, *l))) {
            None => true,
            Some((all, last)) => item(n.kind()) || item(last.kind()) || is_appear(callee(n, text)) || is_appear(callee(last, text)) || (opens && all.iter().all(|x| call(x))),
        };
        if new { found.push((start, vec![n])) } else if let Some(b) = found.last_mut() { b.1.push(n) }
        gap = false;
    }
    let mut out = vec![];
    for (start, list) in found {
        if let [n] = list[..] {
            if let Some(inner) = inside(n, text) {
                out.extend(inner);
                continue;
            }
            out.push(one(start..n.range().end, false, n, text));
        } else if let Some(last) = list.last() {
            let range = start..start + text[start..last.range().end].trim_end().len();
            let (title, kind) = name_block(range.clone(), false, text);
            out.push(Block { title, kind, range, code: false, step: 1, wrapped: None });
        }
    }
    out
}

struct Layout {
    blocks: Vec<Block>,
    /// The whole slide, to put into `#pas-a-pas[…]`. `None`: already done.
    whole: Option<Range<usize>>,
    /// Made by a `page(…)`: needs the current `diapo.typ`.
    page: bool,
}

const WHY_SETTINGS: &str = "Cette diapositive contient un réglage (#set, #let…) ou une étiquette : l'ordre d'apparition se règle dans le texte.";
const WHY_CODE: &str = "L'apparition de cette diapositive est déjà écrite dans le code : elle se change dans le texte.";
const WHY_MADE: &str = "Cette diapositive est faite par une fonction que Typhiv ne sait pas découper en étapes.";
const WHY_EMPTY: &str = "Rien à faire apparaître dans cette diapositive.";
const WHY_HIDDEN: &str = "Montrez d'abord cette diapositive pour régler ses points.";

fn layout(text: &str, p: &Piece, makers: &Makers) -> std::result::Result<Layout, &'static str> {
    if p.hidden {
        return Err(WHY_HIDDEN);
    }
    let root = typst_syntax::parse(text);
    let root = LinkedNode::new(&root);
    let mut nodes: Vec<LinkedNode> = root.children().filter(|n| n.offset() >= p.body && n.offset() < p.to).collect();
    let (mut whole, mut steps) = (None, false);
    let real = |nodes: &[LinkedNode]| nodes.iter().position(|n| !is_blank(n.kind()));
    let mut first = real(&nodes).ok_or(WHY_EMPTY)?;
    if is_steps(callee(&nodes[first], text)) {
        // Content written after the block goes to another page: an unusual slide.
        if nodes[first + 1..].iter().any(|n| !is_blank(n.kind()) && !is_silent(n, text)) {
            return Err(WHY_CODE);
        }
        nodes = bracket(&nodes[first]).ok_or(WHY_CODE)?.children().collect();
        steps = true;
        first = real(&nodes).ok_or(WHY_EMPTY)?;
    }
    let maker = |n: &LinkedNode| makers.get(callee(n, text)).copied().or((callee(n, text) == "page").then_some(Kind::Page));
    let mut page = false;
    match maker(&nodes[first]) {
        Some(Kind::Page) => {
            page = true;
            let call = nodes[first].clone();
            if !steps {
                whole = Some(first.checked_sub(1).filter(|k| nodes[*k].kind() == SyntaxKind::Hash).map_or(call.offset(), |k| nodes[k].offset())..call.range().end);
            }
            let args: Vec<LinkedNode> = call.children().find(|c| c.kind() == SyntaxKind::Args).map(|a| a.children().filter(|c| c.kind() == SyntaxKind::ContentBlock).collect()).unwrap_or_default();
            // `#slide[Title][content]`: the title is always there.
            nodes = args.iter().skip(usize::from(args.len() > 1)).filter_map(|c| c.children().find(|m| m.kind() == SyntaxKind::Markup)).flat_map(|m| m.children().collect::<Vec<_>>()).collect();
        }
        Some(_) => return Err(WHY_MADE),
        None => {
            if nodes.iter().any(|n| maker(n).is_some()) {
                return Err(WHY_MADE);
            }
            if !steps {
                let start = nodes[first].offset();
                let end = nodes.iter().rfind(|n| !is_blank(n.kind())).map_or(start, |n| n.range().end);
                whole = Some(start..start + text[start..end].trim_end().len());
                if nodes.iter().any(|n| is_setting(n.kind())) {
                    return Err(WHY_SETTINGS);
                }
            }
        }
    }
    if let Some(r) = &whole {
        let label = |n: &LinkedNode| n.kind() == SyntaxKind::Label;
        if root.children().filter(|n| r.contains(&n.offset())).any(|n| find(&n, &label).is_some()) {
            return Err(WHY_SETTINGS);
        }
    }
    // The title of the slide does not appear: it is the slide.
    let title = real(&nodes).filter(|k| nodes[*k].kind() == SyntaxKind::Heading);
    let blocks = blocks(&nodes[title.map_or(0, |k| k + 1)..], text);
    if blocks.is_empty() {
        return Err(WHY_EMPTY);
    }
    // `#apparait` elsewhere (in a loop, inside a sentence, computed step): both orders would get mixed up.
    let mut all = 0;
    fn count(n: &LinkedNode, text: &str, all: &mut usize) {
        *all += usize::from(n.kind() == SyntaxKind::FuncCall && is_appear(callee(n, text)));
        n.children().for_each(|c| count(&c, text, all));
    }
    root.children().filter(|n| n.offset() >= p.body && n.offset() < p.to).for_each(|n| count(&n, text, &mut all));
    if all != blocks.iter().filter(|b| b.wrapped.is_some()).count() {
        return Err(WHY_CODE);
    }
    Ok(Layout { blocks, whole, page })
}

pub(crate) fn points(text: &str, p: &Piece, makers: &Makers) -> std::result::Result<Vec<Point>, &'static str> {
    Ok(layout(text, p, makers)?.blocks.into_iter().map(|b| Point { title: b.title, kind: b.kind, step: b.step }).collect())
}

/// This block, appearing at step `k`.
fn written(text: &str, b: &Block, k: usize) -> Vec<(Range<usize>, String)> {
    let is_brackets = |s: &str| s.starts_with('[') && s.ends_with(']');
    if let Some((at, inner)) = &b.wrapped {
        if k > 1 {
            return vec![(at.clone(), k.to_string())];
        }
        let s = &text[inner.clone()];
        let s = match (b.code, is_brackets(s)) {
            (true, _) => s.to_string(),
            (false, true) => s[1..s.len() - 1].trim().to_string(),
            (false, false) => format!("#{s}"),
        };
        return vec![(b.range.clone(), s)];
    }
    if k <= 1 {
        return vec![];
    }
    let s = &text[b.range.clone()];
    let new = if b.code {
        if is_brackets(s) { format!("apparait({k}){s}") } else { format!("apparait({k}, {s})") }
    } else if s.contains('\n') || s.contains("//") {
        // The lines keep their indentation: a sub-list depends on it.
        let line = text[..b.range.start].rfind('\n').map_or(0, |x| x + 1);
        let pad: String = text[line..b.range.start].chars().map(|c| if c == '\t' { '\t' } else { ' ' }).collect();
        format!("#apparait({k})[\n{pad}{s}\n{pad}]")
    } else {
        format!("#apparait({k})[{s}]")
    };
    vec![(b.range.clone(), new)]
}

/// Steps without a gap: 1, 3, 3, 7 → 1, 2, 2, 3.
fn ranks(steps: &[usize]) -> Vec<usize> {
    let mut seen: Vec<usize> = steps.iter().copied().filter(|k| *k > 1).collect();
    seen.sort_unstable();
    seen.dedup();
    steps.iter().map(|k| seen.iter().position(|x| x == k).map_or(1, |i| i + 2)).collect()
}

/// A numbered list of which an item appears on its own is no longer a single list: each `+` gets its number.
fn numbered(text: &str, blocks: &[Block]) -> String {
    let (mut out, mut n, mut places) = (text.to_string(), 0, vec![]);
    for b in blocks.iter().filter(|b| !b.code) {
        let at = b.wrapped.as_ref().map_or(b.range.start, |(_, r)| r.start + 1);
        let at = at + text[at..].len() - text[at..].trim_start().len();
        let s = &text[at..];
        let digits = s.chars().take_while(char::is_ascii_digit).count();
        if s.starts_with("+ ") {
            n += 1;
            places.push((at, n));
        } else if digits > 0 && s[digits..].starts_with(". ") {
            n = s[..digits].parse().unwrap_or(0);
        } else {
            n = 0;
        }
    }
    for (at, n) in places.into_iter().rev() {
        out.replace_range(at..at + 1, &format!("{n}."));
    }
    out
}

/// True: the slide needs `diapo.typ`; `.1`: in its current version.
fn set_steps(text: &str, piece: usize, makers: &Makers, steps: &[usize]) -> Result<(String, bool, bool)> {
    let gone = || Error::msg("Le texte a changé entre-temps : rouvrez la fenêtre.");
    let read = |text: &str| layout(text, split(text, makers).pieces.get(piece).ok_or_else(gone)?, makers).map_err(Error::msg);
    let text = &if steps.iter().any(|k| *k > 1) { numbered(text, &read(text)?.blocks) } else { text.to_string() };
    let l = read(text)?;
    if l.blocks.len() != steps.len() {
        return Err(gone());
    }
    let steps = ranks(steps);
    let mut changes: Vec<(Range<usize>, String)> = l.blocks.iter().zip(&steps).filter(|(b, k)| b.step != **k).flat_map(|(b, k)| written(text, b, *k)).collect();
    let moves = steps.iter().any(|k| *k > 1);
    if let Some(r) = l.whole.filter(|_| moves) {
        changes.push((r.start..r.start, "#pas-a-pas[\n".into()));
        changes.push((r.end..r.end, "\n]".into()));
    }
    // From the end, so that the places stay right; at the same place, the end of a block before the end of the slide.
    changes.sort_by_key(|(r, _)| (r.start, r.end));
    let mut out = text.to_string();
    for (r, s) in changes.into_iter().rev() {
        out.replace_range(r, &s);
    }
    Ok((out, moves, moves && l.page))
}

// ───────────────────────── writing ─────────────────────────

/// What was changed for a slide. `None`: not touched.
#[derive(Debug, Clone, Deserialize)]
pub struct Change {
    pub piece: usize,
    /// Effects, by name (`fade`…); empty: those of the whole presentation.
    pub enter: Option<String>,
    pub reveal: Option<String>,
    /// Step of each point.
    pub steps: Option<Vec<usize>>,
}

/// Everything prepared in the slide sorter: settings of the slides, then their order. Nothing is written here.
pub fn prepare(root: &Path, file: &str, text: &str, changes: &[Change], order: &[Slot], makers: &Makers, lang: &str) -> Result<Vec<Rewrite>> {
    // Reading is done with simple line endings; the interface puts back those of the file.
    let mut now = text.to_string();
    let n = split(&now, makers).pieces.len();
    let (mut moves, mut page) = (false, false);
    let gone = || Error::msg("Le texte a changé entre-temps : rouvrez la fenêtre.");
    for c in changes {
        if let Some(steps) = &c.steps {
            let (t, m, g) = set_steps(&now, c.piece, makers, steps)?;
            now = t;
            moves |= m;
            page |= g;
        }
        if c.enter.is_some() || c.reveal.is_some() {
            let deck = split(&now, makers);
            let p = deck.pieces.get(c.piece).ok_or_else(gone)?;
            let mut look = look_of(&now, p);
            if let Some(e) = &c.enter { look.enter = effect(e) }
            if let Some(e) = &c.reveal { look.reveal = effect(e) }
            now = set_look(&now, p, look, lang);
        }
        if split(&now, makers).pieces.len() != n {
            return Err(Error::msg("Typhiv ne sait pas régler cette diapositive sans toucher aux autres : changez-la dans le texte."));
        }
    }
    now = arrange(&now, order, makers, lang)?;
    let mut out = vec![];
    if moves {
        let path = root.join(DIAPO_FILE);
        let old = std::fs::read_to_string(&path).ok();
        match &old {
            None => out.push(Rewrite { file: DIAPO_FILE.into(), before: String::new(), after: DIAPO_TYP.into() }),
            Some(t) if outdated_diapo(t) => out.push(Rewrite { file: DIAPO_FILE.into(), before: t.clone(), after: DIAPO_TYP.into() }),
            Some(t) if page && !t.contains("_typhiv-page-a-part") => return Err(Error::msg("Votre fichier diapo.typ a été modifié et vient d'une version plus ancienne : renommez-le, puis recommencez, Typhiv en ajoutera un neuf.")),
            Some(_) => {}
        }
        now = with_import(&now, file);
    }
    if now != text {
        out.push(Rewrite { file: file.into(), before: text.into(), after: now });
    }
    Ok(out)
}

/// `#import "diapo.typ": *`, if the file does not have it yet.
fn with_import(text: &str, file: &str) -> String {
    let root = typst_syntax::parse(text);
    let root = LinkedNode::new(&root);
    let there = root.children().any(|n| n.kind() == SyntaxKind::ModuleImport && text[n.range()].contains("diapo.typ\"") && text[n.range()].contains('*'));
    if there {
        return text.to_string();
    }
    let path = if file.contains('/') { format!("/{DIAPO_FILE}") } else { DIAPO_FILE.to_string() };
    // Below the comments at the very top.
    let mut at = 0;
    for l in text.split_inclusive('\n') {
        if !l.trim_start().starts_with("//") || read_line(l).is_some() {
            break;
        }
        at += l.len();
    }
    format!("{}#import \"{path}\": *\n{}", &text[..at], &text[at..])
}
