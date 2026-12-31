//! Acronyms, abbreviations and glossary: find the lists of a project, add, change or delete a word, install the lists.
//!
//! A list is an ordinary Typst array of `(key: "hei", short: "HEI", long: "…")`, the format of the "glossarium" package too: the
//! lists of a user's own template are therefore read and changed where they are, and nothing is added to such a project.
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::Path;

use serde::{Deserialize, Serialize};
use typst_syntax::{parse, LinkedNode, SyntaxKind};

use crate::cite_style::{text_of, utf16, Edit};
use crate::error::{Error, Result};
use crate::project::{typst_files, typst_string_escape};

pub const DIR: &str = "glossaire";
/// Functions, in the project's `references/` folder.
pub const HELPER: &str = include_str!("glossaire.typ");
/// Folder made for a project that has nothing yet: its sources and its lists, in one place.
pub const FOLDER: &str = "references/";
pub const BIB_FILE: &str = "references/refs.bib";
pub const HELPER_FILE: &str = "references/glossaire.typ";

/// Fields Typhiv shows; the others are kept as they are.
const FIELDS: [&str; 5] = ["short", "long", "plural", "longplural", "description"];

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
pub struct Word {
    pub key: String,
    #[serde(default)]
    pub short: String,
    #[serde(default)]
    pub long: String,
    #[serde(default)]
    pub plural: String,
    #[serde(default)]
    pub longplural: String,
    #[serde(default)]
    pub description: String,
}

impl Word {
    fn get(&self, field: &str) -> &str {
        match field {
            "short" => &self.short,
            "long" => &self.long,
            "plural" => &self.plural,
            "longplural" => &self.longplural,
            _ => &self.description,
        }
    }
    fn set(&mut self, field: &str, value: String) {
        match field {
            "key" => self.key = value,
            "short" => self.short = value,
            "long" => self.long = value,
            "plural" => self.plural = value,
            "longplural" => self.longplural = value,
            "description" => self.description = value,
            _ => {}
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Listed {
    #[serde(flatten)]
    pub word: Word,
    pub line: usize,
    /// How many times the text uses it.
    pub uses: usize,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct WordList {
    /// `acronyms`, `abbreviations`, `terms` or `other`.
    pub kind: &'static str,
    /// Name of the variable (`mes-acronymes`).
    pub name: String,
    pub file: String,
    pub words: Vec<Listed>,
    /// The project's own code already uses this list (a template with its own glossary, even in `references/`): nothing to add for it.
    pub own: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
pub struct Glossary {
    pub lists: Vec<WordList>,
    /// The lists are Typhiv's (`references/` folder), but the document does not use them yet.
    pub to_connect: bool,
}

fn flat(name: &str) -> String {
    name.to_lowercase().replace(['é', 'è'], "e").replace('ü', "u")
}

fn kind_of(name: &str) -> &'static str {
    let n = flat(name);
    if n.contains("acron") || n.contains("akron") {
        "acronyms"
    } else if n.contains("abr") || n.contains("abbr") || n.contains("abk") {
        "abbreviations"
    } else if n.contains("terme") || n.contains("terms") || n.contains("gloss") || n.contains("begriff") {
        "terms"
    } else {
        "other"
    }
}

/// `name: value` of a dictionary.
fn field<'a>(text: &str, named: &LinkedNode<'a>) -> Option<(String, LinkedNode<'a>)> {
    let parts: Vec<LinkedNode> = named.children().filter(|c| !c.kind().is_trivia() && c.kind() != SyntaxKind::Colon).collect();
    (parts.len() == 2).then(|| (text[parts[0].range()].trim_matches('"').to_string(), parts[1].clone()))
}

/// Value as the user reads it: text of a string, inside of a `[content]`, code otherwise.
fn shown(text: &str, value: &LinkedNode) -> String {
    let raw = &text[value.range()];
    match value.kind() {
        SyntaxKind::Str => value.get().cast::<typst_syntax::ast::Str>().map(|s| s.get().to_string()).unwrap_or_default(),
        SyntaxKind::ContentBlock => raw[1..raw.len() - 1].to_string(),
        SyntaxKind::None => String::new(),
        _ => raw.to_string(),
    }
}

struct Found<'a> {
    name: String,
    /// The value: an array, or a single entry between parentheses (forgotten comma).
    value: LinkedNode<'a>,
    entries: Vec<LinkedNode<'a>>,
}

/// Lists of a file: `#let x = ((key: …, short: …), …)`. An empty one is only recognised by its name.
fn lists<'a>(root: &LinkedNode<'a>, text: &str) -> Vec<Found<'a>> {
    fn walk<'a>(n: &LinkedNode<'a>, text: &str, out: &mut Vec<Found<'a>>) {
        if n.kind() == SyntaxKind::LetBinding {
            let parts: Vec<LinkedNode> = n.children().filter(|c| !c.kind().is_trivia()).collect();
            if let [_, name, _, value] = parts.as_slice() {
                if name.kind() == SyntaxKind::Ident && matches!(value.kind(), SyntaxKind::Array | SyntaxKind::Parenthesized) {
                    let items: Vec<LinkedNode> = value.children().filter(|c| !c.kind().is_trivia() && !matches!(c.kind(), SyntaxKind::LeftParen | SyntaxKind::RightParen | SyntaxKind::Comma)).collect();
                    let entries: Vec<LinkedNode> = items.iter().filter(|e| {
                        let names: Vec<String> = e.children().filter(|c| c.kind() == SyntaxKind::Named).filter_map(|c| field(text, &c)).map(|f| f.0).collect();
                        e.kind() == SyntaxKind::Dict && names.iter().any(|x| x == "key") && names.iter().any(|x| x == "short" || x == "long" || x == "description")
                    }).cloned().collect();
                    let name = text[name.range()].to_string();
                    if entries.len() == items.len() && (!entries.is_empty() || (value.kind() == SyntaxKind::Array && kind_of(&name) != "other")) {
                        out.push(Found { name, value: value.clone(), entries });
                    }
                }
            }
        }
        for c in n.children() {
            walk(&c, text, out);
        }
    }
    let mut out = vec![];
    walk(root, text, &mut out);
    out
}

