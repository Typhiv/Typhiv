//! Tables of the document → Excel: one sheet per table, with real numbers, merged cells and bold headers.
use std::collections::HashSet;
use std::path::Path;

use typst_html::{HtmlElement, HtmlNode};

use super::dom::{attr, core, find, name, save, text, tree, xml, HEAD};
use super::Exported;
use crate::engine::CompileRequest;
use crate::error::{Error, Result};

/// "1 234,5", "-12.5", "45 %" → number and format. What looks like an identifier ("007", phone) stays text.
pub(crate) fn value(t: &str) -> Option<(f64, usize)> {
    let t = t.trim().replace('\u{2212}', "-");
    let (t, percent) = match t.strip_suffix('%') { Some(r) => (r.trim_end().to_string(), true), None => (t, false) };
    let t = t.trim_end_matches(['\u{a0}', '\u{202f}']).to_string();
    let digits = t.trim_start_matches('-');
    if digits.is_empty() || !digits.starts_with(|c: char| c.is_ascii_digit()) || digits.len() > 24 { return None }
    // Thousands separated by spaces or apostrophes: in groups of three.
    let groups: Vec<&str> = digits.split([' ', '\u{a0}', '\u{202f}', '\'', '’']).collect();
    let last = groups.len() - 1;
    for (k, g) in groups.iter().enumerate() {
        let whole = g.split([',', '.']).next().unwrap_or("");
        if k > 0 && whole.len() != 3 || k == 0 && last > 0 && (whole.is_empty() || whole.len() > 3) || k < last && g.contains([',', '.']) { return None }
    }
    let joined = groups.concat();
    if joined.matches([',', '.']).count() > 1 || joined.len() > 1 && joined.starts_with('0') && !joined[1..].starts_with([',', '.']) { return None }
    let plain = joined.replace(',', ".");
    if plain.ends_with('.') || plain.chars().filter(char::is_ascii_digit).count() > 15 { return None }
    let v: f64 = plain.parse().ok()?;
    let v = if t.starts_with('-') { -v } else { v };
    let decimals = plain.split_once('.').map_or(0, |p| p.1.len());
    Some(if percent { (v / 100.0, if decimals > 0 { 4 } else { 3 }) } else { (v, if last > 0 { if decimals > 0 { 2 } else { 1 } } else { 0 }) })
}

pub(crate) fn column(mut n: usize) -> String {
    let mut s = String::new();
    loop {
        s.insert(0, (b'A' + (n % 26) as u8) as char);
        if n < 26 { return s }
        n = n / 26 - 1;
    }
}

struct Sheet { name: String, xml: String }

