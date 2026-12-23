//! Corbeille d'un projet : ce qui a été supprimé de CE dossier et se trouve encore dans la corbeille de l'ordinateur.
//! Typhiv n'a pas de corbeille à lui. Le reste de la corbeille n'est jamais montré, ni touché.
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

/// Dossiers personnels que l'on ne met jamais à la corbeille d'un coup, même s'ils contiennent un projet.
const PERSONAL: &[&str] = &["Desktop", "Bureau", "Documents", "Downloads", "Téléchargements", "Pictures", "Images", "Music", "Musique", "Videos", "Vidéos", "OneDrive", "Dropbox", "Library", "AppData"];

/// Dossier de l'utilisateur (`C:\Users\nom`, `/home/nom`).
pub fn home() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from).filter(|p| !p.as_os_str().is_empty())
}

/// Vérifie qu'un dossier de projet peut partir à la corbeille d'un coup (« Supprimer le dossier… » de l'accueil).
/// Refusé : ce qui n'est pas un dossier, la racine d'un disque, le dossier de l'utilisateur ou un dossier qui le contient,
/// ses dossiers personnels (Bureau, Documents…), et tout dossier qui n'a pas l'air d'un projet (aucun fichier .typ ni .git).
pub fn project_folder(path: &Path, home: Option<&Path>) -> std::result::Result<PathBuf, String> {
    let shown = path.display();
    if !path.is_absolute() || !path.is_dir() {
        return Err(format!("« {shown} » n'est pas un dossier de cet ordinateur."));
    }
    let p = parts(path);
    // « C:\ » (Windows) ou « / », « /home » (Mac, Linux) : un disque ou un dossier du système.
    if p.len() < 2 {
        return Err(format!("« {shown} » est un disque ou un dossier du système : Typhiv ne le supprime pas."));
    }
    if let Some(h) = home {
        let hp = parts(h);
        let same = |a: &String, b: &String| if cfg!(windows) { a.to_lowercase() == b.to_lowercase() } else { a == b };
        let starts = |long: &[String], short: &[String]| long.len() >= short.len() && short.iter().zip(long).all(|(a, b)| same(a, b));
        if starts(&hp, &p) {
            return Err(format!("« {shown} » contient votre dossier personnel : Typhiv ne le supprime pas."));
        }
        if p.len() == hp.len() + 1 && starts(&p, &hp) && PERSONAL.iter().any(|n| same(&n.to_string(), &p[hp.len()])) {
            return Err(format!("« {shown} » est un de vos dossiers personnels : Typhiv ne le supprime pas."));
        }
    }
    if !looks_like_project(path).map_err(|e| e.to_string())? {
        return Err(format!("« {shown} » ne ressemble pas à un projet Typst (aucun fichier .typ) : Typhiv ne le supprime pas. Vous pouvez le faire dans l'Explorateur."));
    }
    Ok(path.to_path_buf())
}

/// Un dossier « qui a l'air d'un projet » : un fichier .typ, typst.toml ou .git directement dedans.
fn looks_like_project(path: &Path) -> std::io::Result<bool> {
    Ok(std::fs::read_dir(path)?.flatten().any(|e| {
        let n = e.file_name().to_string_lossy().to_lowercase();
        n == ".git" || n == "typst.toml" || n.ends_with(".typ")
    }))
}

