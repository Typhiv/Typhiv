//! Office files (.docx, .xlsx, .pptx): zips of XML text. Read only, with limits (booby-trapped or damaged file).
use std::collections::HashMap;
use std::io::{Cursor, Read};

pub use roxmltree::{Document as Xml, Node};

use crate::error::{Error, Result};

/// A decompressed part larger than this is not a real document.
const MAX_PART: u64 = 200 * 1024 * 1024;

pub struct Package {
    zip: zip::ZipArchive<Cursor<Vec<u8>>>,
    /// Lowercase names → real names (some software changes the case).
    names: HashMap<String, String>,
}

impl Package {
    pub fn open(bytes: Vec<u8>) -> Result<Self> {
        if bytes.starts_with(&[0xD0, 0xCF, 0x11, 0xE0]) {
            return Err(Error::msg("Ce fichier est protégé par un mot de passe, ou enregistré dans l'ancien format d'Office (.doc, .xls, .ppt). Ouvrez-le dans Office et enregistrez-le en .docx, .xlsx ou .pptx, sans mot de passe."));
        }
        let zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| Error::msg("Ce fichier est abîmé, ou ce n'est pas un vrai fichier Office."))?;
        let names = zip.file_names().map(|n| (n.trim_start_matches('/').to_lowercase(), n.to_string())).collect();
        Ok(Self { zip, names })
    }
    pub fn bytes(&mut self, name: &str) -> Option<Vec<u8>> {
        let real = self.names.get(&name.trim_start_matches('/').to_lowercase())?.clone();
        let f = self.zip.by_name(&real).ok()?;
        let mut out = vec![];
        f.take(MAX_PART + 1).read_to_end(&mut out).ok()?;
        (out.len() as u64 <= MAX_PART).then_some(out)
    }
    pub fn text(&mut self, name: &str) -> Option<String> {
        let b = self.bytes(name)?;
        let wide = |le: bool| String::from_utf16_lossy(&b[2..].chunks_exact(2).map(|c| if le { u16::from_le_bytes([c[0], c[1]]) } else { u16::from_be_bytes([c[0], c[1]]) }).collect::<Vec<_>>());
        Some(match b.as_slice() {
            [0xFF, 0xFE, ..] => wide(true),
            [0xFE, 0xFF, ..] => wide(false),
            _ => String::from_utf8_lossy(&b).trim_start_matches('\u{feff}').to_string(),
        })
    }
    pub fn has(&self, name: &str) -> bool {
        self.names.contains_key(&name.trim_start_matches('/').to_lowercase())
    }
    /// Links of a part: id → (kind, target from the zip root or web address, external).
    pub fn rels(&mut self, part: &str) -> HashMap<String, Rel> {
        let (dir, file) = part.rsplit_once('/').unwrap_or(("", part));
        let Some(text) = self.text(&format!("{dir}/_rels/{file}.rels")) else { return HashMap::new() };
        let Ok(x) = parse(&text) else { return HashMap::new() };
        x.root_element()
            .children()
            .filter_map(|r| {
                let outside = at(r, "TargetMode") == Some("External");
                let target = at(r, "Target")?;
                let kind = at(r, "Type")?.rsplit('/').next()?.to_string();
                Some((at(r, "Id")?.to_string(), Rel { kind, target: if outside { target.to_string() } else { resolve(dir, target) }, outside }))
            })
            .collect()
    }
}

#[derive(Clone, Debug)]
pub struct Rel {
    pub kind: String,
    pub target: String,
    pub outside: bool,
}

fn resolve(dir: &str, target: &str) -> String {
    if let Some(t) = target.strip_prefix('/') {
        return t.to_string();
    }
    let mut parts: Vec<&str> = dir.split('/').filter(|p| !p.is_empty()).collect();
    for p in target.split('/') {
        match p {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            p => parts.push(p),
        }
    }
    parts.join("/")
}

/// Elements inside one another: a real document stays far below. Beyond, the reading (and then Typst) would overflow the
/// stack, which closes the whole application and cannot be caught.
const MAX_DEPTH: usize = 150;

