//! Operations on a project's folder: file tree, creation, renaming (updating
//! references in the Typst code), importing files from the desktop, search/replace.

use std::collections::BTreeSet;
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};
use walkdir::WalkDir;

use crate::error::{Error, Result};

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Entry {
    /// Relative path with `/`.
    pub path: String,
    pub is_dir: bool,
    /// "typst", "image", "pdf", "bib", "text" or "other"
    pub kind: &'static str,
    pub size: u64,
    /// Last modification, in milliseconds since 1970 (0: folder, or unknown date): a file changed by another
    /// program is thus recognised, even if its size is the same.
    pub modified: u64,
}

/// Size and modification date (in milliseconds).
fn size_and_time(e: &walkdir::DirEntry) -> (u64, u64) {
    let Ok(m) = e.metadata() else { return (0, 0) };
    let time = m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64);
    (m.len(), time)
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ProjectConfig {
    pub main: Option<String>,
    /// Template name if this folder is marked as a "template".
    #[serde(default)]
    pub template: Option<String>,
}

const IGNORED: &[&str] = &[".git", "build", "node_modules", ".typhive"];

pub fn kind_of(path: &str) -> &'static str {
    let ext = path.rsplit('.').next().unwrap_or("").to_lowercase();
    match ext.as_str() {
        "typ" => "typst",
        "png" | "jpg" | "jpeg" | "gif" | "svg" | "webp" => "image",
        "pdf" => "pdf",
        "bib" | "yml" | "yaml" => "bib",
        "txt" | "md" | "json" | "csv" | "toml" | "xml" => "text",
        _ => "other",
    }
}

/// Turns a relative user path into a safe absolute path (never outside the root).
pub fn resolve(root: &Path, rel: &str) -> Result<PathBuf> {
    // "\" separates folders on Windows: it is read the same way everywhere, so that "..\x" is also refused on Mac and Linux
    // (and a project behaves the same way on all computers).
    let rel = rel.replace('\\', "/");
    let rel = rel.trim_start_matches('/');
    let p = Path::new(rel);
    if p.components().any(|c| matches!(c, Component::ParentDir | Component::Prefix(_) | Component::RootDir)) {
        return Err(Error::msg(format!("Chemin non autorisé : {rel}")));
    }
    // On Windows, "notes.typ:secret" is not a file name: it is a "hidden stream" attached to notes.typ, invisible
    // in Explorer and ignored by Git (the text written there would be lost from sight), and "folder/c:" designates a drive.
    if cfg!(windows) && rel.contains(':') {
        return Err(Error::msg(format!("Les deux-points (:) ne sont pas permis dans un nom de fichier sous Windows : {rel}")));
    }
    Ok(root.join(p))
}

/// Does the path designate the `.git` history folder (or its content)? Windows ignores case and trailing dots
/// or spaces: ".GIT", ".git." and ".git" are the same folder.
pub fn is_history_path(rel: &str) -> bool {
    let norm = normalize(&rel.replace('\\', "/"));
    norm.split('/').next().map(|first| first.trim_end_matches(['.', ' ']).eq_ignore_ascii_case(".git")).unwrap_or(false)
}

/// Path a user may modify: in the project, and never in the Git history.
fn user_path(root: &Path, rel: &str) -> Result<PathBuf> {
    if is_history_path(rel) {
        return Err(Error::msg("Le dossier .git contient l'historique du projet : Typhiv ne le modifie jamais directement."));
    }
    resolve(root, rel)
}

