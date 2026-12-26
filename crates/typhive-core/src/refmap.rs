//! Reference map: which part of the document mentions which figure, table, formula or heading.
//! Read from the code (document order, `#include` included), without compiling.
use std::collections::{HashMap, HashSet};
use std::path::Path;

use serde::Serialize;
use typst_syntax::{parse, LinkedNode, SyntaxKind};

use crate::project::{normalize, resolve};

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Part {
    /// 0: the start of the document, before the first heading.
    pub level: usize,
    pub title: String,
    pub file: String,
    pub line: usize,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Target {
    /// Without a label, it cannot be referenced.
    pub label: Option<String>,
    /// `image`, `table`, `chart`, `code`, `equation`, `heading`, `other`
    pub kind: &'static str,
    /// Caption, title or start of the formula.
    pub title: String,
    pub file: String,
    pub line: usize,
    /// Part it is in.
    pub part: usize,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Link {
    pub part: usize,
    pub target: usize,
    pub count: usize,
    /// First reference.
    pub file: String,
    pub line: usize,
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct RefMap {
    pub parts: Vec<Part>,
    pub targets: Vec<Target>,
    pub links: Vec<Link>,
}

struct Walk<'a> {
    root: &'a Path,
    ov: &'a HashMap<String, String>,
    seen: Vec<String>,
    map: RefMap,
    uses: Vec<(String, usize, String, usize)>,
}

fn short(s: &str) -> String {
    let one = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if one.chars().count() > 90 { format!("{}…", one.chars().take(90).collect::<String>().trim_end()) } else { one }
}

/// Text of a content, without its markup: `[Une *belle* carte]` → "Une belle carte".
fn words(n: &LinkedNode, text: &str) -> String {
    fn go(n: &LinkedNode, text: &str, out: &mut String) {
        match n.kind() {
            SyntaxKind::Text | SyntaxKind::SmartQuote | SyntaxKind::MathText | SyntaxKind::Equation | SyntaxKind::Raw | SyntaxKind::Link => out.push_str(&text[n.range()]),
            SyntaxKind::Str => out.push_str(text[n.range()].trim_matches('"')),
            SyntaxKind::Escape => out.push_str(text[n.range()].trim_start_matches('\\')),
            SyntaxKind::Shorthand => out.push_str(match &text[n.range()] { "~" => " ", "--" => "–", "---" => "—", "..." => "…", x => x }),
            SyntaxKind::Space | SyntaxKind::Parbreak => out.push(' '),
            SyntaxKind::Label => {}
            _ => for c in n.children() { go(&c, text, out) },
        }
    }
    let mut s = String::new();
    go(n, text, &mut s);
    short(&s)
}

fn figure_kind(n: &LinkedNode, text: &str) -> &'static str {
    fn find(n: &LinkedNode, text: &str) -> Option<&'static str> {
        if n.kind() == SyntaxKind::FuncCall {
            match crate::access::callee(text, n) {
                "graphique" => return Some("chart"),
                "table" => return Some("table"),
                "image" => return Some("image"),
                "raw" => return Some("code"),
                _ => {}
            }
        }
        if n.kind() == SyntaxKind::Raw { return Some("code") }
        // The caption does not say what the figure is.
        if n.kind() == SyntaxKind::Named && text[n.range()].starts_with("caption") { return None }
        n.children().find_map(|c| find(&c, text))
    }
    n.children().find(|c| c.kind() == SyntaxKind::Args).and_then(|a| find(&a, text)).unwrap_or("image")
}

