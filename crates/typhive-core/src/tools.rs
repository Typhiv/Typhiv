//! Project tools: zip archive, file check, image reduction.

use std::collections::HashSet;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use typst_syntax::{parse, LinkedNode, SyntaxKind};

use crate::error::{Error, Result};

const SKIP_DIRS: &[&str] = &[".git", "build", ".typhive", "node_modules", "images-reduites"];

pub(crate) fn is_skipped(rel: &Path, with_git: bool) -> bool {
    rel.components().any(|c| {
        let n = c.as_os_str().to_string_lossy();
        if n == ".git" {
            return !with_git;
        }
        SKIP_DIRS.contains(&n.as_ref())
    })
}

/// Creates a zip archive of the project (with or without the Git history).
pub fn zip_project(root: &Path, dest: &Path, with_git: bool) -> Result<usize> {
    zip_with_overrides(root, dest, with_git, &Default::default(), wrapper(root, with_git))
}

/// For backups: always "flat" (a restore never removes a root folder).
pub(crate) fn zip_flat(root: &Path, dest: &Path) -> Result<usize> {
    zip_with_overrides(root, dest, false, &Default::default(), None)
}

/// On import, the single folder at the root of a zip is removed (this is how downloaded zips are made).
/// A project whose content is all in a single folder ("src/…") would therefore lose that folder: its export is
/// placed in a folder named after the project, which the import will remove. Other exports stay "flat".
fn wrapper(root: &Path, with_git: bool) -> Option<String> {
    let mut dirs = 0;
    for e in std::fs::read_dir(root).ok()?.flatten() {
        let name = e.file_name();
        let rel = Path::new(&name);
        if is_skipped(rel, with_git) || is_zip_junk(rel) {
            continue;
        }
        if !e.file_type().ok()?.is_dir() {
            return None;
        }
        dirs += 1;
    }
    let name = root.file_name().map(|n| n.to_string_lossy().into_owned()).filter(|n| !n.trim().is_empty() && !n.starts_with('.'));
    (dirs == 1).then(|| name.unwrap_or_else(|| "projet".into()))
}

fn zip_with_overrides(
    root: &Path,
    dest: &Path,
    with_git: bool,
    overrides: &std::collections::HashMap<String, String>,
    wrap: Option<String>,
) -> Result<usize> {
    if let Some(p) = dest.parent() {
        std::fs::create_dir_all(p)?;
    }
    let file = std::fs::File::create(dest)?;
    let mut zw = zip::ZipWriter::new(file);
    let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    let mut n = 0;
    for e in walkdir::WalkDir::new(root).into_iter().filter_map(|e| e.ok()) {
        let rel = match e.path().strip_prefix(root) {
            Ok(r) if !r.as_os_str().is_empty() => r,
            _ => continue,
        };
        if is_skipped(rel, with_git) || e.path() == dest {
            continue;
        }
        let name = rel.to_string_lossy().replace('\\', "/");
        let name = match &wrap {
            Some(w) => format!("{w}/{name}"),
            None => name,
        };
        if e.file_type().is_dir() {
            zw.add_directory(format!("{name}/"), opts).map_err(zerr)?;
        } else if e.file_type().is_file() {
            zw.start_file(name, opts).map_err(zerr)?;
            if let Some(text) = overrides.get(&name_for_override(rel)) {
                zw.write_all(text.as_bytes())?;
            } else {
                let mut f = std::fs::File::open(e.path())?;
                std::io::copy(&mut f, &mut zw)?;
            }
            n += 1;
        }
    }
    zw.finish().map_err(zerr)?;
    Ok(n)
}

fn name_for_override(rel: &Path) -> String {
    rel.to_string_lossy().replace('\\', "/")
}

fn zerr(e: zip::result::ZipError) -> Error {
    Error::msg(format!("Archive zip : {e}"))
}

/// Extracts an archive into `dest` (folder to create, empty or missing). Removes the single root folder, if any.
pub fn unzip_project(zip_path: &Path, dest: &Path) -> Result<usize> {
    if dest.exists() && std::fs::read_dir(dest)?.next().is_some() {
        return Err(Error::msg("Le dossier de destination n'est pas vide."));
    }
    let n = extract_zip(zip_path, dest, true)?;
    sanitize_git_dir(dest);
    Ok(n)
}