/// Met tout le dossier d'un projet à la corbeille de l'ordinateur (récupérable), après les vérifications de `project_folder`.
pub fn delete_project(path: &Path) -> Result<()> {
    let p = project_folder(path, home().as_deref()).map_err(Error::msg)?;
    delete(&p).map_err(|e| Error::msg(format!("La corbeille de l'ordinateur n'a pas accepté le dossier : {e}. Rien n'a été supprimé.")))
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

    /// Où se trouve vraiment l'élément pendant qu'il est dans la corbeille.
    fn content(i: &TrashItem) -> Option<PathBuf> {
        let id = Path::new(&i.id);
        if cfg!(windows) {
            return Some(id.to_path_buf()); // « C:\$Recycle.Bin\…\$Rxxxx »
        }
        // Linux : « Trash/info/nom.trashinfo » décrit « Trash/files/nom ».
        Some(id.parent()?.parent()?.join("files").join(id.file_stem()?))
    }

    fn deleted_projects(known: &[PathBuf]) -> Result<Vec<(TrashItem, String)>> {
        let known: Vec<&PathBuf> = known.iter().filter(|k| k.is_dir()).collect();
        Ok(all()?
            .into_iter()
            .filter(|i| content(i).is_some_and(|c| c.is_dir() && looks_like_project(&c).unwrap_or(false)))
            // Un dossier de chapitres d'un projet connu est déjà montré avec ce projet.
            .filter(|i| !known.iter().any(|k| inside(k, &i.original_path()).is_some()))
            .map(|i| { let p = i.original_path().to_string_lossy().into_owned(); (i, p) })
            .collect())
    }

    /// Dossiers de projet supprimés en entier (« Supprimer le dossier… », ou depuis l'Explorateur) : `rel` est le chemin complet.
    /// Le projet n'est plus dans les récents, il est donc reconnu à son contenu ; tout autre dossier de la corbeille est ignoré.
    pub fn projects(known: &[PathBuf]) -> Result<Vec<Trashed>> {
        Ok(show(deleted_projects(known)?))
    }

    fn deleted_project(id: &str) -> Result<(TrashItem, String)> {
        deleted_projects(&[])?.into_iter().find(|(i, _)| i.id.to_string_lossy() == id).ok_or_else(|| Error::msg("Cet élément n'est plus dans la corbeille."))
    }

    /// Remet un dossier de projet entier à sa place et donne son chemin. Jamais par-dessus un dossier du même nom.
    pub fn restore_project(id: &str) -> Result<String> {
        let (item, path) = deleted_project(id)?;
        let dest = PathBuf::from(&path);
        if std::fs::symlink_metadata(&dest).is_ok() {
            return Err(Error::msg(format!("« {path} » existe déjà : renommez ou déplacez ce dossier d'abord, puis recommencez.")));
        }
        if let Some(d) = dest.parent() {
            std::fs::create_dir_all(d)?;
        }
        os_limited::restore_all([item]).map_err(|e| Error::msg(format!("« {path} » n'a pas pu être remis : {e}")))?;
        if !dest.is_dir() {
            return Err(Error::msg(format!("« {path} » n'a pas pu être remis à sa place : ouvrez la corbeille de l'ordinateur.")));
        }
        Ok(path)
    }

    /// Efface pour toujours un dossier de projet de la corbeille (et rien d'autre).
    pub fn purge_project(id: &str) -> Result<()> {
        let (item, _) = deleted_project(id)?;
        os_limited::purge_all([item]).map_err(|e| Error::msg(format!("La corbeille de l'ordinateur a refusé : {e}")))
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
    const NO: &str = "Sur Mac, Typhiv ne peut pas lire la corbeille : ouvrez celle de l'ordinateur pour récupérer un fichier.";
    pub fn list(_: &Path) -> Result<Vec<Trashed>> { Err(Error::msg(NO)) }
    pub fn lists(_: &[PathBuf]) -> Result<Vec<Vec<Trashed>>> { Err(Error::msg(NO)) }
    pub fn restore(_: &Path, _: &str) -> Result<String> { Err(Error::msg(NO)) }
    pub fn purge(_: &Path, _: &[String]) -> Result<usize> { Err(Error::msg(NO)) }
    pub fn projects(_: &[PathBuf]) -> Result<Vec<Trashed>> { Err(Error::msg(NO)) }
    pub fn restore_project(_: &str) -> Result<String> { Err(Error::msg(NO)) }
    pub fn purge_project(_: &str) -> Result<()> { Err(Error::msg(NO)) }
}

pub use os::{list, lists, projects, purge, purge_project, restore, restore_project};

#[cfg(test)]
mod project_folder_tests {
    use super::*;

    fn project(dir: &Path) -> PathBuf {
        std::fs::create_dir_all(dir).unwrap();
        std::fs::write(dir.join("main.typ"), "= Bonjour").unwrap();
        dir.to_path_buf()
    }

    #[test]
    fn un_vrai_projet_est_accepte() {
        let t = tempfile::tempdir().unwrap();
        let p = project(&t.path().join("Mon projet"));
        assert_eq!(project_folder(&p, None).unwrap(), p);
        // aussi un projet sans .typ à la racine mais avec Git
        let g = t.path().join("avec git");
        std::fs::create_dir_all(g.join(".git")).unwrap();
        assert!(project_folder(&g, None).is_ok());
    }

    #[test]
    fn ni_fichier_ni_dossier_inconnu_ni_dossier_sans_typst() {
        let t = tempfile::tempdir().unwrap();
        let f = t.path().join("note.typ");
        std::fs::write(&f, "x").unwrap();
        assert!(project_folder(&f, None).is_err(), "un fichier");
        assert!(project_folder(&t.path().join("absent"), None).is_err(), "un dossier qui n'existe pas");
        assert!(project_folder(Path::new("relatif"), None).is_err(), "un chemin relatif");
        let photos = t.path().join("photos");
        std::fs::create_dir_all(&photos).unwrap();
        std::fs::write(photos.join("a.jpg"), "x").unwrap();
        let e = project_folder(&photos, None).unwrap_err();
        assert!(e.contains("ne ressemble pas"), "{e}");
    }

    #[test]
    fn jamais_le_dossier_personnel_ni_ce_qui_le_contient_ni_le_bureau() {
        let t = tempfile::tempdir().unwrap();
        let home = project(&t.path().join("Users").join("amel"));
        let users = t.path().join("Users");
        let desk = project(&home.join("Desktop"));
        let docs = project(&home.join("documents")); // écrit autrement
        let inner = project(&desk.join("Thèse"));
        for bad in [&home, &users, &desk] {
            let e = project_folder(bad, Some(&home)).unwrap_err();
            assert!(e.contains("personnel"), "{bad:?} : {e}");
        }
        assert_eq!(project_folder(&docs, Some(&home)).is_err(), cfg!(windows), "Documents en minuscules : refusé sous Windows");
        assert!(project_folder(&inner, Some(&home)).is_ok(), "un projet sur le Bureau, lui, peut partir");
        std::fs::write(users.join("x.typ"), "").unwrap();
        assert!(project_folder(&users, Some(&home)).is_err());
    }

    #[test]
    fn jamais_un_disque_entier() {
        #[cfg(windows)]
        let root = PathBuf::from(format!("{}\\", std::env::var("SystemDrive").unwrap_or_else(|_| "C:".into())));
        #[cfg(not(windows))]
        let root = PathBuf::from("/");
        let e = project_folder(&root, None).unwrap_err();
        assert!(e.contains("disque") || e.contains("ne ressemble pas"), "{e}");
        #[cfg(not(windows))]
        assert!(project_folder(Path::new("/tmp"), None).is_err());
    }
}
