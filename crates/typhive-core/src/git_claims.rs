//! "I am working on this file", shared without committing or pushing the work in progress.
//!
//! Claims live on a separate branch, `typhive-claims`, which only contains a `claims.json` file.
//! This branch is built with Git's low-level commands (no file of the working folder is touched, nor
//! the index, nor the current branch) then sent on its own. Others read it after a simple `fetch`,
//! without merging anything: they see the claim without having to pull the code.
//! Two people claiming at the same time do not get in each other's way: the second push is refused by GitHub,
//! the branch is read again and one's own change is applied on top.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::Git;
use crate::error::{Error, Result};

pub const CLAIMS_BRANCH: &str = "typhive-claims";
const FILE: &str = "claims.json";
const LOCAL_REF: &str = "refs/heads/typhive-claims";
const REMOTE_REF: &str = "refs/remotes/origin/typhive-claims";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Claim {
    pub who: String,
    pub since: String,
    /// GitHub login of the person (empty for old claims, made before this field):
    /// it is what allows the nickname given in the contacts to be displayed.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub login: String,
}

pub type Claims = BTreeMap<String, Claim>;

/// `None`: the file is damaged (above all not to be confused with "no claim").
fn parse(text: &str) -> Option<Claims> {
    serde_json::from_str(text).ok()
}

impl Git {
    pub(super) fn plumb(&self, args: &[&str], envs: &[(&str, &str)]) -> Result<String> {
        let mut c = self.command(false);
        for (k, v) in envs {
            c.env(k, v);
        }
        let out = c.args(args).output().map_err(|e| Error::Git(format!("Impossible de lancer git ({e}). Git est-il installé ?")))?;
        if out.status.success() {
            Ok(String::from_utf8_lossy(&out.stdout).into_owned())
        } else {
            Err(Error::Git(format!("git {} : {}", args.first().unwrap_or(&""), String::from_utf8_lossy(&out.stderr).trim())))
        }
    }

    fn rev_of(&self, r: &str) -> Option<String> {
        let (ok, out, _) = self.exec(&["rev-parse", "--verify", "-q", &format!("{r}^{{commit}}")], false).ok()?;
        ok.then(|| out.trim().to_string()).filter(|s| !s.is_empty())
    }

    fn has_origin(&self) -> bool {
        self.exec(&["remote", "get-url", "origin"], false).map(|r| r.0).unwrap_or(false)
    }

    /// Reads the claims branch on GitHub again (network failure ignored: we keep what we had).
    fn claims_fetch(&self) {
        if self.has_origin() {
            let spec = format!("+{LOCAL_REF}:{REMOTE_REF}");
            let _ = self.exec(&["fetch", "--no-tags", "origin", &spec], true);
        }
    }

    /// Tip of the branch to read: the online copy if it exists, otherwise the local copy.
    fn claims_tip(&self) -> Option<String> {
        if self.has_origin() {
            if let Some(t) = self.rev_of(REMOTE_REF) {
                return Some(t);
            }
        }
        self.rev_of(LOCAL_REF)
    }

    fn claims_at(&self, tip: &Option<String>) -> Claims {
        let Some(t) = tip else { return Claims::new() };
        let read = |c: &str| self.exec(&["show", &format!("{c}:{FILE}")], false).ok().filter(|r| r.0).and_then(|r| parse(&r.1));
        if let Some(c) = read(t) {
            return c;
        }
        // Damaged file: the last readable state of the branch is used. Without this, the next claim erased
        // everyone else's.
        let (_, out, _) = self.exec(&["rev-list", "--max-count=30", t], false).unwrap_or_default();
        out.lines().skip(1).find_map(|c| read(c.trim())).unwrap_or_default()
    }

    /// Current claims (after reading online again if possible). Never returns an error: offline, it is the last known state.
    pub fn claims_load(&self) -> Claims {
        self.claims_fetch();
        let tip = self.claims_tip();
        self.claims_at(&tip)
    }

    fn claims_commit(&self, map: &Claims, parent: &Option<String>, author: &str) -> Result<String> {
        let gitdir = self.plumb(&["rev-parse", "--absolute-git-dir"], &[])?.trim().to_string();
        let dir = std::path::PathBuf::from(&gitdir);
        let content = dir.join("typhive-claims.tmp");
        let index = dir.join("typhive-claims.index");
        let _ = std::fs::remove_file(&index);
        std::fs::write(&content, serde_json::to_string_pretty(map)? + "\n")?;
        let result = (|| -> Result<String> {
            let blob = self.plumb(&["hash-object", "-w", &content.to_string_lossy()], &[])?.trim().to_string();
            let idx = index.to_string_lossy().into_owned();
            self.plumb(&["update-index", "--add", "--cacheinfo", &format!("100644,{blob},{FILE}")], &[("GIT_INDEX_FILE", &idx)])?;
            let tree = self.plumb(&["write-tree"], &[("GIT_INDEX_FILE", &idx)])?.trim().to_string();
            let who = if author.trim().is_empty() { "Typhiv" } else { author.trim() };
            let envs = [("GIT_AUTHOR_NAME", who), ("GIT_AUTHOR_EMAIL", "typhive@users.noreply.github.com"), ("GIT_COMMITTER_NAME", who), ("GIT_COMMITTER_EMAIL", "typhive@users.noreply.github.com")];
            let mut args = vec!["commit-tree".to_string(), tree, "-m".into(), "Typhiv : réservations de fichiers".into()];
            if let Some(p) = parent {
                args.push("-p".into());
                args.push(p.clone());
            }
            let refs: Vec<&str> = args.iter().map(|s| s.as_str()).collect();
            Ok(self.plumb(&refs, &envs)?.trim().to_string())
        })();
        let _ = std::fs::remove_file(&content);
        let _ = std::fs::remove_file(&index);
        result
    }

