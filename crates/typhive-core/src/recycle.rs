//! Corbeille d'un projet : ce qui a été supprimé de CE dossier et se trouve encore dans la corbeille de l'ordinateur.
//! Typhive n'a pas de corbeille à lui. Le reste de la corbeille n'est jamais montré, ni touché.
use crate::error::{Error, Result};
use serde::Serialize;
#[allow(unused_imports)]
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Trashed {
    pub id: String,
    /// Chemin d'origine dans le projet (« chapitres/intro.typ »).
    pub rel: String,
    /// Secondes depuis 1970 ; 0 : inconnu.
    pub deleted: i64,
}

/// Met un fichier ou un dossier à la corbeille de l'ordinateur.
pub fn delete(path: &Path) -> std::result::Result<(), String> {
    trash::delete(path).map_err(|e| e.to_string())
}

fn parts(p: &Path) -> Vec<String> {
    let s = p.to_string_lossy().replace('\\', "/");
    let s = s.strip_prefix("//?/").unwrap_or(&s);
    s.split('/').filter(|x| !x.is_empty() && *x != ".").map(String::from).collect()
}

/// Chemin de `p` dans le dossier `root`, s'il est dedans (Windows : sans tenir compte des majuscules).
pub fn inside(root: &Path, p: &Path) -> Option<String> {
    let (r, f) = (parts(root), parts(p));
    let same = |a: &String, b: &String| if cfg!(windows) { a.to_lowercase() == b.to_lowercase() } else { a == b };
    (f.len() > r.len() && !r.is_empty() && !f.iter().any(|x| x == "..") && r.iter().zip(&f).all(|(a, b)| same(a, b))).then(|| f[r.len()..].join("/"))
}

#[cfg(not(any(target_os = "macos", target_os = "ios", target_os = "android")))]
mod os {
    use super::*;
    use trash::{os_limited, TrashItem};

    fn all() -> Result<Vec<TrashItem>> {
        os_limited::list().map_err(|e| Error::msg(format!("La corbeille de l'ordinateur ne répond pas : {e}")))
    }

    fn items(root: &Path) -> Result<Vec<(TrashItem, String)>> {
        Ok(of(root, &all()?))
    }

    fn of(root: &Path, all: &[TrashItem]) -> Vec<(TrashItem, String)> {
        let real: Option<PathBuf> = std::fs::canonicalize(root).ok();
        all.iter()
            .filter_map(|i| {
                let p = i.original_path();
                let rel = inside(root, &p).or_else(|| real.as_deref().and_then(|r| inside(r, &p)))?;
                (!crate::project::is_history_path(&rel)).then(|| (i.clone(), rel))
            })
            .collect()
    }

    pub fn list(root: &Path) -> Result<Vec<Trashed>> {
        Ok(show(items(root)?))
    }

    /// Plusieurs projets d'un coup, dans le même ordre : la corbeille n'est lue qu'une fois.
    /// Un projet rangé dans un autre : l'élément n'est donné qu'au dossier le plus proche. Dossier disparu : rien.
    pub fn lists(roots: &[PathBuf]) -> Result<Vec<Vec<Trashed>>> {
        if roots.is_empty() {
            return Ok(vec![]);
        }
        let all = all()?;
        let mut out: Vec<_> = roots.iter().map(|r| if r.is_dir() { of(r, &all) } else { vec![] }).collect();
        let mut best = std::collections::HashMap::new();
        for (i, rel) in out.iter().flatten() {
            let b = best.entry(i.id.clone()).or_insert(rel.len());
            *b = rel.len().min(*b);
        }
        for l in &mut out {
            l.retain(|(i, rel)| best.get(&i.id) == Some(&rel.len()));
        }
        Ok(out.into_iter().map(show).collect())
    }

    fn show(items: Vec<(TrashItem, String)>) -> Vec<Trashed> {
        let mut out: Vec<Trashed> = items.into_iter().map(|(i, rel)| Trashed { id: i.id.to_string_lossy().into_owned(), rel, deleted: i.time_deleted.max(0) }).collect();
        out.sort_by(|a, b| b.deleted.cmp(&a.deleted).then_with(|| a.rel.cmp(&b.rel)));
        out
    }

    pub fn restore(root: &Path, id: &str) -> Result<String> {
        let (item, rel) = items(root)?.into_iter().find(|(i, _)| i.id.to_string_lossy() == id).ok_or_else(|| Error::msg("Cet élément n'est plus dans la corbeille."))?;
        let dest = crate::project::resolve(root, &rel)?;
        if std::fs::symlink_metadata(&dest).is_ok() {
            return Err(Error::msg(format!("« {rel} » existe déjà dans le projet : renommez-le d'abord, puis recommencez.")));
        }
        // Le dossier d'origine a pu être supprimé depuis.
        if let Some(d) = dest.parent() {
            std::fs::create_dir_all(d)?;
        }
        os_limited::restore_all([item]).map_err(|e| Error::msg(format!("« {rel} » n'a pas pu être remis : {e}")))?;
        if std::fs::symlink_metadata(&dest).is_err() {
            return Err(Error::msg(format!("« {rel} » n'a pas pu être remis à sa place : ouvrez la corbeille de l'ordinateur.")));
        }
        Ok(rel)
    }

    /// Supprime pour toujours les éléments `ids` (et seulement ceux qui viennent de ce projet).
    pub fn purge(root: &Path, ids: &[String]) -> Result<usize> {
        let mine: Vec<TrashItem> = items(root)?.into_iter().map(|(i, _)| i).filter(|i| ids.iter().any(|x| *x == i.id.to_string_lossy())).collect();
        let n = mine.len();
        if n > 0 {
            os_limited::purge_all(mine).map_err(|e| Error::msg(format!("La corbeille de l'ordinateur a refusé : {e}")))?;
        }
        Ok(n)
    }
}

/// macOS ne laisse pas les applications lire la corbeille.
#[cfg(any(target_os = "macos", target_os = "ios", target_os = "android"))]
mod os {
    use super::*;
    const NO: &str = "Sur Mac, Typhive ne peut pas lire la corbeille : ouvrez celle de l'ordinateur pour récupérer un fichier.";
    pub fn list(_: &Path) -> Result<Vec<Trashed>> { Err(Error::msg(NO)) }
    pub fn lists(_: &[PathBuf]) -> Result<Vec<Vec<Trashed>>> { Err(Error::msg(NO)) }
    pub fn restore(_: &Path, _: &str) -> Result<String> { Err(Error::msg(NO)) }
    pub fn purge(_: &Path, _: &[String]) -> Result<usize> { Err(Error::msg(NO)) }
}

pub use os::{list, lists, purge, restore};
