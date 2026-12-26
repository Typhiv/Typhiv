//! "Like a Word template": the export takes the styles, headers, footers, margins and colours of a Word file chosen by
//! the user (school, company). The text of that file is never reused, and the file is only read.
use std::collections::{BTreeMap, HashMap};
use std::path::Path;

use super::dom::{xml, HEAD};
use super::office::{self, at, child, down, float, is, kids, parse, Node, Package, Rel, TWIP};
use crate::error::{Error, Result};

const MAX_MODEL: u64 = 100 * 1024 * 1024;
const R: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
/// Placeholder style of ordinary paragraphs: becomes the template's one ("Body Text").
pub const BODY: &str = "TyphivBody";

pub struct Model {
    pack: Package,
    rels: HashMap<String, Rel>,
    styles: String,
    numbering: Option<String>,
    sect: String,
    /// Headers and footers: (kind, "default" / "first" / "even", file).
    ends: Vec<(String, String, String)>,
    /// Text area, in points.
    pub width: f64,
    pub height: f64,
    /// Body text size, in points.
    pub size: f64,
    pub body: Option<String>,
    table: Option<String>,
    accent: Option<String>,
}

fn slice<'a>(text: &'a str, n: Node<'_, '_>) -> &'a str { &text[n.range()] }
fn named(n: Node<'_, '_>) -> String { child(n, "name").and_then(|x| at(x, "val")).unwrap_or_default().trim().to_lowercase() }
fn size_of(n: Option<Node<'_, '_>>) -> Option<f64> { n.and_then(|r| child(r, "sz")).and_then(|z| float(at(z, "val"))).map(|v| v / 2.0).filter(|v| (4.0..=60.0).contains(v)) }

impl Model {
    pub fn open(file: &Path) -> Result<Self> {
        let ext = file.extension().unwrap_or_default().to_string_lossy().to_lowercase();
        if !["docx", "dotx", "docm", "dotm"].contains(&ext.as_str()) { return Err(Error::msg("Choisissez un modèle Word (.docx ou .dotx).")) }
        let meta = std::fs::metadata(file).map_err(|_| Error::msg("Le modèle Word n'est plus à sa place : choisissez-le à nouveau."))?;
        if meta.len() > MAX_MODEL { return Err(Error::msg("Ce modèle Word est trop gros (100 Mo au plus).")) }
        let mut pack = Package::open(std::fs::read(file)?)?;
        let bad = || Error::msg("Ce modèle Word est illisible. Ouvrez-le dans Word, enregistrez-le en .docx, puis recommencez.");
        let main = pack.rels("").into_values().find(|r| r.kind == "officeDocument" && !r.outside).map(|r| r.target).ok_or_else(bad)?;
        let rels = pack.rels(&main);
        let target = |k: &str| rels.values().find(|r| r.kind == k && !r.outside).map(|r| r.target.clone());
        let styles = target("styles").and_then(|p| pack.text(&p)).filter(|s| s.contains("<w:styles")).ok_or_else(bad)?;
        let numbering = target("numbering").and_then(|p| pack.text(&p)).filter(|s| s.contains("<w:numbering"));
        let accent = target("theme").map(|p| office::theme(pack.text(&p))).and_then(|t| t.colors.get("accent1").cloned());
        let doc = pack.text(&main).filter(|s| s.contains("<w:body")).ok_or_else(bad)?;
        let mut m = Model { pack, rels, styles: String::new(), numbering, sect: String::new(), ends: vec![], width: 453.5, height: 660.0, size: 11.0, body: None, table: None, accent };
        let sx = parse(&styles)?;
        m.page(&doc)?;
        m.usage(&doc, sx.root_element())?;
        let root = sx.root_element();
        let by = |id: &str| kids(root, "style").find(|s| at(*s, "styleId") == Some(id));
        let normal = kids(root, "style").find(|s| at(*s, "type") == Some("paragraph") && at(*s, "default") == Some("1"));
        m.size = m.body.as_deref().and_then(by).and_then(|s| size_of(child(s, "rPr")))
            .or_else(|| normal.and_then(|s| size_of(child(s, "rPr"))))
            .or_else(|| size_of(down(root, &["docDefaults", "rPrDefault", "rPr"])))
            .unwrap_or(10.0);
        if let Some(n) = &m.numbering { parse(n)?; }
        drop(sx);
        m.styles = styles;
        Ok(m)
    }

