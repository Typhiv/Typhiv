//! Reads a data table (Excel or CSV), for charts and mail merge. The file is only read.
use std::path::Path;

use serde::Serialize;

use crate::convert::xlsx_in::Book;
use crate::error::{Error, Result};

/// Beyond this, it is no longer a document table.
pub const MAX_ROWS: usize = 5000;
pub const MAX_COLS: usize = 100;

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct DataCell {
    /// As Excel displays it ("12,50 €", "3 mars 2026").
    pub text: String,
    /// The value, when it is a number (never for a date).
    pub number: Option<f64>,
}

pub struct Sheet {
    pub name: String,
    /// Number of each row in the file (1 = first), to find the part chosen by the user.
    pub lines: Vec<usize>,
    /// Number of each column kept (1 = A), and number of the last row of the sheet.
    pub letters: Vec<usize>,
    pub last: usize,
    /// Rows hidden in Excel: left out, whereas the empty ones are shown in the small preview.
    pub hidden: std::collections::HashSet<usize>,
    pub rows: Vec<Vec<DataCell>>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DataTable {
    /// Sheets that have data; `sheet`: the one being read.
    pub sheets: Vec<String>,
    pub sheet: String,
    /// Column names (first row): never empty nor duplicated.
    pub columns: Vec<String>,
    pub rows: Vec<Vec<DataCell>>,
    /// Rows or columns left out (table too large).
    pub cut: bool,
}

/// Part of a sheet, written as in Excel ("A5:C40", "A:C", "5:40"); a missing side goes to the edge. Numbers start at 1, both ends included.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Zone {
    pub cols: (usize, usize),
    pub rows: (usize, usize),
}

impl Zone {
    pub fn parse(s: &str) -> Option<Zone> {
        let (a, b) = s.trim().split_once(':')?;
        let side = |s: &str| -> Option<(Option<usize>, Option<usize>)> {
            let s = s.trim();
            let n = s.chars().take_while(char::is_ascii_alphabetic).count();
            let col = (1..=3).contains(&n).then(|| s[..n].bytes().fold(0, |a, b| a * 26 + (b.to_ascii_uppercase() - b'A') as usize + 1));
            let row = if n == s.len() { None } else { Some(s[n..].parse::<usize>().ok().filter(|r| *r > 0)?) };
            (n <= 3).then_some((col, row))
        };
        let ((c1, r1), (c2, r2)) = (side(a)?, side(b)?);
        let order = |a: Option<usize>, b: Option<usize>| match (a.unwrap_or(1), b.unwrap_or(usize::MAX)) { (a, b) if a > b => (b, a), x => x };
        Some(Zone { cols: order(c1, c2), rows: order(r1, r2) })
    }
}

/// Rows read at the top of the sheet and just above a part, where the names of the columns may be.
pub const ABOVE: usize = 20;

pub fn read(path: &Path, sheet: Option<&str>, lang: &str) -> Result<DataTable> {
    read_zone(path, sheet, None, lang)
}

/// `zone`: only this part of the sheet (a workbook needs `sheet` too).
pub fn read_zone(path: &Path, sheet: Option<&str>, zone: Option<&str>, lang: &str) -> Result<DataTable> {
    let zone = match zone.map(str::trim).filter(|z| !z.is_empty() && *z != ":") {
        Some(z) => Some(Zone::parse(z).ok_or_else(|| Error::msg("Zone non comprise : écrivez par exemple A5:C40."))?),
        None => None,
    };
    table(load(path, sheet, zone, lang)?, sheet, zone)
}

/// Last workbook opened: choosing its sheet and its rows reads it again at each click.
fn opened(path: &Path, read: impl FnOnce() -> Result<Vec<u8>>) -> Result<std::sync::Arc<Book>> {
    static LAST: std::sync::Mutex<Option<(std::path::PathBuf, String, std::sync::Arc<Book>)>> = std::sync::Mutex::new(None);
    const KEEP_MAX: usize = 48 * 1024 * 1024;
    let now = stamp(path);
    // Held while reading: the table and the preview ask for the same file at the same time.
    let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((_, _, b)) = last.as_ref().filter(|(p, s, _)| p == path && now.as_ref() == Some(s)) { return Ok(b.clone()) }
    *last = None;
    let b = std::sync::Arc::new(crate::convert::xlsx_in::book(read()?)?);
    if let Some(s) = now.filter(|_| b.weight() < KEEP_MAX) { *last = Some((path.to_path_buf(), s, b.clone())) }
    Ok(b)
}

