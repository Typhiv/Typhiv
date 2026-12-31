//! Citation style of the document (APA, IEEE, Chicago…): the list known by Typst, the one in use, and where to write another.
//!
//! The style is an argument of `#bibliography(…)`, wherever it is: main file, layout file of a template, `#set` rule.
use std::collections::HashMap;
use std::path::Path;

use hayagriva::archive::ArchivedStyle;
use hayagriva::citationberg::{CitationFormat, Style, StyleCategory};
use serde::Serialize;
use typst_syntax::{parse, LinkedNode, SyntaxKind};

use crate::error::{Error, Result};
use crate::project::{list_tree, resolve, typst_files, typst_string_escape};

/// Used by Typst when nothing is chosen.
/// Typst's own default, and the one of the official Bachelor's thesis template of HEI-VS (HES-SO, Sion), checked on 31 Dec 2026.
pub const DEFAULT: &str = "ieee";

/// Asked for most often by schools and publishers, shown first.
const COMMON: [&str; 12] = [
    "ieee", "apa", "chicago-author-date", "chicago-notes", "modern-language-association", "harvard-cite-them-right",
    "iso-690-author-date", "iso-690-numeric", "vancouver", "nature", "american-chemical-society", "deutsche-gesellschaft-für-psychologie",
];

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct StyleInfo {
    /// What is written in the document.
    pub id: String,
    pub name: String,
    /// `number` ([1]), `author` ((Doe, 2024)), `note` (footnote), `label` ([Doe24]) or `other`.
    pub kind: &'static str,
    pub common: bool,
}

fn kind_of(style: &Style) -> &'static str {
    let Style::Independent(s) = style else { return "other" };
    let format = s.info.category.iter().find_map(|c| match c {
        StyleCategory::CitationFormat { format } => Some(*format),
        _ => None,
    });
    match format {
        Some(CitationFormat::Numeric) => "number",
        Some(CitationFormat::AuthorDate | CitationFormat::Author) => "author",
        Some(CitationFormat::Label) => "label",
        Some(CitationFormat::Note) => "note",
        None => "other",
    }
}

/// Styles included in Typst (offline), the usual ones first. Read once: it takes a moment.
pub fn styles() -> &'static [StyleInfo] {
    static LIST: std::sync::OnceLock<Vec<StyleInfo>> = std::sync::OnceLock::new();
    LIST.get_or_init(|| {
        let rank = |names: &[&str]| COMMON.iter().position(|c| names.contains(c));
        let mut out: Vec<(usize, StyleInfo)> = ArchivedStyle::all()
            .iter()
            .filter(|s| !s.names().is_empty())
            .map(|s| (s, s.get()))
            // Some are for the citations only: Typst refuses them for a bibliography.
            .filter(|(_, style)| matches!(style, Style::Independent(i) if i.bibliography.is_some()))
            .map(|(s, style)| {
                let at = rank(s.names());
                let id = at.map(|i| COMMON[i]).unwrap_or(s.names()[0]).to_string();
                (at.unwrap_or(COMMON.len()), StyleInfo { id, name: s.display_name().to_string(), kind: kind_of(&style), common: at.is_some() })
            })
            .collect();
        out.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.name.to_lowercase().cmp(&b.1.name.to_lowercase())));
        out.into_iter().map(|x| x.1).collect()
    })
}

/// Same style under its usual name ("american-psychological-association" → "apa").
fn usual(id: &str) -> String {
    ArchivedStyle::by_name(id).and_then(|s| styles().iter().find(|i| s.names().contains(&i.id.as_str()))).map(|i| i.id.clone()).unwrap_or_else(|| id.to_string())
}

/// Replaced passage of a file (UTF-16 positions).
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Edit {
    pub file: String,
    pub from: usize,
    pub to: usize,
    pub insert: String,
}

pub(crate) fn utf16(text: &str, byte: usize) -> usize {
    text[..byte].encode_utf16().count()
}

/// Text of a file, with what is being typed.
pub(crate) fn text_of(root: &Path, file: &str, overlay: &HashMap<String, String>) -> Option<String> {
    match overlay.get(file) {
        Some(t) => Some(t.clone()),
        None => std::fs::read_to_string(resolve(root, file).ok()?).ok(),
    }
}