fn word_of(text: &str, entry: &LinkedNode) -> Word {
    let mut w = Word::default();
    for (name, value) in entry.children().filter(|c| c.kind() == SyntaxKind::Named).filter_map(|c| field(text, &c)) {
        w.set(&name, shown(text, &value));
    }
    w
}

/// `hei:pl` → `hei`, when `hei` is a word of a list.
pub fn base<'a>(key: &'a str, known: impl Fn(&str) -> bool) -> &'a str {
    match key.rsplit_once(':') {
        Some((b, _)) if !known(key) && known(b) => b,
        _ => key,
    }
}

fn uses(text: &str) -> Vec<String> {
    fn walk(n: &LinkedNode, text: &str, out: &mut Vec<String>) {
        if n.kind() == SyntaxKind::RefMarker {
            out.push(text[n.range()].trim_start_matches('@').to_string());
        }
        for c in n.children() {
            walk(&c, text, out);
        }
    }
    let mut out = vec![];
    if text.contains('@') {
        walk(&LinkedNode::new(&parse(text)), text, &mut out);
    }
    out
}

pub fn read(root: &Path, overlay: &HashMap<String, String>) -> Result<Glossary> {
    let mut g = Glossary::default();
    let mut count: BTreeMap<String, usize> = BTreeMap::new();
    let mut connected = false;
    for file in typst_files(root, overlay)? {
        let Some(text) = text_of(root, &file, overlay) else { continue };
        for u in uses(&text) {
            *count.entry(u).or_default() += 1;
        }
        connected |= file != HELPER_FILE && text.contains("avec-glossaire");
        if !text.contains("#let") {
            continue;
        }
        let tree = parse(&text);
        for l in lists(&LinkedNode::new(&tree), &text) {
            let words = l.entries.iter().map(|e| Listed { word: word_of(&text, e), line: text[..e.offset()].matches('\n').count() + 1, uses: 0 }).collect();
            g.lists.push(WordList { kind: kind_of(&l.name), name: l.name, own: !file.starts_with(FOLDER), file: file.clone(), words });
        }
    }
    let known: BTreeSet<String> = g.lists.iter().flat_map(|l| &l.words).map(|w| w.word.key.clone()).collect();
    let mut total: BTreeMap<String, usize> = BTreeMap::new();
    for (k, n) in count {
        *total.entry(base(&k, |x| known.contains(x)).to_string()).or_default() += n;
    }
    for w in g.lists.iter_mut().flat_map(|l| &mut l.words) {
        w.uses = total.get(&w.word.key).copied().unwrap_or(0);
    }
    let order = ["acronyms", "abbreviations", "terms", "other"];
    g.lists.sort_by_key(|l| (order.iter().position(|k| *k == l.kind), l.file.clone()));
    let helper = text_of(root, HELPER_FILE, overlay).unwrap_or_default();
    for l in g.lists.iter_mut().filter(|l| !l.own && !helper.contains(&l.name)) {
        l.own = typst_files(root, overlay)?.iter().any(|f| *f != l.file && crate::cite_style::names_file(&text_of(root, f, overlay).unwrap_or_default(), f, &l.file));
    }
    g.to_connect = !connected && g.lists.iter().any(|l| !l.own);
    Ok(g)
}