/// A project received in a zip "with history" may contain a booby-trapped `.git/config` or hooks (command
/// run by Git at each `status`, filter, credential program…). Only what is harmless is kept:
/// the identity, remotes, branches and a few basic settings; active hooks are deleted.
pub fn sanitize_git_dir(root: &Path) {
    let dot = root.join(".git");
    if !dot.is_dir() {
        return;
    }
    if let Ok(text) = std::fs::read_to_string(dot.join("config")) {
        let _ = crate::fsx::write_atomic(&dot.join("config"), sanitize_git_config(&text).as_bytes());
    }
    if let Ok(rd) = std::fs::read_dir(dot.join("hooks")) {
        for e in rd.flatten() {
            if !e.file_name().to_string_lossy().ends_with(".sample") {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
    let _ = std::fs::remove_file(dot.join("info").join("attributes"));
}

/// Keeps only the harmless sections and keys of a `.git/config`.
pub fn sanitize_git_config(text: &str) -> String {
    const SAFE_CORE: &[&str] = &["repositoryformatversion", "filemode", "bare", "logallrefupdates", "ignorecase", "precomposeunicode", "symlinks", "autocrlf", "eol"];
    const SAFE_REMOTE: &[&str] = &["url", "fetch", "pushurl", "tagopt"];
    const SAFE_BRANCH: &[&str] = &["remote", "merge", "rebase"];
    let mut out = String::new();
    let mut section: Option<String> = None;
    let mut keep_section = false;
    for raw in text.lines() {
        let line = raw.trim();
        if line.starts_with('[') {
            let lower = line.to_lowercase();
            let name = lower.trim_start_matches('[').split([']', ' ', '"']).next().unwrap_or("").to_string();
            keep_section = matches!(name.as_str(), "core" | "remote" | "branch" | "user");
            section = Some(name);
            if keep_section {
                out.push_str(line);
                out.push('\n');
            }
            continue;
        }
        if !keep_section || line.is_empty() || line.starts_with('#') || line.starts_with(';') {
            continue;
        }
        let key = line.split(['=', ' ', '\t']).next().unwrap_or("").to_lowercase();
        let ok = match section.as_deref() {
            Some("core") => SAFE_CORE.contains(&key.as_str()),
            Some("remote") => {
                if key == "url" || key == "pushurl" {
                    // Only the usual web or SSH addresses: no `ext::command` or exotic path.
                    let v = line.split_once('=').map(|x| x.1.trim()).unwrap_or("");
                    v.starts_with("https://") || v.starts_with("git@") || v.starts_with("ssh://")
                } else {
                    SAFE_REMOTE.contains(&key.as_str())
                }
            }
            Some("branch") => SAFE_BRANCH.contains(&key.as_str()),
            Some("user") => matches!(key.as_str(), "name" | "email"),
            _ => false,
        };
        if ok {
            out.push('\t');
            out.push_str(line);
            out.push('\n');
        }
    }
    out
}

/// Free name for a file whose name already exists with a different case: "notes (2).typ", "notes (3).typ"…
fn case_twin(rel: &Path, seen: &mut HashSet<String>) -> std::path::PathBuf {
    let stem = rel.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let ext = rel.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    let mut i = 2;
    loop {
        let c = rel.with_file_name(format!("{stem} ({i}){ext}"));
        if seen.insert(c.to_string_lossy().replace('\\', "/").to_lowercase()) {
            return c;
        }
        i += 1;
    }
}

/// What macOS and Windows put in a zip without it being part of the project.
fn is_zip_junk(p: &Path) -> bool {
    p.components().any(|c| {
        let n = c.as_os_str().to_string_lossy();
        n == "__MACOSX" || n == ".DS_Store" || n == "Thumbs.db" || n == "desktop.ini"
    })
}

/// Extracts, overwriting existing files. `strip_root`: removes the single root folder of a downloaded or
/// exported archive; a backup restore never removes anything (a project may very well
/// have a single folder at its root).
pub(crate) fn extract_zip(zip_path: &Path, dest: &Path, strip_root: bool) -> Result<usize> {
    let mut za = zip::ZipArchive::new(std::fs::File::open(zip_path)?).map_err(zerr)?;
    // Single folder at the root?
    let mut tops = HashSet::new();
    let mut loose = false;
    for i in 0..za.len() {
        let f = za.by_index(i).map_err(zerr)?;
        match f.enclosed_name() {
            Some(p) if is_zip_junk(&p) => {}
            Some(p) => match p.components().next() {
                Some(c) if p.components().count() > 1 || f.is_dir() => {
                    tops.insert(c.as_os_str().to_string_lossy().into_owned());
                }
                _ => loose = true,
            },
            None => return Err(Error::msg("Archive refusée : un chemin sort du dossier.")),
        }
    }
    let strip = if strip_root && !loose && tops.len() == 1 { tops.into_iter().next() } else { None };
    std::fs::create_dir_all(dest)?;
    let mut n = 0;
    let mut seen: HashSet<String> = HashSet::new();
    for i in 0..za.len() {
        let mut f = za.by_index(i).map_err(zerr)?;
        let Some(mut rel) = f.enclosed_name() else { continue };
        if is_zip_junk(&rel) {
            continue;
        }
        if let Some(s) = &strip {
            rel = rel.strip_prefix(s).unwrap_or(&rel).to_path_buf();
        }
        if rel.as_os_str().is_empty() {
            continue;
        }
        // "Notes.typ" and "notes.typ" are the same file on Windows and macOS: the second one gets "(2)".
        if !f.is_dir() && !seen.insert(rel.to_string_lossy().replace('\\', "/").to_lowercase()) {
            rel = case_twin(&rel, &mut seen);
        }
        let out = dest.join(&rel);
        if f.is_dir() {
            std::fs::create_dir_all(&out)?;
        } else {
            if let Some(p) = out.parent() {
                std::fs::create_dir_all(p)?;
            }
            let mut buf = vec![];
            f.read_to_end(&mut buf)?;
            std::fs::File::create(&out)?.write_all(&buf)?;
            n += 1;
        }
    }
    Ok(n)
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct FileIssue {
    /// "broken" (target not found), "mentioned" (name quoted somewhere: probably used) or "unused" (never used).
    pub kind: &'static str,
    pub file: String,
    pub line: usize,
    /// For "broken": the path not found; for "unused": size in bytes.
    pub target: String,
    pub bytes: u64,
    /// For "mentioned": where the file name appears ("file:line"), 5 places at most.
    pub mentions: Vec<String>,
}

const LOADERS: &[&str] = &["include", "image", "bibliography", "read", "csv", "json", "yaml", "toml", "xml", "cbor"];

fn str_value(text: &str) -> String {
    text.trim_matches('"').to_string()
}

fn resolve_ref(file_rel: &str, target: &str) -> Option<String> {
    if target.starts_with('@') || target.contains("://") || target.is_empty() {
        return None; // package or web address
    }
    let mut parts: Vec<&str> = if target.starts_with('/') {
        vec![]
    } else {
        let mut v: Vec<&str> = file_rel.split('/').collect();
        v.pop();
        v
    };
    for seg in target.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            s => parts.push(s),
        }
    }
    Some(parts.join("/"))
}

/// (line, raw path, check_existence) for each string in the file.
fn collect_strings(text: &str) -> Vec<(usize, String, bool)> {
    let root = parse(text);
    let mut out = vec![];
    fn walk(node: &LinkedNode, text: &str, out: &mut Vec<(usize, String, bool)>) {
        if node.kind() == SyntaxKind::Str {
            let line = text[..node.offset()].matches('\n').count() + 1;
            // Is it the first argument of a loading call, or the source of an import/include?
            let mut check = false;
            if let Some(parent) = node.parent() {
                match parent.kind() {
                    SyntaxKind::ModuleImport | SyntaxKind::ModuleInclude => check = true,
                    SyntaxKind::Args => {
                        if let Some(call) = parent.parent() {
                            if call.kind() == SyntaxKind::FuncCall {
                                if let Some(callee) = call.children().next() {
                                    let name = text[callee.range()].to_string();
                                    let first = parent.children().find(|c| c.kind() == SyntaxKind::Str);
                                    check = LOADERS.contains(&name.as_str())
                                        && first.map(|f| f.offset() == node.offset()).unwrap_or(false);
                                }
                            }
                        }
                    }
                    _ => {}
                }
            }
            out.push((line, str_value(&text[node.range()]), check));
        }
        for c in node.children() {
            walk(&c, text, out);
        }
    }
    walk(&LinkedNode::new(&root), text, &mut out);
    out
}

fn is_word_char(c: char) -> bool {
    c.is_alphanumeric()
}

/// Where a file's name is written in other files: first the full name ("logo.svg"),
/// failing that the name without extension ("logo"), to spot a path built like `"images/" + name + ".svg"`.
fn find_mentions(file: &str, haystacks: &[(String, String)]) -> Vec<String> {
    let base = file.rsplit('/').next().unwrap_or(file).to_lowercase();
    let stem = base.rsplit_once('.').map(|(s, _)| s.to_string()).unwrap_or_else(|| base.clone());
    let stem_ok = stem.chars().count() >= 5 && !stem.chars().all(|c| c.is_ascii_digit());
    let scan = |needle: &str, whole_word: bool| -> Vec<String> {
        let mut out = vec![];
        'files: for (name, text) in haystacks {
            if name == file {
                continue;
            }
            for (i, line) in text.lines().enumerate() {
                let low = line.to_lowercase();
                let mut from = 0;
                while let Some(pos) = low[from..].find(needle) {
                    let at = from + pos;
                    let end = at + needle.len();
                    let before = low[..at].chars().next_back();
                    let after = low[end..].chars().next();
                    let bounded = !whole_word || (!before.map(is_word_char).unwrap_or(false) && !after.map(is_word_char).unwrap_or(false));
                    if bounded {
                        out.push(format!("{name}:{}", i + 1));
                        if out.len() >= 5 {
                            break 'files;
                        }
                        continue 'files;
                    }
                    from = end;
                }
            }
        }
        out
    };
    let full = scan(&base, false);
    if !full.is_empty() || !stem_ok {
        return full;
    }
    scan(&stem, true)
}

/// Looks for missing files (broken references), those whose name is quoted elsewhere (probably used)
/// and those whose name appears nowhere.
pub fn check_files(root: &Path, main: Option<&str>) -> Result<Vec<FileIssue>> {
    let mut typs = vec![];
    let mut others = vec![];
    for e in walkdir::WalkDir::new(root).into_iter().filter_map(|e| e.ok()) {
        if !e.file_type().is_file() {
            continue;
        }
        let rel = e.path().strip_prefix(root).unwrap().to_path_buf();
        if is_skipped(&rel, false) || rel.starts_with("fonts") || rel.starts_with(".vscode") {
            continue;
        }
        let name = rel.to_string_lossy().replace('\\', "/");
        let ext = rel.extension().and_then(|x| x.to_str()).unwrap_or("").to_ascii_lowercase();
        match ext.as_str() {
            "typ" => typs.push(name),
            "png" | "jpg" | "jpeg" | "gif" | "svg" | "webp" | "pdf" | "bib" | "yml" | "yaml" | "csv" | "json" | "toml" | "xml" => {
                others.push((name, e.metadata().map(|m| m.len()).unwrap_or(0)))
            }
            _ => {}
        }
    }
    let mut used: HashSet<String> = HashSet::new();
    let mut issues = vec![];
    for t in &typs {
        let text = std::fs::read_to_string(root.join(t)).unwrap_or_default();
        for (line, raw, check) in collect_strings(&text) {
            let Some(res) = resolve_ref(t, &raw) else { continue };
            let exists = root.join(&res).is_file();
            if exists {
                used.insert(res);
            } else if check {
                issues.push(FileIssue { kind: "broken", file: t.clone(), line, target: raw, bytes: 0, mentions: vec![] });
            }
        }
    }
    let main = main.unwrap_or("main.typ");
    // Texts where a file name may be quoted without Typst loading it directly (built path, variable, setting…).
    let mut haystacks: Vec<(String, String)> = vec![];
    for t in &typs {
        haystacks.push((t.clone(), std::fs::read_to_string(root.join(t)).unwrap_or_default()));
    }
    for (name, _) in &others {
        let ext = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
        if matches!(ext.as_str(), "bib" | "yml" | "yaml" | "csv" | "json" | "toml" | "xml") {
            let p = root.join(name);
            if std::fs::metadata(&p).map(|m| m.len() < 2_000_000).unwrap_or(false) {
                haystacks.push((name.clone(), std::fs::read_to_string(p).unwrap_or_default()));
            }
        }
    }
    let classify = |name: String, bytes: u64| -> FileIssue {
        let mentions = find_mentions(&name, &haystacks);
        FileIssue { kind: if mentions.is_empty() { "unused" } else { "mentioned" }, file: name, line: 0, target: String::new(), bytes, mentions }
    };
    for t in &typs {
        if t != main && !used.contains(t) {
            let b = std::fs::metadata(root.join(t)).map(|m| m.len()).unwrap_or(0);
            issues.push(classify(t.clone(), b));
        }
    }
    for (name, bytes) in others {
        if !used.contains(&name) {
            issues.push(classify(name, bytes));
        }
    }
    issues.sort_by(|a, b| (a.kind, &a.file, a.line).cmp(&(b.kind, &b.file, b.line)));
    Ok(issues)
}

#[derive(Debug, Clone, Serialize)]
pub struct ReduceReport {
    pub files: usize,
    pub before: u64,
    pub after: u64,
    pub folder: String,
}

/// Makes lighter copies of large images in `images-reduites/` (the originals are never touched).
pub fn reduce_images(root: &Path, min_bytes: u64, max_px: u32, quality: u8) -> Result<ReduceReport> {
    let out_root = root.join("images-reduites");
    let (mut files, mut before, mut after) = (0, 0u64, 0u64);
    for e in walkdir::WalkDir::new(root).into_iter().filter_map(|e| e.ok()) {
        if !e.file_type().is_file() {
            continue;
        }
        let rel = e.path().strip_prefix(root).unwrap();
        if is_skipped(rel, false) {
            continue;
        }
        let ext = rel.extension().and_then(|x| x.to_str()).unwrap_or("").to_ascii_lowercase();
        if !matches!(ext.as_str(), "png" | "jpg" | "jpeg") {
            continue;
        }
        let size = e.metadata().map(|m| m.len()).unwrap_or(0);
        if size < min_bytes {
            continue;
        }
        let Ok(img) = image::open(e.path()) else { continue };
        let img = if img.width().max(img.height()) > max_px { img.resize(max_px, max_px, image::imageops::FilterType::Triangle) } else { img };
        let dest: PathBuf = out_root.join(rel);
        if let Some(p) = dest.parent() {
            std::fs::create_dir_all(p)?;
        }
        let mut buf = std::io::Cursor::new(vec![]);
        if ext == "png" && img.color().has_alpha() {
            img.write_to(&mut buf, image::ImageFormat::Png).map_err(|e| Error::msg(e.to_string()))?;
        } else {
            let enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buf, quality.clamp(30, 95));
            img.to_rgb8().write_with_encoder(enc).map_err(|e| Error::msg(e.to_string()))?;
        }
        let bytes = buf.into_inner();
        if (bytes.len() as u64) >= size {
            continue; // no gain
        }
        // A PNG turned into JPEG changes extension, to stay honest about the content.
        let dest = if ext == "png" && !img.color().has_alpha() { dest.with_extension("jpg") } else { dest };
        std::fs::write(&dest, &bytes)?;
        files += 1;
        before += size;
        after += bytes.len() as u64;
    }
    Ok(ReduceReport { files, before, after, folder: out_root.to_string_lossy().into_owned() })
}

