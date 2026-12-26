//! Reads a data table (Excel or CSV), for charts and mail merge. The file is only read.
use std::path::Path;

use serde::Serialize;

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

pub fn read(path: &Path, sheet: Option<&str>, lang: &str) -> Result<DataTable> {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let bytes = std::fs::read(path).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => Error::msg(format!("Le fichier « {name} » n'existe plus.")),
        _ => Error::msg(format!("Impossible de lire « {name} » : fermez-le dans Excel, puis réessayez.")),
    })?;
    let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let sheets = match ext.as_str() {
        "xlsx" | "xlsm" => crate::convert::xlsx_in::sheets(bytes, lang)?,
        "csv" | "tsv" | "txt" => vec![Sheet { name, rows: csv(&decode(&bytes)) }],
        _ => return Err(Error::msg("Choisissez un fichier Excel (.xlsx) ou CSV.")),
    };
    table(sheets, sheet)
}

/// Table pasted (Excel, web page) or written by hand.
pub fn from_text(text: &str) -> Result<DataTable> {
    table(vec![Sheet { name: String::new(), rows: csv(text) }], None)
}

fn table(sheets: Vec<Sheet>, wanted: Option<&str>) -> Result<DataTable> {
    let sheets: Vec<Sheet> = sheets.into_iter().map(|s| Sheet { rows: trim(s.rows), ..s }).filter(|s| s.rows.len() > 1).collect();
    let names: Vec<String> = sheets.iter().map(|s| s.name.clone()).collect();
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
fn csv(text: &str) -> Vec<Vec<DataCell>> {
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
        if rows.len() > MAX_ROWS + 50 { break }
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
