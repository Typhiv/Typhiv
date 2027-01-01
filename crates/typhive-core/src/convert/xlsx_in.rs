//! Excel → Typst: one heading and one table per sheet, with numbers and dates written as in Excel.
use std::collections::HashMap;

use super::office::*;
use super::typ::{self, Cell, Fmt, Piece, Table};
use super::{Imported, Look};
use crate::error::{Error, Result};

/// Maximum rows taken per sheet: beyond that, it is no longer a document but a database.
const MAX_ROWS: usize = 2000;
const MAX_COLS: usize = 60;

#[derive(Default, Clone)]
struct Look1 {
    fmt: Fmt,
    fill: Option<String>,
    align: Option<String>,
    code: String,
    border: bool,
}

/// "BC12" → (column, row), starting at 0.
fn place(r: &str) -> Option<(usize, usize)> {
    let letters = r.chars().take_while(char::is_ascii_alphabetic).count();
    let col = r[..letters].bytes().fold(0usize, |a, b| a.saturating_mul(26).saturating_add((b.to_ascii_uppercase() - b'A') as usize + 1));
    Some((col.checked_sub(1)?, r[letters..].parse::<usize>().ok()?.checked_sub(1)?))
}

fn builtin(id: usize) -> &'static str {
    match id {
        1 => "0", 2 => "0.00", 3 => "#,##0", 4 => "#,##0.00", 9 => "0%", 10 => "0.00%", 11 => "0.00E+00", 14 => "dd/mm/yyyy", 15 => "d-mmm-yy", 16 => "d-mmm", 17 => "mmm-yy", 18 | 20 => "h:mm", 19 | 21 => "h:mm:ss",
        22 => "dd/mm/yyyy h:mm", 37 | 38 => "#,##0", 39 | 40 => "#,##0.00", 45 => "mm:ss", 46 => "[h]:mm:ss", 49 => "@", _ => "General",
    }
}

fn separators(lang: &str) -> (&'static str, char) {
    match lang { "en" => (",", '.'), "de" => (".", ','), _ => ("\u{202f}", ',') }
}

fn general(v: f64, lang: &str) -> String {
    if v != 0.0 && (v.abs() >= 1e15 || v.abs() < 1e-9) { return format!("{v:e}") }
    let digits = (10 - (v.abs().max(1.0).log10().floor() as i32)).clamp(0, 10) as usize;
    let s = format!("{v:.digits$}");
    let s = if s.contains('.') { s.trim_end_matches('0').trim_end_matches('.').to_string() } else { s };
    s.replace('.', &separators(lang).1.to_string())
}

/// Format code without its bracketed instructions, and what is displayed as is: (is text, piece).
fn tokens(code: &str) -> Vec<(bool, String)> {
    let (mut out, mut c): (Vec<(bool, String)>, _) = (vec![], code.chars().peekable());
    let push = |out: &mut Vec<(bool, String)>, lit: bool, s: &str| match out.last_mut() { Some(l) if l.0 == lit => l.1.push_str(s), _ => out.push((lit, s.to_string())) };
    while let Some(ch) = c.next() {
        match ch {
            '"' => { let s: String = c.by_ref().take_while(|c| *c != '"').collect(); push(&mut out, true, &s) }
            '\\' => { if let Some(n) = c.next() { push(&mut out, true, &n.to_string()) } }
            '_' => { c.next(); }
            '*' => { c.next(); }
            '[' => {
                let s: String = c.by_ref().take_while(|c| *c != ']').collect();
                if let Some(m) = s.strip_prefix('$') { push(&mut out, true, m.split('-').next().unwrap_or_default()) }
                else if s.eq_ignore_ascii_case("h") || s.eq_ignore_ascii_case("hh") { push(&mut out, false, "H") }
            }
            c if "€$£¥".contains(c) || c == '\u{a0}' => push(&mut out, true, &c.to_string()),
            c => push(&mut out, false, &c.to_string()),
        }
    }
    out
}