fn quoted(value: &str) -> String {
    format!("\"{}\"", typst_string_escape(value.trim()))
}

fn entry_code(w: &Word, indent: &str, eol: &str) -> String {
    let mut out = format!("({eol}{indent}  key: {},", quoted(&w.key));
    for f in FIELDS {
        if !w.get(f).trim().is_empty() || f == "short" {
            out.push_str(&format!("{eol}{indent}  {f}: {},", quoted(w.get(f))));
        }
    }
    format!("{out}{eol}{indent})")
}

/// What can be written after "@".
pub fn valid_key(key: &str) -> bool {
    !key.is_empty() && key.chars().all(|c| c.is_alphanumeric() || c == '-' || c == '_') && key.chars().next().is_some_and(char::is_alphanumeric)
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Add,
    Change,
    Delete,
}

/// The passage to replace in the file of the list. The result is read again before being returned: a list is never damaged.
pub fn edit(root: &Path, overlay: &HashMap<String, String>, file: &str, name: &str, action: Action, word: &Word) -> Result<Edit> {
    let lost = || Error::msg("Cette liste a changé entre-temps : rouvrez la fenêtre.");
    let text = text_of(root, file, overlay).ok_or_else(lost)?;
    let tree = parse(&text);
    let top = LinkedNode::new(&tree);
    let list = lists(&top, &text).into_iter().find(|l| l.name == name).ok_or_else(lost)?;
    let eol = if text.contains("\r\n") { "\r\n" } else { "\n" };
    if action != Action::Delete && word.short.trim().is_empty() {
        return Err(Error::msg("Écrivez au moins la forme courte."));
    }
    let found = list.entries.iter().find(|e| word_of(&text, e).key == word.key);
    let (from, to, insert) = match action {
        Action::Add => {
            if !valid_key(&word.key) {
                return Err(Error::msg("Le mot à écrire après « @ » ne contient que des lettres, des chiffres et des tirets."));
            }
            let taken = read(root, overlay)?.lists.iter().flat_map(|l| &l.words).any(|w| w.word.key == word.key);
            let refs = crate::bib::analyze(root)?;
            if taken || refs.entries.iter().any(|e| e.key == word.key) || refs.labels.iter().any(|l| l.0 == word.key) {
                return Err(Error::msg(format!("« @{} » existe déjà dans ce projet : choisissez un autre mot.", word.key)));
            }
            let new = entry_code(word, "  ", eol);
            match list.entries.last() {
                Some(last) => {
                    // After the comma that follows the last word, if there is one.
                    let comma = list.value.children().find(|c| c.kind() == SyntaxKind::Comma && c.offset() >= last.range().end);
                    let at = comma.as_ref().map(|c| c.range().end).unwrap_or(last.range().end);
                    (at, at, format!("{}{eol}  {new},", if comma.is_some() { "" } else { "," }))
                }
                None => {
                    let close = list.value.range().end - 1;
                    (close, close, format!("{eol}  {new},{eol}"))
                }
            }
        }
        Action::Delete => {
            let e = found.ok_or_else(lost)?;
            let comma = list.value.children().find(|c| c.kind() == SyntaxKind::Comma && c.offset() >= e.range().end).filter(|c| {
                !list.entries.iter().any(|o| o.offset() >= e.range().end && o.offset() < c.offset())
            });
            let mut end = comma.map(|c| c.range().end).unwrap_or(e.range().end);
            // The whole line goes, if nothing else is on it.
            let mut start = e.offset();
            let line = text[..start].rfind('\n').map(|i| i + 1).unwrap_or(0);
            let rest = text[end..].find('\n').map(|i| end + i + 1).unwrap_or(text.len());
            if text[line..start].trim().is_empty() && text[end..rest].trim().is_empty() {
                (start, end) = (line, rest);
            }
            (start, end, String::new())
        }
        Action::Change => {
            let e = found.ok_or_else(lost)?;
            let old = word_of(&text, e);
            let range = e.range();
            let mut cuts: Vec<(usize, usize, String)> = vec![];
            let mut missing = String::new();
            let indent = {
                let first = e.children().find(|c| c.kind() == SyntaxKind::Named).ok_or_else(lost)?.offset();
                let line = text[..first].rfind('\n').map(|i| i + 1).unwrap_or(0);
                (line > range.start).then(|| format!("{eol}{}", &text[line..first])).unwrap_or_else(|| " ".into())
            };
            for f in FIELDS {
                if old.get(f) == word.get(f) {
                    continue;
                }
                let named = e.children().filter(|c| c.kind() == SyntaxKind::Named).find(|c| field(&text, c).is_some_and(|x| x.0 == f));
                let new = word.get(f).trim();
                match named {
                    // A `[content]` stays one: the user wrote bold, formulas… in it.
                    Some(n) => {
                        let (_, value) = field(&text, &n).ok_or_else(lost)?;
                        let code = if value.kind() == SyntaxKind::ContentBlock && !new.is_empty() { format!("[{new}]") } else { quoted(new) };
                        cuts.push((value.range().start, value.range().end, code));
                    }
                    None if !new.is_empty() => missing.push_str(&format!("{indent}{f}: {},", quoted(new))),
                    None => {}
                }
            }
            if !missing.is_empty() {
                let last = e.children().filter(|c| !c.kind().is_trivia() && c.kind() != SyntaxKind::RightParen).last().ok_or_else(lost)?;
                let at = last.range().end;
                let one_line = indent == " ";
                let missing = if last.kind() == SyntaxKind::Comma { missing } else { format!(",{missing}") };
                cuts.push((at, at, if one_line { missing.trim_end_matches(',').to_string() } else { missing }));
            }
            cuts.sort_by_key(|c| c.0);
            let mut out = String::new();
            let mut last = range.start;
            for (a, b, new) in cuts {
                out.push_str(&text[last..a]);
                out.push_str(&new);
                last = b;
            }
            out.push_str(&text[last..range.end]);
            (range.start, range.end, out)
        }
    };
    let after = format!("{}{insert}{}", &text[..from], &text[to..]);
    let new_tree = parse(&after);
    let words = lists(&LinkedNode::new(&new_tree), &after).into_iter().find(|l| l.name == name).map(|l| l.entries.iter().map(|e| word_of(&after, e)).collect::<Vec<_>>()).unwrap_or_default();
    let kept = words.iter().find(|w| w.key == word.key);
    let count = list.entries.len() + usize::from(action == Action::Add) - usize::from(action == Action::Delete);
    let right = words.len() == count && if action == Action::Delete { kept.is_none() } else { kept.is_some_and(|w| w.short.trim() == word.short.trim()) };
    if !new_tree.errors_and_warnings().0.is_empty() || !right {
        return Err(Error::msg("Ce mot ne peut pas être changé d'ici : ouvrez le fichier de la liste."));
    }
    Ok(Edit { file: file.into(), from: utf16(&text, from), to: utf16(&text, to), insert })
}

