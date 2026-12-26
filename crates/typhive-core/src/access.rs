//! Accessible PDF (PDF/UA-1 standard): readable by a screen reader, required by some schools and public bodies.
//!
//! Typst refuses this format if the document title or the description of an image or formula is missing, or if a heading
//! level is skipped. Here: the list of what is missing, with the exact place where the answer goes. Formulas are described
//! automatically, in memory (their Typst source, "x^2"), without touching the files.
use std::collections::HashMap;
use std::path::Path;

use serde::Serialize;
use typst_syntax::{parse, LinkedNode, SyntaxKind};

use crate::error::Result;
use crate::project::{outline_document, resolve, typst_files, typst_string_escape};

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct AccessIssue {
    /// `title` (document title), `alt` (description of an image or drawing), `heading` (heading level), `other`.
    pub kind: &'static str,
    pub file: Option<String>,
    pub line: usize,
    pub column: usize,
    /// Message from Typst.
    pub message: String,
    /// Start of the code concerned.
    pub code: String,
    /// Project image concerned, so it can be shown.
    pub image: Option<String>,
    pub fix: Option<Fix>,
}

/// Where to write the answer: `before` + escaped answer + `after`, at position `at` (UTF-16) of `file`.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Fix {
    pub file: String,
    pub at: usize,
    pub before: String,
    pub after: String,
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct AccessReport {
    /// The PDF/UA was really built, in memory: it will be accepted.
    pub ok: bool,
    pub issues: Vec<AccessIssue>,
    /// Formulas described automatically.
    pub formulas: usize,
    /// Suggested title (the first heading of the document).
    pub title: String,
}

/// Closing parenthesis of a call: where to add `alt: "…"`.
pub(crate) fn alt_fix(text: &str, call: &LinkedNode, file: &str) -> Option<Fix> {
    let args = call.children().find(|c| c.kind() == SyntaxKind::Args)?;
    let utf16 = |byte: usize| text[..byte].encode_utf16().count();
    let Some(close) = args.children().filter(|c| c.kind() == SyntaxKind::RightParen).last() else {
        // `#figure[…]`: no parentheses.
        return Some(Fix { file: file.into(), at: utf16(args.offset()), before: "(alt: \"".into(), after: "\")".into() });
    };
    let open = args.children().find(|c| c.kind() == SyntaxKind::LeftParen)?;
    let real: Vec<LinkedNode> = args.children().filter(|c| c.offset() > open.offset() && c.offset() < close.offset() && !c.kind().is_trivia()).collect();
    let before = match real.last() {
        None => "alt: \"",
        Some(l) if l.kind() == SyntaxKind::Comma => " alt: \"",
        Some(_) => ", alt: \"",
    };
    let at = real.last().map(|l| l.range().end).unwrap_or(close.offset());
    Some(Fix { file: file.into(), at: utf16(at), before: before.into(), after: "\"".into() })
}

/// Name of the called function (`image`, `figure`…).
pub(crate) fn callee<'a>(text: &'a str, call: &LinkedNode) -> &'a str {
    call.children().next().map(|c| &text[c.range()]).unwrap_or_default()
}

/// First string of an `image(…)` call, also searched inside (`figure(image("a.png"))`).
pub(crate) fn image_path(text: &str, n: &LinkedNode) -> Option<String> {
    if n.kind() == SyntaxKind::FuncCall && callee(text, n) == "image" {
        let args = n.children().find(|c| c.kind() == SyntaxKind::Args)?;
        return args.children().find(|c| c.kind() == SyntaxKind::Str).map(|s| text[s.range()].trim_matches('"').to_string());
    }
    n.children().find_map(|c| image_path(text, &c))
}

/// Description of a formula: its Typst source, on one line.
fn describe(formula: &str) -> String {
    let inner = formula.trim_matches('$').replace(['&', '\\'], " ");
    let mut s: String = inner.split_whitespace().collect::<Vec<_>>().join(" ");
    if let Some((cut, _)) = s.char_indices().nth(400) {
        s.truncate(cut);
        s.push('…');
    }
    if s.is_empty() { "formule".into() } else { typst_string_escape(&s) }
}

/// Gives every formula of a file a description, without changing what is displayed. A file that already describes its
/// formulas is left alone.
pub fn describe_formulas(text: &str) -> (String, usize) {
    if !text.contains('$') || (text.contains("math.equation(") && text.contains("alt:")) {
        return (text.to_string(), 0);
    }
    fn walk(n: &LinkedNode, text: &str, out: &mut Vec<(usize, usize, bool)>) {
        if n.kind() == SyntaxKind::Equation {
            // `#$x$`: the hash is already there, nothing can go between the two.
            if n.prev_sibling_kind() != Some(SyntaxKind::Hash) {
                out.push((n.range().start, n.range().end, n.parent_kind() == Some(SyntaxKind::Markup)));
            }
            return;
        }
        for c in n.children() {
            walk(&c, text, out);
        }
    }
    let root = parse(text);
    let mut at = vec![];
    walk(&LinkedNode::new(&root), text, &mut at);
    let mut out = String::with_capacity(text.len() + at.len() * 60);
    let mut last = 0;
    for (a, b, markup) in &at {
        out.push_str(&text[last..*a]);
        let alt = describe(&text[*a..*b]);
        if *markup {
            out.push_str(&format!("#set math.equation(alt: \"{alt}\");{}", &text[*a..*b]));
        } else {
            out.push_str(&format!("{{set math.equation(alt: \"{alt}\");{}}}", &text[*a..*b]));
        }
        last = *b;
    }
    out.push_str(&text[last..]);
    (out, at.len())
}

/// The project files with their formulas described (in memory).
pub fn described(root: &Path, overlay: &HashMap<String, String>) -> Result<(HashMap<String, String>, usize)> {
    let mut out = overlay.clone();
    let mut n = 0;
    for f in typst_files(root, overlay)? {
        let Some(text) = overlay.get(&f).cloned().or_else(|| resolve(root, &f).ok().and_then(|p| std::fs::read_to_string(p).ok())) else { continue };
        let (now, k) = describe_formulas(&text);
        if k > 0 {
            n += k;
            out.insert(f, now);
        }
    }
    Ok((out, n))
}

/// Suggested title: the first heading written, without its markup.
pub fn suggested_title(root: &Path, main: &str, overlay: &HashMap<String, String>) -> String {
    outline_document(root, main, overlay).first().map(|h| h.title.replace(['*', '_', '`', '\\'], "").trim().to_string()).unwrap_or_default()
}

/// Walks up from a node reported by Typst to the call (`image`, `figure`…) or to the formula.
pub(crate) fn owner<'a>(n: &LinkedNode<'a>) -> Option<LinkedNode<'a>> {
    let mut cur = Some(n.clone());
    while let Some(c) = cur {
        if matches!(c.kind(), SyntaxKind::FuncCall | SyntaxKind::Equation) {
            return Some(c);
        }
        cur = c.parent().cloned();
    }
    None
}