/// Value as Excel displays it.
pub fn show(v: f64, code: &str, lang: &str, date1904: bool) -> String {
    let parts: Vec<&str> = split_sections(code);
    let (code, v, minus) = match (v < 0.0, parts.len()) {
        (true, n) if n >= 2 => (parts[1], -v, false),
        (false, n) if n >= 3 && v == 0.0 => (parts[2], v, false),
        (neg, _) => (parts.first().copied().unwrap_or("General"), v.abs(), neg),
    };
    let t = tokens(code);
    let bare: String = t.iter().filter(|x| !x.0).map(|x| x.1.as_str()).collect();
    let low = bare.to_lowercase();
    if low.contains("general") || bare.trim().is_empty() && !t.iter().any(|x| x.0) || bare == "@" {
        return format!("{}{}", if minus { "-" } else { "" }, general(v, lang));
    }
    if low.contains(['y', 'd', 'h', 's']) || low.contains('m') && !low.contains(['0', '#']) {
        return date(v, &t, lang, date1904).trim().to_string();
    }
    let percent = bare.contains('%');
    let value = if percent { v * 100.0 } else { v };
    let digits: String = bare.chars().filter(|c| "0#?.,/E+".contains(*c)).collect();
    if digits.contains('/') || digits.contains('E') || digits.is_empty() && !t.iter().any(|x| x.0) { return format!("{}{}", if minus { "-" } else { "" }, general(value, lang)) }
    let after = digits.split_once('.').map(|(_, d)| d).unwrap_or("");
    let (must, may) = (after.matches('0').count(), after.chars().filter(|c| "0#?".contains(*c)).count());
    let scale = digits.split('.').next().unwrap_or("").chars().rev().take_while(|c| *c == ',').count();
    let mut s = format!("{:.may$}", value / 1000f64.powi(scale as i32));
    while may > must && s.contains('.') && s.ends_with('0') && s.len() - s.find('.').unwrap_or(0) - 1 > must { s.pop(); }
    let s = s.trim_end_matches('.');
    let (int, dec) = s.split_once('.').unwrap_or((s, ""));
    let (thousand, point) = separators(lang);
    let whole = digits.split('.').next().unwrap_or("");
    let grouped = whole.trim_end_matches(',').contains(',');
    let int: String = if grouped {
        int.chars().rev().collect::<Vec<_>>().chunks(3).map(|c| c.iter().collect::<String>()).collect::<Vec<_>>().join(&thousand.chars().rev().collect::<String>()).chars().rev().collect()
    } else { format!("{int:0>w$}", w = whole.matches('0').count()) };
    let number = if dec.is_empty() { int } else { format!("{int}{point}{dec}") };
    let mut out = String::from(if minus { "-" } else { "" });
    let mut done = digits.is_empty();
    for (lit, x) in &t {
        if *lit { out.push_str(x); continue }
        for c in x.chars() {
            if "0#?.,".contains(c) { if !done { out.push_str(&number); done = true } } else if c != '\u{0}' { out.push(c) }
        }
    }
    out.trim().to_string()
}

fn split_sections(code: &str) -> Vec<&str> {
    let (mut out, mut quoted, mut from) = (vec![], false, 0);
    for (i, c) in code.char_indices() {
        if c == '"' { quoted = !quoted }
        if c == ';' && !quoted { out.push(&code[from..i]); from = i + 1 }
    }
    out.push(&code[from..]);
    out
}

fn date(v: f64, t: &[(bool, String)], lang: &str, date1904: bool) -> String {
    use chrono::{Datelike, Duration, NaiveDate, Timelike};
    let start = if date1904 { NaiveDate::from_ymd_opt(1904, 1, 1) } else { NaiveDate::from_ymd_opt(1899, 12, 30) };
    let secs = (v * 86400.0).round();
    if !(0.0..3e11).contains(&secs) { return general(v, lang) }
    let Some(d) = start.and_then(|s| s.and_hms_opt(0, 0, 0)).and_then(|s| s.checked_add_signed(Duration::seconds(secs as i64))) else { return general(v, lang) };
    let months: [&str; 12] = match lang {
        "en" => ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
        "de" => ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"],
        _ => ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"],
    };
    let days: [&str; 7] = match lang {
        "en" => ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
        "de" => ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"],
        _ => ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"],
    };
    let short = |s: &str| s.chars().take(3).collect::<String>();
    let half = t.iter().any(|x| !x.0 && x.1.to_uppercase().contains("AM/PM"));
    let mut out = String::new();
    let mut hours = false; // "m" after hours: minutes
    for (lit, x) in t {
        if *lit { out.push_str(x); continue }
        let c: Vec<char> = x.replace("AM/PM", "\u{1}").replace("am/pm", "\u{1}").chars().collect();
        let mut i = 0;
        while i < c.len() {
            let k = c[i].to_ascii_lowercase();
            let n = c[i..].iter().take_while(|x| x.to_ascii_lowercase() == k).count();
            let next = c[i + n..].iter().find(|c| c.is_alphabetic()).map(|c| c.to_ascii_lowercase());
            match (k, n) {
                ('\u{1}', _) => out.push_str(if d.hour() < 12 { "AM" } else { "PM" }),
                ('y', 1 | 2) => out.push_str(&format!("{:02}", d.year() % 100)),
                ('y', _) => out.push_str(&d.year().to_string()),
                ('m', _) if n <= 2 && (hours || next == Some('s')) => { out.push_str(&if n == 2 || hours { format!("{:02}", d.minute()) } else { d.minute().to_string() }); hours = false }
                ('m', 1) => out.push_str(&d.month().to_string()),
                ('m', 2) => out.push_str(&format!("{:02}", d.month())),
                ('m', 3) => out.push_str(&short(months[d.month0() as usize])),
                ('m', _) => out.push_str(months[d.month0() as usize]),
                ('d', 1) => out.push_str(&d.day().to_string()),
                ('d', 2) => out.push_str(&format!("{:02}", d.day())),
                ('d', 3) => out.push_str(&short(days[d.weekday().num_days_from_monday() as usize])),
                ('d', _) => out.push_str(days[d.weekday().num_days_from_monday() as usize]),
                ('h', _) => {
                    let h = if c[i] == 'H' && x.starts_with('H') { (secs / 3600.0) as u32 } else if half { (d.hour() + 11) % 12 + 1 } else { d.hour() };
                    out.push_str(&if n >= 2 { format!("{h:02}") } else { h.to_string() });
                    hours = true;
                }
                ('s', _) => out.push_str(&format!("{:02}", d.second())),
                (_, n) => out.extend(&c[i..i + n]),
            }
            i += n;
        }
    }
    out
}