fn to_rel(root: &Path, abs: &Path) -> String {
    abs.strip_prefix(root)
        .unwrap_or(abs)
        .components()
        .map(|c| c.as_os_str().to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join("/")
}

pub fn list_tree(root: &Path) -> Result<Vec<Entry>> {
    let mut out = vec![];
    let walker = WalkDir::new(root).min_depth(1).sort_by_file_name().into_iter().filter_entry(|e| {
        let name = e.file_name().to_string_lossy();
        !(e.depth() == 1 && IGNORED.contains(&name.as_ref()))
    });
    for e in walker {
        let e = match e {
            Ok(e) => e,
            // A single unreadable folder (permissions, deleted while reading) must not hide all the others.
            Err(e) if e.depth() > 0 => continue,
            Err(e) => return Err(Error::msg(e.to_string())),
        };
        let path = to_rel(root, e.path());
        let is_dir = e.file_type().is_dir();
        let (size, modified) = if is_dir { (0, 0) } else { size_and_time(&e) };
        out.push(Entry { kind: if is_dir { "dir" } else { kind_of(&path) }, size, modified, path, is_dir });
    }
    // Folders first at each level is not necessary: the frontend builds the tree.
    Ok(out)
}

/// Maximum items of `build/` shown: this folder may belong to another tool, with thousands of files.
const BUILD_SHOWN: usize = 500;

/// List of the Files panel: the project, and the `build/` folder where exported PDFs go (the rest of Typhiv ignores it:
/// search, AI, archives, main file).
pub fn list_shown(root: &Path) -> Result<Vec<Entry>> {
    let mut out = list_tree(root)?;
    for e in WalkDir::new(root.join("build")).sort_by_file_name().into_iter().flatten().take(BUILD_SHOWN) {
        let (path, is_dir) = (to_rel(root, e.path()), e.file_type().is_dir());
        let (size, modified) = if is_dir { (0, 0) } else { size_and_time(&e) };
        out.push(Entry { kind: if is_dir { "dir" } else { kind_of(&path) }, size, modified, path, is_dir });
    }
    Ok(out)
}

/// Last change of a project file, in seconds since 1970 (0: empty or missing folder). A very large folder
/// is not read in full: the date is then approximate.
pub fn last_change(root: &Path) -> i64 {
    WalkDir::new(root)
        .min_depth(1)
        .into_iter()
        .filter_entry(|e| !(e.depth() == 1 && IGNORED.contains(&e.file_name().to_string_lossy().as_ref())))
        .take(3000)
        .flatten()
        .filter(|e| e.file_type().is_file())
        .filter_map(|e| e.metadata().ok()?.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .max()
        .unwrap_or(0)
}

/// Folders too general to be a project: opening a file there would read everything they contain.
pub fn too_wide(dir: &Path, wide: &[PathBuf]) -> bool {
    dir.parent().is_none() || wide.iter().any(|w| w == dir)
}

/// File opened from Explorer (double-click): project folder and path of the file inside. The project is, in
/// order: a known project containing the file (the closest), the first folder above that looks like a project
/// (`.git`, `.typhive` or `typst.toml`), otherwise the file's folder. `wide`: folders never chosen by the
/// second rule (home folder, Documents, Desktop…).
pub fn project_of(file: &Path, known: &[PathBuf], wide: &[PathBuf]) -> Option<(PathBuf, String)> {
    if !file.is_file() {
        return None;
    }
    let parent = file.parent()?;
    let mut best: Option<(PathBuf, String)> = None;
    for k in known {
        if let Some(rel) = crate::recycle::inside(k, file) {
            if k.is_dir() && best.as_ref().is_none_or(|(_, r)| rel.len() < r.len()) {
                best = Some((k.clone(), rel));
            }
        }
    }
    if best.is_some() {
        return best;
    }
    let looks = |d: &Path| [".git", ".typhive", "typst.toml"].iter().any(|m| d.join(m).exists());
    let root = parent.ancestors().find(|d| !too_wide(d, wide) && looks(d)).unwrap_or(parent);
    Some((root.to_path_buf(), to_rel(root, file)))
}

pub fn read_text(root: &Path, rel: &str) -> Result<String> {
    let bytes = std::fs::read(resolve(root, rel)?)?;
    String::from_utf8(bytes).map_err(|_| Error::msg(format!("{rel} n'est pas un fichier texte UTF-8")))
}

pub fn read_bytes(root: &Path, rel: &str) -> Result<Vec<u8>> {
    Ok(std::fs::read(resolve(root, rel)?)?)
}

/// Does the current file use Windows line endings (CRLF)? Only the start is examined.
fn uses_crlf(p: &Path) -> bool {
    use std::io::Read;
    let mut buf = [0u8; 8192];
    let Ok(mut f) = std::fs::File::open(p) else { return false };
    let n = f.read(&mut buf).unwrap_or(0);
    buf[..n].windows(2).any(|w| w == b"\r\n")
}

/// Saves a text file without ever leaving it half written. If the original file used CRLF line
/// endings (the editor normalises them to LF), they are kept: no false line-by-line change in Git.
pub fn write_text(root: &Path, rel: &str, content: &str) -> Result<()> {
    let p = user_path(root, rel)?;
    if let Some(parent) = p.parent() {
        std::fs::create_dir_all(parent)?;
    }
    if !content.contains('\r') && content.contains('\n') && uses_crlf(&p) {
        crate::fsx::write_atomic(&p, content.replace('\n', "\r\n").as_bytes())?;
    } else {
        crate::fsx::write_atomic(&p, content.as_bytes())?;
    }
    Ok(())
}

/// Saves a binary file without ever overwriting another: if the name exists, `-2`, `-3`… is added.
/// Returns the relative path finally used.
pub fn save_new_bytes(root: &Path, rel: &str, bytes: &[u8]) -> Result<String> {
    let rel = rel.trim_start_matches('/');
    let (stem, ext) = match rel.rsplit_once('.') {
        Some((s, e)) if !e.contains('/') => (s.to_string(), format!(".{e}")),
        _ => (rel.to_string(), String::new()),
    };
    let mut candidate = rel.to_string();
    let mut n = 2;
    while user_path(root, &candidate)?.exists() {
        candidate = format!("{stem}-{n}{ext}");
        n += 1;
    }
    let p = resolve(root, &candidate)?;
    if let Some(parent) = p.parent() {
        std::fs::create_dir_all(parent)?;
    }
    // Written next to it then renamed: a power cut never leaves a half-written image.
    crate::fsx::write_atomic(&p, bytes)?;
    Ok(candidate)
}

pub fn create_file(root: &Path, rel: &str, content: &str) -> Result<()> {
    let p = user_path(root, rel)?;
    if p.exists() {
        return Err(Error::msg(format!("« {rel} » existe déjà")));
    }
    write_text(root, rel, content)
}

pub fn create_dir(root: &Path, rel: &str) -> Result<()> {
    let p = user_path(root, rel)?;
    if p.exists() {
        return Err(Error::msg(format!("« {rel} » existe déjà")));
    }
    std::fs::create_dir_all(p)?;
    Ok(())
}

/// Real path of `rel` if it can be deleted (same refusals as `delete`), without deleting anything:
/// the application uses it to send the entry to the system trash.
pub fn deletable(root: &Path, rel: &str) -> Result<PathBuf> {
    let p = resolve(root, rel)?;
    // We reason on the normalised path: "./.git", ".", "a/.." or ".git/" bypass nothing.
    let norm = normalize(&rel.replace('\\', "/"));
    if norm.trim_end_matches(['.', ' ']).is_empty() || is_history_path(&norm) {
        return Err(Error::msg("Suppression refusée : le projet lui-même et son historique (.git) ne se suppriment pas d'ici."));
    }
    if std::fs::symlink_metadata(&p).is_err() {
        return Err(Error::msg(format!("« {rel} » n'existe pas")));
    }
    Ok(p)
}

/// Permanent deletion (no trash).
pub fn delete(root: &Path, rel: &str) -> Result<()> {
    let p = deletable(root, rel)?;
    if p.is_dir() {
        std::fs::remove_dir_all(p)?;
    } else {
        std::fs::remove_file(p)?;
    }
    Ok(())
}

/// Do `a` and `b` designate the same disk entry while their names differ only by case?
fn same_entry(a: &Path, b: &Path) -> bool {
    let (Some(an), Some(bn)) = (a.file_name(), b.file_name()) else { return false };
    let (an, bn) = (an.to_string_lossy(), bn.to_string_lossy());
    if an == bn || an.to_lowercase() != bn.to_lowercase() || a.parent() != b.parent() {
        return false;
    }
    match (std::fs::canonicalize(a), std::fs::canonicalize(b)) {
        (Ok(x), Ok(y)) => x == y,
        _ => false,
    }
}

/// Path of `target` seen from the folder of `from_file` (both relative to the root).
fn relative_from(from_file: &str, target: &str) -> String {
    let from_dir: Vec<&str> = from_file.split('/').collect::<Vec<_>>();
    let from_dir = &from_dir[..from_dir.len().saturating_sub(1)];
    let t: Vec<&str> = target.split('/').collect();
    let common = from_dir.iter().zip(t.iter()).take_while(|(a, b)| a == b).count();
    let mut parts: Vec<String> = vec!["..".into(); from_dir.len() - common];
    parts.extend(t[common..].iter().map(|s| s.to_string()));
    parts.join("/")
}

/// Replaces in `text` any quoted string that designates `old` (absolute or relative to the
/// file `file`) with the equivalent form for `new`. Also handles renaming a folder.
pub fn rewrite_references(text: &str, file: &str, old: &str, new: &str) -> String {
    rewrite_after_rename(text, file, file, None, old, new)
}

/// Quoted paths of a `.typ` file after renaming `old` to `new`. `origin`: where this file was
/// before the renaming; `now`: where it is now (elsewhere if it was moved with its folder).
///
/// Each path is **resolved** (where does it really point?) then rewritten in the same form (from the root
/// "/…", relative, or "./…"). A simple text replacement got paths that go up wrong:
/// "../../images/x.png" in a moved folder became "../../nouveau/../images/x.png".
/// When the file itself moved, its relative paths to existing files are recomputed from its
/// new place (`root` is used to check that they exist: a quoted sentence is not a path).
fn rewrite_after_rename(text: &str, origin: &str, now: &str, root: Option<&Path>, old: &str, new: &str) -> String {
    let (old, new) = (old.trim_matches('/'), new.trim_matches('/'));
    let origin_dir = origin.rsplit_once('/').map(|x| x.0).unwrap_or("");
    let moved_file = origin != now;
    let rewrite = |lit: &str| -> Option<String> {
        if lit.is_empty() || lit.starts_with('@') || lit.contains(['\\', ':', '\t']) || lit.trim() != lit {
            return None;
        }
        let absolute = lit.starts_with('/');
        let target = if absolute { normalize_inside(lit) } else { normalize_inside(&format!("{origin_dir}/{lit}")) }?;
        let after = if target == old {
            new.to_string()
        } else if let Some(rest) = target.strip_prefix(&format!("{old}/")) {
            format!("{new}/{rest}")
        } else {
            target.clone()
        };
        let renamed = after != target;
        if !renamed && (absolute || !moved_file) {
            return None;
        }
        if !renamed && !root.is_some_and(|r| resolve(r, &after).map(|p| p.exists()).unwrap_or(false)) {
            return None;
        }
        let slash = if lit.ends_with('/') && !after.is_empty() { "/" } else { "" };
        if absolute {
            return Some(format!("/{after}{slash}"));
        }
        let r = relative_from(now, &after);
        let dotted = lit.starts_with("./") && !r.starts_with("..");
        Some(format!("{}{r}{slash}", if dotted { "./" } else { "" }))
    };
    // Each piece between two quotes on the same line is a candidate (pieces do not overlap:
    // a lone quote in a sentence shifts nothing).
    let mut out = String::with_capacity(text.len());
    for (i, line) in text.split('\n').enumerate() {
        if i > 0 {
            out.push('\n');
        }
        let parts: Vec<&str> = line.split('"').collect();
        for (k, part) in parts.iter().enumerate() {
            if k > 0 {
                out.push('"');
            }
            let inner = k > 0 && k + 1 < parts.len();
            match inner.then(|| rewrite(part)).flatten() {
                Some(r) => out.push_str(&r),
                None => out.push_str(part),
            }
        }
    }
    out
}

/// Like `normalize`, but `None` if the path leaves the project (more ".." than folders).
pub(crate) fn normalize_inside(path: &str) -> Option<String> {
    let mut parts: Vec<&str> = vec![];
    for p in path.split('/') {
        match p {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            x => parts.push(x),
        }
    }
    Some(parts.join("/"))
}

/// Renames/moves a file or folder and updates the references in all `.typ` files.
/// Returns the list of files whose content was rewritten.
pub fn rename(root: &Path, old: &str, new: &str) -> Result<Vec<String>> {
    let new = new.trim_matches('/');
    if new.is_empty() {
        return Err(Error::msg("Nom vide"));
    }
    let from = user_path(root, old)?;
    let to = user_path(root, new)?;
    if !from.exists() {
        return Err(Error::msg(format!("« {old} » n'existe pas")));
    }
    if to != from && to.starts_with(&from) {
        return Err(Error::msg(format!("Impossible de déplacer « {old} » dans lui-même : choisissez un autre dossier.")));
    }
    let case_only = to.exists() && same_entry(&from, &to);
    if to.exists() && !case_only {
        return Err(Error::msg(format!("« {new} » existe déjà")));
    }
    if let Some(parent) = to.parent() {
        std::fs::create_dir_all(parent)?;
    }
    // Main file before the renaming: the one chosen by the user, or "main.typ" by default.
    let main_before = main_file(root);
    if case_only {
        // Windows and macOS: "Logo.png" → "logo.png" designates the same file; we go through an intermediate name.
        let tmp = from.with_file_name(format!(".typhive-renommage-{}", std::process::id()));
        std::fs::rename(&from, &tmp)?;
        if let Err(e) = std::fs::rename(&tmp, &to) {
            let _ = std::fs::rename(&tmp, &from);
            return Err(e.into());
        }
    } else {
        std::fs::rename(&from, &to)?;
    }
    // The main file follows its renaming (or that of its folder): renaming "main.typ" to "these.typ"
    // must not cause another file to be compiled instead.
    let cfg = load_config(root);
    if let Some(m) = main_before.as_deref() {
        let moved = if m == old.trim_matches('/') {
            Some(new.to_string())
        } else {
            m.strip_prefix(&format!("{}/", old.trim_matches('/'))).map(|rest| format!("{new}/{rest}"))
        };
        if let Some(m) = moved {
            save_config(root, &ProjectConfig { main: Some(m), ..cfg })?;
        }
    }
    crate::suggestions::moved(root, old, new);
    crate::commons::moved(root, old, new);
    let mut changed = vec![];
    for e in list_tree(root)? {
        if e.is_dir || e.kind != "typst" {
            continue;
        }
        let Ok(text) = read_text(root, &e.path) else { continue };
        // The file may itself have been moved: its relative references start from its former location.
        let origin = if e.path == new {
            old.to_string()
        } else if let Some(rest) = e.path.strip_prefix(&format!("{new}/")) {
            format!("{old}/{rest}")
        } else {
            e.path.clone()
        };
        let updated = rewrite_after_rename(&text, &origin, &e.path, Some(root), old, new);
        if updated != text {
            write_text(root, &e.path, &updated)?;
            changed.push(e.path);
        }
    }
    Ok(changed)
}

pub(crate) fn normalize(path: &str) -> String {
    let mut parts: Vec<&str> = vec![];
    for p in path.split('/') {
        match p {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            x => parts.push(x),
        }
    }
    parts.join("/")
}

/// Copies external files or folders (desktop, etc.) into the project, without overwriting anything.
/// Replaced image or PDF: its path (the extension follows the new file) and the Typst files updated.
#[derive(Debug, Serialize)]
pub struct Replaced {
    pub path: String,
    pub changed: Vec<String>,
}

/// Puts the content of `source` in place of the image or PDF `rel`: same folder, same name. If the format changes
/// (png → jpg), the extension follows and so do the references in the code: Typst reads the format from the
/// extension. `discard` makes the old file disappear (trash); if it refuses, nothing is changed.
pub fn replace_file(root: &Path, rel: &str, source: &Path, discard: impl FnOnce(&Path) -> Result<()>) -> Result<Replaced> {
    let rel = normalize(&rel.replace('\\', "/"));
    let old = user_path(root, &rel)?;
    if !old.is_file() {
        return Err(Error::msg(format!("« {rel} » n'existe pas")));
    }
    let picture = |p: &str| matches!(kind_of(p), "image" | "pdf");
    if !picture(&rel) || !picture(&source.to_string_lossy()) {
        return Err(Error::msg("Choisissez une image (PNG, JPG, GIF, SVG, WebP) ou un PDF."));
    }
    if matches!((std::fs::canonicalize(&old), std::fs::canonicalize(source)), (Ok(a), Ok(b)) if a == b) {
        return Err(Error::msg("C'est déjà ce fichier : choisissez-en un autre."));
    }
    let ext = |p: &Path| p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let same_format = |a: &str, b: &str| a == b || (matches!(a, "jpg" | "jpeg") && matches!(b, "jpg" | "jpeg"));
    let new_ext = ext(source);
    let path = if same_format(&ext(&old), &new_ext) { rel.clone() } else { format!("{}.{new_ext}", rel.rsplit_once('.').map_or(rel.as_str(), |(stem, _)| stem)) };
    if path != rel && user_path(root, &path)?.exists() {
        return Err(Error::msg(format!("« {path} » existe déjà")));
    }
    // The new content is read and written alongside before touching the old one: unreadable file or full disk, nothing is lost.
    let bytes = std::fs::read(source)?;
    if bytes.is_empty() {
        return Err(Error::msg("Ce fichier est vide : choisissez-en un autre."));
    }
    let tmp = old.with_file_name(format!(".typhive-remplacement-{}", std::process::id()));
    if let Err(e) = std::fs::write(&tmp, &bytes).map_err(Error::from).and_then(|_| discard(&old)) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    if std::fs::rename(&tmp, &old).is_err() {
        let _ = std::fs::remove_file(&tmp);
        crate::fsx::write_atomic(&old, &bytes)?;
    }
    let changed = if path == rel { vec![] } else { rename(root, &rel, &path)? };
    Ok(Replaced { path, changed })
}

pub fn import_paths(root: &Path, dest_dir: &str, sources: &[PathBuf]) -> Result<Vec<String>> {
    let dest = resolve(root, dest_dir)?;
    std::fs::create_dir_all(&dest)?;
    let mut created = vec![];
    let dest_real = std::fs::canonicalize(&dest).unwrap_or_else(|_| dest.clone());
    for src in sources {
        let name = src.file_name().ok_or_else(|| Error::msg("Nom de fichier invalide"))?;
        // Copying "chapitres" into "chapitres" (or deeper) would endlessly copy what was just copied.
        if src.is_dir() && std::fs::canonicalize(src).map(|s| dest_real.starts_with(&s)).unwrap_or(false) {
            return Err(Error::msg(format!(
                "Impossible de copier le dossier « {} » dans lui-même : choisissez un autre dossier de destination.",
                name.to_string_lossy()
            )));
        }
        let target = unique_path(&dest.join(name));
        if src.is_dir() {
            for e in WalkDir::new(src) {
                let e = e.map_err(|e| Error::msg(e.to_string()))?;
                let rel = e.path().strip_prefix(src).unwrap();
                let t = target.join(rel);
                if e.file_type().is_dir() {
                    std::fs::create_dir_all(&t)?;
                } else {
                    if let Some(p) = t.parent() {
                        std::fs::create_dir_all(p)?;
                    }
                    std::fs::copy(e.path(), &t)?;
                    created.push(to_rel(root, &t));
                }
            }
        } else {
            std::fs::copy(src, &target)?;
            created.push(to_rel(root, &target));
        }
    }
    Ok(created)
}

fn unique_path(p: &Path) -> PathBuf {
    if !p.exists() {
        return p.to_path_buf();
    }
    let stem = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let ext = p.extension().map(|s| format!(".{}", s.to_string_lossy())).unwrap_or_default();
    for i in 1.. {
        let c = p.with_file_name(format!("{stem} ({i}){ext}"));
        if !c.exists() {
            return c;
        }
    }
    unreachable!()
}

pub fn load_config(root: &Path) -> ProjectConfig {
    std::fs::read_to_string(root.join(".typhive/project.json"))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save_config(root: &Path, cfg: &ProjectConfig) -> Result<()> {
    std::fs::create_dir_all(root.join(".typhive"))?;
    crate::fsx::write_atomic(&root.join(".typhive/project.json"), serde_json::to_string_pretty(cfg)?.as_bytes())?;
    Ok(())
}

/// Main file: the one chosen by the user, otherwise `main.typ`, otherwise the first `.typ`.
pub fn main_file(root: &Path) -> Option<String> {
    let cfg = load_config(root);
    if let Some(m) = cfg.main {
        if root.join(&m).is_file() {
            return Some(m);
        }
    }
    if root.join("main.typ").is_file() {
        return Some("main.typ".into());
    }
    // Files added by Typhiv are never the document: with "references/" made in a project whose document is "these.typ", they came first.
    let files: Vec<String> = list_tree(root).ok()?.into_iter().filter(|e| e.kind == "typst" && !["references/", "schema/", "annotations/"].iter().any(|f| e.path.starts_with(f))).map(|e| e.path).collect();
    files.iter().find(|f| !crate::deck::HELPERS.contains(&f.as_str())).or(files.first()).cloned()
}

/// Files that may be the document, when nothing tells which one: not chosen by the user, no `main.typ`, several `.typ`.
/// Those no other file includes or imports come alone, if there are any. Empty: `main_file` is certain.
pub fn main_choices(root: &Path) -> Vec<String> {
    if load_config(root).main.is_some_and(|m| root.join(m).is_file()) || root.join("main.typ").is_file() {
        return vec![];
    }
    let own = |f: &String| !["references/", "schema/", "annotations/"].iter().any(|d| f.starts_with(d)) && !crate::deck::HELPERS.contains(&f.as_str());
    let files: Vec<String> = typst_files(root, &Default::default()).unwrap_or_default().into_iter().filter(own).collect();
    if files.len() < 2 {
        return vec![];
    }
    let mut used = BTreeSet::new();
    for f in &files {
        let text = read_text(root, f).unwrap_or_default();
        let dir = f.rsplit_once('/').map(|x| x.0).unwrap_or("");
        let mut todo = vec![typst_syntax::parse(&text)];
        while let Some(n) = todo.pop() {
            if matches!(n.kind(), typst_syntax::SyntaxKind::ModuleInclude | typst_syntax::SyntaxKind::ModuleImport) {
                for s in n.children().filter(|c| c.kind() == typst_syntax::SyntaxKind::Str) {
                    let s = s.leaf_text().trim_matches('"').to_string();
                    let whole = s.strip_prefix('/').map(String::from).unwrap_or_else(|| format!("{dir}/{s}").trim_start_matches('/').to_string());
                    used.extend(normalize_inside(&whole).filter(|p| p != f));
                }
            }
            todo.extend(n.children().cloned());
        }
    }
    let tops: Vec<String> = files.iter().filter(|f| !used.contains(*f)).cloned().collect();
    match tops.as_slice() {
        [] => files,
        [one] if main_file(root).as_ref() == Some(one) => vec![],
        _ => tops,
    }
}

pub fn set_main_file(root: &Path, rel: &str) -> Result<()> {
    if !resolve(root, rel)?.is_file() {
        return Err(Error::msg(format!("« {rel} » n'existe pas")));
    }
    save_config(root, &ProjectConfig { main: Some(rel.to_string()), ..load_config(root) })
}

/// Folder name valid on all systems from the chosen project name.
/// Windows refuses `< > : " / \ | ? *`, names ending with a dot or a space and reserved names (`CON`, `NUL`,
/// `COM1`…): these characters become `-`. The full name is still used as is in the document (title).
/// The rule is the same everywhere, so that a project created on Mac or Linux can be cloned on Windows.
pub fn folder_name(name: &str) -> Result<String> {
    // A slash would designate a subfolder: refused rather than guessed.
    if name.contains(['/', '\\']) {
        return Err(Error::msg("Nom de projet invalide : pas de / ni de \\ dans le nom."));
    }
    let cleaned: String = name.trim().chars().map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '-' } else { c }).collect();
    let mut cleaned = cleaned.trim_end_matches(['.', ' ']).trim().to_string();
    if cleaned.is_empty() || cleaned.chars().all(|c| c == '-' || c == '.') {
        return Err(Error::msg("Nom de projet invalide"));
    }
    let stem = cleaned.split('.').next().unwrap_or("").trim().to_ascii_uppercase();
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && stem.as_bytes()[3].is_ascii_digit());
    if reserved {
        let at = cleaned.find('.').unwrap_or(cleaned.len());
        cleaned.insert(at, '_');
    }
    Ok(cleaned)
}

