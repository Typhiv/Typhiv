//! Last known preview of each project, kept on the computer (Typhiv's data folder, never in the project):
//! the first pages are displayed as soon as it opens, while Typst compiles, and the first page serves as a cover on
//! the home page. Everything can be erased without losing anything: the next compilation rebuilds it.

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::engine::{Engine, Snapshot};
use crate::error::Result;

/// Pages whose image is kept (for the following ones: only their size, so that scrolling does not jump).
pub const PAGES: usize = 6;
/// Maximum space for one project, then for all.
const MAX_PROJECT_BYTES: usize = 12_000_000;
const MAX_TOTAL_BYTES: u64 = 200_000_000;
const MAX_PROJECTS: usize = 80;
const INDEX: &str = "index.json";
const COVER: &str = "cover.png";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CachedPage {
    pub width: f64,
    pub height: f64,
    /// "svg" or "png"; absent: page without a kept image.
    pub kind: Option<String>,
    /// On disk: file name. To the interface: content (SVG text or `data:` address).
    pub data: Option<String>,
    /// Step the preview does not show; absent from previews kept before 0.6.3.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub folded: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Cached {
    /// Main file compiled (`main.typ`).
    pub main: String,
    pub words: usize,
    pub pages: Vec<CachedPage>,
}

/// What a project's card shows on the home page.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Card {
    /// First page (`data:` address), if the project was already compiled.
    pub cover: Option<String>,
    /// Last change of a project file, in seconds since 1970; 0: unknown.
    pub modified: i64,
    /// Project label (to write, draft, to review, done).
    pub status: Option<crate::status::Status>,
}

fn base(data: &Path) -> PathBuf {
    data.join("apercus")
}

fn project_dir(data: &Path, root: &Path) -> PathBuf {
    let mut key = root.to_string_lossy().replace('\\', "/").trim_end_matches('/').to_string();
    if cfg!(windows) {
        key = key.to_lowercase();
    }
    let mut h = DefaultHasher::new();
    key.hash(&mut h);
    base(data).join(format!("{:016x}", h.finish()))
}

fn read_index(dir: &Path) -> Option<Cached> {
    serde_json::from_slice(&std::fs::read(dir.join(INDEX)).ok()?).ok()
}

/// Keeps the preview of the last successful compilation of `root`, if it really is that of `main`. `false`: nothing to
/// keep.
pub fn save(data: &Path, engine: &Engine, root: &str, main: &str) -> Result<bool> {
    let Some(Snapshot { words, pages, cover }) = engine.snapshot(root, main, PAGES) else { return Ok(false) };
    let dir = project_dir(data, Path::new(root));
    std::fs::create_dir_all(&dir)?;
    let mut left = MAX_PROJECT_BYTES;
    let mut kept = vec![];
    let mut out = vec![];
    for (i, p) in pages.into_iter().enumerate() {
        let mut page = CachedPage { width: p.width, height: p.height, kind: None, data: None, folded: p.folded };
        if let Some((kind, bytes)) = p.image.filter(|(_, b)| b.len() <= left) {
            left -= bytes.len();
            let mut h = DefaultHasher::new();
            bytes.hash(&mut h);
            let name = format!("p{i}-{:016x}.{kind}", h.finish());
            // Same image already there: nothing to rewrite.
            if !dir.join(&name).is_file() {
                crate::fsx::write_atomic(&dir.join(&name), &bytes)?;
            }
            page.kind = Some(kind.to_string());
            page.data = Some(name.clone());
            kept.push(name);
        }
        out.push(page);
    }
    if let Some(c) = cover {
        crate::fsx::write_atomic(&dir.join(COVER), &c)?;
    }
    // The list is written after the images, and old images removed after the list: a power cut leaves nothing broken.
    let index = serde_json::to_vec(&Cached { main: main.to_string(), words, pages: out }).map_err(|e| crate::Error::msg(e.to_string()))?;
    crate::fsx::write_atomic(&dir.join(INDEX), &index)?;
    for e in std::fs::read_dir(&dir)?.flatten() {
        let n = e.file_name().to_string_lossy().into_owned();
        if n != INDEX && n != COVER && !kept.contains(&n) {
            let _ = std::fs::remove_file(e.path());
        }
    }
    tidy(data, &dir);
    Ok(true)
}

/// Last preview of `main`, ready to display.
pub fn load(data: &Path, root: &Path, main: &str) -> Option<Cached> {
    let dir = project_dir(data, root);
    let mut c = read_index(&dir).filter(|c| c.main == main && !c.pages.is_empty())?;
    for p in &mut c.pages {
        p.data = p.data.take().and_then(|name| {
            // The name comes from our list; a damaged name must never make us read another file.
            if !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.') || name.contains("..") {
                return None;
            }
            let bytes = std::fs::read(dir.join(name)).ok()?;
            if p.kind.as_deref() == Some("svg") { String::from_utf8(bytes).ok() } else { Some(data_url(&bytes)) }
        });
        if p.data.is_none() {
            p.kind = None;
        }
    }
    Some(c)
}

fn data_url(png: &[u8]) -> String {
    use base64::Engine as _;
    format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png))
}

/// Home page cards, in the same order as `roots`.
pub fn cards(data: &Path, roots: &[PathBuf]) -> Vec<Card> {
    roots
        .iter()
        .map(|r| Card {
            cover: std::fs::read(project_dir(data, r).join(COVER)).ok().map(|b| data_url(&b)),
            modified: crate::project::last_change(r),
            status: crate::status::get(r),
        })
        .collect()
}

/// The project changed name or folder: its preview follows.
pub fn follow(data: &Path, from: &Path, to: &Path) {
    let (a, b) = (project_dir(data, from), project_dir(data, to));
    if a != b && a.is_dir() {
        let _ = std::fs::remove_dir_all(&b);
        let _ = std::fs::rename(a, b);
    }
}

/// Removes the oldest previews beyond the allowed space; the one just written always stays.
fn tidy(data: &Path, current: &Path) {
    let Ok(list) = std::fs::read_dir(base(data)) else { return };
    let mut all: Vec<(std::time::SystemTime, u64, PathBuf)> = list
        .flatten()
        .filter(|e| e.path() != current && e.path().is_dir())
        .map(|e| {
            let when = std::fs::metadata(e.path().join(INDEX)).and_then(|m| m.modified()).unwrap_or(std::time::UNIX_EPOCH);
            (when, size(&e.path()), e.path())
        })
        .collect();
    all.sort_by(|a, b| b.0.cmp(&a.0));
    let (mut total, mut n) = (size(current), 1);
    for (_, bytes, dir) in all {
        total += bytes;
        n += 1;
        if n > MAX_PROJECTS || total > MAX_TOTAL_BYTES {
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}

fn size(dir: &Path) -> u64 {
    std::fs::read_dir(dir).map(|l| l.flatten().filter_map(|e| e.metadata().ok()).map(|m| m.len()).sum()).unwrap_or(0)
}