/// Runs of a rich text (`si`, `is`).
fn rich(n: Node<'_, '_>, theme: &Theme) -> Vec<Piece> {
    let mut out = vec![];
    for c in n.children().filter(Node::is_element) {
        match c.tag_name().name() {
            "t" => push_lines(&mut out, c.text().unwrap_or_default(), Fmt::default()),
            "r" => {
                let f = child(c, "rPr").map(|p| font(p, theme)).unwrap_or_default();
                push_lines(&mut out, child(c, "t").and_then(|t| t.text()).unwrap_or_default(), f);
            }
            _ => {}
        }
    }
    out
}
fn push_lines(out: &mut Vec<Piece>, s: &str, f: Fmt) {
    for (i, l) in s.replace("_x000D_", "").split('\n').enumerate() {
        if i > 0 { out.push(Piece::Break) }
        out.push(Piece::Text(l.trim_end_matches('\r').to_string(), f.clone()));
    }
}

fn color(n: Node<'_, '_>, theme: &Theme) -> Option<String> {
    if let Some(c) = at(n, "rgb") { return hex(c.get(c.len().checked_sub(6)?..)?) }
    const ORDER: [&str; 12] = ["lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"];
    let base = theme.colors.get(*ORDER.get(float(at(n, "theme"))? as usize)?)?;
    let tint = float(at(n, "tint")).unwrap_or(0.0);
    let one = |k: usize| u8::from_str_radix(&base[k..k + 2], 16).unwrap_or(0) as f64;
    let shade = |v: f64| if tint < 0.0 { v * (1.0 + tint) } else { v + (255.0 - v) * tint };
    Some(format!("{:02x}{:02x}{:02x}", shade(one(0)) as u8, shade(one(2)) as u8, shade(one(4)) as u8))
}

fn font(p: Node<'_, '_>, theme: &Theme) -> Fmt {
    let yes = |k: &str| child(p, k).is_some_and(|b| !matches!(at(b, "val"), Some("0" | "false" | "none")));
    let vert = child(p, "vertAlign").and_then(|v| at(v, "val"));
    Fmt { bold: yes("b"), italic: yes("i"), under: yes("u"), strike: yes("strike"), sup: vert == Some("superscript"), sub: vert == Some("subscript"), color: child(p, "color").and_then(|c| color(c, theme)).filter(|c| c != "000000"), ..Default::default() }
}