/// The three lists of a new project, explained in the language of the interface.
fn starters(lang: &str) -> [(&'static str, String); 3] {
    let (how, fields, words) = match lang {
        "en" => (
            "In the text, write @hei: the long form comes first, \"Haute École d'Ingénierie (HEI)\", then \"HEI\". Plural: @hei:pl",
            "key: word written after @   short: short form   long: long form   optional: plural, longplural, description",
            ["Acronyms", "Abbreviations", "Glossary: words to explain (short: the word, description: its meaning)"],
        ),
        "de" => (
            "Im Text @hei schreiben: zuerst die Langform, „Haute École d'Ingénierie (HEI)“, danach „HEI“. Mehrzahl: @hei:pl",
            "key: Wort nach @   short: Kurzform   long: Langform   freiwillig: plural, longplural, description",
            ["Akronyme", "Abkürzungen", "Glossar: Wörter, die erklärt werden (short: das Wort, description: seine Bedeutung)"],
        ),
        _ => (
            "Dans le texte, écrivez @hei : la forme longue vient en premier, « Haute École d'Ingénierie (HEI) », puis « HEI ». Pluriel : @hei:pl",
            "key : mot écrit après @   short : forme courte   long : forme longue   facultatifs : plural, longplural, description",
            ["Acronymes", "Abréviations", "Glossaire : mots à expliquer (short : le mot, description : son sens)"],
        ),
    };
    let file = |title: &str, name: &str| format!("// {title}\n// {how}\n// {fields}\n\n#let {name} = (\n)\n");
    [
        ("references/acronymes.typ", file(words[0], "mes-acronymes")),
        ("references/abreviations.typ", file(words[1], "mes-abreviations")),
        ("references/termes.typ", file(words[2], "mes-termes")),
    ]
}

/// Prepares the `references/` folder: sources, acronyms, abbreviations, glossary. Searches the whole project first: only
/// what exists nowhere is added, and no file is ever overwritten. Returns the files written.
pub fn install(root: &Path, lang: &str) -> Result<Vec<String>> {
    let nothing = HashMap::new();
    let mut wanted: Vec<(&str, String)> = vec![];
    if crate::cite_style::sources(root)?.is_empty() {
        let how = match lang {
            "en" => "Your sources, in BibTeX format. Add them with the References panel, or export them from Zotero into this file.",
            "de" => "Ihre Quellen im BibTeX-Format. Fügen Sie sie im Bereich Literatur hinzu, oder exportieren Sie sie aus Zotero in diese Datei.",
            _ => "Vos sources, au format BibTeX. Ajoutez-les avec le panneau Biblio, ou exportez-les de Zotero dans ce fichier.",
        };
        wanted.push((BIB_FILE, format!("% {how}\n")));
    }
    // A list kept elsewhere (the user's own template) stays there, with the code that already uses it: only the others are added.
    let elsewhere: Vec<&str> = read(root, &nothing)?.lists.iter().filter(|l| l.own).map(|l| l.kind).collect();
    let mut helper = HELPER.to_string();
    let mut added = 0;
    for ((path, text), (kind, name)) in starters(lang).into_iter().zip([("acronyms", "mes-acronymes"), ("abbreviations", "mes-abreviations"), ("terms", "mes-termes")]) {
        if elsewhere.contains(&kind) {
            helper = helper.lines().filter(|l| !l.contains(name)).map(|l| format!("{l}\n")).collect();
        } else {
            wanted.push((path, text));
            added += 1;
        }
    }
    if added > 0 {
        wanted.push((HELPER_FILE, helper));
    }
    let mut written = vec![];
    for (path, text) in wanted {
        let p = root.join(path);
        if !p.exists() {
            crate::fsx::write_atomic(&p, text.as_bytes())?;
            written.push(path.to_string());
        }
    }
    Ok(written)
}

/// What to add to the main file so that the lists are used: the setting at the top, the lists before the bibliography, or at the end.
pub fn connect(root: &Path, main: &str, overlay: &HashMap<String, String>) -> Result<Vec<Edit>> {
    if !read(root, overlay)?.to_connect {
        return Ok(vec![]);
    }
    let text = text_of(root, main, overlay).ok_or_else(|| Error::msg(format!("Fichier introuvable : {main}")))?;
    let tree = parse(&text);
    let children: Vec<LinkedNode> = LinkedNode::new(&tree).children().collect();
    // After the comments at the very top (title, instructions).
    let top = children.iter().find(|c| !c.kind().is_trivia()).map(|c| c.offset()).unwrap_or(text.len());
    let bib = children.iter().find(|c| c.kind() == SyntaxKind::FuncCall && crate::access::callee(&text, c) == "bibliography").map(|c| c.offset() - 1);
    let end = text.trim_end().len().max(top);
    let (at, to, tables) = match bib {
        Some(b) if b > top => (b, b, "#tables-glossaire()\n\n"),
        _ => (end, text.len(), "\n\n#tables-glossaire()\n"),
    };
    let head = "#import \"/references/glossaire.typ\": avec-glossaire, tables-glossaire\n#show: avec-glossaire\n\n";
    let first = utf16(&text, top);
    Ok(vec![
        Edit { file: main.into(), from: first, to: first, insert: head.into() },
        Edit { file: main.into(), from: utf16(&text, at), to: utf16(&text, to), insert: tables.into() },
    ])
}