/// A `bibliography(…)` of the document, or a `#set bibliography(…)`.
struct Call {
    file: String,
    set: bool,
    /// Value written after `style:`: its place, and the text if it is an ordinary string.
    style: Option<(std::ops::Range<usize>, Option<String>)>,
    /// Where to add ", style: …" (byte), and whether something is written before.
    end: usize,
    after: &'static str,
    /// First argument without a name: the bibliography file(s).
    source: Option<(std::ops::Range<usize>, SyntaxKind)>,
}

fn calls(text: &str, file: &str) -> Vec<Call> {
    fn walk(n: &LinkedNode, text: &str, file: &str, out: &mut Vec<Call>) {
        if matches!(n.kind(), SyntaxKind::FuncCall | SyntaxKind::SetRule) {
            let named = n.children().find(|c| !c.kind().is_trivia() && c.kind() != SyntaxKind::Set).is_some_and(|c| &text[c.range()] == "bibliography");
            if let Some(args) = n.children().find(|c| named && c.kind() == SyntaxKind::Args) {
                let style = args.children().filter(|c| c.kind() == SyntaxKind::Named).find_map(|c| {
                    let mut parts = c.children().filter(|x| !x.kind().is_trivia() && x.kind() != SyntaxKind::Colon);
                    let name = parts.next()?;
                    let value = parts.last()?;
                    (&text[name.range()] == "style").then(|| {
                        let string = (value.kind() == SyntaxKind::Str).then(|| text[value.range()].trim_matches('"').to_string());
                        (value.range(), string)
                    })
                });
                if let Some(close) = args.children().filter(|c| c.kind() == SyntaxKind::RightParen).last() {
                    // After the last argument, not after the line break that follows it.
                    let last = args.children().filter(|c| c.offset() < close.offset() && !c.kind().is_trivia()).last();
                    let (end, after) = match last {
                        Some(l) if l.kind() == SyntaxKind::Comma => (l.range().end, " "),
                        Some(l) if l.kind() == SyntaxKind::LeftParen => (l.range().end, ""),
                        Some(l) => (l.range().end, ", "),
                        None => (close.offset(), ""),
                    };
                    let source = args.children().find(|c| !c.kind().is_trivia() && !matches!(c.kind(), SyntaxKind::LeftParen | SyntaxKind::RightParen | SyntaxKind::Comma | SyntaxKind::Named)).map(|c| (c.range(), c.kind()));
                    out.push(Call { file: file.into(), set: n.kind() == SyntaxKind::SetRule, style, end, after, source });
                }
            }
        }
        for c in n.children() {
            walk(&c, text, file, out);
        }
    }
    let mut out = vec![];
    if text.contains("bibliography") {
        walk(&LinkedNode::new(&parse(text)), text, file, &mut out);
    }
    out
}