fn load(path: &Path, sheet: Option<&str>, zone: Option<Zone>, lang: &str) -> Result<Vec<Sheet>> {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let bytes = || std::fs::read(path).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => Error::msg(format!("Le fichier « {name} » n'existe plus.")),
        _ => Error::msg(format!("Impossible de lire « {name} » : fermez-le dans Excel, puis réessayez.")),
    });
    let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    Ok(match ext.as_str() {
        "xlsx" | "xlsm" => crate::convert::xlsx_in::sheets(&*opened(path, bytes)?, lang, zone.zip(sheet))?,
        "csv" | "tsv" | "txt" => {
            let rows = csv(&decode(&bytes()?), zone.map_or(usize::MAX, |z| z.rows.1.min(z.rows.0.saturating_add(MAX_ROWS))));
            let (last, width) = (rows.len(), rows.iter().map(Vec::len).max().unwrap_or(0));
            let (mut lines, mut kept) = (vec![], vec![]);
            for (i, r) in rows.into_iter().enumerate() {
                match zone {
                    Some(z) if i >= z.rows.1 || i >= ABOVE && i + 1 + ABOVE < z.rows.0 => {}
                    Some(z) => { lines.push(i + 1); kept.push(r.into_iter().skip(z.cols.0 - 1).take(z.cols.1 - z.cols.0 + 1).collect()); }
                    None => { lines.push(i + 1); kept.push(r); }
                }
            }
            let (a, b) = zone.map_or((1, width), |z| (z.cols.0, z.cols.1.min(width)));
            vec![Sheet { name, lines, letters: (a..=b).collect(), last, hidden: Default::default(), rows: kept }]
        },
        _ => return Err(Error::msg("Choisissez un fichier Excel (.xlsx) ou CSV.")),
    })
}

/// Changes each time the file is saved (date and size).
pub fn stamp(path: &Path) -> Option<String> {
    let m = std::fs::metadata(path).ok().filter(|m| m.is_file())?;
    let at = m.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?;
    Some(format!("{}-{}", at.as_millis(), m.len()))
}

/// Table pasted (Excel, web page) or written by hand.
pub fn from_text(text: &str) -> Result<DataTable> {
    let rows = csv(text, MAX_ROWS);
    table(vec![Sheet { name: String::new(), lines: (1..=rows.len()).collect(), letters: vec![], last: 0, hidden: Default::default(), rows }], None, None)
}

/// Row of names: mostly texts (years count as names: "2024 | 2025").
fn is_head(r: &[DataCell]) -> bool {
    !r.iter().skip(1).any(|c| c.number.is_some_and(|n| n.fract() != 0.0 || !(1900.0..=2100.0).contains(&n)))
}

/// Keeps the part chosen by the user. It may start under the names of the columns: they are then taken above it.
fn part(s: Sheet, z: Zone) -> Sheet {
    let full = |r: &Vec<DataCell>| r.iter().filter(|c| !c.text.trim().is_empty()).count();
    let (mut above, mut rows) = (vec![], vec![]);
    for (n, r) in s.lines.iter().zip(s.rows) {
        if *n < z.rows.0 { above.push(r) } else if *n <= z.rows.1 { rows.push(r) }
    }
    let width = rows.iter().map(&full).max().unwrap_or(0);
    if rows.iter().find(|r| full(r) > 0).is_some_and(|r| !is_head(r)) {
        // The closest one above: a sheet may hold several tables, one under the other.
        let head = above.into_iter().rev().find(|r| full(r) * 2 > width && full(r) > 0 && is_head(r));
        // No names anywhere: the first row of numbers must not be taken for them.
        rows.insert(0, head.unwrap_or_else(|| (1..=rows.iter().map(Vec::len).max().unwrap_or(0)).map(|i| DataCell { text: format!("Colonne {i}"), number: None }).collect()));
    }
    Sheet { rows, ..s }
}