/// Folder of the new project `name` in `parent`: name made safe, and refusal if it already exists.
pub fn new_project_dir(parent: &Path, name: &str) -> Result<PathBuf> {
    let folder = folder_name(name)?;
    let root = parent.join(&folder);
    if root.exists() {
        return Err(Error::msg(format!("Le dossier « {folder} » existe déjà")));
    }
    Ok(root)
}

/// Creates a new ready-to-use project (folder, main.typ, .gitignore), in French.
pub fn create_project(parent: &Path, name: &str) -> Result<PathBuf> {
    create_project_in(parent, name, "fr")
}

/// The same, with its first sentence and document language in the interface language.
pub fn create_project_in(parent: &Path, name: &str, lang: &str) -> Result<PathBuf> {
    let (lang, start) = match lang {
        "en" => ("en", "Start writing here."),
        "de" => ("de", "Beginnen Sie hier zu schreiben."),
        _ => ("fr", "Commencez à écrire ici."),
    };
    let name = name.trim();
    let root = new_project_dir(parent, name)?;
    std::fs::create_dir_all(root.join("assets"))?;
    std::fs::write(
        root.join("main.typ"),
        format!(
            "#set page(paper: \"a4\", margin: 2.2cm)\n#set text(font: \"Libertinus Serif\", lang: \"{lang}\")\n\n= {}\n\n{start}\n",
            typst_markup_escape(name)
        ),
    )?;
    std::fs::write(root.join(".gitignore"), "build/\n.typhive/cache/\n")?;
    Ok(root)
}