    /// Page, margins, columns, headers and footers of the last section; what it does not state comes from earlier ones.
    fn page(&mut self, doc: &str) -> Result<()> {
        let x = parse(doc)?;
        let mut last = None;
        for s in x.descendants().filter(|n| is(*n, "sectPr") && !n.ancestors().any(|a| is(a, "sectPrChange"))) {
            for r in s.children().filter(|c| is(*c, "headerReference") || is(*c, "footerReference")) {
                let kind = r.tag_name().name().trim_end_matches("Reference").to_string();
                let which = at(r, "type").unwrap_or("default").to_string();
                let Some(part) = office::rel_at(r, "id").and_then(|i| self.rels.get(i)).filter(|r| !r.outside).map(|r| r.target.clone()) else { continue };
                self.ends.retain(|e| (&e.0, &e.1) != (&kind, &which));
                self.ends.push((kind, which, part));
            }
            last = Some(s);
        }
        let Some(s) = last else { return Ok(()) };
        for c in s.children().filter(Node::is_element) {
            if ["headerReference", "footerReference", "sectPrChange", "printerSettings", "type", "footnotePr", "endnotePr"].contains(&c.tag_name().name()) { continue }
            if c.descendants().any(|d| d.attributes().any(|a| a.namespace().is_some_and(|u| u.contains("relationships")))) { continue }
            self.sect += slice(doc, c);
        }
        let v = |n: &str, k: &str, d: f64| child(s, n).and_then(|p| float(at(p, k))).unwrap_or(d * TWIP) / TWIP;
        let cols = child(s, "cols");
        let n = cols.and_then(|c| float(at(c, "num"))).unwrap_or(1.0).clamp(1.0, 6.0);
        let gap = cols.and_then(|c| float(at(c, "space"))).unwrap_or(720.0) / TWIP;
        // A negative margin means "exactly": the space lost is the same.
        let (l, r, t, b) = (v("pgMar", "left", 72.0).abs(), v("pgMar", "right", 72.0).abs(), v("pgMar", "top", 72.0).abs(), v("pgMar", "bottom", 72.0).abs());
        self.width = ((v("pgSz", "w", 595.3) - l - r - v("pgMar", "gutter", 0.0) - gap * (n - 1.0)) / n).clamp(60.0, 3000.0);
        self.height = (v("pgSz", "h", 841.9) - t - b - 40.0).clamp(60.0, 3000.0);
        Ok(())
    }

    /// Styles really used in the template: its ordinary paragraph if it is called "Body Text", and its tables.
    fn usage(&mut self, doc: &str, styles: Node<'_, '_>) -> Result<()> {
        let x = parse(doc)?;
        let name: HashMap<&str, String> = kids(styles, "style").filter_map(|s| Some((at(s, "styleId")?, named(s)))).collect();
        let mut n: BTreeMap<&str, usize> = BTreeMap::new();
        for p in x.descendants().filter(|n| is(*n, "p") && !n.ancestors().any(|a| is(a, "tbl"))) {
            let id = down(p, &["pPr", "pStyle"]).and_then(|s| at(s, "val")).unwrap_or("");
            let len: usize = p.descendants().filter(|d| is(*d, "t")).filter_map(|t| t.text()).map(|t| t.chars().count()).sum();
            let kind = name.get(id).map(String::as_str).unwrap_or("");
            if id.is_empty() || kind == "normal" || ["body", "corps", "text", "paragraph"].iter().any(|w| kind.starts_with(w)) { *n.entry(id).or_default() += len }
        }
        self.body = n.into_iter().filter(|x| x.1 > 0).max_by_key(|x| x.1).map(|x| x.0.to_string()).filter(|id| !id.is_empty() && name.get(id.as_str()).is_some_and(|k| k != "normal"));
        self.table = x.descendants().filter(|n| is(*n, "tblStyle")).filter_map(|t| at(t, "val")).find(|id| name.get(*id).is_some_and(|k| !["normal table", "table normal", "table grid light"].contains(&k.as_str()))).map(String::from);
        Ok(())
    }