/// Look of a cell: number format, bold, side, background, text colour, several lines, header.
#[derive(Clone, Default, PartialEq)]
struct Style { format: usize, bold: bool, side: Option<&'static str>, fill: Option<String>, color: Option<String>, wrap: bool, head: bool }

/// Bold and colour, if the whole cell has them.
fn whole(nodes: &[HtmlNode]) -> (bool, Option<String>) {
    let list: Vec<&HtmlNode> = nodes.iter().filter(|n| match n { HtmlNode::Tag(_) => false, HtmlNode::Text(t, _) => !t.trim().is_empty(), HtmlNode::Element(e) => name(e) != "i" || !e.children.is_empty(), _ => true }).collect();
    let [HtmlNode::Element(e)] = list[..] else { return (false, None) };
    let (mut b, mut c) = whole(&e.children);
    b |= ["strong", "b"].contains(&name(e).as_str());
    if attr(e, "class").as_deref() == Some("look") {
        let s = attr(e, "style").unwrap_or_default();
        let mut p = s.split('|');
        b |= p.next() == Some("b");
        c = c.or_else(|| p.nth(1).and_then(super::office::hex));
    }
    (b, c)
}

fn sheet(t: &HtmlElement, styles: &mut Vec<Style>) -> String {
    let mut trs = vec![];
    find(&t.children, &|e| name(e) == "tr", &mut trs);
    let (mut rows, mut merges) = (String::new(), vec![]);
    let mut busy: HashSet<(usize, usize)> = HashSet::new();
    let mut wide: Vec<f64> = vec![];
    for (y, tr) in trs.iter().enumerate() {
        rows += &format!("<row r=\"{}\">", y + 1);
        let mut x = 0;
        for td in tr.children.iter().filter_map(|n| match n { HtmlNode::Element(e) if ["td", "th"].contains(&name(e).as_str()) => Some(e), _ => None }) {
            while busy.contains(&(y, x)) { x += 1 }
            let n = |k: &str| attr(td, k).and_then(|v| v.parse::<usize>().ok()).unwrap_or(1).clamp(1, 1000);
            let (w, h) = (n("colspan"), n("rowspan"));
            for a in 0..h { for b in 0..w { busy.insert((y + a, x + b)); } }
            let at = format!("{}{}", column(x), y + 1);
            if w * h > 1 { merges.push(format!("{at}:{}{}", column(x + w - 1), y + h)) }
            let s = super::docx_out::plain(&td.children);
            let head = name(td) == "th";
            if wide.len() < x + w { wide.resize(x + w, 9.0) }
            if w == 1 { let l = s.lines().map(|l| l.chars().count()).max().unwrap_or(0) as f64 * if head { 1.2 } else { 1.05 } + 2.0; wide[x] = wide[x].max(l).min(60.0) }
            let (fill, side) = super::dom::cell(td);
            let (bold, color) = whole(&td.children);
            let number = value(&s).filter(|_| !head);
            let st = Style { format: number.map_or(0, |n| [0, 3, 4, 9, 10][n.1]), bold: bold || head, side: side.filter(|s| number.is_none() || *s != "right"), fill, color, wrap: s.contains('\n') || s.chars().count() > 58, head };
            let k = styles.iter().position(|x| *x == st).unwrap_or_else(|| { styles.push(st); styles.len() - 1 });
            match number {
                Some((v, _)) => rows += &format!("<c r=\"{at}\" s=\"{k}\"><v>{v}</v></c>"),
                None if s.is_empty() => rows += &format!("<c r=\"{at}\" s=\"{k}\"/>"),
                None => rows += &format!("<c r=\"{at}\" s=\"{k}\" t=\"inlineStr\"><is><t xml:space=\"preserve\">{}</t></is></c>", xml(&s)),
            }
            x += w;
        }
        rows += "</row>";
    }
    let cols: String = wide.iter().enumerate().map(|(k, w)| format!("<col min=\"{0}\" max=\"{0}\" width=\"{w:.1}\" customWidth=\"1\"/>", k + 1)).collect();
    let cols = if cols.is_empty() { cols } else { format!("<cols>{cols}</cols>") };
    let merged = if merges.is_empty() { String::new() } else { format!("<mergeCells count=\"{}\">{}</mergeCells>", merges.len(), merges.iter().map(|m| format!("<mergeCell ref=\"{m}\"/>")).collect::<String>()) };
    format!("{HEAD}<worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\">{cols}<sheetData>{rows}</sheetData>{merged}</worksheet>")
}

/// Figure caption, otherwise "Table 1": at most 31 characters, no forbidden sign, never the same name twice.
fn title(want: &str, k: usize, word: &str, used: &[Sheet]) -> String {
    let base: String = want.chars().map(|c| if "\\/?*[]:'".contains(c) || c.is_control() { ' ' } else { c }).collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ");
    let base = if base.is_empty() { format!("{word} {}", k + 1) } else { base };
    let mut n = 1;
    loop {
        let end = if n > 1 { format!(" ({n})") } else { String::new() };
        let s = format!("{}{end}", base.chars().take(31 - end.len()).collect::<String>().trim());
        if !used.iter().any(|u| u.name.to_lowercase() == s.to_lowercase()) { return s }
        n += 1;
    }
}

fn looks(styles: &[Style]) -> String {
    let mut fonts = vec!["<font><sz val=\"11\"/><name val=\"Calibri\"/><family val=\"2\"/></font>".to_string()];
    let mut fills = vec!["<fill><patternFill patternType=\"none\"/></fill>".to_string(), "<fill><patternFill patternType=\"gray125\"/></fill>".to_string()];
    let put = |l: &mut Vec<String>, x: String| l.iter().position(|y| *y == x).unwrap_or_else(|| { l.push(x); l.len() - 1 });
    let xfs: String = styles.iter().map(|s| {
        let color = s.color.as_ref().map(|c| format!("<color rgb=\"FF{}\"/>", c.to_uppercase())).unwrap_or_default();
        let font = put(&mut fonts, format!("<font>{}<sz val=\"11\"/>{color}<name val=\"Calibri\"/><family val=\"2\"/></font>", if s.bold { "<b/>" } else { "" }));
        let fill = s.fill.as_ref().map_or(0, |c| put(&mut fills, format!("<fill><patternFill patternType=\"solid\"><fgColor rgb=\"FF{}\"/><bgColor indexed=\"64\"/></patternFill></fill>", c.to_uppercase())));
        let align = if s.side.is_some() || s.wrap { format!("<alignment{}{}/>", s.side.map(|a| format!(" horizontal=\"{a}\"")).unwrap_or_default(), if s.wrap { " vertical=\"top\" wrapText=\"1\"" } else { "" }) } else { String::new() };
        format!("<xf numFmtId=\"{}\" fontId=\"{font}\" fillId=\"{fill}\" borderId=\"{}\" xfId=\"0\" applyNumberFormat=\"1\" applyFont=\"1\" applyFill=\"1\" applyBorder=\"1\" applyAlignment=\"1\">{align}</xf>", s.format, usize::from(s.head))
    }).collect();
    format!("{HEAD}<styleSheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><fonts count=\"{}\">{}</fonts><fills count=\"{}\">{}</fills><borders count=\"2\"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style=\"thin\"><color rgb=\"FF808080\"/></bottom><diagonal/></border></borders><cellStyleXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs><cellXfs count=\"{}\">{xfs}</cellXfs><cellStyles count=\"1\"><cellStyle name=\"Normal\" xfId=\"0\" builtinId=\"0\"/></cellStyles></styleSheet>", fonts.len(), fonts.concat(), fills.len(), fills.concat(), styles.len())
}

pub fn export_xlsx(req: &CompileRequest, dest: &Path, lang: &str) -> Result<Exported> {
    let (doc, _) = tree(req)?;
    let word = match lang { "de" => "Tabelle", "en" => "Table", _ => "Tableau" };
    let mut found: Vec<(String, &HtmlElement)> = vec![];
    // Figures searched first for their caption; a table inside a table stays in its cell.
    // Without a caption, a sheet is named after the heading that precedes it.
    fn walk<'a>(nodes: &'a [HtmlNode], caption: &str, out: &mut Vec<(String, &'a HtmlElement)>, head: &mut String) {
        for n in nodes {
            let HtmlNode::Element(e) = n else { continue };
            match name(e).as_str() {
                "table" if attr(e, "class").as_deref() != Some("grid") => out.push((if caption.is_empty() { head.clone() } else { caption.to_string() }, e)),
                "h2" | "h3" | "h4" | "h5" | "h6" => *head = text(&e.children).trim().trim_start_matches(|c: char| c.is_ascii_digit() || c == '.').trim().to_string(),
                "figure" => {
                    let mut c = vec![];
                    find(&e.children, &|e| name(e) == "figcaption", &mut c);
                    let t = c.first().map(|c| text(&c.children)).unwrap_or_default();
                    let t = t.trim().to_string();
                    walk(&e.children, &t[super::docx_in::caption_text(&t)..], out, head);
                }
                _ => walk(&e.children, caption, out, head),
            }
        }
    }
    let mut head = String::new();
    walk(&doc.root().children, "", &mut found, &mut head);
    if found.is_empty() { return Err(Error::msg("Ce document ne contient aucun tableau à envoyer vers Excel.")) }
    let mut sheets: Vec<Sheet> = vec![];
    let mut styles = vec![Style::default()];
    for (k, (c, t)) in found.iter().take(200).enumerate() {
        let name = title(c, k, word, &sheets);
        sheets.push(Sheet { name, xml: sheet(t, &mut styles) });
    }
    let each = |f: &dyn Fn(usize, &Sheet) -> String| sheets.iter().enumerate().map(|(k, s)| f(k + 1, s)).collect::<String>();
    let n = sheets.len();
    let mut parts = vec![
        ("[Content_Types].xml".to_string(), format!("{HEAD}<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/><Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/><Override PartName=\"/xl/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml\"/>{}</Types>", each(&|k, _| format!("<Override PartName=\"/xl/worksheets/sheet{k}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>"))).into_bytes()),
        ("_rels/.rels".into(), format!("{HEAD}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/><Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties\" Target=\"docProps/core.xml\"/></Relationships>").into_bytes()),
        ("docProps/core.xml".into(), core("", "")),
        ("xl/workbook.xml".into(), format!("{HEAD}<workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets>{}</sheets></workbook>", each(&|k, s| format!("<sheet name=\"{}\" sheetId=\"{k}\" r:id=\"rId{k}\"/>", xml(&s.name)))).into_bytes()),
        ("xl/_rels/workbook.xml.rels".into(), format!("{HEAD}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">{}<Relationship Id=\"rId{}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/></Relationships>", each(&|k, _| format!("<Relationship Id=\"rId{k}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet{k}.xml\"/>")), n + 1).into_bytes()),
        ("xl/styles.xml".into(), looks(&styles).into_bytes()),
    ];
    for (k, s) in sheets.iter().enumerate() { parts.push((format!("xl/worksheets/sheet{}.xml", k + 1), s.xml.clone().into_bytes())) }
    let bytes = save(dest, parts, vec![])?;
    let notes = if found.len() > 200 { vec![("tables_cut".to_string(), 1)] } else { vec![] };
    Ok(Exported { file: dest.to_string_lossy().into_owned(), bytes, count: n, notes })
}
