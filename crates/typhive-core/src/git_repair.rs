//! Pannes de Git qu'un débutant ne peut pas réparer lui-même :
//! - un fichier de plus de 100 Mo dans une version : GitHub refuse TOUT envoi, même après l'avoir supprimé (il reste dans
//!   l'historique). `leave_out_big` l'évite (le fichier n'entre plus dans les versions) et `repair_big_files` le répare ;
//! - un verrou (`index.lock`…) resté après une coupure de courant : `clear_stale_lock` l'enlève quand il est vieux.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Serialize;

use super::Git;
use crate::error::{Error, Result};

/// Taille à partir de laquelle GitHub refuse un fichier.
pub const GITHUB_MAX_FILE: u64 = 100 * 1024 * 1024;
/// Un verrou plus vieux que cela ne peut plus appartenir à une commande en cours.
pub const STALE_LOCK: Duration = Duration::from_secs(10 * 60);
/// Copie de l'ancien historique, gardée sur l'ordinateur avant une réparation.
pub const REPAIR_BACKUP: &str = "refs/typhive/avant-reparation";

/// Écrit dans les projets existants : garde l'ancien nom de l'application.
const MARK: &str = "# Typhive : trop gros pour GitHub (plus de 100 Mo)";

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Repaired {
    /// Fichiers retirés des versions (ils restent dans le dossier).
    pub files: Vec<String>,
    /// Nombre de versions réécrites.
    pub versions: usize,
}