// ───────────────────────── review comments ─────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CommentItem {
    pub file: String,
    pub line: usize,
    /// Byte positions in the file at the time of the analysis.
    pub start: usize,
    pub end: usize,
    /// Full text of the comment, as written (`// @Marie : à relire`).
    pub raw: String,
    /// `Some("Marie")` for a review comment `// @Marie : …`.
    pub author: Option<String>,
    /// Message without the marker.
    pub message: String,
    pub block: bool,
}

fn parse_review(raw: &str) -> (Option<String>, String) {
    let body = if let Some(b) = raw.strip_prefix("//") {
        b.trim_start_matches('/')
    } else {
        raw.trim_start_matches("/*").trim_end_matches("*/")
    };
    let body = body.trim();
    if let Some(rest) = body.strip_prefix('@') {
        let name: String = rest.chars().take_while(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | '.')).collect();
        // "@ann:reference3", "@eq:...": a Typst reference explained in a comment, not a person.
        let reference = rest[name.len()..].strip_prefix(':').and_then(|r| r.chars().next()).is_some_and(|c| !c.is_whitespace());
        if !name.is_empty() && !reference {
            let msg = rest[name.len()..].trim_start().trim_start_matches(':').trim().to_string();
            return (Some(name), msg);
        }
    }
    (None, body.to_string())
}

