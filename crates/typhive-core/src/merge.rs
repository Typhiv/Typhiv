//! Mail merge: a document and a table (Excel, CSV) → one PDF per row, without writing code.
//!
//! In the text, « First name » in French quotation marks, as in Word, is replaced by the value of the "First name" column.
//! Only column names are replaced: other quotations do not move. Everything happens in memory, the project files are
//! never modified; the PDFs go into a new folder, nothing is overwritten.
use std::collections::{BTreeSet, HashMap};
use std::path::{Path, PathBuf};

use serde::Serialize;
use typst_syntax::{parse, LinkedNode, Side, SyntaxKind};

use crate::data::DataTable;
use crate::engine::CompileRequest;
use crate::error::{Error, Result};
use crate::project::{resolve, typst_files, typst_string_escape};

fn key(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase()
}

/// Values of a row, by column name.
pub type Row = HashMap<String, String>;

pub fn row(t: &DataTable, i: usize) -> Row {
    let cells = t.rows.get(i);
    t.columns.iter().enumerate().map(|(k, c)| (key(c), cells.and_then(|r| r.get(k)).map(|c| c.text.trim().to_string()).unwrap_or_default())).collect()
}

/// « … » fields of a text: (start, end, name).
fn spots(text: &str) -> Vec<(usize, usize, String)> {
    let mut out = vec![];
    let mut from = 0;
    while let Some(a) = text[from..].find('«').map(|i| i + from) {
        let inner = a + '«'.len_utf8();
        from = inner;
        let Some(b) = text[inner..].find(['»', '«', '\n']).map(|i| i + inner) else { break };
        if text[b..].starts_with('»') {
            let end = b + '»'.len_utf8();
            out.push((a, end, key(&text[inner..b])));
            from = end;
        }
    }
    out
}

/// Replaces the fields of a Typst file, whatever their text ("50 $", "A. *B*", "#1"…); records those used.
pub fn fill(text: &str, row: &Row, used: &mut BTreeSet<String>) -> String {
    let list: Vec<_> = spots(text).into_iter().filter(|s| row.contains_key(&s.2)).collect();
    if list.is_empty() {
        return text.to_string();
    }
    let root = parse(text);
    let tree = LinkedNode::new(&root);
    let mut out = String::with_capacity(text.len());
    let mut last = 0;
    for (a, b, name) in list {
        let value = &row[&name];
        let mut kind = SyntaxKind::Markup;
        let mut n = tree.leaf_at(a, Side::After);
        while let Some(x) = n {
            if matches!(x.kind(), SyntaxKind::Raw | SyntaxKind::Str | SyntaxKind::LineComment | SyntaxKind::BlockComment | SyntaxKind::Equation | SyntaxKind::Link | SyntaxKind::ContentBlock) {
                kind = x.kind();
                break;
            }
            n = x.parent().cloned();
        }
        let new = match kind {
            SyntaxKind::LineComment | SyntaxKind::BlockComment => continue,
            SyntaxKind::Raw => value.replace('`', "'"),
            SyntaxKind::Link => value.split_whitespace().collect::<Vec<_>>().join("%20"),
            SyntaxKind::Str => typst_string_escape(value),
            SyntaxKind::Equation => format!("\"{}\"", typst_string_escape(value)),
            // A string, not text to escape character by character: nothing in the value can be read as code.
            _ => value.lines().map(|l| format!("#\"{}\";", typst_string_escape(l))).collect::<Vec<_>>().join("\\ "),
        };
        used.insert(name);
        out.push_str(&text[last..a]);
        out.push_str(&new);
        last = b;
    }
    out.push_str(&text[last..]);
    out
}

/// Project texts containing at least one field: read once, filled in for each row.
pub struct Letter {
    files: Vec<(String, String)>,
    req: CompileRequest,
}

impl Letter {
    pub fn new(req: &CompileRequest, t: &DataTable) -> Result<Self> {
        let root = Path::new(&req.root);
        let names: BTreeSet<String> = t.columns.iter().map(|c| key(c)).collect();
        let mut files = vec![];
        for f in typst_files(root, &req.overlay)? {
            let Some(text) = req.overlay.get(&f).cloned().or_else(|| resolve(root, &f).ok().and_then(|p| std::fs::read_to_string(p).ok())) else { continue };
            if spots(&text).iter().any(|s| names.contains(&s.2)) {
                files.push((f, text));
            }
        }
        Ok(Self { files, req: req.clone() })
    }

    pub fn fill(&self, row: &Row) -> (CompileRequest, BTreeSet<String>) {
        let mut req = self.req.clone();
        let mut used = BTreeSet::new();
        for (f, text) in &self.files {
            req.overlay.insert(f.clone(), fill(text, row, &mut used));
        }
        (req, used)
    }
}