    /// A part of the template and everything it uses (header logo, embedded fonts…).
    fn take(&mut self, part: &str, out: &mut BTreeMap<String, Vec<u8>>) {
        if out.contains_key(part) || out.len() > 400 { return }
        let Some(b) = self.pack.bytes(part) else { return };
        out.insert(part.to_string(), b);
        let (dir, file) = part.rsplit_once('/').unwrap_or(("", part));
        let links = format!("{dir}/_rels/{file}.rels");
        if let Some(b) = self.pack.bytes(&links) { out.insert(links.trim_start_matches('/').to_string(), b); }
        for r in self.pack.rels(part).into_values().filter(|r| !r.outside) { self.take(&r.target, out) }
    }

    /// Dresses the export: `parts` is the plain Word file; `lang`: document language; `numbered`: headings numbered by Word.
    pub fn dress(mut self, parts: Vec<(String, Vec<u8>)>, lang: &str, numbered: bool) -> Result<Vec<(String, Vec<u8>)>> {
        let mut own: BTreeMap<String, Vec<u8>> = parts.into_iter().collect();
        let mut text = |k: &str| own.remove(k).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
        let (mine, nums, body, foot, settings, links, foot_links) = (text("word/styles.xml"), text("word/numbering.xml"), text("word/document.xml"), text("word/footnotes.xml"), text("word/settings.xml"), text("word/_rels/document.xml.rels"), text("word/_rels/footnotes.xml.rels"));
        for k in ["word/footer1.xml", "[Content_Types].xml"] { own.remove(k); }

        // Styles: the template's own, found by name ("heading 1" whatever the language of Word); the others are added.
        let theirs = parse(&self.styles)?;
        let ours = parse(&mine)?;
        let mut map: HashMap<String, String> = HashMap::new();
        let mut added = vec![];
        for s in kids(ours.root_element(), "style") {
            let (id, kind) = (at(s, "styleId").unwrap_or_default(), at(s, "type").unwrap_or_default());
            let same = |t: &Node| at(*t, "type") == Some(kind);
            let list = || kids(theirs.root_element(), "style").filter(same);
            let found = if at(s, "default") == Some("1") { list().find(|t| at(*t, "default") == Some("1")) } else { None }.or_else(|| list().find(|t| named(*t) == named(s)));
            if id == "TyphivTable" { if let Some(t) = &self.table { map.insert(id.into(), t.clone()); continue } }
            match found.and_then(|t| at(t, "styleId")) {
                Some(t) => { map.insert(id.into(), t.into()); }
                None => {
                    let taken = kids(theirs.root_element(), "style").any(|t| at(t, "styleId") == Some(id));
                    map.insert(id.into(), if taken { format!("{id}Typhiv") } else { id.into() });
                    added.push(s);
                }
            }
        }
        map.insert(BODY.into(), self.body.clone().unwrap_or_else(|| map.get("Normal").cloned().unwrap_or_default()));
        let heads: Vec<String> = (1..=6).filter_map(|k| map.get(&format!("Heading{k}")).cloned()).collect();
        // The template already numbers its headings: its numbering replaces the document's.
        let theirs_numbered = kids(theirs.root_element(), "style").filter(|s| at(*s, "styleId").is_some_and(|i| heads.iter().any(|h| h == i)))
            .any(|s| down(s, &["pPr", "numPr", "numId"]).and_then(|n| at(n, "val")).is_some_and(|v| v != "0"));

        // Numbering: ours after the template's.
        let top = |x: &str, tag: &'static str, key: &str| -> Result<usize> { Ok(kids(parse(x)?.root_element(), tag).filter_map(|n| at(n, key)?.parse::<usize>().ok()).max().unwrap_or(0)) };
        let (abs, num) = match &self.numbering { Some(n) => (top(n, "abstractNum", "abstractNumId")? + 1, top(n, "num", "numId")?), None => (0, 0) };
        let shift = |x: &str| { let x = bump(x, "<w:numId w:val=\"", num, true); let x = bump(&x, "<w:num w:numId=\"", num, true); let x = bump(&x, "<w:abstractNumId w:val=\"", abs, false); restyle(&bump(&x, "<w:abstractNum w:abstractNumId=\"", abs, false), &map) };
        let nums = if theirs_numbered { without(&nums, "<w:pStyle ") } else { nums };
        let moved = shift(&nums);
        let numbering = match &self.numbering {
            None => moved,
            Some(n) => {
                let (x, y) = (parse(n)?, parse(&moved)?);
                let pick = |tag: &'static str| kids(y.root_element(), tag).map(|k| slice(&moved, k)).collect::<String>();
                let open = x.root_element().first_element_child().map_or(n.len(), |c| c.range().start);
                let a = kids(x.root_element(), "abstractNum").last().map_or(open, |k| k.range().end);
                let b = kids(x.root_element(), "num").last().map_or(a, |k| k.range().end);
                if n[..open].ends_with("/>") || open == n.len() { moved.clone() } else { format!("{}{}{}{}{}", &n[..a], pick("abstractNum"), &n[a..b], pick("num"), &n[b..]) }
            }
        };

        // Styles file: the template's, edited from end to start.
        let mut edits: Vec<(usize, usize, String)> = vec![];
        if let Some(l) = down(theirs.root_element(), &["docDefaults", "rPrDefault", "rPr", "lang"]) { edits.push((l.range().start, l.range().end, format!("<w:lang w:val=\"{lang}\"/>"))) }
        if numbered && !theirs_numbered {
            // The number of the heading list is in our own styles.
            for (k, h) in heads.iter().enumerate() {
                let (Some(s), Some(id)) = (kids(theirs.root_element(), "style").find(|s| at(*s, "styleId") == Some(h)), kids(ours.root_element(), "style").find(|s| at(*s, "styleId") == Some(&format!("Heading{}", k + 1))).and_then(|s| down(s, &["pPr", "numPr", "numId"])).and_then(|n| at(n, "val")).and_then(|v| v.parse::<usize>().ok())) else { continue };
                let code = format!("<w:numPr><w:ilvl w:val=\"{k}\"/><w:numId w:val=\"{}\"/></w:numPr>", id + num);
                match child(s, "pPr") {
                    Some(p) if p.has_children() => {
                        if let Some(o) = child(p, "numPr") { edits.push((o.range().start, o.range().end, code)); continue }
                        let first = p.children().find(|c| c.is_element() && !["pStyle", "keepNext", "keepLines", "pageBreakBefore", "framePr", "widowControl"].contains(&c.tag_name().name()));
                        let i = first.map(|c| c.range().start).or_else(|| p.last_element_child().map(|c| c.range().end)).unwrap_or(p.range().end);
                        edits.push((i, i, code));
                    }
                    Some(p) => edits.push((p.range().start, p.range().end, format!("<w:pPr>{code}</w:pPr>"))),
                    None => {
                        let i = s.children().find(|c| ["rPr", "tblPr", "trPr", "tcPr", "tblStylePr"].iter().any(|n| is(*c, n))).map(|c| c.range().start).or_else(|| s.last_element_child().map(|c| c.range().end));
                        if let Some(i) = i { edits.push((i, i, format!("<w:pPr>{code}</w:pPr>"))) }
                    }
                }
            }
        }
        let mut more = String::new();
        for s in added {
            let id = at(s, "styleId").unwrap_or_default();
            let mut x = slice(&mine, s).replacen(&format!("w:styleId=\"{id}\""), &format!("w:styleId=\"{}\"", map[id]), 1);
            if theirs_numbered { if let Some(n) = down(s, &["pPr", "numPr"]) { x = x.replace(slice(&mine, n), "") } }
            // Our blue is not the template's.
            x = x.replace("<w:color w:val=\"1F5F8B\"/>", "").replace("1F5F8B", &self.accent.clone().unwrap_or_else(|| "808080".into()).to_uppercase());
            x = x.replace(" w:default=\"1\"", "");
            x = bump(&x, "<w:numId w:val=\"", num, true);
            for k in ["basedOn", "next", "link"] { x = rename(&x, &format!("<w:{k} w:val=\""), &map) }
            more += &x;
        }
        let Some(end) = self.styles.rfind("</w:styles>") else { return Err(Error::msg("Ce modèle Word est illisible. Ouvrez-le dans Word, enregistrez-le en .docx, puis recommencez.")) };
        edits.push((end, end, more));
        edits.sort_by_key(|e| std::cmp::Reverse(e.0));
        let mut styles = self.styles.clone();
        for (a, b, t) in edits { styles.replace_range(a..b, &t) }
        parse(&styles)?;
        drop(theirs);

        // Text.
        let page = self.sect.clone();
        let mut refs = String::new();
        let mut rel = String::new();
        let mut kept: BTreeMap<String, Vec<u8>> = BTreeMap::new();
        for (k, (kind, which, part)) in self.ends.clone().into_iter().enumerate() {
            self.take(&part, &mut kept);
            if !kept.contains_key(&part) { continue }
            refs += &format!("<w:{kind}Reference w:type=\"{}\" r:id=\"rEnd{k}\"/>", xml(&which));
            rel += &format!("<Relationship Id=\"rEnd{k}\" Type=\"{R}/{kind}\" Target=\"/{}\"/>", xml(&part));
        }
        for kind in ["theme", "fontTable"] {
            let Some(part) = self.rels.values().find(|r| r.kind == kind && !r.outside).map(|r| r.target.clone()) else { continue };
            self.take(&part, &mut kept);
            if kept.contains_key(&part) { rel += &format!("<Relationship Id=\"rModel{kind}\" Type=\"{R}/{kind}\" Target=\"/{}\"/>", xml(&part)) }
        }
        let at_sect = body.rfind("<w:sectPr>").ok_or_else(|| Error::msg("Export Word impossible."))?;
        let ours_sect = &body[at_sect..body.rfind("</w:body>").unwrap_or(body.len())];
        let ours_size = ours_sect.find("<w:pgSz").map(|i| ours_sect[i..].trim_end_matches("</w:sectPr>")).unwrap_or("");
        let mut body = format!("{}<w:sectPr>{refs}{}</w:sectPr></w:body></w:document>", &body[..at_sect], if page.contains("<w:pgSz") { &page } else { ours_size });
        if !numbered { body = body.replace("<w:numPr><w:ilvl w:val=\"0\"/><w:numId w:val=\"0\"/></w:numPr>", "") }
        let body = restyle(&bump(&body, "<w:numId w:val=\"", num, true), &map);
        let foot = restyle(&bump(&foot, "<w:numId w:val=\"", num, true), &map);

        // Our images next to the template's; links from the root.
        let fix = |l: &str| l.replace("Target=\"media/", "Target=\"/word/typhiv/");
        let links = links.lines().collect::<Vec<_>>().join("\n");
        let links = fix(&links.replace(&format!("<Relationship Id=\"rFoot\" Type=\"{R}/footer\" Target=\"footer1.xml\"/>"), "")).replace("</Relationships>", &format!("{rel}</Relationships>"));
        let mut out: Vec<(String, Vec<u8>)> = vec![];
        let mut types: Vec<(String, String)> = vec![];
        let w = "application/vnd.openxmlformats-officedocument.wordprocessingml";
        for (n, k, t) in [("styles", "styles", styles), ("numbering", "numbering", numbering), ("document", "document.main", body), ("footnotes", "footnotes", foot), ("settings", "settings", self.settings(&settings))] {
            types.push((format!("word/{n}.xml"), format!("{w}.{k}+xml")));
            out.push((format!("word/{n}.xml"), t.into_bytes()));
        }
        out.push(("word/_rels/document.xml.rels".into(), links.into_bytes()));
        out.push(("word/_rels/footnotes.xml.rels".into(), fix(&foot_links).into_bytes()));
        let known = self.pack.text("[Content_Types].xml").unwrap_or_default();
        let known = parse(&known)?;
        let clash: Vec<String> = out.iter().map(|o| o.0.to_lowercase()).collect();
        for (n, b) in kept {
            if clash.contains(&n.to_lowercase()) { return Err(Error::msg("Ce modèle Word est illisible. Ouvrez-le dans Word, enregistrez-le en .docx, puis recommencez.")) }
            if !n.ends_with(".rels") {
                let ext = n.rsplit('.').next().unwrap_or_default().to_lowercase();
                let t = kids(known.root_element(), "Override").find(|o| at(*o, "PartName").is_some_and(|p| p.trim_start_matches('/').eq_ignore_ascii_case(&n)))
                    .or_else(|| kids(known.root_element(), "Default").find(|d| at(*d, "Extension").is_some_and(|e| e.eq_ignore_ascii_case(&ext)))).and_then(|o| at(o, "ContentType")).unwrap_or("application/octet-stream");
                types.push((n.clone(), t.to_string()));
            }
            out.push((n, b));
        }
        for (n, b) in own { out.push((n.replacen("word/media/", "word/typhiv/", 1), b)) }
        let over: String = types.iter().map(|(n, t)| format!("<Override PartName=\"/{}\" ContentType=\"{}\"/>", xml(n), xml(t))).collect();
        out.insert(0, ("[Content_Types].xml".into(), format!("{HEAD}<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Default Extension=\"png\" ContentType=\"image/png\"/><Default Extension=\"jpg\" ContentType=\"image/jpeg\"/><Default Extension=\"jpeg\" ContentType=\"image/jpeg\"/><Default Extension=\"gif\" ContentType=\"image/gif\"/><Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/>{over}</Types>").into_bytes()));
        Ok(out)
    }