/// Chemin → ligne d'un fichier d'exclusion de Git (les caractères spéciaux sont protégés).
fn exclude_line(path: &str) -> String {
    let mut out = String::from("/");
    for c in path.chars() {
        if matches!(c, '*' | '?' | '[' | ']' | '\\' | '!' | '#' | ' ') {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

/// Fichier verrou nommé dans un message d'erreur de Git.
fn lock_in(err: &str) -> Option<PathBuf> {
    let rest = err.split("Unable to create '").nth(1)?;
    let path = rest.split('\'').next()?;
    (path.ends_with(".lock") && err.contains("File exists")).then(|| PathBuf::from(path))
}

impl Git {
    fn git_dir(&self) -> Result<PathBuf> {
        Ok(PathBuf::from(self.run(&["rev-parse", "--absolute-git-dir"])?.trim()))
    }

    /// Enlève le verrou cité dans `err` s'il est dans le dossier Git du projet et vieux (`STALE_LOCK`). `true` : on peut réessayer.
    pub(super) fn clear_stale_lock(&self, err: &str) -> bool {
        let Some(lock) = lock_in(err) else { return false };
        let inside = |dir: &Path| matches!((lock.parent().and_then(|p| p.canonicalize().ok()), dir.canonicalize().ok()), (Some(p), Some(d)) if p.starts_with(&d));
        let old = std::fs::metadata(&lock).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|age| age >= STALE_LOCK);
        old && inside(&self.root.join(".git")) && std::fs::remove_file(&lock).is_ok()
    }

    /// Avant d'enregistrer une version : les fichiers trop gros pour GitHub en sont laissés dehors (notés dans
    /// `.git/info/exclude`, qui ne concerne que cet ordinateur). Ceux qui ont maigri depuis sont repris. Renvoie ceux qui
    /// viennent d'être mis de côté, pour le dire à l'utilisateur.
    pub(super) fn leave_out_big(&self, limit: u64) -> Result<Vec<String>> {
        let file = self.git_dir()?.join("info").join("exclude");
        let before = std::fs::read_to_string(&file).unwrap_or_default();
        let big = |p: &str| std::fs::metadata(self.root.join(p)).map(|m| m.is_file() && m.len() > limit).unwrap_or(false);
        // Nos lignes vont par deux : la marque avec le chemin lisible, puis la règle.
        let mut kept = String::new();
        let mut lines = before.lines();
        while let Some(l) = lines.next() {
            if let Some(path) = l.strip_prefix(MARK).and_then(|r| r.strip_prefix(" : ")) {
                let rule = lines.next().unwrap_or_default();
                if big(path) {
                    kept.push_str(&format!("{l}\n{rule}\n"));
                }
            } else {
                kept.push_str(l);
                kept.push('\n');
            }
        }
        if kept != before && before.contains(MARK) {
            std::fs::write(&file, &kept)?;
        } else {
            kept = before;
        }
        let untracked = self.run(&["ls-files", "-o", "--exclude-standard", "-z"])?;
        let found: Vec<String> = untracked.split('\0').filter(|p| !p.is_empty() && !p.contains(['\n', '\r']) && big(p)).map(String::from).collect();
        if !found.is_empty() {
            if !kept.is_empty() && !kept.ends_with('\n') {
                kept.push('\n');
            }
            for p in &found {
                kept.push_str(&format!("{MARK} : {p}\n{}\n", exclude_line(p)));
            }
            if let Some(dir) = file.parent() {
                std::fs::create_dir_all(dir)?;
            }
            std::fs::write(&file, kept)?;
        }
        Ok(found)
    }

    /// Avant de récupérer `incoming` : un fichier mis de côté redevient un fichier ordinaire s'il arrive aussi de GitHub.
    /// Git écrase sans prévenir un fichier ignoré, mais refuse d'écraser un fichier simplement « pas enregistré ».
    pub(super) fn protect_left_out(&self, incoming: &str) -> Result<()> {
        let file = self.git_dir()?.join("info").join("exclude");
        let before = std::fs::read_to_string(&file).unwrap_or_default();
        if !before.contains(MARK) {
            return Ok(());
        }
        let raw = self.run(&["ls-tree", "-r", "--name-only", "-z", "--full-tree", incoming])?;
        let theirs: std::collections::HashSet<&str> = raw.split('\0').collect();
        let mut kept = String::new();
        let mut lines = before.lines();
        while let Some(l) = lines.next() {
            if l.strip_prefix(MARK).and_then(|r| r.strip_prefix(" : ")).is_some_and(|p| theirs.contains(p)) {
                lines.next();
                continue;
            }
            kept.push_str(l);
            kept.push('\n');
        }
        std::fs::write(&file, kept)?;
        Ok(())
    }

    /// Fichiers déjà suivis qui ont dépassé la limite : leur nouvelle version est retirée de ce qui va être enregistré.
    pub(super) fn unstage_big(&self, limit: u64) -> Result<Vec<String>> {
        let args: &[&str] = if self.has_commits() { &["diff", "--cached", "--name-only", "--diff-filter=d", "-z"] } else { &["ls-files", "-z"] };
        let staged = self.run(args)?;
        let big: Vec<String> = staged.split('\0').filter(|p| !p.is_empty() && std::fs::metadata(self.root.join(p)).map(|m| m.len() > limit).unwrap_or(false)).map(String::from).collect();
        if !big.is_empty() {
            self.unstage(&big)?;
        }
        Ok(big)
    }

    /// Comme `stage_all`, avec la limite de taille voulue (les tests en mettent une petite).
    pub fn stage_all_below(&self, limit: u64) -> Result<Vec<String>> {
        let mut out = self.leave_out_big(limit)?;
        self.run(&["add", "-A"])?;
        out.extend(self.unstage_big(limit)?);
        Ok(out)
    }

    /// Fichiers trop gros d'une version : (chemin, taille).
    fn big_in(&self, commit: &str, limit: u64) -> Result<Vec<String>> {
        let raw = self.run(&["ls-tree", "-r", "-l", "-z", "--full-tree", commit])?;
        Ok(raw
            .split('\0')
            .filter_map(|e| {
                let (meta, path) = e.split_once('\t')?;
                let size: u64 = meta.split_whitespace().nth(3)?.parse().ok()?;
                (size > limit).then(|| path.to_string())
            })
            .collect())
    }

    /// Retire les fichiers trop gros des versions pas encore envoyées, en gardant toutes ces versions (titre, auteur, date,
    /// fusions, étiquettes). Les fichiers restent dans le dossier. L'ancien historique est gardé sous `REPAIR_BACKUP`.
    pub fn repair_big_files(&self, limit: u64) -> Result<Repaired> {
        if self.in_merge() {
            return Err(Error::Git("Une fusion est en cours : terminez-la (ou annulez-la) avant de réparer l'envoi.".into()));
        }
        if !self.has_commits() {
            return Ok(Repaired { files: vec![], versions: 0 });
        }
        let old_head = self.run(&["rev-parse", "HEAD"])?.trim().to_string();
        let list = self.run(&["rev-list", "--reverse", "--topo-order", "--parents", "HEAD", "--not", "--remotes"])?;
        let dir = self.git_dir()?;
        let (index, msg) = (dir.join("typhive-repair.index"), dir.join("typhive-repair.msg"));
        let (index_s, msg_s) = (index.to_string_lossy().into_owned(), msg.to_string_lossy().into_owned());
        let mut map: HashMap<String, String> = HashMap::new();
        let mut files: Vec<String> = vec![];
        let result = (|| -> Result<()> {
            for line in list.lines() {
                let mut ids = line.split_whitespace();
                let Some(commit) = ids.next() else { continue };
                let parents: Vec<&str> = ids.collect();
                let big = self.big_in(commit, limit)?;
                if big.is_empty() && parents.iter().all(|p| !map.contains_key(*p)) {
                    continue; // cette version n'a pas besoin de changer
                }
                let _ = std::fs::remove_file(&index);
                let env = [("GIT_INDEX_FILE", index_s.as_str())];
                self.plumb(&["read-tree", commit], &env)?;
                for p in &big {
                    self.plumb(&["update-index", "--force-remove", "--", p], &env)?;
                    if !files.contains(p) {
                        files.push(p.clone());
                    }
                }
                let tree = self.plumb(&["write-tree"], &env)?.trim().to_string();
                let meta = self.run(&["show", "-s", "--format=%an%x00%ae%x00%aI%x00%cn%x00%ce%x00%cI%x00%B", commit])?;
                let mut m = meta.splitn(7, '\0');
                let mut next = || m.next().unwrap_or_default().to_string();
                let who = [next(), next(), next(), next(), next(), next()];
                std::fs::write(&msg, next().trim_end())?;
                let envs = [
                    ("GIT_AUTHOR_NAME", who[0].as_str()), ("GIT_AUTHOR_EMAIL", who[1].as_str()), ("GIT_AUTHOR_DATE", who[2].as_str()),
                    ("GIT_COMMITTER_NAME", who[3].as_str()), ("GIT_COMMITTER_EMAIL", who[4].as_str()), ("GIT_COMMITTER_DATE", who[5].as_str()),
                ];
                let mut args = vec!["commit-tree", tree.as_str(), "-F", msg_s.as_str()];
                for p in &parents {
                    args.push("-p");
                    args.push(map.get(*p).map(String::as_str).unwrap_or(p));
                }
                let new = self.plumb(&args, &envs)?.trim().to_string();
                map.insert(commit.to_string(), new);
            }
            Ok(())
        })();
        let _ = std::fs::remove_file(&index);
        let _ = std::fs::remove_file(&msg);
        result?;
        let Some(new_head) = map.get(&old_head) else { return Ok(Repaired { files, versions: 0 }) };
        self.run(&["update-ref", REPAIR_BACKUP, &old_head])?;
        self.run(&["update-ref", "-m", "Typhiv : fichiers trop gros retirés des versions", "HEAD", new_head, &old_head])?;
        // L'état « prêt à enregistrer » repart de la nouvelle version ; les fichiers du dossier ne sont pas touchés.
        self.run(&["reset", "-q"])?;
        self.move_tags(&map)?;
        self.leave_out_big(limit)?;
        Ok(Repaired { files, versions: map.len() })
    }

    /// Les étiquettes posées sur une version réécrite suivent la nouvelle.
    fn move_tags(&self, map: &HashMap<String, String>) -> Result<()> {
        let raw = self.run(&["for-each-ref", "--format=%(refname:strip=2)%00%(objecttype)%00%(objectname)%00%(*objectname)", "refs/tags"])?;
        for l in raw.lines() {
            let p: Vec<&str> = l.split('\0').collect();
            let [name, kind, id, target] = p[..] else { continue };
            let Some(new) = map.get(if kind == "tag" { target } else { id }) else { continue };
            if kind == "tag" {
                let text = self.run(&["for-each-ref", "--format=%(contents)", &format!("refs/tags/{name}")])?;
                self.run(&["tag", "-f", "-a", "-m", text.trim(), "--", name, new])?;
            } else {
                self.run(&["tag", "-f", "--", name, new])?;
            }
        }
        Ok(())
    }
}