fn all_calls(root: &Path, overlay: &HashMap<String, String>) -> Result<Vec<Call>> {
    Ok(typst_files(root, overlay)?.iter().filter_map(|f| text_of(root, f, overlay).map(|t| calls(&t, f))).flatten().collect())
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct StyleState {
    /// Style in use; `None`: written by the user's own code (a variable, a condition…), it cannot be changed from here.
    pub style: Option<String>,
    /// The document has a `#bibliography(…)`.
    pub placed: bool,
    /// Bibliography files of the project (`.bib`, `.yml` in the Hayagriva format).
    pub sources: Vec<String>,
    /// Styles of the project itself (`.csl` files, for example given by a school).
    pub own: Vec<String>,
}

/// Bibliography files of the project, wherever they are: those with references first, then the `.bib` files still empty.
pub fn sources(root: &Path) -> Result<Vec<String>> {
    let filled: std::collections::BTreeSet<String> = crate::bib::list_entries(root)?.into_iter().map(|e| e.file).collect();
    let mut out: Vec<String> = filled.into_iter().collect();
    for e in list_tree(root)? {
        if !e.is_dir && e.path.to_lowercase().ends_with(".bib") && !out.contains(&e.path) {
            out.push(e.path);
        }
    }
    Ok(out)
}

pub fn state(root: &Path, overlay: &HashMap<String, String>) -> Result<StyleState> {
    let calls = all_calls(root, overlay)?;
    // A setting on the call itself wins over the `#set` rule, like in Typst.
    let written = calls.iter().filter(|c| !c.set).chain(calls.iter().filter(|c| c.set)).find_map(|c| c.style.as_ref());
    let style = match written {
        Some((_, Some(s))) => Some(usual(s)),
        Some((_, None)) => None,
        None => Some(DEFAULT.to_string()),
    };
    let own = list_tree(root)?.into_iter().filter(|e| !e.is_dir && e.path.to_lowercase().ends_with(".csl")).map(|e| e.path).collect();
    Ok(StyleState { style, placed: calls.iter().any(|c| !c.set), sources: sources(root)?, own })
}

/// What to write to use this style everywhere. No `#bibliography(…)` yet: it is added at the end of `main`.
pub fn change(root: &Path, main: &str, overlay: &HashMap<String, String>, style: &str) -> Result<Vec<Edit>> {
    // A file of the project is read from the root, whatever the file that names it.
    let written = if style.to_lowercase().ends_with(".csl") { format!("/{}", style.trim_start_matches('/')) } else { style.to_string() };
    if !written.starts_with('/') && ArchivedStyle::by_name(&written).is_none() {
        return Err(Error::msg(format!("Style de citation inconnu : {style}")));
    }
    let value = format!("\"{}\"", typst_string_escape(&written));
    let calls = all_calls(root, overlay)?;
    if !calls.iter().any(|c| !c.set) {
        let source = state(root, overlay)?.sources.into_iter().next().ok_or_else(|| Error::msg("Aucune bibliographie trouvée : ajoutez d'abord une référence."))?;
        let text = text_of(root, main, overlay).ok_or_else(|| Error::msg(format!("Fichier introuvable : {main}")))?;
        let kept = text.trim_end().len();
        let at = utf16(&text, kept);
        return Ok(vec![Edit { file: main.into(), from: at, to: utf16(&text, text.len()), insert: format!("\n\n#bibliography(\"/{}\", style: {value})\n", typst_string_escape(&source)) }]);
    }
    if calls.iter().any(|c| matches!(c.style, Some((_, None)))) {
        return Err(Error::msg("Le style de citation est choisi par le code de votre modèle : changez-le à cet endroit."));
    }
    let ruled = calls.iter().any(|c| c.set && c.style.is_some());
    let mut out = vec![];
    for c in &calls {
        let text = text_of(root, &c.file, overlay).unwrap_or_default();
        match &c.style {
            Some((range, Some(old))) if *old != written => out.push(Edit { file: c.file.clone(), from: utf16(&text, range.start), to: utf16(&text, range.end), insert: value.clone() }),
            None if !c.set && !ruled => {
                let at = utf16(&text, c.end);
                out.push(Edit { file: c.file.clone(), from: at, to: at, insert: format!("{}style: {value}", c.after) });
            }
            _ => {}
        }
    }
    Ok(out)
}

/// What to write so that the document reads this bibliography file; nothing if it already does. No `#bibliography(…)` yet:
/// it is added at the end of `main`; one with another file: this file joins it.
pub fn connect(root: &Path, main: &str, overlay: &HashMap<String, String>, source: &str) -> Result<Vec<Edit>> {
    // A file named anywhere in the project counts: templates often receive it as a setting.
    for f in typst_files(root, overlay)? {
        if names_file(&text_of(root, &f, overlay).unwrap_or_default(), &f, source) {
            return Ok(vec![]);
        }
    }
    let path = format!("\"/{}\"", typst_string_escape(source));
    let (sets, calls): (Vec<Call>, Vec<Call>) = all_calls(root, overlay)?.into_iter().partition(|c| c.set);
    if calls.is_empty() {
        // Written out, so that it can be seen and changed; not over a style chosen by a `#set`.
        let style = if sets.iter().any(|c| c.style.is_some()) { String::new() } else { format!(", style: \"{DEFAULT}\"") };
        let text = text_of(root, main, overlay).ok_or_else(|| Error::msg(format!("Fichier introuvable : {main}")))?;
        let kept = text.trim_end().len();
        return Ok(vec![Edit { file: main.into(), from: utf16(&text, kept), to: utf16(&text, text.len()), insert: format!("\n\n#bibliography({path}{style})\n") }]);
    }
    for c in &calls {
        let Some((range, kind)) = &c.source else { continue };
        let text = text_of(root, &c.file, overlay).unwrap_or_default();
        let old = &text[range.clone()];
        let new = match kind {
            // ("a.bib") is a string in brackets, ("a.bib",) a list.
            SyntaxKind::Str => format!("({old}, {path})"),
            SyntaxKind::Array | SyntaxKind::Parenthesized => {
                let inner = old[1..old.len() - 1].trim_end();
                if inner.contains("//") || !inner.contains('"') {
                    continue;
                }
                format!("({}, {path})", inner.trim_end_matches(','))
            }
            _ => continue,
        };
        return Ok(vec![Edit { file: c.file.clone(), from: utf16(&text, range.start), to: utf16(&text, range.end), insert: new }]);
    }
    Err(Error::msg(format!("Votre modèle choisit lui-même ses fichiers de sources : ajoutez-y « {source} ».")))
}

/// Does this text name this file, in a string, from its own folder or from the root?
pub(crate) fn names_file(text: &str, file: &str, wanted: &str) -> bool {
    fn walk(n: &LinkedNode, text: &str, dir: &str, wanted: &str) -> bool {
        if n.kind() == SyntaxKind::Str {
            let s = text[n.range()].trim_matches('"');
            let whole = s.strip_prefix('/').map(String::from).unwrap_or_else(|| format!("{dir}/{s}").trim_start_matches('/').to_string());
            return crate::project::normalize_inside(&whole).is_some_and(|p| p == wanted);
        }
        n.children().any(|c| walk(&c, text, dir, wanted))
    }
    let name = wanted.rsplit('/').next().unwrap_or(wanted);
    text.contains(name) && walk(&LinkedNode::new(&parse(text)), text, file.rsplit_once('/').map(|x| x.0).unwrap_or(""), wanted)
}

/// Works shown when the project has no usable reference yet.
const SAMPLE: &str = "@book{a, author = {Curie, Marie}, title = {Traité de radioactivité}, year = {1910}, publisher = {Gauthier-Villars}, address = {Paris}}\n@article{b, author = {Turing, Alan M.}, title = {Computing Machinery and Intelligence}, journal = {Mind}, volume = {59}, number = {236}, pages = {433--460}, year = {1950}}\n@inproceedings{c, author = {Haug, Martin and Mädje, Laurenz}, title = {A Typesetting System}, booktitle = {Proceedings of Typography}, year = {2022}, pages = {12--18}}\n";

/// Small document showing the style: with the project's own references (`own`), otherwise with well-known works.
pub fn sample(root: &Path, style: &str, lang: &str, own: bool) -> Option<String> {
    let style = if style.to_lowercase().ends_with(".csl") { format!("/{}", style.trim_start_matches('/')) } else { style.to_string() };
    let (keys, source) = if own {
        let entries = crate::bib::list_entries(root).ok()?;
        let file = entries.first()?.file.clone();
        let keys: Vec<String> = entries.into_iter().filter(|e| e.file == file).take(3).map(|e| e.key).collect();
        (keys, format!("\"/{}\"", typst_string_escape(&file)))
    } else {
        (["a", "b", "c"].map(String::from).to_vec(), format!("bytes(\"{}\")", SAMPLE.replace('\\', "\\\\").replace('"', "\\\"")))
    };
    let cite = |i: usize| keys.get(i).map(|k| format!(" #cite(label(\"{}\"))", typst_string_escape(k))).unwrap_or_default();
    let (one, two) = match lang {
        "de" => ("Eine erste Studie zeigt es", "Weitere Arbeiten bestätigen dieses Ergebnis"),
        "en" => ("A first study shows it", "Other works confirm this result"),
        _ => ("Une première étude le montre", "D'autres travaux confirment ce résultat"),
    };
    let more = if keys.len() > 1 { format!("{two}{}{}.", cite(1), cite(2)) } else { String::new() };
    Some(format!(
        "#set page(width: 14cm, height: auto, margin: 0.6cm, fill: white)\n#set text(size: 10.5pt, lang: \"{}\")\n{one}{}. {more}\n\n#bibliography({source}, style: \"{}\")\n",
        if matches!(lang, "de" | "en") { lang } else { "fr" },
        cite(0),
        typst_string_escape(&style)
    ))
}