pub fn read(bytes: Vec<u8>, lang: &str) -> Result<Imported> {
    let mut pack = Package::open(bytes)?;
    let main = pack.rels("").into_values().find(|r| r.kind == "officeDocument").map(|r| r.target).unwrap_or_else(|| "xl/workbook.xml".into());
    let book = pack.text(&main).ok_or_else(|| Error::msg("Ce fichier n'est pas un classeur Excel (.xlsx)."))?;
    let book = parse(&book)?;
    if !is(book.root_element(), "workbook") { return Err(Error::msg("Ce fichier n'est pas un classeur Excel (.xlsx).")) }
    let rels = pack.rels(&main);
    let part = |k: &str| rels.values().find(|r| r.kind == k).map(|r| r.target.clone());
    let theme = theme(part("theme").and_then(|p| pack.text(&p)));
    let date1904 = child(book.root_element(), "workbookPr").and_then(|p| at(p, "date1904")).is_some_and(|v| v == "1" || v == "true");
    let (title, author) = properties(&mut pack);
    let mut notes: HashMap<&'static str, usize> = HashMap::new();

    let mut shared: Vec<Vec<Piece>> = vec![];
    if let Some(t) = part("sharedStrings").and_then(|p| pack.text(&p)) {
        shared = kids(parse(&t)?.root_element(), "si").map(|s| rich(s, &theme)).collect();
    }
    let mut looks: Vec<Look1> = vec![];
    if let Some(t) = part("styles").and_then(|p| pack.text(&p)) {
        let x = parse(&t)?;
        let root = x.root_element();
        let list = |k: &str, item: &'static str| child(root, k).map(|n| kids(n, item).collect::<Vec<_>>()).unwrap_or_default();
        let codes: HashMap<usize, String> = list("numFmts", "numFmt").iter().filter_map(|n| Some((float(at(*n, "numFmtId"))? as usize, at(*n, "formatCode")?.to_string()))).collect();
        let (fonts, fills, borders) = (list("fonts", "font"), list("fills", "fill"), list("borders", "border"));
        let normal = fonts.first().map(|f| font(*f, &theme)).unwrap_or_default();
        for f in list("cellXfs", "xf") {
            let id = |k: &str| float(at(f, k)).unwrap_or(0.0) as usize;
            let mut fmt = fonts.get(id("fontId")).map(|f| font(*f, &theme)).unwrap_or_default();
            if fmt.color == normal.color { fmt.color = None }
            let al = child(f, "alignment").and_then(|a| at(a, "horizontal"));
            looks.push(Look1 {
                fmt,
                fill: fills.get(id("fillId")).and_then(|f| down(*f, &["patternFill"])).filter(|p| at(*p, "patternType") == Some("solid")).and_then(|p| child(p, "fgColor")).and_then(|c| color(c, &theme)).filter(|c| c != "ffffff"),
                align: match al { Some("center" | "centerContinuous") => Some("center".into()), Some("right") => Some("right".into()), Some("left") => Some("left".into()), _ => None },
                code: codes.get(&id("numFmtId")).cloned().unwrap_or_else(|| builtin(id("numFmtId")).to_string()),
                border: borders.get(id("borderId")).is_some_and(|b| b.children().any(|s| at(s, "style").is_some())),
            });
        }
    }

    let sheets: Vec<(String, String)> = child(book.root_element(), "sheets").map(|s| kids(s, "sheet").filter_map(|s| {
        if matches!(at(s, "state"), Some("hidden" | "veryHidden")) { *notes.entry("hidden").or_default() += 1; return None }
        Some((at(s, "name")?.to_string(), rels.get(rel_at(s, "id")?)?.target.clone()))
    }).collect()).unwrap_or_default();

    let (mut out, mut widest, mut many) = (vec![], 0f64, sheets.len());
    for (name, path) in &sheets {
        let Some(t) = pack.text(path) else { continue };
        let x = parse(&t)?;
        let root = x.root_element();
        if !is(root, "worksheet") { *notes.entry("chart").or_default() += 1; continue }
        if child(root, "drawing").is_some() { *notes.entry("drawings").or_default() += 1 }
        let mut cells: HashMap<(usize, usize), (Vec<Piece>, usize, bool)> = HashMap::new();
        let (mut rows, mut cols, mut cut) = (0, 0, false);
        let mut hidden_rows = vec![];
        let mut hidden_cols = vec![];
        let mut widths: HashMap<usize, f64> = HashMap::new();
        let standard = child(root, "sheetFormatPr").and_then(|f| float(at(f, "defaultColWidth"))).unwrap_or(10.7);
        for c in child(root, "cols").map(|c| kids(c, "col").collect::<Vec<_>>()).unwrap_or_default() {
            let (a, b) = (float(at(c, "min")).unwrap_or(1.0) as usize, float(at(c, "max")).unwrap_or(1.0) as usize);
            for k in a..=b.min(a.saturating_add(MAX_COLS)) {
                if k == 0 { continue }
                if at(c, "hidden") == Some("1") { hidden_cols.push(k - 1) }
                widths.insert(k - 1, float(at(c, "width")).unwrap_or(standard));
            }
        }
        let mut row_n = 0usize;
        for r in child(root, "sheetData").map(|d| kids(d, "row").collect::<Vec<_>>()).unwrap_or_default() {
            row_n = float(at(r, "r")).map(|v| v as usize).unwrap_or(row_n.saturating_add(1));
            let y = row_n.max(1) - 1;
            if at(r, "hidden") == Some("1") { hidden_rows.push(y); continue }
            let mut next = 0usize;
            for c in kids(r, "c") {
                let (x, _) = at(c, "r").and_then(place).unwrap_or((next, y));
                next = x.saturating_add(1);
                let style = float(at(c, "s")).unwrap_or(0.0) as usize;
                let look = looks.get(style).cloned().unwrap_or_default();
                let v = child(c, "v").and_then(|v| v.text()).unwrap_or_default();
                let (text, number) = match at(c, "t").unwrap_or("n") {
                    "s" => (v.trim().parse::<usize>().ok().and_then(|i| shared.get(i)).cloned().unwrap_or_default(), false),
                    "inlineStr" => (child(c, "is").map(|i| rich(i, &theme)).unwrap_or_default(), false),
                    "b" => (vec![Piece::Text(match (v == "1", lang) { (true, "en") => "TRUE", (false, "en") => "FALSE", (true, "de") => "WAHR", (false, "de") => "FALSCH", (true, _) => "VRAI", _ => "FAUX" }.into(), Fmt::default())], false),
                    "str" | "e" | "d" => { let mut p = vec![]; push_lines(&mut p, v, Fmt::default()); (p, false) }
                    _ => match v.trim().parse::<f64>() {
                        Ok(n) => (vec![Piece::Text(show(n, &look.code, lang, date1904), Fmt::default())], true),
                        Err(_) => { if child(c, "f").is_some() { *notes.entry("formula").or_default() += 1 } (vec![], false) }
                    },
                };
                let filled = text.iter().any(|p| matches!(p, Piece::Text(t, _) if !t.trim().is_empty()));
                if !filled && look.fill.is_none() { continue }
                if y >= MAX_ROWS || x >= MAX_COLS { cut |= filled; continue }
                if filled { rows = rows.max(y + 1); cols = cols.max(x + 1); }
                cells.insert((x, y), (text, style, number));
            }
        }
        if cut { *notes.entry("cut").or_default() += 1 }
        if cells.is_empty() || rows == 0 { many -= 1; continue }
        // The table starts at the first filled row and column.
        let filled = |p: &(Vec<Piece>, usize, bool)| p.0.iter().any(|p| matches!(p, Piece::Text(t, _) if !t.trim().is_empty()));
        let left = cells.iter().filter(|(_, c)| filled(c)).map(|(k, _)| k.0).min().unwrap_or(0);
        let top = cells.iter().filter(|(_, c)| filled(c)).map(|(k, _)| k.1).min().unwrap_or(0);
        let mut merged: HashMap<(usize, usize), (usize, usize)> = HashMap::new();
        let mut covered = std::collections::HashSet::new();
        for m in child(root, "mergeCells").map(|m| kids(m, "mergeCell").collect::<Vec<_>>()).unwrap_or_default() {
            let Some((a, b)) = at(m, "ref").and_then(|r| r.split_once(':')).and_then(|(a, b)| Some((place(a)?, place(b)?))) else { continue };
            let (a, b) = ((a.0.min(b.0), a.1.min(b.1)), (a.0.max(b.0), a.1.max(b.1))); // sometimes written backwards
            if a.0 < left || a.1 < top || a.0 >= cols || a.1 >= rows { continue }
            let (bx, by) = (b.0.min(MAX_COLS - 1), b.1.min(rows - 1));
            cols = cols.max(bx + 1);
            merged.insert(a, (bx + 1 - a.0, by + 1 - a.1));
            for y in a.1..=by { for x in a.0..=bx { if (x, y) != a { covered.insert((x, y)); } } }
        }
        let xs: Vec<usize> = (left..cols).filter(|x| !hidden_cols.contains(x)).collect();
        let ys: Vec<usize> = (top..rows).filter(|y| !hidden_rows.contains(y)).collect();
        if hidden_cols.iter().any(|x| (left..cols).contains(x)) || hidden_rows.iter().any(|y| (top..rows).contains(y)) { *notes.entry("hidden_cells").or_default() += 1 }
        let widths: Vec<f64> = xs.iter().map(|x| widths.get(x).copied().unwrap_or(standard).clamp(1.0, 120.0) * 5.6).collect();
        let total: f64 = widths.iter().sum();
        widest = widest.max(total);
        let bold_row = |y: usize| xs.iter().filter_map(|x| cells.get(&(*x, y))).filter(|c| filled(c)).all(|c| looks.get(c.1).is_some_and(|l| l.fmt.bold) && !c.2);
        let head = ys.len() > 1 && bold_row(ys[0]) && !bold_row(ys[1]);
        let borders = cells.values().filter(|c| looks.get(c.1).is_some_and(|l| l.border)).count() * 3 > cells.len() || down(root, &["tableParts"]).is_some();
        let mut tab = Table { widths, borders, header: head as usize, room: total, ..Default::default() };
        for y in &ys {
            let mut row = vec![];
            for x in &xs {
                if covered.contains(&(*x, *y)) { continue }
                // Columns hidden under a merge: they do not count.
                let (sx, sy) = merged.get(&(*x, *y)).copied().unwrap_or((1, 1));
                let (sx, sy) = ((*x..x + sx).filter(|k| xs.contains(k)).count().max(1), (*y..y + sy).filter(|k| ys.contains(k)).count().max(1));
                let mut cell = Cell { cols: sx, rows: sy, ..Default::default() };
                if let Some((text, style, number)) = cells.get(&(*x, *y)) {
                    let look = looks.get(*style).cloned().unwrap_or_default();
                    let whole: Vec<Piece> = text.iter().map(|p| match p {
                        Piece::Text(t, f) => Piece::Text(t.clone(), if *f == Fmt::default() { look.fmt.clone() } else { f.clone() }),
                        p => p.clone(),
                    }).collect();
                    cell.body = typ::pieces(&whole);
                    cell.fill = look.fill;
                    cell.align = look.align.or(number.then(|| "right".to_string()));
                }
                row.push(cell);
            }
            tab.rows.push(row);
        }
        if sheets.len() > 1 { out.push(format!("= {}", typ::esc(name))) }
        out.push(typ::table(&tab));
    }
    if out.is_empty() { return Err(Error::msg("Ce classeur est vide.")) }
    let _ = many;
    // Wide table: landscape page, and smaller text if still needed.
    let mut look = Look { font: None, size: 10.0, after: 6.0, margin: [56.7; 4], ..Default::default() };
    if widest > look.page.0 - 113.4 { look.page = (look.page.1, look.page.0) }
    let room = look.page.0 - 113.4;
    if widest > room { look.size = (10.0 * room / widest).clamp(5.0, 10.0) }
    Ok(Imported { main: out.join("\n\n"), look, files: vec![], notes: notes.into_iter().map(|(k, n)| (k.to_string(), n)).collect(), title, author, slides: None })
}