/// New project in `parent` from a Typst file: it is copied there as `main.typ`, the original does not move.
/// The name is already taken: "Lettre 2", "Lettre 3"…
pub fn project_from_file(parent: &Path, file: &Path) -> Result<PathBuf> {
    let stem = file.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let text = std::fs::read(file)?;
    let root = (1..1000)
        .map(|n| if n == 1 { stem.clone() } else { format!("{stem} {n}") })
        .find_map(|name| match folder_name(&name) {
            Ok(f) if parent.join(&f).exists() => None,
            r => Some(r.map(|f| parent.join(f))),
        })
        .ok_or_else(|| Error::msg("Nom de projet invalide"))??;
    std::fs::create_dir_all(root.join("assets"))?;
    std::fs::write(root.join("main.typ"), text)?;
    std::fs::write(root.join(".gitignore"), "build/\n.typhive/cache/\n")?;
    Ok(root)
}

/// Text safe to place as is in Typst content: "Prix $5" or "Cours @maths" must not be read as code.
pub fn typst_markup_escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 4);
    // Start of the text (spaces aside): a template may place the name alone on its line, where "=", "-", "+"
    // and "1." would make a heading or list. Elsewhere they stay as they are ("Jean-Pierre", "v1.2").
    let mut start = true;
    let mut digits = false;
    for c in text.chars() {
        let c = if matches!(c, '\n' | '\r' | '\t') { ' ' } else { c };
        let lead = (start && matches!(c, '=' | '-' | '+')) || (digits && c == '.');
        if lead || matches!(c, '\\' | '#' | '$' | '@' | '*' | '_' | '`' | '<' | '>' | '[' | ']' | '~' | '/') {
            out.push('\\');
        }
        out.push(c);
        if c != ' ' {
            digits = (start || digits) && c.is_ascii_digit();
            start = false;
        }
    }
    out
}

/// Text safe to place between quotes in Typst code: `"…"`.
pub fn typst_string_escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 2);
    for c in text.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' | '\r' | '\t' => out.push(' '),
            c => out.push(c),
        }
    }
    out
}

// ───────────────────────── Search / replace ─────────────────────────

/// Lowercase character by character, with for each byte of the result the starting byte of the original character.
/// Thus `Å` (U+212B), `K` (U+212A), `İ`… whose lowercase has a different length no longer distort positions.
fn fold(text: &str) -> (String, Vec<usize>) {
    let mut s = String::with_capacity(text.len());
    let mut map = Vec::with_capacity(text.len());
    for (i, c) in text.char_indices() {
        for l in c.to_lowercase() {
            let before = s.len();
            s.push(l);
            map.extend(std::iter::repeat(i).take(s.len() - before));
        }
    }
    (s, map)
}