pub fn parse(text: &str) -> Result<Xml<'_>> {
    let x = Xml::parse_with_options(text, roxmltree::ParsingOptions { allow_dtd: false, ..Default::default() }).map_err(|e| Error::msg(format!("Une partie de ce fichier est illisible ({e}).")))?;
    let (mut n, mut depth) = (x.root(), 0);
    loop {
        if let Some(c) = n.first_child() {
            (n, depth) = (c, depth + 1);
            if depth > MAX_DEPTH { return Err(Error::msg("Ce fichier est abîmé, ou ce n'est pas un vrai fichier Office.")) }
            continue;
        }
        while n.next_sibling().is_none() {
            match n.parent() { Some(p) => (n, depth) = (p, depth - 1), None => return Ok(x) }
        }
        n = n.next_sibling().unwrap();
    }
}

/// Attribute, whatever its prefix (`w:val`, `val`).
pub fn at<'a>(n: Node<'a, '_>, name: &str) -> Option<&'a str> {
    n.attributes().find(|a| a.name() == name).map(|a| a.value())
}
/// Link identifier `r:…`: `id` also exists without a prefix (shape number).
pub fn rel_at<'a>(n: Node<'a, '_>, name: &str) -> Option<&'a str> {
    n.attributes().find(|a| a.name() == name && a.namespace().is_some_and(|u| u.contains("relationships"))).map(|a| a.value())
}
pub fn is(n: Node<'_, '_>, name: &str) -> bool {
    n.is_element() && n.tag_name().name() == name
}
pub fn child<'a, 'i>(n: Node<'a, 'i>, name: &str) -> Option<Node<'a, 'i>> {
    n.children().find(|c| is(*c, name))
}
/// Chain of children: `down(n, &["spPr", "xfrm"])`.
pub fn down<'a, 'i>(n: Node<'a, 'i>, path: &[&str]) -> Option<Node<'a, 'i>> {
    path.iter().try_fold(n, |n, p| child(n, p))
}
pub fn kids<'a, 'i>(n: Node<'a, 'i>, name: &'static str) -> impl Iterator<Item = Node<'a, 'i>> {
    n.children().filter(move |c| is(*c, name))
}
pub fn find<'a, 'i>(n: Node<'a, 'i>, name: &str) -> Option<Node<'a, 'i>> {
    n.descendants().find(|c| is(*c, name))
}
pub fn float(s: Option<&str>) -> Option<f64> {
    s?.trim().parse::<f64>().ok().filter(|v| v.is_finite())
}
/// Office units → points.
pub const EMU: f64 = 12700.0;
pub const TWIP: f64 = 20.0;

/// `mc:AlternateContent`: the modern version, otherwise the fallback.
pub fn choice<'a, 'i>(n: Node<'a, 'i>) -> Option<Node<'a, 'i>> {
    child(n, "Choice").filter(|c| c.descendants().any(|d| is(d, "txbxContent") || is(d, "blip") || is(d, "oMath"))).or_else(|| child(n, "Fallback")).or_else(|| child(n, "Choice"))
}

/// Valid `rrggbb` colour.
pub fn hex(s: &str) -> Option<String> {
    let s = s.trim_start_matches('#');
    (s.len() == 6 && s.bytes().all(|b| b.is_ascii_hexdigit())).then(|| s.to_lowercase())
}

/// Title and author written in the file properties.
pub fn properties(p: &mut Package) -> (Option<String>, Option<String>) {
    let Some(t) = p.text("docProps/core.xml") else { return (None, None) };
    let Ok(x) = parse(&t) else { return (None, None) };
    let get = |n: &str| find(x.root_element(), n).and_then(|n| n.text()).map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
    (get("title"), get("creator"))
}

/// Theme colours and fonts.
#[derive(Default, Clone, Debug)]
pub struct Theme {
    pub colors: HashMap<String, String>,
    pub major: Option<String>,
    pub minor: Option<String>,
}

pub fn theme(text: Option<String>) -> Theme {
    let mut out = Theme::default();
    let Some(text) = text else { return out };
    let Ok(x) = parse(&text) else { return out };
    if let Some(s) = find(x.root_element(), "clrScheme") {
        for c in s.children().filter(Node::is_element) {
            if let Some(v) = c.children().find(Node::is_element).and_then(|v| at(v, "lastClr").or_else(|| at(v, "val"))).and_then(hex) {
                out.colors.insert(c.tag_name().name().to_string(), v);
            }
        }
    }
    let font = |k: &str| find(x.root_element(), k).and_then(|f| child(f, "latin")).and_then(|l| at(l, "typeface")).filter(|s| !s.is_empty()).map(str::to_string);
    out.major = font("majorFont");
    out.minor = font("minorFont");
    out
}