/// Rows of a sheet, still as text. Excel writes every row that was ever formatted: a sheet coloured down to the bottom has
/// 1,048,576 of them, nearly all empty (seen on the user's computer, 1 Jan 2027: several seconds to open a chart). They are left
/// out before the XML is parsed.
pub struct Rows {
    text: String,
    /// Number and place of each row with a value, hidden ones aside. Empty: the whole text is parsed, nothing was recognised.
    rows: Vec<(usize, std::ops::Range<usize>)>,
    pub hidden: std::collections::HashSet<usize>,
}

impl Rows {
    fn new(text: String) -> Self {
        let (mut kept, mut rows, mut hidden) = (String::new(), vec![], std::collections::HashSet::new());
        let known = (|| {
            let (mut at, mut before) = (text.find("<sheetData")?, 0);
            let end = text[at..].find("</sheetData>")? + at;
            at += text[at..].find('>')? + 1;
            kept.push_str(&text[..at]);
            while let Some(from) = text[at..end].find("<row").map(|i| at + i) {
                let open = from + text[from..end].find('>')? + 1;
                let tag = &text[from..open];
                at = if tag.ends_with("/>") { open } else { open + text[open..end].find("</row>")? + 6 };
                // A row without a number counts from the one before: none may then be left out.
                let line: usize = tag.split_once(" r=\"")?.1.split_once('"')?.0.parse().ok().filter(|n| *n > before)?;
                before = line;
                let body = &text[open..at];
                let full = ["<v>", "<v ", "<is>", "<is "].iter().any(|v| body.contains(v));
                if tag.contains(" hidden=\"1\"") || tag.contains(" hidden=\"true\"") { hidden.insert(line); }
                else if full { rows.push((line, kept.len()..kept.len() + at - from)); kept.push_str(&text[from..at]); }
            }
            kept.push_str(&text[end..]);
            Some(())
        })();
        match known {
            Some(()) if !rows.is_empty() => { kept.shrink_to_fit(); Self { text: kept, rows, hidden } }
            _ => Self { text, rows: vec![], hidden: Default::default() },
        }
    }
    /// Number of the last row with a value.
    fn last(&self) -> Option<usize> { self.rows.last().map(|r| r.0) }
    /// The sheet with only these rows. `take`: this one or not; `None`: nothing more.
    fn only(&self, mut take: impl FnMut(usize) -> Option<bool>) -> std::borrow::Cow<'_, str> {
        let (Some(first), Some(last)) = (self.rows.first(), self.rows.last()) else { return (&self.text).into() };
        let mut out = self.text[..first.1.start].to_string();
        for (line, at) in &self.rows {
            match take(*line) { Some(true) => out.push_str(&self.text[at.clone()]), Some(false) => {} None => break }
        }
        out.push_str(&self.text[last.1.end..]);
        out.into()
    }
}