/// Positions (in bytes of the original text) of all occurrences of `query`, ignoring case.
pub fn find_ci(text: &str, query: &str) -> Vec<(usize, usize)> {
    if query.is_empty() {
        return vec![];
    }
    let (hay, map) = fold(text);
    let (q, _) = fold(query);
    if q.is_empty() {
        return vec![];
    }
    let mut out = vec![];
    let mut from = 0;
    while let Some(f) = hay[from..].find(&q) {
        let s = from + f;
        let e = s + q.len();
        // An occurrence can neither start nor end in the middle of the lowercase form of a single character.
        let ok_start = s == 0 || map[s] != map[s - 1];
        let ok_end = e >= hay.len() || map[e] != map[e - 1];
        if ok_start && ok_end {
            let end = if e >= hay.len() { text.len() } else { map[e] };
            out.push((map[s], end));
            from = e;
        } else {
            from = s + hay[s..].chars().next().map(|c| c.len_utf8()).unwrap_or(1);
        }
    }
    out
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Hit {
    pub path: String,
    /// From 1
    pub line: usize,
    pub column: usize,
    pub text: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SearchOptions {
    pub query: String,
    #[serde(default)]
    pub case_sensitive: bool,
    /// Restricted to these files (relative paths); empty = the whole project.
    #[serde(default)]
    pub only: Vec<String>,
}

fn text_files(root: &Path, only: &[String]) -> Result<Vec<String>> {
    let set: BTreeSet<&String> = only.iter().collect();
    Ok(list_tree(root)?
        .into_iter()
        .filter(|e| !e.is_dir && e.kind != "image" && e.kind != "pdf" && e.size < 2_000_000)
        .filter(|e| set.is_empty() || set.contains(&e.path))
        .map(|e| e.path)
        .collect())
}

/// `.typ` files of the project (without those Typhiv ignores), plus those that are only in the editor so far.
pub(crate) fn typst_files(root: &Path, overlay: &std::collections::HashMap<String, String>) -> Result<Vec<String>> {
    let mut out: BTreeSet<String> = list_tree(root)?.into_iter().filter(|e| !e.is_dir && e.kind == "typst" && e.size < 2_000_000).map(|e| e.path).collect();
    out.extend(overlay.keys().filter(|k| k.to_lowercase().ends_with(".typ")).cloned());
    Ok(out.into_iter().collect())
}

pub fn search(root: &Path, opts: &SearchOptions) -> Result<Vec<Hit>> {
    if opts.query.is_empty() {
        return Ok(vec![]);
    }
    let mut hits = vec![];
    for path in text_files(root, &opts.only)? {
        let Ok(text) = read_text(root, &path) else { continue };
        for (i, line) in text.lines().enumerate() {
            let found: Vec<(usize, usize)> = if opts.case_sensitive {
                line.match_indices(&opts.query).map(|(s, m)| (s, s + m.len())).collect()
            } else {
                find_ci(line, &opts.query)
            };
            for (start, _) in found {
                hits.push(Hit {
                    path: path.clone(),
                    line: i + 1,
                    column: line[..start].chars().count() + 1,
                    text: line.trim().chars().take(200).collect(),
                });
            }
        }
    }
    Ok(hits)
}

/// Replaces all occurrences. Returns the number of replacements per modified file.
pub fn replace_all(root: &Path, opts: &SearchOptions, with: &str) -> Result<Vec<(String, usize)>> {
    if opts.query.is_empty() {
        return Ok(vec![]);
    }
    let mut done = vec![];
    for path in text_files(root, &opts.only)? {
        let Ok(text) = read_text(root, &path) else { continue };
        let (new, n) = replace_in(&text, &opts.query, with, opts.case_sensitive);
        if n > 0 {
            write_text(root, &path, &new)?;
            done.push((path, n));
        }
    }
    Ok(done)
}

pub fn replace_in(text: &str, query: &str, with: &str, case_sensitive: bool) -> (String, usize) {
    if query.is_empty() {
        return (text.to_string(), 0);
    }
    if case_sensitive {
        let n = text.matches(query).count();
        return (text.replace(query, with), n);
    }
    let found = find_ci(text, query);
    let mut out = String::with_capacity(text.len());
    let mut last = 0;
    for &(s, e) in &found {
        out.push_str(&text[last..s]);
        out.push_str(with);
        last = e;
    }
    out.push_str(&text[last..]);
    (out, found.len())
}

// ───────────────────────── Document outline ─────────────────────────

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Heading {
    pub level: usize,
    pub title: String,
    pub line: usize,
}

/// Heading of the outline of a complete document: it tells which file it comes from.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct DocHeading {
    pub file: String,
    pub level: usize,
    pub title: String,
    pub line: usize,
}

/// Outline of the whole document: the headings of `main`, and at the place of each `#include "x.typ"` those of the
/// included file. `overrides`: unsaved texts (file → content).
pub fn outline_document(root: &Path, main: &str, overrides: &std::collections::HashMap<String, String>) -> Vec<DocHeading> {
    use typst_syntax::{parse, LinkedNode, SyntaxKind};
    fn walk(root: &Path, file: &str, ov: &std::collections::HashMap<String, String>, depth: usize, seen: &mut Vec<String>, out: &mut Vec<DocHeading>) {
        if depth > 12 || seen.iter().any(|f| f == file) {
            return;
        }
        let text = match ov.get(file) {
            Some(t) => t.clone(),
            None => match resolve(root, file).ok().and_then(|p| std::fs::read_to_string(p).ok()) {
                Some(t) => t,
                None => return,
            },
        };
        seen.push(file.to_string());
        let tree = parse(&text);
        fn rec(n: &LinkedNode, text: &str, root: &Path, file: &str, ov: &std::collections::HashMap<String, String>, depth: usize, seen: &mut Vec<String>, out: &mut Vec<DocHeading>) {
            match n.kind() {
                SyntaxKind::Heading => {
                    let src = &text[n.range()];
                    let level = src.chars().take_while(|c| *c == '=').count();
                    let title = src[level..].trim().lines().next().unwrap_or("").trim().to_string();
                    if level > 0 && !title.is_empty() {
                        out.push(DocHeading { file: file.to_string(), level, title, line: text[..n.offset()].matches('\n').count() + 1 });
                    }
                    return;
                }
                SyntaxKind::ModuleInclude => {
                    let target = n.children().find(|c| c.kind() == SyntaxKind::Str).map(|c| text[c.range()].trim_matches('"').to_string());
                    if let Some(t) = target {
                        if !t.starts_with('@') {
                            let dir = file.rsplit_once('/').map(|x| x.0).unwrap_or("");
                            let path = if let Some(r) = t.strip_prefix('/') { normalize(r) } else { normalize(&format!("{dir}/{t}")) };
                            walk(root, &path, ov, depth + 1, seen, out);
                        }
                    }
                    return;
                }
                _ => {}
            }
            for c in n.children() {
                rec(&c, text, root, file, ov, depth, seen, out);
            }
        }
        rec(&LinkedNode::new(&tree), &text, root, file, ov, depth, seen, out);
        seen.pop();
    }
    let mut out = vec![];
    walk(root, main, overrides, 0, &mut vec![], &mut out);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn un_fichier_change_ailleurs_se_reconnait_meme_a_taille_egale() {
        let d = tempfile::tempdir().unwrap();
        std::fs::create_dir(d.path().join("sous")).unwrap();
        std::fs::write(d.path().join("sous/a.typ"), "deux").unwrap();
        let read = || list_tree(d.path()).unwrap().into_iter().find(|e| e.path == "sous/a.typ").unwrap();
        let (one, same) = (read(), read());
        assert!(one.modified > 1_600_000_000_000, "millisecondes : {}", one.modified);
        assert_eq!((one.size, one.modified), (same.size, same.modified));
        std::thread::sleep(std::time::Duration::from_millis(30));
        std::fs::write(d.path().join("sous/a.typ"), "DEUX").unwrap();
        let two = read();
        assert_eq!(two.size, one.size);
        assert!(two.modified > one.modified);
        assert!(list_shown(d.path()).unwrap().iter().any(|e| e.path == "sous/a.typ" && e.modified == two.modified));
    }

    #[test]
    fn a_picture_is_replaced_under_the_same_name() {
        let (d, src) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let r = d.path();
        std::fs::create_dir_all(r.join("figures")).unwrap();
        std::fs::write(r.join("figures/a.png"), "ancien").unwrap();
        std::fs::write(r.join("main.typ"), "#image(\"figures/a.png\")").unwrap();
        for (n, c) in [("x.PNG", "png"), ("x.jpg", "jpg"), ("x.JPEG", "jpeg"), ("x.pdf", "pdf"), ("vide.png", ""), ("x.txt", "t")] {
            std::fs::write(src.path().join(n), c).unwrap();
        }
        let gone = |p: &Path| -> Result<()> { Ok(std::fs::remove_file(p)?) };
        let read = |p: &str| std::fs::read_to_string(r.join(p)).unwrap();
        let x = replace_file(r, "figures/a.png", &src.path().join("x.PNG"), gone).unwrap();
        assert_eq!((x.path.as_str(), x.changed.len(), read("figures/a.png").as_str()), ("figures/a.png", 0, "png"));
        // Refusal: the old one stays, no temporary file is left around.
        assert!(replace_file(r, "figures/a.png", &src.path().join("x.pdf"), |_| Err(Error::msg("non"))).is_err());
        for bad in ["vide.png", "x.txt", "absent.png"] {
            assert!(replace_file(r, "figures/a.png", &src.path().join(bad), gone).is_err(), "{bad}");
        }
        assert!(replace_file(r, "figures/a.png", &r.join("figures/a.png"), gone).is_err());
        assert!(replace_file(r, "main.typ", &src.path().join("x.pdf"), gone).is_err());
        assert!(replace_file(r, "../a.png", &src.path().join("x.PNG"), gone).is_err());
        assert_eq!(read("figures/a.png"), "png");
        assert_eq!(std::fs::read_dir(r.join("figures")).unwrap().count(), 1);
        // Other format: the extension follows, in the code too; jpg and jpeg are the same format.
        let x = replace_file(r, "figures/a.png", &src.path().join("x.jpg"), gone).unwrap();
        assert_eq!((x.path.as_str(), x.changed), ("figures/a.jpg", vec!["main.typ".to_string()]));
        assert_eq!(read("main.typ"), "#image(\"figures/a.jpg\")");
        assert_eq!(replace_file(r, "figures/a.jpg", &src.path().join("x.JPEG"), gone).unwrap().path, "figures/a.jpg");
        // The new name is already taken: refused, nothing changes.
        std::fs::write(r.join("figures/a.pdf"), "autre").unwrap();
        assert!(replace_file(r, "figures/a.jpg", &src.path().join("x.pdf"), gone).is_err());
        assert_eq!((read("figures/a.jpg").as_str(), read("figures/a.pdf").as_str()), ("jpeg", "autre"));
    }

    fn tmp() -> tempfile::TempDir {
        let d = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(d.path().join("chapitres")).unwrap();
        std::fs::create_dir_all(d.path().join("assets")).unwrap();
        std::fs::write(d.path().join("assets/schema.png"), b"png").unwrap();
        std::fs::write(
            d.path().join("main.typ"),
            "#include \"chapitres/intro.typ\"\n#image(\"assets/schema.png\")\n#image(\"/assets/schema.png\")\n",
        )
        .unwrap();
        std::fs::write(
            d.path().join("chapitres/intro.typ"),
            "= Intro\n#image(\"../assets/schema.png\")\n",
        )
        .unwrap();
        d
    }

    #[test]
    fn rejects_path_escape() {
        assert!(resolve(Path::new("/tmp/x"), "../etc/passwd").is_err());
        assert!(resolve(Path::new("/tmp/x"), "a/../../b").is_err());
        assert!(resolve(Path::new("/tmp/x"), "a/b.typ").is_ok());
    }

    #[test]
    fn rename_file_updates_all_reference_forms() {
        let d = tmp();
        let changed = rename(d.path(), "assets/schema.png", "assets/figure.png").unwrap();
        assert_eq!(changed.len(), 2);
        let main = read_text(d.path(), "main.typ").unwrap();
        assert!(main.contains("\"assets/figure.png\""));
        assert!(main.contains("\"/assets/figure.png\""));
        let intro = read_text(d.path(), "chapitres/intro.typ").unwrap();
        assert!(intro.contains("\"../assets/figure.png\""), "{intro}");
        assert!(d.path().join("assets/figure.png").exists());
    }

    #[test]
    fn rename_folder_updates_references_inside() {
        let d = tmp();
        rename(d.path(), "assets", "images").unwrap();
        let main = read_text(d.path(), "main.typ").unwrap();
        assert!(main.contains("\"images/schema.png\""), "{main}");
        let intro = read_text(d.path(), "chapitres/intro.typ").unwrap();
        assert!(intro.contains("\"../images/schema.png\""), "{intro}");
    }

    #[test]
    fn moving_a_typ_file_rebases_its_own_relative_references() {
        let d = tmp();
        rename(d.path(), "chapitres/intro.typ", "intro.typ").unwrap();
        let intro = read_text(d.path(), "intro.typ").unwrap();
        assert!(intro.contains("\"assets/schema.png\""), "{intro}");
        let main = read_text(d.path(), "main.typ").unwrap();
        assert!(main.contains("#include \"intro.typ\""), "{main}");
    }

    #[test]
    fn rename_refuses_to_overwrite() {
        let d = tmp();
        assert!(rename(d.path(), "main.typ", "chapitres/intro.typ").is_err());
    }

    #[test]
    fn imports_without_overwriting() {
        let d = tmp();
        let src = tempfile::tempdir().unwrap();
        std::fs::write(src.path().join("photo.png"), b"1").unwrap();
        std::fs::create_dir_all(src.path().join("dossier/sous")).unwrap();
        std::fs::write(src.path().join("dossier/sous/a.pdf"), b"%PDF").unwrap();
        let a = import_paths(d.path(), "assets", &[src.path().join("photo.png")]).unwrap();
        let b = import_paths(d.path(), "assets", &[src.path().join("photo.png"), src.path().join("dossier")]).unwrap();
        assert_eq!(a, vec!["assets/photo.png"]);
        assert_eq!(b, vec!["assets/photo (1).png", "assets/dossier/sous/a.pdf"]);
    }

    #[test]
    fn tree_hides_git_and_classifies() {
        let d = tmp();
        std::fs::create_dir_all(d.path().join(".git")).unwrap();
        std::fs::write(d.path().join(".git/HEAD"), "x").unwrap();
        let t = list_tree(d.path()).unwrap();
        assert!(t.iter().all(|e| !e.path.starts_with(".git")));
        assert_eq!(t.iter().find(|e| e.path == "assets/schema.png").unwrap().kind, "image");
        assert_eq!(t.iter().find(|e| e.path == "main.typ").unwrap().kind, "typst");
    }

    #[test]
    fn a_folder_made_elsewhere_is_listed_even_empty_and_a_missing_project_is_an_error() {
        let d = tmp();
        std::fs::create_dir_all(d.path().join("nouveau/vide")).unwrap();
        let t = list_tree(d.path()).unwrap();
        for p in ["nouveau", "nouveau/vide"] {
            assert!(t.iter().any(|e| e.path == p && e.is_dir), "{p}");
        }
        // Project gone (USB stick removed): an error, never an empty list.
        assert!(list_tree(&d.path().join("absent")).is_err());
    }

    #[test]
    fn the_files_panel_shows_exported_pdfs_and_nothing_else_uses_them() {
        let d = tmp();
        assert!(list_shown(d.path()).unwrap().iter().all(|e| !e.path.starts_with("build")), "pas encore d'export");
        std::fs::create_dir_all(d.path().join("build/images")).unwrap();
        std::fs::write(d.path().join("build/main.pdf"), "12345").unwrap();
        std::fs::write(d.path().join("build/images/p1.png"), "x").unwrap();
        let shown = list_shown(d.path()).unwrap();
        let find = |p: &str| shown.iter().find(|e| e.path == p).unwrap_or_else(|| panic!("{p}"));
        assert!(find("build").is_dir && find("build/images").is_dir);
        assert_eq!((find("build/main.pdf").kind, find("build/main.pdf").size), ("pdf", 5));
        assert_eq!(find("build/images/p1.png").kind, "image");
        assert!(list_tree(d.path()).unwrap().iter().all(|e| !e.path.starts_with("build")));
        assert!(shown.iter().all(|e| !e.path.starts_with(".git")));
        for i in 0..700 {
            std::fs::write(d.path().join(format!("build/{i}.o")), "").unwrap();
        }
        assert_eq!(list_shown(d.path()).unwrap().iter().filter(|e| e.path.starts_with("build")).count(), BUILD_SHOWN);
    }

    #[cfg(unix)]
    #[test]
    fn one_unreadable_folder_does_not_hide_the_others() {
        use std::os::unix::fs::PermissionsExt;
        let d = tmp();
        let shut = d.path().join("ferme");
        std::fs::create_dir_all(shut.join("x")).unwrap();
        std::fs::set_permissions(&shut, std::fs::Permissions::from_mode(0o000)).unwrap();
        let t = list_tree(d.path());
        std::fs::set_permissions(&shut, std::fs::Permissions::from_mode(0o755)).unwrap();
        assert!(t.unwrap().iter().any(|e| e.path == "main.typ"));
    }

    #[test]
    fn main_file_detection_and_override() {
        let d = tmp();
        assert_eq!(main_file(d.path()).as_deref(), Some("main.typ"));
        set_main_file(d.path(), "chapitres/intro.typ").unwrap();
        assert_eq!(main_file(d.path()).as_deref(), Some("chapitres/intro.typ"));
        assert!(set_main_file(d.path(), "nope.typ").is_err());
    }

    #[test]
    fn the_document_is_asked_only_when_nothing_tells_it() {
        let d = tempfile::tempdir().unwrap();
        let put = |f: &str, t: &str| {
            std::fs::create_dir_all(d.path().join(f).parent().unwrap()).unwrap();
            std::fs::write(d.path().join(f), t).unwrap();
        };
        assert!(main_choices(d.path()).is_empty());
        put("rapport.typ", "#include \"chapitres/a.typ\"\n#import \"/style.typ\": *\n");
        assert!(main_choices(d.path()).is_empty(), "only one");
        put("chapitres/a.typ", "#import \"../style.typ\": x\n");
        put("style.typ", "#let x = 1\n");
        crate::glossary::install(d.path(), "fr").unwrap();
        // One file includes the others: found, even if the first of the list is another one.
        assert_eq!(main_file(d.path()).as_deref(), Some("chapitres/a.typ"));
        assert_eq!(main_choices(d.path()), ["rapport.typ"]);
        put("annexe.typ", "Autre document.\n");
        assert_eq!(main_choices(d.path()), ["annexe.typ", "rapport.typ"]);
        set_main_file(d.path(), "rapport.typ").unwrap();
        assert!(main_choices(d.path()).is_empty(), "chosen by the user");
        put("main.typ", "");
        assert!(main_choices(d.path()).is_empty());
    }

    #[test]
    fn files_added_by_typhiv_are_never_the_document() {
        let d = tempfile::tempdir().unwrap();
        crate::glossary::install(d.path(), "fr").unwrap();
        assert_eq!(main_file(d.path()), None);
        std::fs::write(d.path().join("diapo.typ"), "").unwrap();
        std::fs::write(d.path().join("these.typ"), "").unwrap();
        assert_eq!(main_file(d.path()).as_deref(), Some("these.typ"));
    }

    #[test]
    fn search_and_replace() {
        let d = tmp();
        let o = SearchOptions { query: "SCHEMA".into(), case_sensitive: false, only: vec![] };
        assert_eq!(search(d.path(), &o).unwrap().len(), 3);
        let o2 = SearchOptions { query: "SCHEMA".into(), case_sensitive: true, only: vec![] };
        assert!(search(d.path(), &o2).unwrap().is_empty());
        let done = replace_all(d.path(), &o, "figure").unwrap();
        assert_eq!(done.iter().map(|x| x.1).sum::<usize>(), 3);
        assert!(read_text(d.path(), "main.typ").unwrap().contains("figure.png"));
        assert_eq!(replace_in("Abc abc", "ABC", "x", false), ("x x".into(), 2));
    }

    #[test]
    fn creates_project_with_template() {
        let d = tempfile::tempdir().unwrap();
        let p = create_project(d.path(), "Mon rapport").unwrap();
        assert!(p.join("main.typ").exists() && p.join(".gitignore").exists());
        assert!(create_project(d.path(), "Mon rapport").is_err());
        assert!(create_project(d.path(), "../x").is_err());
    }
}

/// Renames a label `<old>` and all its `@old` references in the project's .typ files.
/// Returns the modified files. Refuses an invalid or already used name.
pub fn rename_label(root: &Path, old: &str, new: &str) -> Result<Vec<String>> {
    use typst_syntax::{parse, LinkedNode, SyntaxKind};
    // A letter or _ at the start ("@:a" or "@-a" are not references); a final dot or colon does not belong
    // to the reference: "@fin." reads as "@fin" followed by a dot.
    let valid = |n: &str| {
        !n.is_empty()
            && n.chars().all(|c| c.is_alphanumeric() || matches!(c, '_' | '-' | ':' | '.'))
            && n.starts_with(|c: char| c.is_alphabetic() || c == '_')
            && !n.ends_with(['.', ':'])
    };
    if !valid(new) {
        return Err(Error::msg("Nom d'étiquette invalide : commencez par une lettre, puis lettres, chiffres, - _ : ou . (ni . ni : à la fin)"));
    }
    if old == new {
        return Ok(vec![]);
    }
    fn collect(src: &str, node: &LinkedNode, old: &str, out: &mut Vec<(std::ops::Range<usize>, bool)>, found_new: &mut bool, new: &str) {
        match node.kind() {
            SyntaxKind::Label => {
                let t = &src[node.range()];
                if t.trim_start_matches('<').trim_end_matches('>') == old {
                    out.push((node.range(), true));
                } else if t.trim_start_matches('<').trim_end_matches('>') == new {
                    *found_new = true;
                }
            }
            SyntaxKind::RefMarker => {
                let name = src[node.range()].trim_start_matches('@');
                if name == old {
                    out.push((node.range(), false));
                }
            }
            _ => {}
        }
        for c in node.children() {
            collect(src, &c, old, out, found_new, new);
        }
    }
    let mut files = Vec::new();
    let mut edits: Vec<(PathBuf, String, Vec<(std::ops::Range<usize>, bool)>)> = Vec::new();
    for e in WalkDir::new(root).into_iter().filter_entry(|e| !crate::tools::is_skipped(e.path().strip_prefix(root).unwrap_or(e.path()), false)).flatten() {
        if !e.file_type().is_file() || e.path().extension().and_then(|x| x.to_str()) != Some("typ") {
            continue;
        }
        let Ok(text) = std::fs::read_to_string(e.path()) else { continue };
        let tree = parse(&text);
        let mut hits = Vec::new();
        let mut found_new = false;
        collect(&text, &LinkedNode::new(&tree), old, &mut hits, &mut found_new, new);
        if found_new {
            return Err(Error::msg(format!("L'étiquette <{new}> existe déjà.")));
        }
        if !hits.is_empty() {
            edits.push((e.path().to_path_buf(), text, hits));
        }
    }
    for (path, text, mut hits) in edits {
        hits.sort_by_key(|(r, _)| std::cmp::Reverse(r.start));
        let mut out = text;
        for (r, is_label) in hits {
            out.replace_range(r, &if is_label { format!("<{new}>") } else { format!("@{new}") });
        }
        std::fs::write(&path, out)?;
        files.push(path.strip_prefix(root).unwrap_or(&path).to_string_lossy().replace('\\', "/"));
    }
    Ok(files)
}

/// Renames a function or variable of the project (`#let name…`) everywhere: each use in the code, the form
/// `#name` in the text and `name` in formulas. Ordinary text containing the same word is never touched
/// (we follow Typst's parser). Refused if `old` is defined nowhere in the project or if `new` already exists there.
pub fn rename_symbol(root: &Path, old: &str, new: &str) -> Result<Vec<String>> {
    use typst_syntax::{ast, parse, LinkedNode, SyntaxKind};
    let ident = |n: &str| {
        let mut c = n.chars();
        c.next().is_some_and(|f| f.is_alphabetic() || f == '_') && c.all(|x| x.is_alphanumeric() || x == '_' || x == '-') && !n.ends_with('-')
    };
    const KEYWORDS: &[&str] = &["let", "set", "show", "if", "else", "for", "in", "while", "break", "continue", "return", "import", "include", "context", "none", "auto", "true", "false", "not", "and", "or", "as"];
    if !ident(new) || KEYWORDS.contains(&new) {
        return Err(Error::msg("Nom invalide : commencez par une lettre, puis lettres, chiffres, - ou _ (sans espace)."));
    }
    if old == new {
        return Ok(vec![]);
    }
    /// Names defined by `#let` (functions and variables) in a file.
    fn defined(node: &LinkedNode, out: &mut Vec<String>) {
        if let Some(b) = node.cast::<ast::LetBinding>() {
            match b.kind() {
                ast::LetBindingKind::Closure(id) => out.push(id.get().to_string()),
                ast::LetBindingKind::Normal(ast::Pattern::Normal(ast::Expr::Ident(id))) => out.push(id.get().to_string()),
                _ => {}
            }
        }
        for c in node.children() {
            defined(&c, out);
        }
    }
    fn uses(node: &LinkedNode, old: &str, out: &mut Vec<std::ops::Range<usize>>) {
        let name = node.cast::<ast::Ident>().map(|i| i.get().clone()).or_else(|| node.cast::<ast::MathIdent>().map(|i| i.get().clone()));
        if name.as_deref() == Some(old) {
            // `x.old`: a field of something else (e.g. `calc.old`), not our name. `(old: 1)`: an argument name.
            let field = node.parent().is_some_and(|p| p.kind() == SyntaxKind::FieldAccess && node.index() > 0);
            let named_arg = node.parent().is_some_and(|p| p.kind() == SyntaxKind::Named && node.index() == 0);
            if !field && !named_arg {
                out.push(node.range());
            }
        }
        for c in node.children() {
            uses(&c, old, out);
        }
    }
    let mut files_text = Vec::new();
    let (mut has_old, mut has_new) = (false, false);
    for e in WalkDir::new(root).into_iter().filter_entry(|e| !crate::tools::is_skipped(e.path().strip_prefix(root).unwrap_or(e.path()), false)).flatten() {
        if !e.file_type().is_file() || e.path().extension().and_then(|x| x.to_str()) != Some("typ") {
            continue;
        }
        let Ok(text) = std::fs::read_to_string(e.path()) else { continue };
        let tree = parse(&text);
        let mut names = vec![];
        defined(&LinkedNode::new(&tree), &mut names);
        has_old |= names.iter().any(|n| n == old);
        has_new |= names.iter().any(|n| n == new);
        let mut hits = vec![];
        uses(&LinkedNode::new(&tree), old, &mut hits);
        if !hits.is_empty() {
            files_text.push((e.path().to_path_buf(), text, hits));
        }
    }
    if !has_old {
        return Err(Error::msg(format!("« {old} » n'est pas défini dans ce projet (#let) : seuls vos propres noms peuvent être renommés.")));
    }
    if has_new {
        return Err(Error::msg(format!("« {new} » existe déjà dans ce projet.")));
    }
    let mut files = vec![];
    for (path, text, mut hits) in files_text {
        hits.sort_by_key(|r| std::cmp::Reverse(r.start));
        let mut out = text;
        for r in hits {
            out.replace_range(r, new);
        }
        std::fs::write(&path, out)?;
        files.push(path.strip_prefix(root).unwrap_or(&path).to_string_lossy().replace('\\', "/"));
    }
    files.sort();
    Ok(files)
}


/// Template name if the folder is marked as a template.
pub fn template_flag(root: &Path) -> Option<String> {
    load_config(root).template
}

pub fn set_template_flag(root: &Path, name: Option<String>) -> Result<()> {
    save_config(root, &ProjectConfig { template: name.filter(|n| !n.trim().is_empty()), ..load_config(root) })
}

/// Result of renaming or moving a project.
#[derive(Debug, Clone, PartialEq)]
pub struct Moved {
    pub path: PathBuf,
    /// Moved to another disk, but the old folder could not be fully deleted (file open elsewhere).
    pub left_behind: bool,
}

/// Renames or moves a project's folder to `parent/name`. All or nothing: on failure, the old folder is intact.
pub fn relocate(root: &Path, parent: &Path, name: &str) -> Result<Moved> {
    if !root.is_dir() {
        return Err(Error::msg(format!("Dossier introuvable : {}", root.display())));
    }
    let folder = folder_name(name)?;
    let dest = parent.join(&folder);
    let done = |path: PathBuf, left_behind| Ok(Moved { path, left_behind });
    if dest == root {
        return done(dest, false);
    }
    // On Windows and Mac, "Thèse" and "thèse" are the same folder: changing only the case is allowed.
    let same_folder = dest.exists() && matches!((dest.canonicalize(), root.canonicalize()), (Ok(a), Ok(b)) if a == b);
    if dest.exists() && !same_folder {
        return Err(Error::msg(format!("Le dossier « {folder} » existe déjà à cet endroit.")));
    }
    if !same_folder && dest.starts_with(root) {
        return Err(Error::msg("Choisissez un dossier en dehors du projet."));
    }
    std::fs::create_dir_all(parent)?;
    // Windows refuses to rename a folder one of whose files is open: compilation or the antivirus release them
    // quickly, so we retry a little before giving up.
    let mut last = None;
    for i in 0..12 {
        match std::fs::rename(root, &dest) {
            Ok(()) => return done(dest, false),
            Err(e) if e.kind() == std::io::ErrorKind::CrossesDevices => return move_by_copy(root, &dest),
            Err(e) => last = Some(e),
        }
        std::thread::sleep(std::time::Duration::from_millis(if i < 4 { 50 } else { 200 }));
    }
    let why = last.map(|e| e.to_string()).unwrap_or_default();
    Err(Error::msg(format!("Le dossier n'a pas pu être changé : un de ses fichiers est sans doute ouvert dans un autre programme (PDF, explorateur, antivirus). Fermez-le puis réessayez. ({why})")))
}

/// Move to another disk: full copy, checked file by file, then deletion of the original.
pub fn move_by_copy(root: &Path, dest: &Path) -> Result<Moved> {
    let copy = || -> Result<()> {
        for e in WalkDir::new(root) {
            let e = e.map_err(|e| Error::msg(format!("Dossier illisible : {e}")))?;
            let rel = e.path().strip_prefix(root).map_err(|e| Error::msg(e.to_string()))?;
            let out = dest.join(rel);
            if e.file_type().is_dir() {
                std::fs::create_dir_all(&out)?;
            } else if e.file_type().is_file() {
                let n = std::fs::copy(e.path(), &out)?;
                if n != e.metadata().map_err(|e| Error::msg(e.to_string()))?.len() || std::fs::metadata(&out)?.len() != n {
                    return Err(Error::msg(format!("Copie incomplète de « {} ».", rel.display())));
                }
            } else {
                return Err(Error::msg(format!("« {} » est un raccourci (lien) : déplacez ce projet à la main.", rel.display())));
            }
        }
        Ok(())
    };
    if let Err(e) = copy() {
        let _ = remove_tree(dest);
        return Err(e);
    }
    let left_behind = remove_tree(root).is_err();
    Ok(Moved { path: dest.to_path_buf(), left_behind })
}

/// Deletes a folder, including protected files (Git's are, on Windows).
fn remove_tree(dir: &Path) -> std::io::Result<()> {
    for e in WalkDir::new(dir).into_iter().flatten().filter(|e| e.file_type().is_file()) {
        if let Ok(m) = e.metadata() {
            let mut perm = m.permissions();
            if perm.readonly() {
                #[allow(clippy::permissions_set_readonly_false)]
                perm.set_readonly(false);
                let _ = std::fs::set_permissions(e.path(), perm);
            }
        }
    }
    std::fs::remove_dir_all(dir)
}

/// Copies the project to `parent/name` (without `build/` or `node_modules`); the Git history is only copied if
/// `with_git`. The copy is never marked as a "template".
pub fn duplicate(src: &Path, parent: &Path, name: &str, with_git: bool) -> Result<PathBuf> {
    let dest = new_project_dir(parent, name)?;
    if dest.starts_with(src) {
        return Err(Error::msg("Choisissez un dossier en dehors du projet."));
    }
    std::fs::create_dir_all(&dest)?;
    for e in WalkDir::new(src).into_iter().filter_entry(|e| !crate::tools::is_skipped(e.path().strip_prefix(src).unwrap_or(e.path()), with_git)).flatten() {
        let Ok(rel) = e.path().strip_prefix(src) else { continue };
        if rel.as_os_str().is_empty() {
            continue;
        }
        let out = dest.join(rel);
        if e.file_type().is_dir() {
            std::fs::create_dir_all(&out)?;
        } else if e.file_type().is_file() {
            std::fs::copy(e.path(), &out)?;
        }
    }
    // `.typhive/` is ignored by the copy: only the configuration is carried over (main file).
    if src.join(".typhive/project.json").is_file() {
        std::fs::create_dir_all(dest.join(".typhive"))?;
        std::fs::copy(src.join(".typhive/project.json"), dest.join(".typhive/project.json"))?;
    }
    if load_config(&dest).template.is_some() {
        set_template_flag(&dest, None)?;
    }
    if !with_git && !dest.join(".gitignore").exists() {
        std::fs::write(dest.join(".gitignore"), "build/\n.typhive/cache/\n")?;
    }
    Ok(dest)
}