fn table(sheets: Vec<Sheet>, wanted: Option<&str>, zone: Option<Zone>) -> Result<DataTable> {
    let only = sheets.len() == 1;
    let sheets = sheets.into_iter().map(|s| match zone { Some(z) if only || wanted == Some(&s.name) => part(s, z), _ => s });
    let sheets: Vec<Sheet> = sheets.map(|s| Sheet { rows: trim(s.rows), ..s }).filter(|s| s.rows.len() > 1).collect();
    let names: Vec<String> = sheets.iter().map(|s| s.name.clone()).collect();
    if zone.is_some() && !only && wanted.is_none_or(|w| !names.iter().any(|n| n == w)) || zone.is_some() && names.is_empty() {
        return Err(Error::msg("Il n'y a pas de tableau dans cette zone : vérifiez les lignes et les colonnes."));
    }
    let pick = wanted.and_then(|w| names.iter().position(|n| n == w)).unwrap_or(0);
    let s = sheets.into_iter().nth(pick).ok_or_else(|| Error::msg("Ce fichier n'a pas de données : il faut une première ligne avec le nom des colonnes, puis une ligne par élément."))?;
    let width = s.rows.iter().map(Vec::len).max().unwrap_or(0);
    let cut = s.rows.len() > MAX_ROWS + 1 || width > MAX_COLS;
    let width = width.min(MAX_COLS);
    // A title above the table ("Class 3B") is not the row of column names.
    let filled = |r: &Vec<DataCell>| r.iter().filter(|c| !c.text.trim().is_empty()).count();
    let skip = s.rows.iter().take(10).position(|r| filled(r) * 2 > width).filter(|i| i + 1 < s.rows.len()).unwrap_or(0);
    let mut rows = s.rows.into_iter().skip(skip);
    let head = rows.next().unwrap_or_default();
    let mut columns: Vec<String> = vec![];
    for i in 0..width {
        let raw = head.get(i).map(|c| c.text.split_whitespace().collect::<Vec<_>>().join(" ")).unwrap_or_default();
        let base = if raw.is_empty() { format!("Colonne {}", i + 1) } else { raw };
        let mut n = 1;
        let mut name = base.clone();
        while columns.iter().any(|c| c.to_lowercase() == name.to_lowercase()) {
            n += 1;
            name = format!("{base} {n}");
        }
        columns.push(name);
    }
    let rows = rows.take(MAX_ROWS).map(|mut r| { r.resize(width, DataCell::default()); r }).collect();
    Ok(DataTable { sheets: names, sheet: s.name, columns, rows, cut })
}

/// What the small Excel preview shows: cells as they are displayed, with the numbers of their rows and columns.
#[derive(Debug, Clone, Serialize)]
pub struct Grid {
    pub sheets: Vec<String>,
    pub sheet: String,
    pub letters: Vec<usize>,
    pub lines: Vec<usize>,
    pub rows: Vec<Vec<String>>,
    /// Number of the last row of the sheet.
    pub last: usize,
}
/// Rows sent at a time.
pub const GRID_ROWS: usize = 1000;

/// `from`: first row wanted (a long sheet is shown piece by piece).
pub fn grid(path: &Path, sheet: Option<&str>, from: usize, lang: &str) -> Result<Grid> {
    let from = from.max(1);
    let all = load(path, sheet, (from > 1).then_some(Zone { cols: (1, usize::MAX), rows: (from, usize::MAX) }), lang)?;
    let sheets: Vec<String> = all.iter().map(|s| s.name.clone()).collect();
    let pick = sheet.and_then(|w| sheets.iter().position(|n| n == w)).or_else(|| all.iter().position(|s| s.rows.iter().any(|r| r.iter().any(|c| !c.text.trim().is_empty())))).unwrap_or(0);
    // Further down a sheet, only the wanted sheet was read from there: its name must be given.
    let s = all.into_iter().nth(pick).ok_or_else(|| Error::msg("Ce classeur n'a pas de feuille."))?;
    let letters: Vec<usize> = s.letters.into_iter().take(MAX_COLS).collect();
    // Empty rows are not in the file, or were left out: shown all the same, as in Excel.
    let (mut all, mut next) = (vec![], from);
    for (n, r) in s.lines.into_iter().zip(s.rows).filter(|(n, _)| *n >= from) {
        all.extend((next..n).filter(|k| !s.hidden.contains(k)).take(GRID_ROWS).map(|k| (k, vec![])));
        all.push((n, r));
        next = n + 1;
        if all.len() > GRID_ROWS { break }
    }
    let (lines, rows) = all.into_iter().take(GRID_ROWS)
        .map(|(n, mut r)| { r.resize(letters.len(), DataCell::default()); (n, r.into_iter().map(|c| c.text.chars().take(60).map(|c| if c == '\n' { ' ' } else { c }).collect()).collect()) }).unzip();
    Ok(Grid { sheets, sheet: s.name, letters, lines, rows, last: s.last })
}

/// Removes empty rows, and the empty columns around.
fn trim(rows: Vec<Vec<DataCell>>) -> Vec<Vec<DataCell>> {
    let full = |c: &DataCell| !c.text.trim().is_empty();
    let rows: Vec<Vec<DataCell>> = rows.into_iter().filter(|r| r.iter().any(full)).collect();
    let left = rows.iter().filter_map(|r| r.iter().position(full)).min().unwrap_or(0);
    let right = rows.iter().filter_map(|r| r.iter().rposition(full)).max().map_or(0, |x| x + 1);
    rows.into_iter().map(|r| r.into_iter().skip(left).take(right.saturating_sub(left)).collect()).collect()
}