/// Lists all comments (`//` and `/* */`) of the .typ files, relying on Typst's real parser:
/// a `//` in a string or a raw code block is therefore never mistaken for a comment.
pub fn scan_comments(root: &Path) -> Result<Vec<CommentItem>> {
    scan_comments_with(root, &Default::default())
}

/// Like `scan_comments`, but the texts in `overrides` (file → content, not saved yet) replace those on disk.
pub fn scan_comments_with(root: &Path, overrides: &std::collections::HashMap<String, String>) -> Result<Vec<CommentItem>> {
    let mut out = vec![];
    for e in walkdir::WalkDir::new(root).into_iter().filter_map(|e| e.ok()) {
        if !e.file_type().is_file() || e.path().extension().and_then(|x| x.to_str()) != Some("typ") {
            continue;
        }
        let rel = e.path().strip_prefix(root).unwrap();
        if is_skipped(rel, false) {
            continue;
        }
        let name = rel.to_string_lossy().replace('\\', "/");
        let text = overrides.get(&name).cloned().unwrap_or_else(|| std::fs::read_to_string(e.path()).unwrap_or_default());
        let tree = parse(&text);
        fn walk(n: &LinkedNode, text: &str, file: &str, out: &mut Vec<CommentItem>) {
            if matches!(n.kind(), SyntaxKind::LineComment | SyntaxKind::BlockComment) {
                let r = n.range();
                let raw = text[r.clone()].to_string();
                let (author, message) = parse_review(&raw);
                out.push(CommentItem {
                    file: file.to_string(),
                    line: text[..r.start].matches('\n').count() + 1,
                    start: r.start,
                    end: r.end,
                    block: n.kind() == SyntaxKind::BlockComment,
                    raw,
                    author,
                    message,
                });
            }
            for c in n.children() {
                walk(&c, text, file, out);
            }
        }
        walk(&LinkedNode::new(&tree), &text, &name, &mut out);
    }
    out.sort_by(|a, b| (&a.file, a.start).cmp(&(&b.file, b.start)));
    Ok(out)
}

