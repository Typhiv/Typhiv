//! "Web presentation" export: a folder with `presentation.html`, one SVG image per page and a copy of the videos.
//! It opens with a double-click, without internet or installation. Speaker notes are not included (the audience could read them).
use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::json;

use crate::engine::{CompileRequest, Engine};
use crate::error::{Error, Result};
use crate::video::{State, Videos};

const PAGE: &str = include_str!("web_export.html");

/// Sentences of the page, in the interface language (keys: see `web_export.html`).
pub type Texts = HashMap<String, String>;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct WebVideo {
    pub source: String,
    pub name: String,
    pub size: u64,
    pub state: State,
}

/// What the folder contains (or will contain).
#[derive(Debug, Clone, Serialize)]
pub struct WebExport {
    pub pages: usize,
    /// Total size, in bytes.
    pub bytes: u64,
    /// A video is copied if it is "ready"; the others are replaced by their image.
    pub videos: Vec<WebVideo>,
    /// `presentation.html`; `None`: mere size computation, nothing was written.
    pub file: Option<String>,
}

/// File name readable everywhere (USB stick, Mac, page address): plain letters and digits.
fn simple(name: &str) -> String {
    let s: String = name
        .chars()
        .map(|c| match c {
            'à' | 'â' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'î' | 'ï' => 'i',
            'ô' | 'ö' => 'o',
            'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            c if c.is_ascii_alphanumeric() || c == '-' || c == '_' => c,
            _ => '-',
        })
        .take(60)
        .collect();
    let s = s.trim_matches('-').to_string();
    if s.is_empty() { "video".into() } else { s }
}

fn escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// `into`: chosen folder; the presentation goes into a new folder `name` inside (nothing is ever replaced).
/// `None`: only computes the size.
pub fn export(engine: &Engine, req: &CompileRequest, videos: &Videos, into: Option<&Path>, name: &str, lang: &str, texts: &Texts) -> Result<WebExport> {
    let pages = engine.pages_svg(req)?;
    let mut found: Vec<WebVideo> = vec![];
    let mut files: HashMap<String, String> = HashMap::new();
    for v in pages.iter().flat_map(|p| &p.mark.videos) {
        if found.iter().any(|x| x.source == v.source) {
            continue;
        }
        let s = videos.status(&v.source);
        if s.state == State::Ready {
            let (stem, ext) = s.name.rsplit_once('.').unwrap_or((&s.name, "mp4"));
            files.insert(v.source.clone(), format!("videos/{}-{}.{}", found.len() + 1, simple(stem), simple(&ext.to_lowercase())));
        }
        found.push(WebVideo { source: v.source.clone(), name: s.name, size: s.size, state: s.state });
    }
    let data = json!({
        "texts": texts,
        "pages": pages.iter().enumerate().map(|(k, p)| json!({
            "file": format!("pages/{}.svg", k + 1), "w": p.width, "h": p.height, "group": p.mark.group.map(|g| g.to_string()), "enter": p.mark.enter, "reveal": p.mark.reveal,
            "videos": p.mark.videos.iter().map(|v| json!({
                "source": v.source, "file": files.get(&v.source), "web": found.iter().any(|f| f.source == v.source && f.state == State::Web),
                "x": v.x, "y": v.y, "width": v.width, "height": v.height,
                "autoplay": v.autoplay, "looped": v.looped, "muted": v.muted, "start": v.start, "end": v.end,
            })).collect::<Vec<_>>(),
        })).collect::<Vec<_>>(),
    });
    // "<" written differently: a text from the document cannot close the tag or add code.
    let data = data.to_string().replace('<', "\\u003c");
    let lang: String = lang.chars().filter(char::is_ascii_alphabetic).take(3).collect();
    let html = PAGE.replacen("__LANG__", &lang, 1).replacen("__TITLE__", &escape(name), 1).replacen("__DATA__", &data, 1);
    let bytes = html.len() as u64
        + pages.iter().map(|p| p.svg.len() as u64).sum::<u64>()
        + found.iter().filter(|v| v.state == State::Ready).map(|v| v.size).sum::<u64>();
    let mut out = WebExport { pages: pages.len(), bytes, videos: found, file: None };
    let Some(into) = into else { return Ok(out) };
    if !into.is_dir() {
        return Err(Error::msg("Ce dossier n'existe pas."));
    }
    let clean: String = name.chars().map(|c| if c.is_control() || "\\/:*?\"<>|".contains(c) { '-' } else { c }).collect();
    let clean = match clean.trim_matches(|c: char| c == '.' || c == ' ') { "" => "presentation", s => s };
    let mut dir = into.join(clean);
    let mut n = 2;
    // `create_dir` refuses an existing folder: we never write into someone else's.
    while let Err(e) = std::fs::create_dir(&dir) {
        if e.kind() != std::io::ErrorKind::AlreadyExists {
            return Err(e.into());
        }
        dir = into.join(format!("{clean} ({n})"));
        n += 1;
    }
    let write = || -> Result<PathBuf> {
        std::fs::create_dir(dir.join("pages"))?;
        for (k, p) in pages.iter().enumerate() {
            std::fs::write(dir.join(format!("pages/{}.svg", k + 1)), &p.svg)?;
        }
        if !files.is_empty() {
            std::fs::create_dir(dir.join("videos"))?;
        }
        for (source, rel) in &files {
            videos.open(source)?.save(&dir.join(rel))?;
        }
        // Last: if the page is there, everything else is too.
        let file = dir.join("presentation.html");
        std::fs::write(&file, &html)?;
        Ok(file)
    };
    match write() {
        Ok(f) => {
            out.file = Some(f.to_string_lossy().into_owned());
            Ok(out)
        }
        Err(e) => {
            let _ = std::fs::remove_dir_all(&dir); // disk full: no half presentation (folder created just now)
            Err(Error::msg(format!("La présentation web n'a pas pu être écrite : {e}")))
        }
    }
}
