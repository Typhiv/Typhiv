//! Automatic local backups (for working without Git): the last N versions of a project,
//! stored as zips in Typhiv's data folder.

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::error::{Error, Result};
use crate::tools::{extract_zip, is_skipped, zip_flat};

pub const KEEP: usize = 20;
/// Maximum space taken by the backups of one project: beyond this, the oldest are deleted (two always remain).
pub const MAX_TOTAL_BYTES: u64 = 1_500_000_000;
/// A heavier project is not compressed again every ten minutes.
pub const MAX_PROJECT_BYTES: u64 = 800_000_000;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Backup {
    /// file name (used as identifier)
    pub id: String,
    /// seconds since 1970
    pub time: u64,
    pub bytes: u64,
}

fn project_dir(data: &Path, root: &Path) -> PathBuf {
    let mut h = DefaultHasher::new();
    root.to_string_lossy().hash(&mut h);
    let name = root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let safe: String = name.chars().map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).collect();
    data.join("backups").join(format!("{safe}-{:08x}", h.finish() as u32))
}

fn now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// Size up to which a file counts by its content in the fingerprint.
const SMALL_FILE: u64 = 256 * 1024;

/// Fingerprint of the project content, to avoid backing up the same thing twice, and total size of the files
/// concerned. Small files (text: .typ, .bib…) count by their content: a change of the same size made in the same
/// second as the previous backup is not missed; large ones (images, PDF) by their size and
/// precise date, to stay fast.
fn fingerprint(root: &Path) -> (u64, u64) {
    let mut h = DefaultHasher::new();
    let mut total = 0u64;
    let mut files: Vec<_> = walkdir::WalkDir::new(root)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_file())
        .filter(|e| e.path().strip_prefix(root).map(|r| !is_skipped(r, false)).unwrap_or(false))
        .collect();
    files.sort_by(|a, b| a.path().cmp(b.path()));
    for e in files {
        e.path().strip_prefix(root).ok().hash(&mut h);
        if let Ok(m) = e.metadata() {
            total += m.len();
            m.len().hash(&mut h);
            m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_nanos()).hash(&mut h);
            if m.len() <= SMALL_FILE {
                std::fs::read(e.path()).ok().hash(&mut h);
            }
        }
    }
    (h.finish(), total)
}

/// The project changed folder: its backups follow.
pub fn follow(data: &Path, from: &Path, to: &Path) {
    let (a, b) = (project_dir(data, from), project_dir(data, to));
    if a.is_dir() && !b.exists() {
        let _ = std::fs::rename(a, b);
    }
}

pub fn list(data: &Path, root: &Path) -> Vec<Backup> {
    let dir = project_dir(data, root);
    let mut v = std::fs::read_dir(&dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            let stem = name.strip_suffix(".zip")?;
            let mut parts = stem.split('-');
            let time = parts.next()?.parse::<u64>().ok()?;
            // Sequence number ("s003"): tells apart backups made in the same second. Old names: 0.
            let seq = parts.next().and_then(|p| p.strip_prefix('s')).and_then(|n| n.parse::<u32>().ok()).unwrap_or(0);
            let md = e.metadata().ok();
            let mtime = md.as_ref().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_nanos()).unwrap_or(0);
            Some((seq, mtime, Backup { id: name, time, bytes: md.map(|m| m.len()).unwrap_or(0) }))
        })
        .collect::<Vec<_>>();
    // Most recent first; two backups in the same second are told apart by their sequence number
    // (the file date is not precise enough on all systems).
    v.sort_by(|a, b| b.2.time.cmp(&a.2.time).then(b.0.cmp(&a.0)).then(b.1.cmp(&a.1)).then(b.2.id.cmp(&a.2.id)));
    let v: Vec<Backup> = v.into_iter().map(|x| x.2).collect();
    v
}

/// Text of a file in a backup.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct FileVersion {
    pub id: String,
    pub time: u64,
    pub text: String,
}

/// Different texts this file has had, according to the backups, most recent first. Each carries the date of the
/// first backup where it appears. An unreadable archive, or a file that is not text, is ignored.
pub fn versions_of(data: &Path, root: &Path, path: &str) -> Result<Vec<FileVersion>> {
    use std::io::Read;
    const MOST: u64 = 4 * 1024 * 1024;
    let dir = project_dir(data, root);
    let path = path.replace('\\', "/");
    let mut out: Vec<FileVersion> = vec![];
    for b in list(data, root) {
        let read = || -> Option<String> {
            let mut zip = zip::ZipArchive::new(std::io::BufReader::new(std::fs::File::open(dir.join(&b.id)).ok()?)).ok()?;
            let entry = zip.by_name(&path).ok().filter(|e| e.size() <= MOST)?;
            let mut text = String::new();
            entry.take(MOST).read_to_string(&mut text).ok()?;
            Some(text)
        };
        let Some(text) = read() else { continue };
        match out.last_mut() {
            Some(last) if last.text == text => (last.id, last.time) = (b.id, b.time),
            _ => out.push(FileVersion { id: b.id, time: b.time, text }),
        }
    }
    Ok(out)
}

/// Keeps the `KEEP` most recent ones, within the space limit `MAX_TOTAL_BYTES` (the last two always remain).
fn prune(data: &Path, root: &Path) {
    prune_with(data, root, KEEP, MAX_TOTAL_BYTES);
}

/// Core of `prune`, with adjustable limits (for tests).
pub fn prune_with(data: &Path, root: &Path, keep: usize, max_total: u64) {
    let dir = project_dir(data, root);
    let all = list(data, root);
    let mut total: u64 = all.iter().take(keep).map(|b| b.bytes).sum();
    for (i, old) in all.iter().enumerate() {
        let too_many = i >= keep;
        let too_big = i >= 2 && total > max_total;
        if too_many || too_big {
            let _ = std::fs::remove_file(dir.join(&old.id));
            if !too_many {
                total = total.saturating_sub(old.bytes);
            }
        }
    }
}

