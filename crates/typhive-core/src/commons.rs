//! Shared files of a team or sub-team: logo, bibliography, colours… kept in a single place.
//!
//! They are in the private repository of the space (that of reminders and templates), `communs/` folder, without subfolders. Same
//! rules as templates: all members use them; administrators (and the maintainers of a sub-team) manage them.
//!
//! In a project, a shared file is a real copy (`communs/logo.png`): the project compiles offline and for someone
//! who is not in the team. A small file in `.typhive/communs/` remembers where the copy comes from and what the original
//! looked like: this is how Typhiv sees that the original changed, or that the copy was edited in the project.
use crate::error::{Error, Result};
use crate::fsx;
use crate::github::GitHub;
use crate::project::resolve;
use crate::team::space_repo;
use crate::team_templates::{manages, refresh_dir, remote_files, Place};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::Read;
use std::path::{Path, PathBuf};

/// Folder of the originals in the space's repository, and of the copies in a project.
pub const DIR: &str = "communs";
const LINKS: &str = ".typhive/communs";
pub const MAX_FILES: usize = 100;
pub const MAX_FILE: usize = 10_000_000;

// ───────────────────────── small rules ─────────────────────────

/// Fingerprint of a content, the same on all computers (FNV-1a; it detects a change, it protects nothing).
pub(crate) fn fingerprint(bytes: &[u8]) -> String {
    let h = bytes.iter().fold(0xcbf2_9ce4_8422_2325u64, |h, b| (h ^ u64::from(*b)).wrapping_mul(0x0000_0100_0000_01b3));
    format!("{h:016x}")
}

/// Fingerprint of a file. Text: without Windows line endings, which Git may add or remove on its own.
fn mark(bytes: &[u8]) -> String {
    if bytes.contains(&0) || !bytes.contains(&b'\r') {
        return fingerprint(bytes);
    }
    fingerprint(&bytes.iter().copied().filter(|b| *b != b'\r').collect::<Vec<_>>())
}

/// New path of a file when `old` (itself or one of its folders) becomes `new`; `None`: it did not move.
pub(crate) fn follow(path: &str, old: &str, new: &str) -> Option<String> {
    let (old, new) = (old.trim_matches('/'), new.trim_matches('/'));
    if path == old {
        return Some(new.to_string());
    }
    path.strip_prefix(&format!("{old}/")).map(|rest| format!("{new}/{rest}"))
}

