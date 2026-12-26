//! Review: corrections suggested by a colleague, accepted or rejected one by one.
//! A correction = a small file in `.typhive/relecture/`: it travels with Git versions like the rest of the project,
//! works offline, and two reviewers cannot get in each other's way (never two people in the same file).
use crate::project::resolve;
use crate::{fsx, Error, Result};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

const DIR: &str = ".typhive/relecture";
/// A larger file is not a text correction.
const MAX_BYTES: u64 = 512 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Suggestion {
    pub id: String,
    /// File concerned, path in the project.
    pub file: String,
    /// Today's text and suggested text.
    pub before: String,
    pub after: String,
    /// A few characters around, to find the place when the text has moved.
    #[serde(default)]
    pub pre: String,
    #[serde(default)]
    pub post: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub login: String,
    /// ISO date.
    #[serde(default)]
    pub date: String,
}

/// The identifier is used as a file name: letters, digits and hyphens only.
fn path_of(root: &Path, id: &str) -> Result<PathBuf> {
    if id.is_empty() || id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err(Error::msg("Correction inconnue"));
    }
    Ok(root.join(DIR).join(format!("{id}.json")))
}

/// Pending corrections, from oldest to most recent. A damaged file is ignored: it does not hide the others.
pub fn list(root: &Path) -> Vec<Suggestion> {
    let Ok(dir) = std::fs::read_dir(root.join(DIR)) else { return vec![] };
    let mut out: Vec<Suggestion> = dir
        .flatten()
        .filter(|e| e.metadata().map(|m| m.is_file() && m.len() <= MAX_BYTES).unwrap_or(false))
        .filter_map(|e| {
            let s: Suggestion = serde_json::from_slice(&std::fs::read(e.path()).ok()?).ok()?;
            let own_name = e.file_name().to_string_lossy() == format!("{}.json", s.id);
            (own_name && path_of(root, &s.id).is_ok() && resolve(root, &s.file).is_ok()).then_some(s)
        })
        .collect();
    out.sort_by(|a, b| (&a.date, &a.id).cmp(&(&b.date, &b.id)));
    out
}

pub fn save(root: &Path, s: &Suggestion) -> Result<()> {
    let path = path_of(root, &s.id)?;
    if !resolve(root, &s.file)?.is_file() {
        return Err(Error::msg(format!("« {} » n'existe pas", s.file)));
    }
    if s.before == s.after {
        return Err(Error::msg("La correction est identique au texte actuel."));
    }
    let bytes = serde_json::to_vec_pretty(s).map_err(|e| Error::msg(e.to_string()))?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(Error::msg("Ce passage est trop long : proposez plusieurs corrections plus courtes."));
    }
    std::fs::create_dir_all(root.join(DIR))?;
    fsx::write_atomic(&path, &bytes)?;
    Ok(())
}