    /// Sets (`Some`) or removes (`None`) the claim on a file, then shares it. Returns the final state.
    /// With an online repository, a failed push (offline, permissions) is an error: we do not pretend it is shared.
    pub fn claims_set(&self, path: &str, claim: Option<Claim>, author: &str) -> Result<Claims> {
        self.claims_set_with(path, claim, author, false)
    }

    /// Like `claims_set`. With `keep_others`, a claim by ANOTHER person on this file is not overwritten:
    /// the current state is returned unchanged (the interface must ask for confirmation, then call again without it).
    ///
    /// Fast: start from the last known GitHub state and push directly (a single network exchange in the usual
    /// case). If someone changed the claims in the meantime, GitHub refuses the push; we then read again and retry.
    /// An accepted push therefore proves that the starting state (and the `keep_others` check) was up to date.
    pub fn claims_set_with(&self, path: &str, claim: Option<Claim>, author: &str, keep_others: bool) -> Result<Claims> {
        if path.trim().is_empty() || path.chars().any(|c| c.is_control()) || path.len() > 500 {
            return Err(Error::msg("Nom de fichier invalide."));
        }
        let remote = self.has_origin();
        let old_local = self.rev_of(LOCAL_REF);
        for attempt in 0..10u64 {
            // Read online again only if the previous push was refused, or if the branch has never been read.
            if remote && (attempt > 0 || self.rev_of(REMOTE_REF).is_none()) {
                self.claims_fetch();
            }
            let tip = if remote { self.rev_of(REMOTE_REF).or_else(|| self.rev_of(LOCAL_REF)) } else { self.rev_of(LOCAL_REF) };
            let current = self.claims_at(&tip);
            let mut map = current.clone();
            match &claim {
                Some(c) => {
                    if keep_others && current.get(path).is_some_and(|o| !same_person(o, c)) {
                        return Ok(current);
                    }
                    map.insert(path.to_string(), c.clone());
                }
                None => {
                    map.remove(path);
                }
            }
            if current == map {
                return Ok(map); // nothing to change
            }
            let commit = self.claims_commit(&map, &tip, author)?;
            self.plumb(&["update-ref", LOCAL_REF, &commit], &[])?;
            if !remote {
                return Ok(map);
            }
            let spec = format!("{LOCAL_REF}:{LOCAL_REF}");
            let (ok, _, err) = self.exec(&["push", "-q", "--no-verify", "origin", &spec], true)?;
            if ok {
                // The known "online" copy is now this one: the next claim will start from here.
                let _ = self.plumb(&["update-ref", REMOTE_REF, &commit], &[]);
                return Ok(map);
            }
            let low = err.to_lowercase();
            if low.contains("rejected") || low.contains("non-fast-forward") || low.contains("fetch first") || low.contains("failed to update ref") {
                // The online state changed (or someone is claiming at the same time): read again, then reapply.
                // After a first refusal, a small variable wait to avoid colliding again.
                if attempt > 0 {
                    let jitter = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.subsec_nanos() % 90).unwrap_or(0) as u64;
                    std::thread::sleep(std::time::Duration::from_millis(20 + attempt * 25 + jitter));
                }
                continue;
            }
            // Real failure: the local copy is put back as before, so as not to show a claim that is not shared.
            match &old_local {
                Some(o) => {
                    let _ = self.plumb(&["update-ref", LOCAL_REF, o], &[]);
                }
                None => {
                    let _ = self.plumb(&["update-ref", "-d", LOCAL_REF], &[]);
                }
            }
            return Err(Error::Git(format!("La réservation n'a pas pu être partagée : {}", super::clean_error(&err))));
        }
        Err(Error::msg("Trop de réservations en même temps : réessayez dans un instant."))
    }
}

/// Same person? By GitHub login when both have one, otherwise by displayed name.
pub fn same_person(a: &Claim, b: &Claim) -> bool {
    if !a.login.is_empty() && !b.login.is_empty() {
        a.login.eq_ignore_ascii_case(&b.login)
    } else {
        a.who == b.who
    }
}