/// UTF-8, UTF-16 (Excel, "Unicode Text") or the old Windows encoding (Excel's ordinary "CSV").
fn decode(b: &[u8]) -> String {
    match b {
        [0xEF, 0xBB, 0xBF, rest @ ..] => String::from_utf8_lossy(rest).into_owned(),
        [0xFF, 0xFE, rest @ ..] => String::from_utf16_lossy(&rest.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect::<Vec<_>>()),
        [0xFE, 0xFF, rest @ ..] => String::from_utf16_lossy(&rest.chunks_exact(2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect::<Vec<_>>()),
        _ => match std::str::from_utf8(b) {
            Ok(s) => s.to_string(),
            Err(_) => b.iter().map(|c| cp1252(*c)).collect(),
        },
    }
}

fn cp1252(b: u8) -> char {
    const HIGH: [char; 32] = [
        '€', '\u{81}', '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', '\u{8d}', 'Ž', '\u{8f}', '\u{90}', '‘', '’', '“', '”', '•', '–', '—', '˜', '™', 'š', '›', 'œ', '\u{9d}', 'ž', 'Ÿ',
    ];
    if (0x80..0xA0).contains(&b) { HIGH[(b - 0x80) as usize] } else { b as char }
}

/// CSV with commas, semicolons (French or German Excel) or tabs; quoted text included.
fn csv(text: &str, max: usize) -> Vec<Vec<DataCell>> {
    let first = text.lines().find(|l| !l.trim().is_empty()).unwrap_or("");
    let outside = |sep: char| { let mut q = false; first.chars().filter(|c| { if *c == '"' { q = !q } !q && *c == sep }).count() };
    let sep = ['\t', ';', ','].into_iter().max_by_key(|s| (outside(*s), *s != ',')).filter(|s| outside(*s) > 0).unwrap_or(',');
    let (mut rows, mut row, mut cell, mut quoted) = (vec![], vec![], String::new(), false);
    let mut it = text.chars().peekable();
    while let Some(c) = it.next() {
        match c {
            '"' if quoted && it.peek() == Some(&'"') => { it.next(); cell.push('"'); }
            '"' if quoted => quoted = false,
            '"' if cell.trim().is_empty() => { quoted = true; cell.clear(); }
            c if quoted => cell.push(c),
            c if c == sep => row.push(std::mem::take(&mut cell)),
            '\r' => {}
            '\n' => { row.push(std::mem::take(&mut cell)); rows.push(std::mem::take(&mut row)); }
            c => cell.push(c),
        }
        if rows.len() > max.saturating_add(50) { break }
    }
    if !cell.is_empty() || !row.is_empty() { row.push(cell); rows.push(row); }
    rows.into_iter().map(|r| r.into_iter().map(|t| { let t = t.trim().to_string(); DataCell { number: number(&t, sep == ','), text: t } }).collect()).collect()
}

/// "1 234,5", "12.5", "25 %", "1'200" (Switzerland), "30 €"… → number. `english`: the comma may separate thousands.
pub fn number(text: &str, english: bool) -> Option<f64> {
    let mut s: String = text.chars().filter(|c| !c.is_whitespace() && !matches!(c, '\'' | '’')).map(|c| if c == '−' { '-' } else { c }).collect();
    for sign in ['%', '€', '$', '£'] {
        s = s.trim_end_matches(sign).trim_start_matches(sign).to_string();
    }
    if !s.contains(|c: char| c.is_ascii_digit()) || s.contains(|c: char| !c.is_ascii_digit() && !matches!(c, '.' | ',' | '-' | '+' | 'e' | 'E')) {
        return None;
    }
    let (dot, comma) = (s.rfind('.'), s.rfind(','));
    let thousands = |s: &str, sep: char| { let mut p = s.trim_start_matches(['-', '+']).split(sep); p.next().is_some_and(|x| (1..=3).contains(&x.len())) && p.all(|x| x.len() == 3) };
    s = match (dot, comma) {
        (Some(d), Some(c)) if d > c => s.replace(',', ""),
        (Some(_), Some(_)) => s.replace('.', "").replace(',', "."),
        (None, Some(_)) if s.matches(',').count() > 1 || (english && thousands(&s, ',')) => if thousands(&s, ',') { s.replace(',', "") } else { return None },
        (None, Some(_)) => s.replace(',', "."),
        (Some(_), None) if s.matches('.').count() > 1 => if thousands(&s, '.') { s.replace('.', "") } else { return None },
        _ => s,
    };
    s.parse::<f64>().ok().filter(|v| v.is_finite())
}