impl Walk<'_> {
    fn file(&mut self, file: &str) {
        if self.seen.len() > 12 || self.seen.iter().any(|f| f == file) { return }
        let Some(text) = self.ov.get(file).cloned().or_else(|| resolve(self.root, file).ok().and_then(|p| std::fs::read_to_string(p).ok())) else { return };
        self.seen.push(file.to_string());
        let starts: Vec<usize> = std::iter::once(0).chain(text.match_indices('\n').map(|(i, _)| i + 1)).collect();
        let tree = parse(&text);
        self.node(&LinkedNode::new(&tree), &text, file, &starts, false);
        self.seen.pop();
    }

    fn add(&mut self, kind: &'static str, title: String, file: &str, line: usize) -> usize {
        self.map.targets.push(Target { label: None, kind, title, file: file.into(), line, part: self.map.parts.len() - 1 });
        self.map.targets.len() - 1
    }

    /// `inside`: in a function definition (a figure there is a template, not a figure of the document).
    fn node(&mut self, n: &LinkedNode, text: &str, file: &str, starts: &[usize], inside: bool) {
        let line = |off: usize| starts.partition_point(|s| *s <= off);
        match n.kind() {
            SyntaxKind::ModuleInclude => {
                if let Some(s) = n.children().find(|c| c.kind() == SyntaxKind::Str) {
                    let t = text[s.range()].trim_matches('"');
                    if !t.starts_with('@') {
                        let dir = file.rsplit_once('/').map(|x| x.0).unwrap_or("");
                        self.file(&t.strip_prefix('/').map(normalize).unwrap_or_else(|| normalize(&format!("{dir}/{t}"))));
                    }
                }
                return;
            }
            SyntaxKind::RefMarker => {
                self.uses.push((text[n.range()].trim_start_matches('@').into(), self.map.parts.len() - 1, file.into(), line(n.offset())));
                return;
            }
            // `#ref(<x>)`, `#link(<x>)`: a reference. `<x>` placed after an element is handled with that element, below.
            SyntaxKind::Label if n.parent_kind() == Some(SyntaxKind::Args) => {
                self.uses.push((text[n.range()].trim_matches(['<', '>']).into(), self.map.parts.len() - 1, file.into(), line(n.offset())));
                return;
            }
            _ => {}
        }
        let mut before: Option<(LinkedNode, Option<usize>)> = None;
        for c in n.children() {
            let mut made = None;
            match c.kind() {
                SyntaxKind::Heading => {
                    let level = text[c.range()].chars().take_while(|x| *x == '=').count();
                    let title = c.children().find(|x| x.kind() == SyntaxKind::Markup).map(|x| words(&x, text)).unwrap_or_default();
                    if !inside && !title.is_empty() { self.map.parts.push(Part { level, title, file: file.into(), line: line(c.offset()) }) }
                }
                SyntaxKind::FuncCall if !inside && crate::access::callee(text, &c) == "figure" => {
                    let caption = c.children().filter(|x| x.kind() == SyntaxKind::Args).flat_map(|a| a.children().collect::<Vec<_>>())
                        .find(|x| x.kind() == SyntaxKind::Named && text[x.range()].starts_with("caption"))
                        .and_then(|x| x.children().last().map(|v| words(&v, text))).unwrap_or_default();
                    made = Some(self.add(figure_kind(&c, text), caption, file, line(c.offset())));
                }
                SyntaxKind::Label if n.kind() == SyntaxKind::Markup && !inside => {
                    let label = text[c.range()].trim_matches(['<', '>']).to_string();
                    let at = match &before {
                        Some((_, Some(i))) => *i,
                        Some((b, None)) => {
                            let (kind, title) = match b.kind() {
                                SyntaxKind::Heading => ("heading", b.children().find(|x| x.kind() == SyntaxKind::Markup).map(|x| words(&x, text)).unwrap_or_default()),
                                SyntaxKind::Equation => ("equation", short(text[b.range()].trim_matches('$'))),
                                _ => ("other", words(b, text)),
                            };
                            self.add(kind, title, file, line(c.offset()))
                        }
                        None => self.add("other", String::new(), file, line(c.offset())),
                    };
                    self.map.targets[at].label = Some(label);
                }
                _ => {}
            }
            let deeper = inside || (c.kind() == SyntaxKind::LetBinding && c.children().any(|x| x.kind() == SyntaxKind::Closure));
            self.node(&c, text, file, starts, deeper);
            if !matches!(c.kind(), SyntaxKind::Space | SyntaxKind::Parbreak | SyntaxKind::Semicolon | SyntaxKind::Label) { before = Some((c, made)) }
        }
    }
}

/// `overrides`: texts not saved yet.
pub fn build(root: &Path, main: &str, overrides: &HashMap<String, String>) -> RefMap {
    let mut w = Walk { root, ov: overrides, seen: vec![], map: RefMap::default(), uses: vec![] };
    w.map.parts.push(Part { level: 0, title: String::new(), file: main.into(), line: 1 });
    w.file(main);
    let Walk { mut map, uses, .. } = w;
    let by: HashMap<String, usize> = map.targets.iter().enumerate().filter_map(|(i, t)| Some((t.label.clone()?, i))).collect();
    let mut at: HashMap<(usize, usize), usize> = HashMap::new();
    for (label, part, file, line) in uses {
        let Some(target) = by.get(&label).copied() else { continue }; // a bibliography source, or a missing reference
        match at.get(&(part, target)) {
            Some(i) => map.links[*i].count += 1,
            None => { at.insert((part, target), map.links.len()); map.links.push(Link { part, target, count: 1, file, line }); }
        }
    }
    // A label on plain text, never used, teaches nothing (it is often used by code).
    let used: HashSet<usize> = map.links.iter().map(|l| l.target).collect();
    let mut place = vec![usize::MAX; map.targets.len()];
    let mut kept = vec![];
    for (i, t) in map.targets.into_iter().enumerate() {
        if t.kind != "other" || used.contains(&i) { place[i] = kept.len(); kept.push(t); }
    }
    map.targets = kept;
    for l in &mut map.links { l.target = place[l.target]; }
    map
}