/// Workbook opened once, from which parts are then taken (charts, mail merge).
pub struct Book {
    shared: Vec<String>,
    codes: Vec<String>,
    date1904: bool,
    sheets: Vec<(String, Rows)>,
}
impl Book {
    pub fn weight(&self) -> usize { self.sheets.iter().map(|s| s.1.text.len()).sum::<usize>() + self.shared.iter().map(String::len).sum::<usize>() }
}

fn plain_text(p: Vec<Piece>) -> String {
    p.into_iter().map(|p| match p { Piece::Text(t, _) => t, Piece::Break => "\n".into(), Piece::Code(..) => String::new() }).collect()
}

pub fn book(bytes: Vec<u8>) -> Result<Book> {
    let mut pack = Package::open(bytes)?;
    let main = pack.rels("").into_values().find(|r| r.kind == "officeDocument").map(|r| r.target).unwrap_or_else(|| "xl/workbook.xml".into());
    let book = pack.text(&main).ok_or_else(|| Error::msg("Ce fichier n'est pas un classeur Excel (.xlsx)."))?;
    let book = parse(&book)?;
    let rels = pack.rels(&main);
    let part = |k: &str| rels.values().find(|r| r.kind == k).map(|r| r.target.clone());
    let date1904 = child(book.root_element(), "workbookPr").and_then(|p| at(p, "date1904")).is_some_and(|v| v == "1" || v == "true");
    let (none, plain) = (theme(None), plain_text);
    let mut shared: Vec<String> = vec![];
    if let Some(t) = part("sharedStrings").and_then(|p| pack.text(&p)) {
        shared = kids(parse(&t)?.root_element(), "si").map(|s| plain(rich(s, &none))).collect();
    }
    let mut codes: Vec<String> = vec![];
    if let Some(t) = part("styles").and_then(|p| pack.text(&p)) {
        let x = parse(&t)?;
        let own: HashMap<usize, String> = child(x.root_element(), "numFmts").map(|n| kids(n, "numFmt").filter_map(|n| Some((float(at(n, "numFmtId"))? as usize, at(n, "formatCode")?.to_string()))).collect()).unwrap_or_default();
        codes = child(x.root_element(), "cellXfs").map(|n| kids(n, "xf").map(|f| {
            let id = float(at(f, "numFmtId")).unwrap_or(0.0) as usize;
            own.get(&id).cloned().unwrap_or_else(|| builtin(id).to_string())
        }).collect()).unwrap_or_default();
    }
    let list: Vec<(String, String)> = child(book.root_element(), "sheets").map(|s| kids(s, "sheet").filter(|s| !matches!(at(*s, "state"), Some("hidden" | "veryHidden")))
        .filter_map(|s| Some((at(s, "name")?.to_string(), rels.get(rel_at(s, "id")?)?.target.clone()))).collect()).unwrap_or_default();
    let sheets = list.into_iter().filter_map(|(name, path)| Some((name, Rows::new(pack.text(&path)?)))).collect();
    Ok(Book { shared, codes, date1904, sheets })
}