/// Correction accepted or rejected. Already removed (by a colleague, for example): nothing to do.
pub fn remove(root: &Path, id: &str) -> Result<()> {
    match std::fs::remove_file(path_of(root, id)?) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

/// A file or folder was renamed: its corrections follow.
pub fn moved(root: &Path, old: &str, new: &str) {
    let (old, new) = (old.trim_matches('/'), new.trim_matches('/'));
    for s in list(root) {
        let file = if s.file == old {
            new.to_string()
        } else if let Some(rest) = s.file.strip_prefix(&format!("{old}/")) {
            format!("{new}/{rest}")
        } else {
            continue;
        };
        let _ = save(root, &Suggestion { file, ..s });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project() -> tempfile::TempDir {
        let d = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(d.path().join("chap")).unwrap();
        std::fs::write(d.path().join("main.typ"), "#include \"chap/a.typ\"").unwrap();
        std::fs::write(d.path().join("chap/a.typ"), "Le chat dort.").unwrap();
        d
    }
    fn sug(id: &str, file: &str, date: &str) -> Suggestion {
        Suggestion { id: id.into(), file: file.into(), before: "dort".into(), after: "« rêve »\n".into(), pre: "Le chat ".into(), post: ".".into(), note: "plus joli".into(), author: "Zoé".into(), login: "zoe".into(), date: date.into() }
    }

    #[test]
    fn kept_in_order_and_removed_one_by_one() {
        let d = project();
        assert!(list(d.path()).is_empty());
        let (a, b) = (sug("a1", "chap/a.typ", "2026-12-20T10:00:00Z"), sug("b2", "main.typ", "2026-12-19T10:00:00Z"));
        save(d.path(), &a).unwrap();
        save(d.path(), &b).unwrap();
        assert_eq!(list(d.path()), vec![b.clone(), a]);
        remove(d.path(), "a1").unwrap();
        remove(d.path(), "a1").unwrap(); // already removed by a colleague
        assert_eq!(list(d.path()), vec![b]);
    }

    #[test]
    fn a_damaged_or_hostile_file_never_hides_the_others() {
        let d = project();
        save(d.path(), &sug("ok", "main.typ", "1")).unwrap();
        let dir = d.path().join(DIR);
        std::fs::write(dir.join("casse.json"), "{<<<<<<< HEAD").unwrap();
        std::fs::write(dir.join("dehors.json"), serde_json::to_vec(&sug("dehors", "../../secret.typ", "0")).unwrap()).unwrap();
        std::fs::write(dir.join("autre.json"), serde_json::to_vec(&sug("../../main", "main.typ", "0")).unwrap()).unwrap();
        assert_eq!(list(d.path()).iter().map(|s| s.id.as_str()).collect::<Vec<_>>(), ["ok"]);
        for bad in ["", "../main", "a/b", "a.b", "c:d"] {
            assert!(remove(d.path(), bad).is_err(), "{bad}");
        }
        assert!(save(d.path(), &sug("x", "absent.typ", "1")).is_err());
        assert!(save(d.path(), &Suggestion { after: "dort".into(), ..sug("x", "main.typ", "1") }).is_err());
        assert!(save(d.path(), &Suggestion { after: "a".repeat(600_000), ..sug("x", "main.typ", "1") }).is_err());
    }

    #[test]
    fn follows_a_renamed_file_or_folder_and_stays_out_of_the_project() {
        let d = project();
        save(d.path(), &sug("a1", "chap/a.typ", "1")).unwrap();
        crate::project::rename(d.path(), "chap/a.typ", "chap/b.typ").unwrap();
        assert_eq!(list(d.path())[0].file, "chap/b.typ");
        crate::project::rename(d.path(), "chap", "parties").unwrap();
        assert_eq!(list(d.path())[0].file, "parties/b.typ");
        assert!(crate::project::list_shown(d.path()).unwrap().iter().all(|e| !e.path.contains("relecture")));
    }

    #[test]
    fn travels_with_git_and_two_reviewers_never_conflict() {
        let (a, hub) = (project(), tempfile::tempdir().unwrap());
        let git = |dir: &Path, args: &[&str]| {
            let o = std::process::Command::new("git").args(["-c", "user.name=T", "-c", "user.email=t@t"]).args(args).current_dir(dir).output().unwrap();
            assert!(o.status.success(), "{args:?} {}", String::from_utf8_lossy(&o.stderr));
        };
        std::fs::write(a.path().join(".gitignore"), "build/\n.typhive/cache/\n").unwrap();
        git(hub.path(), &["init", "-q", "--bare", "-b", "main", "."]);
        git(a.path(), &["init", "-q", "-b", "main", "."]);
        git(a.path(), &["add", "-A"]);
        git(a.path(), &["commit", "-qm", "départ"]);
        git(a.path(), &["remote", "add", "origin", &hub.path().to_string_lossy()]);
        git(a.path(), &["push", "-q", "-u", "origin", "main"]);
        let b = tempfile::tempdir().unwrap();
        git(b.path(), &["clone", "-q", &hub.path().to_string_lossy(), "copie"]);
        let b = b.path().join("copie");
        for (dir, id) in [(a.path(), "de-a"), (b.as_path(), "de-b")] {
            save(dir, &sug(id, "chap/a.typ", id)).unwrap();
            git(dir, &["add", "-A"]);
            git(dir, &["commit", "-qm", id]);
        }
        git(a.path(), &["push", "-q"]);
        git(&b, &["pull", "-q", "--no-rebase", "--no-edit"]);
        assert_eq!(list(&b).iter().map(|s| s.id.as_str()).collect::<Vec<_>>(), ["de-a", "de-b"]);
    }
}