/// Text of a file once the comments are removed. A comment alone on its line takes the whole line with it.
/// Refuses if the text to remove is no longer the one that was analysed (the file has changed since).
pub fn strip_comments(text: &str, items: &[&CommentItem]) -> Result<String> {
    let mut list: Vec<&CommentItem> = items.to_vec();
    list.sort_by_key(|c| std::cmp::Reverse(c.start));
    let mut s = text.to_string();
    for c in list {
        if s.get(c.start..c.end) != Some(c.raw.as_str()) {
            return Err(Error::msg(format!("« {} » a changé depuis l'analyse : relance la recherche des commentaires.", c.file)));
        }
        let line_start = s[..c.start].rfind('\n').map(|i| i + 1).unwrap_or(0);
        let line_end = s[c.end..].find('\n').map(|i| c.end + i + 1).unwrap_or(s.len());
        let alone = s[line_start..c.start].trim().is_empty() && s[c.end..line_end].trim().is_empty();
        if alone {
            s.replace_range(line_start..line_end, "");
        } else {
            // comment at the end of a line: the space before it is removed too
            let mut a = c.start;
            while a > line_start && matches!(s.as_bytes()[a - 1], b' ' | b'\t') {
                a -= 1;
            }
            s.replace_range(a..c.end, "");
        }
    }
    Ok(s)
}