/// The data alone (charts, mail merge): each cell as Excel displays it, and its value if it is a number.
/// Hidden sheets, rows and columns are left out.
/// `zone`: the only part wanted of this sheet, and the rows just above (names of the columns).
pub fn sheets(book: &Book, lang: &str, zone: Option<(crate::data::Zone, &str)>) -> Result<Vec<crate::data::Sheet>> {
    use crate::data::{DataCell, Sheet, ABOVE, MAX_COLS, MAX_ROWS};
    let (shared, codes, date1904, none) = (&book.shared, &book.codes, book.date1904, theme(None));
    let plain = plain_text;
    let mut out = vec![];
    for (name, all) in &book.sheets {
        let wanted = zone.filter(|z| z.1 == name).map(|z| z.0);
        let mut inside = 0;
        let t = all.only(|line| {
            if wanted.is_some_and(|z| line > z.rows.1 || line > ABOVE && line + ABOVE < z.rows.0) { return Some(false) }
            inside += wanted.is_none_or(|z| line >= z.rows.0) as usize;
            (inside <= MAX_ROWS + 51).then_some(true)
        });
        let x = parse(&t)?;
        let root = x.root_element();
        if !is(root, "worksheet") { continue }
        let hidden: Vec<(usize, usize)> = child(root, "cols").map(|c| kids(c, "col").filter(|c| at(*c, "hidden") == Some("1"))
            .filter_map(|c| Some((float(at(c, "min"))? as usize, float(at(c, "max"))? as usize))).collect()).unwrap_or_default();
        let zone = wanted;
        let first = zone.map_or(0, |z| z.cols.0 - 1); // column of the sheet that becomes the first one
        let (mut rows, mut lines): (Vec<Vec<DataCell>>, Vec<usize>) = (vec![], vec![]);
        let (mut line, mut inside) = (0, 0);
        for r in child(root, "sheetData").map(|d| kids(d, "row").collect::<Vec<_>>()).unwrap_or_default() {
            line = at(r, "r").and_then(|n| n.parse().ok()).unwrap_or(line + 1);
            if at(r, "hidden") == Some("1") { continue }
            if let Some(z) = zone {
                if line > z.rows.1 { break }
                if line > ABOVE && line + ABOVE < z.rows.0 { continue }
            }
            let (mut row, mut next) = (vec![], 0);
            for c in kids(r, "c") {
                let x = at(c, "r").and_then(place).map_or(next, |p| p.0);
                next = x + 1;
                if x < first || zone.is_some_and(|z| x >= z.cols.1) { continue }
                let (sheet_col, x) = (x, x - first);
                if x > MAX_COLS || hidden.iter().any(|(a, b)| (*a..=*b).contains(&(sheet_col + 1))) { continue }
                let v = child(c, "v").and_then(|v| v.text()).unwrap_or_default();
                let code = float(at(c, "s")).and_then(|s| codes.get(s as usize)).map(String::as_str).unwrap_or("General");
                let cell = match at(c, "t").unwrap_or("n") {
                    "s" => DataCell { text: v.trim().parse::<usize>().ok().and_then(|i| shared.get(i)).cloned().unwrap_or_default(), number: None },
                    "inlineStr" => DataCell { text: child(c, "is").map(|i| plain(rich(i, &none))).unwrap_or_default(), number: None },
                    "b" => DataCell { text: match (v == "1", lang) { (true, "en") => "TRUE", (false, "en") => "FALSE", (true, "de") => "WAHR", (false, "de") => "FALSCH", (true, _) => "VRAI", _ => "FAUX" }.into(), number: None },
                    // "#N/A", "#DIV/0!": nothing, rather than an error in a letter.
                    "e" => DataCell::default(),
                    "str" | "d" => DataCell { text: v.to_string(), number: None },
                    _ => match v.trim().parse::<f64>() {
                        Ok(n) => {
                            let low: String = tokens(code).iter().filter(|t| !t.0).map(|t| t.1.to_lowercase()).collect();
                            let is_date = low != "general" && low.contains(['y', 'd', 'h', 's', 'm']);
                            DataCell { text: show(n, code, lang, date1904), number: (!is_date).then(|| if low.contains('%') { n * 100.0 } else { n }) }
                        }
                        Err(_) => DataCell::default(),
                    },
                };
                if row.len() <= x { row.resize(x + 1, DataCell::default()) }
                row[x] = cell;
            }
            rows.push(row);
            lines.push(line);
            inside += zone.is_none_or(|z| line >= z.rows.0) as usize;
            if inside > MAX_ROWS + 50 { break }
        }
        let width = rows.iter().map(Vec::len).max().unwrap_or(0);
        let letters = (first + 1..=first + width).filter(|i| !hidden.iter().any(|(a, b)| (*a..=*b).contains(i))).collect();
        // Hidden columns: removed, otherwise they would count as empty columns.
        for row in &mut rows { let mut i = first; row.retain(|_| { i += 1; !hidden.iter().any(|(a, b)| (*a..=*b).contains(&i)) }); }
        out.push(Sheet { name: name.clone(), lines, letters, last: all.last().unwrap_or(line), hidden: all.hidden.clone(), rows });
    }
    Ok(out)
}