/// Creates a backup if the project changed since the last one. `None` = nothing new.
pub fn create(data: &Path, root: &Path) -> Result<Option<Backup>> {
    let dir = project_dir(data, root);
    std::fs::create_dir_all(&dir)?;
    let (fp, total) = fingerprint(root);
    let marker = dir.join("last.fp");
    if std::fs::read_to_string(&marker).ok().and_then(|s| s.trim().parse::<u64>().ok()) == Some(fp) {
        return Ok(None);
    }
    if total > MAX_PROJECT_BYTES {
        return Err(Error::msg("Projet trop volumineux pour la sauvegarde automatique (plus de 800 Mo) : utilisez Git ou exportez un zip."));
    }
    let t = now();
    // Sequence number = 1 more than the largest backup already made in this same second.
    let seq = std::fs::read_dir(&dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let n = e.file_name().to_string_lossy().into_owned();
            let mut p = n.strip_suffix(".zip")?.split('-');
            if p.next()?.parse::<u64>().ok()? != t {
                return None;
            }
            Some(p.next().and_then(|x| x.strip_prefix('s')).and_then(|x| x.parse::<u32>().ok()).unwrap_or(0))
        })
        .max()
        .map(|m| m + 1)
        .unwrap_or(0);
    let name = format!("{t}-s{seq:03}-{:04x}.zip", fp as u16);
    let dest = dir.join(&name);
    zip_flat(root, &dest)?;
    std::fs::write(&marker, fp.to_string())?;
    prune(data, root);
    let bytes = std::fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
    Ok(Some(Backup { id: name, time: t, bytes }))
}

/// Moves all the content of `src` into `dst` (same disk: simple rename; otherwise copy).
fn move_tree(src: &Path, dst: &Path) -> Result<()> {
    for e in walkdir::WalkDir::new(src).min_depth(1).into_iter().filter_map(|e| e.ok()) {
        let Ok(rel) = e.path().strip_prefix(src) else { continue };
        let to = dst.join(rel);
        if e.file_type().is_dir() {
            std::fs::create_dir_all(&to)?;
        } else if e.file_type().is_file() {
            if let Some(p) = to.parent() {
                std::fs::create_dir_all(p)?;
            }
            if std::fs::rename(e.path(), &to).is_err() {
                std::fs::copy(e.path(), &to)?;
            }
        }
    }
    Ok(())
}

/// Writes a backup into `dest`, without touching the project.
pub fn extract(data: &Path, root: &Path, id: &str, dest: &Path) -> Result<()> {
    if id.contains(['/', '\\']) || id.contains("..") {
        return Err(Error::msg("Sauvegarde inconnue."));
    }
    let zip = project_dir(data, root).join(id);
    if !zip.is_file() {
        return Err(Error::msg("Cette sauvegarde n'existe plus."));
    }
    extract_zip(&zip, dest, false).map(|_| ()).map_err(|e| Error::msg(format!("Cette sauvegarde est illisible ({e}).")))
}

/// Puts the project back in the state of a backup. The current state is backed up first: the restore is reversible.
///
/// Intended order: (1) the chosen backup is extracted into a staging folder — if it is unreadable, the project
/// has not moved; (2) the current state is backed up (which may delete the oldest archive, harmlessly
/// since its content is already prepared); (3) only then is the project emptied and filled.
pub fn restore(data: &Path, root: &Path, id: &str) -> Result<usize> {
    if id.contains(['/', '\\']) || id.contains("..") {
        return Err(Error::msg("Sauvegarde inconnue."));
    }
    let dir = project_dir(data, root);
    let zip = dir.join(id);
    if !zip.is_file() {
        return Err(Error::msg("Cette sauvegarde n'existe plus."));
    }
    let stage = root.join(".typhive").join("restauration");
    let _ = std::fs::remove_dir_all(&stage);
    let n = match extract_zip(&zip, &stage, false) {
        Ok(n) => n,
        Err(e) => {
            let _ = std::fs::remove_dir_all(&stage);
            return Err(Error::msg(format!("Cette sauvegarde est illisible, le projet n'a pas été modifié ({e}).")));
        }
    };
    let _ = std::fs::remove_file(dir.join("last.fp"));
    if let Err(e) = create(data, root) {
        let _ = std::fs::remove_dir_all(&stage);
        return Err(Error::msg(format!("Impossible de sauvegarder l'état actuel avant la restauration, le projet n'a pas été modifié ({e}).")));
    }
    let mut first_err: Option<Error> = None;
    for e in walkdir::WalkDir::new(root).contents_first(true).into_iter().filter_map(|e| e.ok()) {
        let Ok(rel) = e.path().strip_prefix(root) else { continue };
        if rel.as_os_str().is_empty() || is_skipped(rel, false) {
            continue;
        }
        if e.file_type().is_file() {
            if let Err(err) = std::fs::remove_file(e.path()) {
                first_err.get_or_insert(err.into());
            }
        } else if e.file_type().is_dir() {
            let _ = std::fs::remove_dir(e.path()); // only if empty
        }
    }
    let moved = move_tree(&stage, root);
    let _ = std::fs::remove_dir_all(&stage);
    let _ = std::fs::remove_file(dir.join("last.fp"));
    moved?;
    match first_err {
        Some(e) => Err(Error::msg(format!("Certains fichiers n'ont pas pu être remplacés ({e}). L'état précédent est dans les sauvegardes."))),
        None => Ok(n),
    }
}
