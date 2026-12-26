//! Git failures a beginner cannot fix alone:
//! - a file over 100 MB in a version: GitHub refuses EVERY push, even after deleting it (it stays in the
//!   history). `leave_out_big` avoids it (the file no longer enters versions) and `repair_big_files` repairs it;
//! - a lock (`index.lock`…) left after a power cut: `clear_stale_lock` removes it when it is old.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Serialize;

use super::Git;
use crate::error::{Error, Result};

/// Size from which GitHub refuses a file.
pub const GITHUB_MAX_FILE: u64 = 100 * 1024 * 1024;
/// A lock older than this can no longer belong to a running command.
pub const STALE_LOCK: Duration = Duration::from_secs(10 * 60);
/// Copy of the old history, kept on the computer before a repair.
pub const REPAIR_BACKUP: &str = "refs/typhive/avant-reparation";

/// Written in existing projects: keeps the old name of the application.
const MARK: &str = "# Typhive : trop gros pour GitHub (plus de 100 Mo)";

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Repaired {
    /// Files removed from versions (they stay in the folder).
    pub files: Vec<String>,
    /// Number of rewritten versions.
    pub versions: usize,
}

/// Path → line of a Git exclude file (special characters are escaped).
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

/// Lock file named in a Git error message.
fn lock_in(err: &str) -> Option<PathBuf> {
    let rest = err.split("Unable to create '").nth(1)?;
    let path = rest.split('\'').next()?;
    (path.ends_with(".lock") && err.contains("File exists")).then(|| PathBuf::from(path))
}

impl Git {
    fn git_dir(&self) -> Result<PathBuf> {
        Ok(PathBuf::from(self.run(&["rev-parse", "--absolute-git-dir"])?.trim()))
    }

    /// Removes the lock mentioned in `err` if it is in the project's Git folder and old (`STALE_LOCK`). `true`: we can retry.
    pub(super) fn clear_stale_lock(&self, err: &str) -> bool {
        let Some(lock) = lock_in(err) else { return false };
        let inside = |dir: &Path| matches!((lock.parent().and_then(|p| p.canonicalize().ok()), dir.canonicalize().ok()), (Some(p), Some(d)) if p.starts_with(&d));
        let old = std::fs::metadata(&lock).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|age| age >= STALE_LOCK);
        old && inside(&self.root.join(".git")) && std::fs::remove_file(&lock).is_ok()
    }

    /// Before saving a version: files too large for GitHub are left out of it (recorded in
    /// `.git/info/exclude`, which only concerns this computer). Those that have shrunk since are included again. Returns
    /// the ones just set aside, to tell the user.
    pub(super) fn leave_out_big(&self, limit: u64) -> Result<Vec<String>> {
        let file = self.git_dir()?.join("info").join("exclude");
        let before = std::fs::read_to_string(&file).unwrap_or_default();
        let big = |p: &str| std::fs::metadata(self.root.join(p)).map(|m| m.is_file() && m.len() > limit).unwrap_or(false);
        // Our lines go in pairs: the mark with the readable path, then the rule.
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

    /// Before pulling `incoming`: a file set aside becomes an ordinary file again if it also arrives from GitHub.
    /// Git silently overwrites an ignored file, but refuses to overwrite a file that is merely "not saved".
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

    /// Already tracked files that went over the limit: their new version is removed from what is about to be saved.
    pub(super) fn unstage_big(&self, limit: u64) -> Result<Vec<String>> {
        let args: &[&str] = if self.has_commits() { &["diff", "--cached", "--name-only", "--diff-filter=d", "-z"] } else { &["ls-files", "-z"] };
        let staged = self.run(args)?;
        let big: Vec<String> = staged.split('\0').filter(|p| !p.is_empty() && std::fs::metadata(self.root.join(p)).map(|m| m.len() > limit).unwrap_or(false)).map(String::from).collect();
        if !big.is_empty() {
            self.unstage(&big)?;
        }
        Ok(big)
    }

    /// Like `stage_all`, with a chosen size limit (tests use a small one).
    pub fn stage_all_below(&self, limit: u64) -> Result<Vec<String>> {
        let mut out = self.leave_out_big(limit)?;
        self.run(&["add", "-A"])?;
        out.extend(self.unstage_big(limit)?);
        Ok(out)
    }

    /// Files too large in a version: (path, size).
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

    /// Removes files that are too large from versions not sent yet, keeping all these versions (title, author, date,
    /// merges, tags). The files stay in the folder. The old history is kept under `REPAIR_BACKUP`.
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
                    continue; // this version does not need to change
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
        // The "ready to save" state starts from the new version; the files in the folder are not touched.
        self.run(&["reset", "-q"])?;
        self.move_tags(&map)?;
        self.leave_out_big(limit)?;
        Ok(Repaired { files, versions: map.len() })
    }

    /// Tags placed on a rewritten version follow the new one.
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