fn group<'a>(items: &'a [CommentItem]) -> std::collections::BTreeMap<&'a str, Vec<&'a CommentItem>> {
    let mut m: std::collections::BTreeMap<&str, Vec<&CommentItem>> = Default::default();
    for i in items {
        m.entry(i.file.as_str()).or_default().push(i);
    }
    m
}

/// Removes the chosen comments, directly in the project files. Returns the number of comments removed.
pub fn clean_comments(root: &Path, items: &[CommentItem]) -> Result<usize> {
    // Everything is computed before writing anything: on error, no file is modified.
    let mut results = vec![];
    for (file, list) in group(items) {
        let text = std::fs::read_to_string(crate::project::resolve(root, file)?)?;
        results.push((file, strip_comments(&text, &list)?));
    }
    for (file, text) in results {
        crate::project::write_text(root, file, &text)?;
    }
    Ok(items.len())
}

/// Creates a zip archive of the project with the chosen comments removed; the project itself is not modified.
pub fn export_clean_zip(root: &Path, dest: &Path, items: &[CommentItem]) -> Result<usize> {
    let mut cleaned = std::collections::HashMap::new();
    for (file, list) in group(items) {
        let text = std::fs::read_to_string(crate::project::resolve(root, file)?)?;
        cleaned.insert(file.to_string(), strip_comments(&text, &list)?);
    }
    zip_with_overrides(root, dest, false, &cleaned, wrapper(root, false))
}

/// Formats a Typst document (indentation, spaces, line breaks) with typstyle.
pub fn format_typst(text: &str) -> Result<String> {
    typstyle_core::Typstyle::default()
        .format_text(text)
        .render()
        .map_err(|_| Error::msg("Impossible de mettre en forme : le fichier contient une erreur de syntaxe. Corrigez-la d'abord."))
}