/// Columns used by the document, in table order.
pub fn used_columns(req: &CompileRequest, t: &DataTable) -> Result<Vec<String>> {
    let (_, used) = Letter::new(req, t)?.fill(&row(t, 0));
    Ok(t.columns.iter().filter(|c| used.contains(&key(c))).cloned().collect())
}

/// File name allowed everywhere (Windows refuses ":", "?", "CON"…).
fn file_name(pattern: &str, row: &Row, fallback: &str) -> String {
    let mut out = String::new();
    let mut last = 0;
    for (a, b, name) in spots(pattern) {
        if let Some(v) = row.get(&name) {
            out.push_str(&pattern[last..a]);
            out.push_str(v);
            last = b;
        }
    }
    out.push_str(&pattern[last..]);
    let clean: String = out.chars().map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { ' ' } else { c }).collect();
    let clean = clean.split_whitespace().collect::<Vec<_>>().join(" ");
    let clean: String = clean.trim_matches(|c: char| c == '.' || c == ' ').chars().take(100).collect();
    let clean = clean.trim_end_matches([' ', '.', '-']).trim_start_matches([' ', '-']).to_string();
    let stem = clean.split('.').next().unwrap_or_default().to_uppercase();
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL") || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && stem.ends_with(|c: char| c.is_ascii_digit()));
    if clean.is_empty() { fallback.to_string() } else if reserved { format!("_{clean}") } else { clean }
}

/// PDF names, never the same one twice ("Marie Dupont (2)"), ignoring case (Windows, Mac).
pub fn names(t: &DataTable, rows: &[usize], pattern: &str) -> Vec<String> {
    let mut seen = BTreeSet::new();
    rows.iter().map(|i| {
        let base = file_name(pattern, &row(t, *i), &format!("{}", i + 1));
        let mut name = base.clone();
        let mut n = 1;
        while !seen.insert(name.to_lowercase()) {
            n += 1;
            name = format!("{base} ({n})");
        }
        name
    }).collect()
}

#[derive(Debug, Clone, Serialize)]
pub struct MergeReport {
    pub folder: String,
    pub done: usize,
    /// Rows without a PDF: (file name, Typst error).
    pub failed: Vec<(String, String)>,
    pub stopped: bool,
}

fn new_folder(parent: &Path, name: &str) -> Result<PathBuf> {
    let base = file_name(name, &Row::new(), "PDF");
    for n in 1..1000 {
        let p = parent.join(if n == 1 { base.clone() } else { format!("{base} ({n})") });
        match std::fs::create_dir(&p) {
            Ok(()) => return Ok(p),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.into()),
        }
    }
    Err(Error::msg("Impossible de créer le dossier des PDF."))
}

/// One PDF per row of `rows`, in a new folder `folder` created in `parent`. `step`: (done, total); returns `false` to stop.
pub fn run(req: &CompileRequest, t: &DataTable, rows: &[usize], parent: &Path, folder: &str, pattern: &str, mut step: impl FnMut(usize, usize) -> bool) -> Result<MergeReport> {
    let rows: Vec<usize> = rows.iter().copied().filter(|i| *i < t.rows.len()).collect();
    if rows.is_empty() {
        return Err(Error::msg("Aucune ligne choisie."));
    }
    let letter = Letter::new(req, t)?;
    if letter.files.is_empty() {
        return Err(Error::msg("Votre document n'utilise encore aucune colonne du tableau."));
    }
    let names = names(t, &rows, pattern);
    let mut out = MergeReport { folder: String::new(), done: 0, failed: vec![], stopped: false };
    let mut dir: Option<PathBuf> = None;
    for (k, (i, name)) in rows.iter().zip(&names).enumerate() {
        if !step(k, rows.len()) {
            out.stopped = true;
            break;
        }
        match crate::engine::pdf_bytes(&letter.fill(&row(t, *i)).0) {
            Ok(bytes) => {
                let to = match &dir { Some(d) => d.clone(), None => dir.insert(new_folder(parent, folder)?).clone() };
                std::fs::write(to.join(format!("{name}.pdf")), bytes)?;
                out.done += 1;
            }
            // The first one fails: the others probably will too. Say so at once, without creating anything.
            Err(e) if k == 0 => return Err(Error::msg(format!("Le PDF « {name} » ne compile pas : {e}"))),
            Err(e) => out.failed.push((name.clone(), e.to_string())),
        }
        comemo::evict(5);
    }
    out.folder = dir.map(|d| d.to_string_lossy().into_owned()).unwrap_or_default();
    Ok(out)
}
