//! "Sources" window: the references of the project's .bib files, read, added, changed, deleted, and placed in the document.
//! An entry is changed field by field: unknown fields, comments and layout stay as they are.

use std::collections::{BTreeMap, HashMap};
use std::ops::Range;
use std::path::Path;

use serde::{Deserialize, Serialize};
use typst_syntax::{parse, LinkedNode, SyntaxKind};

use crate::cite_style::{text_of, utf16, Edit};
use crate::error::{Error, Result};
use crate::glossary::Action;
use crate::project::typst_files;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct Source {
    /// Word written after "@".
    pub key: String,
    /// `book`, `article`…
    pub kind: String,
    /// Fields as written in the file, without their outer braces; names in lower case.
    pub fields: Vec<(String, String)>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Listed {
    #[serde(flatten)]
    pub source: Source,
    pub file: String,
    pub line: usize,
    /// How many times the text cites it.
    pub uses: usize,
    /// `false`: Hayagriva file (.yml), changed by hand only.
    pub editable: bool,
}

struct Field {
    /// Start of the name.
    at: usize,
    name: String,
    /// Value with its braces or quotes.
    value: Range<usize>,
    text: String,
}

struct Entry {
    range: Range<usize>,
    kind: Range<usize>,
    key: Range<usize>,
    fields: Vec<Field>,
}

/// `{…}` or `"…"` in one piece: what is inside. Otherwise (number, `jan`, `"a" # b`) the value as it is.
fn inside(v: &str) -> &str {
    let b = v.as_bytes();
    if b.len() < 2 {
        return v;
    }
    let mut depth = 0;
    for (i, c) in b.iter().enumerate() {
        match c {
            b'{' => depth += 1,
            b'}' => depth -= 1,
            _ => {}
        }
        let last = i + 1 == b.len();
        if b[0] == b'{' && depth == 0 {
            return if last { &v[1..i] } else { v };
        }
        if b[0] == b'"' && i > 0 && *c == b'"' && depth == 0 {
            return if last { &v[1..i] } else { v };
        }
    }
    v
}

/// Fields between `from` and `to` (the body of an entry, after its key).
fn fields(text: &str, from: usize, to: usize) -> Vec<Field> {
    let b = text.as_bytes();
    let blank = |mut i: usize| {
        while i < to && b[i].is_ascii_whitespace() {
            i += 1;
        }
        i
    };
    let mut out = vec![];
    let mut i = from;
    while i < to {
        if !b[i].is_ascii_alphabetic() {
            i += 1;
            continue;
        }
        let at = i;
        while i < to && (b[i].is_ascii_alphanumeric() || matches!(b[i], b'_' | b'-')) {
            i += 1;
        }
        let name = text[at..i].to_lowercase();
        let equals = blank(i);
        if equals >= to || b[equals] != b'=' {
            i = i.max(at + 1);
            continue;
        }
        let start = blank(equals + 1);
        let (mut depth, mut quoted) = (0i32, false);
        i = start;
        while i < to {
            match b[i] {
                b'{' => depth += 1,
                b'}' => depth -= 1,
                b'"' if depth == 0 => quoted = !quoted,
                b',' if depth == 0 && !quoted => break,
                _ => {}
            }
            i += 1;
        }
        let end = start + text[start..i].trim_end().len();
        out.push(Field { at, name, value: start..end, text: inside(&text[start..end]).split_whitespace().collect::<Vec<_>>().join(" ") });
        i += 1;
    }
    out
}

/// Entries of a .bib file, found the same way as `bib::parse_bibtex`. An entry that is not closed is left out: nothing certain can be written in it.
fn entries(text: &str) -> Vec<Entry> {
    let b = text.as_bytes();
    let mut out = vec![];
    let mut i = 0;
    while i < b.len() {
        if b[i] != b'@' {
            i += 1;
            continue;
        }
        let at = i;
        i += 1;
        while i < b.len() && b[i].is_ascii_alphabetic() {
            i += 1;
        }
        let kind = at + 1..i;
        while i < b.len() && b[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= b.len() || !matches!(b[i], b'{' | b'(') {
            continue;
        }
        let (open, close) = (b[i], if b[i] == b'{' { b'}' } else { b')' });
        let body = i + 1;
        let mut depth = 0;
        while i < b.len() {
            if b[i] == open {
                depth += 1;
            } else if b[i] == close {
                depth -= 1;
            }
            i += 1;
            if depth == 0 {
                break;
            }
        }
        if depth != 0 || matches!(text[kind.clone()].to_lowercase().as_str(), "comment" | "string" | "preamble") {
            continue;
        }
        let end = i - 1;
        let comma = text[body..end].find(',').map(|n| body + n).unwrap_or(end);
        let raw = &text[body..comma];
        let start = body + (raw.len() - raw.trim_start().len());
        let key = start..start + raw.trim().len();
        if key.is_empty() {
            continue;
        }
        out.push(Entry { range: at..i, kind, key, fields: fields(text, (comma + 1).min(end), end) });
    }
    out
}

fn source_of(text: &str, e: &Entry) -> Source {
    Source { key: text[e.key.clone()].into(), kind: text[e.kind.clone()].to_lowercase(), fields: e.fields.iter().map(|f| (f.name.clone(), f.text.clone())).collect() }
}

/// First reference of a pasted or downloaded text.
pub fn first(text: &str) -> Result<Source> {
    entries(text).first().map(|e| source_of(text, e)).ok_or_else(|| Error::msg("Entrée BibTeX invalide : elle doit ressembler à @book{cle, title = {…}, …}"))
}

/// Citations of a text, with their place: `@key`, `#cite(<key>)`, `#cite(label("key"))`.
fn citations(text: &str) -> Vec<(Range<usize>, String)> {
    /// The key alone, inside its `@`, `<>` or quotes.
    fn bare(r: Range<usize>, text: &str, ends: usize) -> Option<(Range<usize>, String)> {
        let r = r.start + 1..r.end - ends;
        text.get(r.clone()).map(|k| (r, k.to_string()))
    }
    fn walk(n: &LinkedNode, text: &str, out: &mut Vec<(Range<usize>, String)>) {
        let key = match n.kind() {
            SyntaxKind::RefMarker => bare(n.range(), text, 0),
            SyntaxKind::Label if n.parent().is_some_and(|p| p.kind() == SyntaxKind::Args) => bare(n.range(), text, 1),
            SyntaxKind::FuncCall if crate::access::callee(text, n) == "label" => {
                n.children().find(|c| c.kind() == SyntaxKind::Args).and_then(|a| a.children().find(|c| c.kind() == SyntaxKind::Str)).and_then(|s| bare(s.range(), text, 1))
            }
            _ => None,
        };
        out.extend(key);
        for c in n.children() {
            walk(&c, text, out);
        }
    }
    let mut out = vec![];
    if text.contains('@') || text.contains("cite") {
        walk(&LinkedNode::new(&parse(text)), text, &mut out);
    }
    out
}

/// Every reference of the project, with what is being typed.
pub fn read(root: &Path, overlay: &HashMap<String, String>) -> Result<Vec<Listed>> {
    let mut count = BTreeMap::new();
    for f in typst_files(root, overlay)? {
        for (_, key) in citations(&text_of(root, &f, overlay).unwrap_or_default()) {
            *count.entry(key).or_insert(0) += 1;
        }
    }
    let mut out = vec![];
    for file in crate::cite_style::sources(root)? {
        let Some(text) = text_of(root, &file, overlay) else { continue };
        let editable = file.to_lowercase().ends_with(".bib");
        let mut add = |source: Source, line: usize| {
            let uses = count.get(&source.key).copied().unwrap_or(0);
            out.push(Listed { source, file: file.clone(), line, uses, editable });
        };
        if editable {
            for e in entries(&text) {
                add(source_of(&text, &e), text[..e.range.start].matches('\n').count() + 1);
            }
        } else {
            for e in crate::bib::parse_hayagriva(&text, &file).into_iter().filter(|e| !e.title.is_empty() || !e.kind.is_empty()) {
                let fields = [("author", e.authors.replace("; ", " and ")), ("title", e.title), ("year", e.year)].into_iter().filter(|f| !f.1.is_empty()).map(|f| (f.0.to_string(), f.1)).collect();
                add(Source { key: e.key, kind: e.kind.to_lowercase(), fields }, e.line);
            }
        }
    }
    out.sort_by(|a, b| a.source.key.to_lowercase().cmp(&b.source.key.to_lowercase()));
    Ok(out)
}

/// What Typst accepts right after "@".
fn valid_key(key: &str) -> bool {
    let ok = |c: char| c.is_alphanumeric() || c == '_';
    key.chars().all(|c| ok(c) || matches!(c, '-' | ':' | '.')) && key.chars().next().is_some_and(ok) && key.chars().last().is_some_and(ok)
}

fn valid_name(name: &str) -> bool {
    name.starts_with(|c: char| c.is_ascii_alphabetic()) && name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-'))
}

/// On one line; braces must go in pairs, otherwise the rest of the file would be read as part of this value.
fn clean(value: &str) -> Result<String> {
    let v = value.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut depth = 0i32;
    for c in v.chars() {
        depth += i32::from(c == '{') - i32::from(c == '}');
        if depth < 0 {
            break;
        }
    }
    if depth != 0 || v.ends_with('\\') {
        return Err(Error::msg(format!("Il manque une accolade ({{ ou }}) dans « {v} ».")));
    }
    Ok(v)
}

/// What to write to change the word after "@" of a source: in its .bib file (and the entries that refer to it), and in each citation of
/// the project. Nothing is written here. Refused when the new word already means something.
pub fn rename(root: &Path, overlay: &HashMap<String, String>, old: &str, new: &str) -> Result<Vec<Edit>> {
    if !valid_key(new) {
        return Err(Error::msg("Le mot après @ : des lettres, des chiffres et des tirets seulement."));
    }
    let all = read(root, overlay)?;
    if !all.iter().any(|s| s.source.key == old) {
        return Err(Error::msg(format!("Source introuvable : @{old}")));
    }
    if all.iter().any(|s| s.source.key == old && !s.editable) {
        return Err(Error::msg("Ce fichier de sources ne se change pas d'ici : ouvrez-le."));
    }
    let taken = || Error::msg(format!("« @{new} » existe déjà dans ce projet : choisissez un autre mot."));
    if all.iter().any(|s| s.source.key == new) || crate::glossary::read(root, overlay)?.lists.iter().any(|l| l.words.iter().any(|w| w.word.key == new)) {
        return Err(taken());
    }
    let mut out = vec![];
    let mut put = |file: &str, text: &str, r: Range<usize>| out.push(Edit { file: file.into(), from: utf16(text, r.start), to: utf16(text, r.end), insert: new.into() });
    for f in typst_files(root, overlay)? {
        let text = text_of(root, &f, overlay).unwrap_or_default();
        if defines(&LinkedNode::new(&parse(&text)), &text, new) {
            return Err(taken());
        }
        for (r, _) in citations(&text).into_iter().filter(|c| c.1 == old) {
            put(&f, &text, r);
        }
    }
    for file in crate::cite_style::sources(root)?.iter().filter(|f| f.to_lowercase().ends_with(".bib")) {
        let text = text_of(root, file, overlay).unwrap_or_default();
        for e in entries(&text) {
            if text[e.key.clone()] == *old {
                put(file, &text, e.key.clone());
            }
            for f in e.fields.iter().filter(|f| f.name == "crossref" && f.text == old) {
                let at = f.value.start + text[f.value.clone()].find(old).unwrap_or(0);
                put(file, &text, at..at + old.len());
            }
        }
    }
    Ok(out)
}

/// `<name>` put somewhere in the document (a figure, a title).
fn defines(n: &LinkedNode, text: &str, name: &str) -> bool {
    let here = n.kind() == SyntaxKind::Label && !n.parent().is_some_and(|p| p.kind() == SyntaxKind::Args) && text[n.range()].trim_start_matches('<').trim_end_matches('>') == name;
    here || n.children().any(|c| defines(&c, text, name))
}

/// What to write to add, change or delete a reference (nothing is written here). The key does not change here: see `rename`.
pub fn edit(root: &Path, overlay: &HashMap<String, String>, file: &str, action: Action, source: &Source) -> Result<Edit> {
    if !file.to_lowercase().ends_with(".bib") {
        return Err(Error::msg("Ce fichier de sources ne se change pas d'ici : ouvrez-le."));
    }
    let text = text_of(root, file, overlay).ok_or_else(|| Error::msg(format!("Fichier introuvable : {file}")))?;
    let list = entries(&text);
    let found = list.iter().find(|e| text[e.key.clone()] == source.key);
    if !valid_name(&source.kind) || source.fields.iter().any(|f| !valid_name(&f.0)) {
        return Err(Error::msg("Cette source ne peut pas être changée d'ici : ouvrez le fichier .bib."));
    }
    let wanted: Vec<(String, String)> = source.fields.iter().map(|(n, v)| Ok((n.to_lowercase(), clean(v)?))).collect::<Result<_>>()?;
    let lost = || Error::msg(format!("« {} » n'est plus dans {file}.", source.key));
    let (from, to, insert) = match action {
        Action::Add => {
            if !valid_key(&source.key) {
                return Err(Error::msg("Le mot après @ : des lettres, des chiffres et des tirets seulement."));
            }
            if found.is_some() {
                return Err(Error::msg(format!("La clé « {} » existe déjà dans {file}.", source.key)));
            }
            let kept = text.trim_end().len();
            let body: String = wanted.iter().filter(|f| !f.1.is_empty()).map(|(n, v)| format!("  {n} = {{{v}}},\n")).collect();
            (kept, text.len(), format!("{}@{}{{{},\n{body}}}\n", if kept == 0 { "" } else { "\n\n" }, source.kind, source.key))
        }
        Action::Delete => {
            let e = found.ok_or_else(lost)?;
            // The blank lines after it go away with it.
            let rest = &text[e.range.end..];
            (e.range.start, e.range.end + (rest.len() - rest.trim_start().len()), String::new())
        }
        Action::Change => {
            let e = found.ok_or_else(lost)?;
            let mut cuts: Vec<(usize, usize, String)> = vec![];
            if !text[e.kind.clone()].eq_ignore_ascii_case(&source.kind) {
                cuts.push((e.kind.start, e.kind.end, source.kind.clone()));
            }
            let mut added = String::new();
            for (name, value) in &wanted {
                match e.fields.iter().find(|f| f.name == *name) {
                    Some(f) if f.text == *value => {}
                    Some(f) if value.is_empty() => {
                        // With its comma, the spaces before it and its line break; a comment on the line before stays.
                        let before = text[..f.at].trim_end_matches([' ', '\t']);
                        let before = before.strip_suffix('\n').map(|x| x.strip_suffix('\r').unwrap_or(x)).unwrap_or(before);
                        let after = &text[f.value.end..];
                        let comma = after.len() - after.trim_start().len();
                        cuts.push((before.len(), f.value.end + if after[comma..].starts_with(',') { comma + 1 } else { 0 }, String::new()));
                    }
                    Some(f) => cuts.push((f.value.start, f.value.end, format!("{{{value}}}"))),
                    None if value.is_empty() => {}
                    None => added.push_str(&format!(",\n  {name} = {{{value}}}")),
                }
            }
            if !added.is_empty() {
                // After the last field; an entry without any field has only its key.
                let at = e.fields.last().map(|f| f.value.end).unwrap_or(e.key.end);
                match cuts.iter_mut().find(|c| c.1 >= at && c.0 < at) {
                    // The last field is removed or rewritten by this same change.
                    Some(c) if c.2.is_empty() => c.2 = format!("{},", added.trim_start_matches(',')),
                    Some(c) => c.2.push_str(&added),
                    None => cuts.push((at, at, added)),
                }
            }
            cuts.sort_by_key(|c| c.0);
            let (mut out, mut last) = (String::new(), e.range.start);
            for (a, b, new) in cuts {
                out.push_str(&text[last..a]);
                out.push_str(&new);
                last = b;
            }
            out.push_str(&text[last..e.range.end]);
            (e.range.start, e.range.end, out)
        }
    };
    // Read again before being given: only this reference changed, and it says what was asked.
    let after = format!("{}{insert}{}", &text[..from], &text[to..]);
    let now = entries(&after);
    let count = list.len() + usize::from(action == Action::Add) - usize::from(action == Action::Delete);
    let kept = now.iter().find(|e| after[e.key.clone()] == source.key).map(|e| source_of(&after, e));
    let right = now.len() == count
        && match (action, kept) {
            (Action::Delete, k) => k.is_none(),
            (_, Some(k)) => wanted.iter().all(|(n, v)| k.fields.iter().find(|f| f.0 == *n).map(|f| f.1.as_str()).unwrap_or("") == v),
            _ => false,
        };
    if !right {
        return Err(Error::msg("Cette source ne peut pas être changée d'ici : ouvrez le fichier .bib."));
    }
    Ok(Edit { file: file.into(), from: utf16(&text, from), to: utf16(&text, to), insert })
}