    /// Does the template have a real "Heading 1" style?
    pub fn has_headings(&self) -> bool { parse(&self.styles).is_ok_and(|x| kids(x.root_element(), "style").any(|s| named(s) == "heading 1")) }

    /// Our settings, plus those of the template that change the layout (even pages, hyphenation…).
    fn settings(&mut self, ours: &str) -> String {
        let Some(t) = self.rels.values().find(|r| r.kind == "settings" && !r.outside).map(|r| r.target.clone()).and_then(|p| self.pack.text(&p)) else { return ours.into() };
        let Ok(x) = parse(&t) else { return ours.into() };
        let pick = |names: &[&str]| x.root_element().children().filter(|c| c.is_element() && names.contains(&c.tag_name().name()) && slice(&t, *c).starts_with("<w:")).map(|c| slice(&t, c)).collect::<String>();
        let before = pick(&["mirrorMargins", "gutterAtTop", "defaultTabStop", "autoHyphenation", "consecutiveHyphenLimit", "hyphenationZone", "doNotHyphenateCaps", "evenAndOddHeaders"]);
        let after = pick(&["themeFontLang", "clrSchemeMapping", "decimalSymbol", "listSeparator"]);
        ours.replacen("<w:footnotePr>", &format!("{before}<w:footnotePr>"), 1).replace("</w:settings>", &format!("{after}</w:settings>"))
    }
}