/// File name accepted everywhere (Windows included), without a folder.
fn check_name(name: &str) -> Result<()> {
    let bad = name.is_empty()
        || name.starts_with('.')
        || name.ends_with([' ', '.'])
        || name.chars().count() > 120
        || name.chars().any(|c| c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|'));
    if bad {
        return Err(Error::msg(format!("Nom de fichier refusé : « {name} ».")));
    }
    Ok(())
}

// ───────────────────────── originals (copy kept on the computer) ─────────────────────────

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CommonFile {
    pub name: String,
    pub size: usize,
}

fn zip_file(data: &Path, org: &str, sub: Option<&str>) -> PathBuf {
    data.join("communs").join(format!("{}__{}.zip", org.to_lowercase(), space_repo(sub)))
}

fn read_zip(zip: &Path) -> Result<BTreeMap<String, Vec<u8>>> {
    let bad = |e: zip::result::ZipError| Error::msg(format!("Fichiers communs illisibles : {e}"));
    let mut za = zip::ZipArchive::new(std::fs::File::open(zip)?).map_err(bad)?;
    let mut out = BTreeMap::new();
    for i in 0..za.len() {
        let mut f = za.by_index(i).map_err(bad)?;
        // "team-typhive-equipe-abc123/communs/logo.png"
        let full = f.name().to_string();
        let mut parts = full.splitn(3, '/').skip(1);
        let (Some(DIR), Some(name)) = (parts.next(), parts.next()) else { continue };
        if f.is_dir() || check_name(name).is_err() || f.size() > MAX_FILE as u64 || out.len() >= MAX_FILES {
            continue;
        }
        let mut b = vec![];
        (&mut f).take(MAX_FILE as u64).read_to_end(&mut b)?;
        out.insert(name.to_string(), b);
    }
    Ok(out)
}

/// Known originals; `None`: this space has never been read on this computer.
fn originals(data: &Path, org: &str, sub: Option<&str>) -> Option<BTreeMap<String, Vec<u8>>> {
    let zip = zip_file(data, org, sub);
    if zip.is_file() {
        return read_zip(&zip).ok();
    }
    zip.with_extension("vide").is_file().then(BTreeMap::new)
}

pub fn list(data: &Path, org: &str, sub: Option<&str>) -> Vec<CommonFile> {
    let mut v: Vec<_> = originals(data, org, sub).unwrap_or_default().into_iter().map(|(name, b)| CommonFile { name, size: b.len() }).collect();
    v.sort_by_key(|f| f.name.to_lowercase());
    v
}

/// Reads the shared files on GitHub again; nothing is downloaded if they have not changed.
pub async fn refresh(gh: &GitHub, data: &Path, org: &str, sub: Option<&str>, at: Option<&str>) -> Result<()> {
    let zip = zip_file(data, org, sub);
    refresh_dir(gh, &zip, org, sub, at, DIR, |p| read_zip(p).map(|_| ())).await?;
    // "Read, and there are none" is not "never read".
    let none = zip.with_extension("vide");
    if zip.is_file() {
        let _ = std::fs::remove_file(none);
    } else {
        std::fs::create_dir_all(none.parent().unwrap())?;
        std::fs::write(none, "")?;
    }
    Ok(())
}

async fn must_manage(gh: &GitHub, at: &Place<'_>) -> Result<()> {
    if manages(gh, at.org, at.sub, at.who).await? {
        return Ok(());
    }
    Err(Error::msg(match at.sub {
        None => "Seuls les administrateurs de l'équipe gèrent ses fichiers communs.",
        Some(_) => "Seuls les administrateurs de l'équipe et les responsables de la sous-équipe gèrent ces fichiers communs.",
    }))
}

/// Adds these files from the computer; a file with the same name is replaced (the interface asks first).
pub async fn add(gh: &GitHub, data: &Path, at: &Place<'_>, sources: &[PathBuf]) -> Result<()> {
    let mut files: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    for s in sources {
        let name = s.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        check_name(&name)?;
        let meta = std::fs::metadata(s).map_err(|_| Error::msg(format!("« {name} » n'existe pas")))?;
        if !meta.is_file() {
            return Err(Error::msg(format!("« {name} » n'est pas un fichier : ajoutez les fichiers un par un.")));
        }
        if meta.len() > MAX_FILE as u64 {
            return Err(Error::msg(format!("« {name} » est trop lourd ({} Mo au plus).", MAX_FILE / 1_000_000)));
        }
        files.insert(name, std::fs::read(s)?);
    }
    if files.is_empty() {
        return Err(Error::msg("Aucun fichier choisi."));
    }
    must_manage(gh, at).await?;
    let (branch, remote) = remote_files(gh, at).await?;
    let known: Vec<&str> = remote.iter().filter_map(|r| r.strip_prefix("communs/")).collect();
    let mut changes = BTreeMap::new();
    let mut total = known.len();
    for (name, b) in &files {
        // "Logo.png" and "logo.png" are the same file on Windows: the old one is replaced.
        let same: Vec<_> = known.iter().filter(|k| k.to_lowercase() == name.to_lowercase()).collect();
        total = total + 1 - same.len();
        for k in same {
            changes.insert(format!("{DIR}/{k}"), None);
        }
        changes.insert(format!("{DIR}/{name}"), Some(b.clone()));
    }
    if total > MAX_FILES {
        return Err(Error::msg(format!("Trop de fichiers communs ({MAX_FILES} au plus).")));
    }
    let names = files.keys().cloned().collect::<Vec<_>>().join(", ");
    let commit = gh.commit_files(at.org, &space_repo(at.sub), &branch, &changes.into_iter().collect::<Vec<_>>(), &format!("Fichiers communs : {names}")).await?;
    refresh(gh, data, at.org, at.sub, Some(&commit)).await
}

/// Removes a shared file. Copies already in projects stay there.
pub async fn remove(gh: &GitHub, data: &Path, at: &Place<'_>, name: &str) -> Result<()> {
    must_manage(gh, at).await?;
    let (branch, remote) = remote_files(gh, at).await?;
    let path = format!("{DIR}/{name}");
    if !remote.contains(&path) {
        return refresh(gh, data, at.org, at.sub, None).await; // a colleague just removed it
    }
    let commit = gh.commit_files(at.org, &space_repo(at.sub), &branch, &[(path, None)], &format!("Fichier commun retiré : {name}")).await?;
    refresh(gh, data, at.org, at.sub, Some(&commit)).await
}

// ───────────────────────── copies in a project ─────────────────────────

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Link {
    org: String,
    #[serde(default)]
    sub: Option<String>,
    name: String,
    /// The copy, in the project.
    path: String,
    /// Fingerprint of the original when it was copied.
    hash: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LinkState {
    /// Nothing to do.
    Same,
    /// The original changed, the copy was not touched.
    Outdated,
    /// The original changed, and the copy was edited in the project.
    Clash,
    /// The copy was edited, the original was not.
    Edited,
    /// The original no longer exists.
    Gone,
    /// Space never read on this computer (or no access).
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Linked {
    pub org: String,
    pub sub: Option<String>,
    pub name: String,
    pub path: String,
    pub state: LinkState,
}

fn link_file(root: &Path, l: &Link) -> PathBuf {
    let id = format!("{}\n{}\n{}", l.org.to_lowercase(), l.sub.as_deref().unwrap_or(""), l.name);
    root.join(LINKS).join(format!("{}.json", fingerprint(id.as_bytes())))
}

fn links(root: &Path) -> Vec<Link> {
    let Ok(dir) = std::fs::read_dir(root.join(LINKS)) else { return vec![] };
    let mut v: Vec<Link> = dir
        .flatten()
        .filter(|e| e.metadata().is_ok_and(|m| m.is_file() && m.len() < 16_384))
        .filter_map(|e| serde_json::from_slice::<Link>(&std::fs::read(e.path()).ok()?).ok())
        .filter(|l| check_name(&l.name).is_ok() && !crate::project::is_history_path(&l.path) && resolve(root, &l.path).is_ok())
        .collect();
    v.sort_by(|a, b| a.path.cmp(&b.path));
    v
}

fn save_link(root: &Path, l: &Link) -> Result<()> {
    std::fs::create_dir_all(root.join(LINKS))?;
    fsx::write_atomic(&link_file(root, l), &serde_json::to_vec_pretty(l).map_err(|e| Error::msg(e.to_string()))?)?;
    Ok(())
}

/// Spaces the copies of this project come from (to read again before comparing).
pub fn spaces(root: &Path) -> Vec<(String, Option<String>)> {
    let mut v: Vec<_> = links(root).into_iter().map(|l| (l.org, l.sub)).collect();
    v.sort();
    v.dedup();
    v
}

/// Where each copy of the project stands. A copy deleted from the project is no longer followed.
pub fn status(data: &Path, root: &Path) -> Vec<Linked> {
    let mut known: BTreeMap<(String, Option<String>), Option<BTreeMap<String, Vec<u8>>>> = BTreeMap::new();
    links(root)
        .into_iter()
        .filter_map(|l| {
            let copy = mark(&std::fs::read(resolve(root, &l.path).ok()?).ok()?);
            let space = known.entry((l.org.clone(), l.sub.clone())).or_insert_with(|| originals(data, &l.org, l.sub.as_deref()));
            let state = match space.as_ref().map(|s| s.get(&l.name).map(|b| mark(b))) {
                None => LinkState::Unknown,
                Some(None) => LinkState::Gone,
                Some(Some(now)) if now == copy => LinkState::Same,
                Some(Some(now)) => match (now == l.hash, copy == l.hash) {
                    (true, _) => LinkState::Edited,
                    (false, true) => LinkState::Outdated,
                    (false, false) => LinkState::Clash,
                },
            };
            Some(Linked { org: l.org, sub: l.sub, name: l.name, path: l.path, state })
        })
        .collect()
}

/// Copies these shared files into the project. Returns their paths. Everything is checked before writing the first
/// one.
pub fn use_in(data: &Path, root: &Path, org: &str, sub: Option<&str>, names: &[String]) -> Result<Vec<String>> {
    let files = originals(data, org, sub).unwrap_or_default();
    let old = links(root);
    let mut todo = vec![];
    for name in names {
        let bytes = files.get(name).ok_or_else(|| Error::msg(format!("« {name} » n'est plus dans les fichiers communs : actualisez la liste.")))?;
        let mut l = Link { org: org.into(), sub: sub.map(String::from), name: name.clone(), path: format!("{DIR}/{name}"), hash: mark(bytes) };
        // Already in the project (perhaps moved elsewhere): no second copy is made.
        if let Some(o) = old.iter().find(|o| link_file(root, o) == link_file(root, &l) && resolve(root, &o.path).is_ok_and(|p| p.is_file())) {
            l.path = o.path.clone();
            todo.push((l, None));
            continue;
        }
        let to = resolve(root, &l.path)?;
        if to.exists() && !std::fs::read(&to).is_ok_and(|b| mark(&b) == l.hash) {
            return Err(Error::msg(format!("« {} » existe déjà dans le projet avec un autre contenu : renommez-le d'abord.", l.path)));
        }
        todo.push((l, Some((to, bytes))));
    }
    let mut out = vec![];
    for (l, copy) in todo {
        if let Some((to, bytes)) = copy {
            std::fs::create_dir_all(to.parent().unwrap())?;
            if !to.exists() {
                fsx::write_atomic(&to, bytes)?;
            }
            save_link(root, &l)?;
        }
        out.push(l.path);
    }
    Ok(out)
}

/// A free name next to it: "logo (ma version).png".
fn aside(path: &Path) -> PathBuf {
    let stem = path.file_stem().unwrap_or_default().to_string_lossy();
    let ext = path.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    (1..).map(|i| path.with_file_name(if i == 1 { format!("{stem} (ma version){ext}") } else { format!("{stem} (ma version {i}){ext}") })).find(|p| !p.exists()).unwrap()
}

/// Updates these copies. A copy edited in the project is first kept next to it ("… (ma version)").
pub fn update(data: &Path, root: &Path, paths: &[String]) -> Result<Vec<Linked>> {
    for l in links(root).into_iter().filter(|l| paths.contains(&l.path)) {
        let files = originals(data, &l.org, l.sub.as_deref()).unwrap_or_default();
        let bytes = files.get(&l.name).ok_or_else(|| Error::msg(format!("« {} » n'est plus dans les fichiers communs : actualisez la liste.", l.name)))?;
        let to = resolve(root, &l.path)?;
        let hash = mark(bytes);
        if let Ok(now) = std::fs::read(&to) {
            let copy = mark(&now);
            if copy != l.hash && copy != hash {
                std::fs::copy(&to, aside(&to))?;
            }
        }
        fsx::write_atomic(&to, bytes)?;
        save_link(root, &Link { hash, ..l })?;
    }
    Ok(status(data, root))
}

/// "Stop following": the copy becomes an ordinary file of the project.
pub fn unlink(data: &Path, root: &Path, path: &str) -> Result<Vec<Linked>> {
    for l in links(root).iter().filter(|l| l.path == path) {
        std::fs::remove_file(link_file(root, l))?;
    }
    Ok(status(data, root))
}

/// A file or folder was renamed: followed copies too.
pub fn moved(root: &Path, old: &str, new: &str) {
    for l in links(root) {
        if let Some(path) = follow(&l.path, old, new) {
            let _ = save_link(root, &Link { path, ..l });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_is_only_a_name() {
        for ok in ["logo.png", "Biblio commune.bib", "couleurs.typ", "été.svg"] {
            assert!(check_name(ok).is_ok(), "{ok}");
        }
        for bad in ["", "..", ".git", "a/b", "a\\b", "c:x", "a?", "fin ", "fin.", "a\nb"] {
            assert!(check_name(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn windows_line_endings_are_not_a_change_but_an_image_byte_is() {
        assert_eq!(mark(b"a\r\nb\r\n"), mark(b"a\nb\n"));
        assert_ne!(mark(b"\0a\rb"), mark(b"\0ab"));
        assert_eq!(fingerprint(b"a"), "af63dc4c8601ec8c", "valeur connue de FNV-1a : la même partout et pour toujours");
    }

    #[test]
    fn follows_files_and_folders_only() {
        assert_eq!(follow("a/b.typ", "a", "c").as_deref(), Some("c/b.typ"));
        assert_eq!(follow("a/b.typ", "a/b.typ", "x.typ").as_deref(), Some("x.typ"));
        assert_eq!(follow("ab/b.typ", "a", "c"), None);
    }
}