/// Adds `by` to the number following each `mark`; `keep_zero`: 0 means "none".
fn bump(x: &str, mark: &str, by: usize, keep_zero: bool) -> String {
    let mut out = String::with_capacity(x.len() + 64);
    for (k, p) in x.split(mark).enumerate() {
        if k == 0 { out += p; continue }
        out += mark;
        let end = p.find('"').unwrap_or(0);
        match p[..end].parse::<usize>() { Ok(n) if n > 0 || !keep_zero => { out += &(n + by).to_string(); out += &p[end..] } _ => out += p }
    }
    out
}

fn rename(x: &str, mark: &str, map: &HashMap<String, String>) -> String {
    let mut out = String::with_capacity(x.len() + 64);
    for (k, p) in x.split(mark).enumerate() {
        if k == 0 { out += p; continue }
        out += mark;
        let end = p.find('"').unwrap_or(0);
        out += &map.get(&p[..end]).map_or_else(|| p[..end].to_string(), |m| xml(m));
        out += &p[end..];
    }
    out
}

fn restyle(x: &str, map: &HashMap<String, String>) -> String {
    ["<w:pStyle w:val=\"", "<w:rStyle w:val=\"", "<w:tblStyle w:val=\""].iter().fold(x.to_string(), |x, m| rename(&x, m, map))
}

/// Without the empty elements that start with `mark`.
fn without(x: &str, mark: &str) -> String {
    x.split(mark).enumerate().map(|(k, p)| if k == 0 { p } else { p.split_once("/>").map_or(p, |q| q.1) }).collect()
}

