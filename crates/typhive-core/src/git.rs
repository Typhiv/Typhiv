//! Git through the system's `git` binary.
//!
//! Why not libgit2? The binary already respects the user's configuration (identity,
//! signing, LFS, hooks), handles SSH effortlessly, and avoids a large native dependency.
//! The GitHub token is never written to disk nor in arguments (visible in `ps`):
//! it is passed through environment variables, only for network commands, and
//! only to github.com.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use base64::Engine as _;
use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};

#[path = "git_claims.rs"]
mod claims;
pub use claims::{same_person, Claim, Claims, CLAIMS_BRANCH};
#[path = "git_repair.rs"]
mod repair;
pub use repair::{Repaired, GITHUB_MAX_FILE, REPAIR_BACKUP, STALE_LOCK};

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct FileStatus {
    pub path: String,
    /// Status in the index: ' ' (nothing), 'M', 'A', 'D', 'R'…
    pub index: String,
    /// Status in the working folder: ' ', 'M', 'D', '?' (untracked)…
    pub worktree: String,
    pub conflicted: bool,
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct Status {
    pub is_repo: bool,
    pub branch: String,
    pub upstream: Option<String>,
    pub ahead: usize,
    pub behind: usize,
    pub files: Vec<FileStatus>,
    pub has_remote: bool,
    pub in_merge: bool,
    pub identity_missing: bool,
}

/// A file that differs between two versions.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Changed {
    /// "A" added, "M" modified, "D" deleted
    pub status: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Commit {
    pub hash: String,
    pub short: String,
    pub subject: String,
    /// Detailed description (may be empty)
    pub body: String,
    pub author: String,
    /// Author's e-mail (`123+login@users.noreply.github.com` for a GitHub account)
    pub email: String,
    /// ISO 8601
    pub date: String,
    pub tags: Vec<String>,
    pub unpushed: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct PullOutcome {
    pub up_to_date: bool,
    pub conflicts: Vec<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Segment {
    Text { text: String },
    Conflict {
        ours: String,
        theirs: String,
        base: Option<String>,
        ours_label: String,
        theirs_label: String,
    },
}

/// Runs `work` again after each wait (in seconds) as long as GitHub has a temporary problem. Any other error is returned at once.
fn patient<T>(waits: &[u64], mut work: impl FnMut() -> Result<T>) -> Result<T> {
    for s in waits {
        match work() {
            Err(e) if e.to_string().contains("problème temporaire") => std::thread::sleep(std::time::Duration::from_secs(*s)),
            done => return done,
        }
    }
    work()
}

#[derive(Debug, Clone, Deserialize, PartialEq)]
#[serde(tag = "choice", rename_all = "snake_case")]
pub enum Choice {
    Ours,
    Theirs,
    /// Keep both: the local version then the remote one.
    Both,
    Custom { text: String },
}

pub struct Git {
    root: PathBuf,
    token: Option<String>,
}

/// Git bundled with the application (MinGit on Windows), if present.
static BUNDLED: std::sync::RwLock<Option<PathBuf>> = std::sync::RwLock::new(None);

fn bin() -> std::ffi::OsString {
    BUNDLED.read().ok().and_then(|g| g.clone()).map(Into::into).unwrap_or_else(|| "git".into())
}

/// Git version (text of `git --version`) once found: the program is not run again afterwards.
/// As long as Git is not found, we retry at each request (the user may install it while Typhiv is running).
static VERSION: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);

fn no_window(c: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    #[cfg(not(windows))]
    let _ = c;
}

fn runs(path: &Path) -> bool {
    let mut c = Command::new(path);
    c.arg("--version");
    no_window(&mut c);
    c.output().map(|o| o.status.success()).unwrap_or(false)
}

/// `git version 2.43.0.windows.1` → `(2, 43)`
pub fn parse_git_version(s: &str) -> Option<(u32, u32)> {
    let v = s.split_whitespace().find(|w| w.chars().next().map(|c| c.is_ascii_digit()).unwrap_or(false))?;
    let mut it = v.split('.');
    Some((it.next()?.parse().ok()?, it.next()?.parse().ok()?))
}

/// Git version, read only once.
fn git_version() -> Option<(u32, u32)> {
    static V: std::sync::OnceLock<Option<(u32, u32)>> = std::sync::OnceLock::new();
    *V.get_or_init(|| Git::available().and_then(|s| parse_git_version(&s)))
}

fn no_option(s: &str) -> Result<()> {
    if s.starts_with('-') || s.contains('\0') || s.is_empty() {
        return Err(Error::Git(format!("Référence invalide : « {s} »")));
    }
    Ok(())
}

impl Git {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into(), token: None }
    }

    pub fn with_token(mut self, token: Option<String>) -> Self {
        self.token = token.filter(|t| !t.is_empty());
        self
    }

    /// Sets the bundled Git executable. It is used instead of the system's one if it works.
    /// Returns `true` if the executable was kept.
    pub fn use_bundled(path: PathBuf) -> bool {
        if !path.is_file() {
            return false;
        }
        if !runs(&path) {
            return false;
        }
        match BUNDLED.write() {
            Ok(mut g) => {
                *g = Some(path);
                true
            }
            Err(_) => false,
        }
    }

    /// Like `use_bundled`, but without waiting: the bundled Git is kept at once (application startup is not
    /// delayed by running a program) and checked in the background; if it does not work, we
    /// go back to the system's Git.
    pub fn use_bundled_lazy(path: PathBuf) -> bool {
        if !path.is_file() {
            return false;
        }
        let Ok(mut g) = BUNDLED.write() else { return false };
        *g = Some(path.clone());
        drop(g);
        std::thread::spawn(move || {
            if !runs(&path) {
                if let Ok(mut g) = BUNDLED.write() {
                    if g.as_ref() == Some(&path) {
                        *g = None;
                    }
                }
                crate::journal::log("ERREUR", "Le Git embarqué ne fonctionne pas : utilisation du Git du système.");
            }
        });
        true
    }

    /// `true` when the bundled Git is in use.
    pub fn is_bundled() -> bool {
        BUNDLED.read().map(|g| g.is_some()).unwrap_or(false)
    }

    /// Usable git version, or `None` if git is not found. The program is only run once.
    pub fn available() -> Option<String> {
        let mut cache = VERSION.lock().unwrap_or_else(|e| e.into_inner());
        if cache.is_some() {
            return cache.clone();
        }
        let mut c = Command::new(bin());
        c.arg("--version");
        no_window(&mut c);
        let found = c.output().ok().filter(|o| o.status.success()).map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string());
        *cache = found.clone();
        found
    }

    /// Starts measuring the Git version in the background (called at application startup).
    pub fn warm_up() {
        std::thread::spawn(|| {
            let _ = Git::available();
        });
    }

    fn command(&self, network: bool) -> Command {
        let mut c = Command::new(bin());
        c.current_dir(&self.root)
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GCM_INTERACTIVE", "never")
            // Paths are file names, never patterns: without this, undoing "a[1].typ" also undid
            // "a1.typ" (brackets and asterisks are wildcards for Git).
            .env("GIT_LITERAL_PATHSPECS", "1")
            .env("LC_ALL", "C")
            .env("GIT_HTTP_LOW_SPEED_LIMIT", "1000")
            .env("GIT_HTTP_LOW_SPEED_TIME", "30")
            .stdin(Stdio::null());
        // Settings passed through the environment. `safe.directory` avoids Git's refusal on folders
        // owned by another user (external disk, folder copied from another account).
        let mut cfg: Vec<(String, String)> = vec![
            ("safe.directory".into(), "*".into()),
            // Accented names displayed as is (not "caf\303\251").
            ("core.quotepath".into(), "false".into()),
            // A folder received from elsewhere may contain a booby-trapped `.git/config`: these settings take precedence over
            // it.
            ("core.fsmonitor".into(), "false".into()),
            ("core.hooksPath".into(), if cfg!(windows) { "NUL".into() } else { "/dev/null".into() }),
            ("protocol.ext.allow".into(), "never".into()),
        ];
        if network {
            if let Some(t) = &self.token {
                let b64 = base64::engine::general_purpose::STANDARD.encode(format!("x-access-token:{t}"));
                cfg.push(("http.https://github.com/.extraheader".into(), format!("AUTHORIZATION: basic {b64}")));
            }
        }
        c.env("GIT_CONFIG_COUNT", cfg.len().to_string());
        for (i, (k, v)) in cfg.iter().enumerate() {
            c.env(format!("GIT_CONFIG_KEY_{i}"), k).env(format!("GIT_CONFIG_VALUE_{i}"), v);
        }
        no_window(&mut c);
        c
    }

    fn exec(&self, args: &[&str], network: bool) -> Result<(bool, String, String)> {
        if network && self.token.is_some() {
            if let Some((maj, min)) = git_version() {
                if (maj, min) < (2, 31) {
                    return Err(Error::Git(format!(
                        "Votre version de Git ({maj}.{min}) est trop ancienne pour se connecter à GitHub depuis Typhiv : installez Git 2.31 ou plus récent."
                    )));
                }
            }
        }
        let launch = || {
            self.command(network).args(args).output().map_err(|e| Error::Git(format!("Impossible de lancer git ({e}). Git est-il installé ?")))
        };
        let mut out = launch()?;
        // Lock left after a power cut: removed if old, then we try once more.
        if !out.status.success() && self.clear_stale_lock(&String::from_utf8_lossy(&out.stderr)) {
            out = launch()?;
        }
        Ok((
            out.status.success(),
            String::from_utf8_lossy(&out.stdout).into_owned(),
            String::from_utf8_lossy(&out.stderr).into_owned(),
        ))
    }

    fn run(&self, args: &[&str]) -> Result<String> {
        self.run_net(args, false)
    }

    fn run_net(&self, args: &[&str], network: bool) -> Result<String> {
        let (ok, out, err) = self.exec(args, network)?;
        if ok {
            Ok(out)
        } else {
            let msg = if err.trim().is_empty() { out } else { err };
            Err(Error::Git(clean_error(&msg)))
        }
    }

    // ───────────── repository ─────────────

    pub fn is_repo(&self) -> bool {
        self.exec(&["rev-parse", "--git-dir"], false).map(|r| r.0).unwrap_or(false)
    }

    pub fn init(&self) -> Result<()> {
        self.run(&["init", "-b", "main"])?;
        Ok(())
    }

    pub fn clone_repo(url: &str, dest: &Path, token: Option<String>) -> Result<()> {
        no_option(url)?;
        let parent = dest.parent().unwrap_or(Path::new("."));
        std::fs::create_dir_all(parent)?;
        let g = Git::new(parent).with_token(token);
        let d = dest.to_string_lossy().into_owned();
        // Right after an accepted invitation, GitHub answers "404" in the middle of the download for a few seconds
        // (seen on the real GitHub, 24 Dec 2026): asked again automatically instead of showing an error.
        patient(&[2, 5], || g.run_net(&["clone", "--", url, &d], true).map(|_| ()))
    }

    pub fn identity(&self) -> Option<(String, String)> {
        let name = self.run(&["config", "user.name"]).ok()?.trim().to_string();
        let email = self.run(&["config", "user.email"]).ok()?.trim().to_string();
        (!name.is_empty() && !email.is_empty()).then_some((name, email))
    }

    /// Records the identity for this repository only (the global config is untouched).
    pub fn set_identity(&self, name: &str, email: &str) -> Result<()> {
        self.run(&["config", "user.name", name])?;
        self.run(&["config", "user.email", email])?;
        Ok(())
    }

    pub fn status(&self) -> Result<Status> {
        // Two Git runs, in parallel, instead of six in a row: each takes up to half a second on
        // Windows (antivirus), and this answer is awaited to close a project.
        let (raw, cfg) = std::thread::scope(|s| {
            let cfg = s.spawn(|| self.exec(&["config", "-z", "--get-regexp", r"^(user\.(name|email)|remote\.origin\.url)$"], false));
            (self.exec(&["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all"], false), cfg.join())
        });
        let raw = match raw {
            Ok((true, out, _)) => out,
            Ok((false, out, err)) if self.is_repo() => return Err(Error::Git(clean_error(if err.trim().is_empty() { &out } else { &err }))),
            _ => return Ok(Status::default()),
        };
        let cfg = match cfg {
            Ok(Ok((_, out, _))) => out,
            _ => String::new(),
        };
        // The last value wins (project setting after the computer's).
        let value = |key: &str| cfg.split('\0').filter_map(|e| e.split_once('\n')).filter(|(k, _)| *k == key).last().map(|(_, v)| v.trim()).filter(|v| !v.is_empty());
        let mut st = parse_status(&raw);
        st.has_remote = value("remote.origin.url").is_some();
        st.in_merge = if self.root.join(".git").is_dir() { self.root.join(".git/MERGE_HEAD").is_file() } else { self.in_merge() };
        st.identity_missing = value("user.name").is_none() || value("user.email").is_none();
        Ok(st)
    }

    // ───────────── index and commits ─────────────

    pub fn stage(&self, paths: &[String]) -> Result<()> {
        if let Some(p) = paths.iter().find(|p| std::fs::metadata(self.root.join(p)).map(|m| m.is_file() && m.len() > GITHUB_MAX_FILE).unwrap_or(false)) {
            return Err(Error::Git(format!("« {p} » dépasse 100 Mo : GitHub le refuserait, il ne peut pas entrer dans une version.")));
        }
        let mut args = vec!["add", "--"];
        args.extend(paths.iter().map(|s| s.as_str()));
        self.run(&args)?;
        Ok(())
    }

    /// Stages everything that changed, except the files GitHub would refuse (over 100 MB): those are returned.
    pub fn stage_all(&self) -> Result<Vec<String>> {
        self.stage_all_below(GITHUB_MAX_FILE)
    }

    pub fn unstage(&self, paths: &[String]) -> Result<()> {
        let mut args = vec!["reset", "-q", "--"];
        args.extend(paths.iter().map(|s| s.as_str()));
        self.run(&args)?;
        Ok(())
    }

    /// Undoes the changes of a file (deletes it if it is not tracked yet).
    pub fn discard(&self, path: &str) -> Result<()> {
        no_option(path)?;
        let tracked = self.exec(&["ls-files", "--error-unmatch", "--", path], false)?.0;
        if tracked {
            if self.has_commits() {
                self.run(&["restore", "--source=HEAD", "--staged", "--worktree", "--", path])?;
            } else {
                self.run(&["rm", "-f", "--cached", "--", path])?;
                crate::project::delete(&self.root, path)?;
            }
        } else {
            crate::project::delete(&self.root, path)?;
        }
        Ok(())
    }

    /// Creates a commit: a mandatory title and an optional description.
    pub fn commit(&self, subject: &str, body: &str) -> Result<String> {
        let subject = subject.trim();
        if subject.is_empty() {
            return Err(Error::Git("Le titre de la version est vide : donnez-lui un nom court.".into()));
        }
        if self.identity().is_none() {
            return Err(Error::Git(
                "Identité Git manquante : renseignez votre nom et votre e-mail avant d'enregistrer une version.".into(),
            ));
        }
        let body = body.trim();
        if body.is_empty() {
            self.run(&["commit", "-m", subject])?;
        } else {
            self.run(&["commit", "-m", subject, "-m", body])?;
        }
        Ok(self.run(&["rev-parse", "--short", "HEAD"])?.trim().to_string())
    }

    pub fn has_commits(&self) -> bool {
        self.exec(&["rev-parse", "--verify", "-q", "HEAD"], false).map(|r| r.0).unwrap_or(false)
    }

    pub fn log(&self, limit: usize) -> Result<Vec<Commit>> {
        self.log_of(limit, None)
    }

    /// Versions that changed this file (even if deleted since); `None`: all.
    pub fn log_of(&self, limit: usize, path: Option<&str>) -> Result<Vec<Commit>> {
        if !self.has_commits() {
            return Ok(vec![]);
        }
        let n = limit.to_string();
        let format = format!("--format={LOG_FORMAT}");
        let mut args = vec!["--literal-pathspecs", "log", "-n", &n, &format];
        if let Some(p) = path {
            args.extend(["--", p]);
        }
        let raw = self.run(&args)?;
        let unpushed: Option<std::collections::HashSet<String>> =
            match self.exec(&["rev-list", "@{upstream}..HEAD"], false) {
                Ok((true, out, _)) => Some(out.lines().map(|l| l.trim().to_string()).collect()),
                _ if self.remote_url().is_some() => None, // remote configured but never pushed
                _ => Some(Default::default()),
            };
        Ok(parse_log(&raw, |hash| unpushed.as_ref().is_none_or(|set| set.contains(hash))))
    }

    /// Versions present on the remote repository and not here yet (after a `fetch`): what collaborators added.
    pub fn incoming(&self, limit: usize) -> Result<Vec<Commit>> {
        if !self.has_commits() {
            return Ok(vec![]);
        }
        let n = limit.to_string();
        let format = format!("--format={LOG_FORMAT}");
        let (ok, raw, _) = self.exec(&["log", "-n", &n, &format, "HEAD..@{upstream}"], false)?;
        if !ok {
            return Ok(vec![]); // no remote branch tracked
        }
        // Other people's tags are not shown in notifications: only new versions matter.
        Ok(parse_log(&raw, |_| false).into_iter().map(|c| Commit { tags: vec![], ..c }).collect())
    }

    // ───────────── tags and going back ─────────────

    pub fn create_tag(&self, name: &str, commit: &str, message: Option<&str>) -> Result<()> {
        no_option(name)?;
        no_option(commit)?;
        if name.contains(char::is_whitespace) {
            return Err(Error::Git("Le nom d'une étiquette ne peut pas contenir d'espace".into()));
        }
        if self.identity().is_none() {
            return Err(Error::Git("Identité Git manquante : renseignez votre nom et votre e-mail.".into()));
        }
        let msg = message.filter(|m| !m.trim().is_empty()).unwrap_or(name);
        self.run(&["tag", "-a", name, commit, "-m", msg])?;
        Ok(())
    }

    pub fn delete_tag(&self, name: &str) -> Result<()> {
        no_option(name)?;
        self.run(&["tag", "-d", name])?;
        Ok(())
    }

    /// Sends a tag to the online repository at once, even if the tagged version is already there
    /// (otherwise it would only leave with the next push of new versions). `remove`: removes it from the
    /// online repository (a tag already absent online is not an error).
    pub fn share_tag(&self, name: &str, remove: bool) -> Result<()> {
        no_option(name)?;
        if name.contains(char::is_whitespace) || name.contains(':') {
            return Err(Error::Git(format!("Nom d'étiquette invalide : « {name} »")));
        }
        let spec = if remove { format!(":refs/tags/{name}") } else { format!("refs/tags/{name}") };
        let (ok, _, err) = self.exec(&["push", "origin", &spec], true)?;
        if ok || (remove && err.to_lowercase().contains("remote ref does not exist")) {
            return Ok(());
        }
        Err(Error::Git(clean_error(&err)))
    }

    /// Files that differ between `a` and `b` (empty `b` = current working folder).
    pub fn changed_between(&self, a: &str, b: &str) -> Result<Vec<Changed>> {
        no_option(a)?;
        let mut args = vec!["diff", "--name-status", "--no-renames", "-z", a];
        if !b.is_empty() {
            no_option(b)?;
            args.push(b);
        }
        args.push("--");
        Ok(parse_name_status(&self.run(&args)?))
    }

    /// Size of the .git folder, in bytes.
    pub fn repo_size(&self) -> u64 {
        walkdir::WalkDir::new(self.root.join(".git")).into_iter().filter_map(|e| e.ok()).filter_map(|e| e.metadata().ok()).filter(|m| m.is_file()).map(|m| m.len()).sum()
    }

    /// Cleanup without risk for the work: compacts the history, forgets vanished remote branches.
    /// Returns (size before, size after).
    pub fn maintenance(&self) -> Result<(u64, u64)> {
        let before = self.repo_size();
        if self.remote_url().is_some() {
            let _ = self.exec(&["remote", "prune", "origin"], true);
        }
        let _ = self.exec(&["worktree", "prune"], false);
        // The reflog is emptied everywhere EXCEPT that of `refs/stash`: otherwise stashed work would be lost.
        let mut refs: Vec<String> = vec!["HEAD".into()];
        if let Ok(list) = self.run(&["for-each-ref", "--format=%(refname)"]) {
            refs.extend(list.lines().map(str::trim).filter(|r| !r.is_empty() && *r != "refs/stash").map(String::from));
        }
        let mut args: Vec<&str> = vec!["reflog", "expire", "--expire=now"];
        args.extend(refs.iter().map(|r| r.as_str()));
        self.run(&args)?;
        self.run(&["gc", "--prune=now"])?;
        Ok((before, self.repo_size()))
    }

    /// Files not tracked by Git (excluding ignored files) that a cleanup would delete.
    pub fn clean_preview(&self) -> Result<Vec<String>> {
        let out = self.run(&["clean", "-nd"])?;
        Ok(out.lines().filter_map(|l| l.strip_prefix("Would remove ")).map(|l| l.trim().to_string()).collect())
    }

    /// Deletes untracked files (irreversible: they are not in the history).
    pub fn clean_untracked(&self) -> Result<()> {
        self.run(&["clean", "-fd"]).map(|_| ())
    }

    /// Disconnects the remote repository (GitHub) without touching the files or the local history.
    pub fn remove_remote(&self) -> Result<()> {
        if self.remote_url().is_some() {
            self.run(&["remote", "remove", "origin"])?;
        }
        Ok(())
    }

    /// Deletes the folder's Git history (the .git folder) while keeping all the project files.
    pub fn remove_repo(&self) -> Result<()> {
        let dot = self.root.join(".git");
        if !dot.is_dir() {
            return Err(Error::Git("Ce dossier n'est pas un dépôt Git.".into()));
        }
        // Git objects are read-only on Windows: the protection is lifted before deleting.
        for e in walkdir::WalkDir::new(&dot).into_iter().filter_map(|e| e.ok()) {
            if let Ok(m) = e.metadata() {
                let mut perm = m.permissions();
                if perm.readonly() {
                    #[allow(clippy::permissions_set_readonly_false)]
                    perm.set_readonly(false);
                    let _ = std::fs::set_permissions(e.path(), perm);
                }
            }
        }
        std::fs::remove_dir_all(&dot)?;
        Ok(())
    }

    /// Text of a file as it was in a commit (to compare without restoring).
    pub fn file_at(&self, commit: &str, path: &str) -> Result<String> {
        no_option(commit)?;
        self.run(&["show", &format!("{commit}:{path}")])
    }

    /// Writes the files of a commit into `dest`. The contents are read as they are stored: neither the working folder, nor the
    /// list of prepared files, nor the filters a received repository could contain come into play.
    pub fn write_version(&self, commit: &str, dest: &Path) -> Result<()> {
        use std::io::{BufRead, Read, Write};
        no_option(commit)?;
        // "100644 blob <id>\t<path>": ordinary files only (neither links nor submodules).
        let list = self.run(&["ls-tree", "-r", "-z", commit])?;
        let files: Vec<(&str, &str)> = list.split('\0').filter_map(|l| {
            let (head, path) = l.split_once('\t')?;
            let mut h = head.split(' ');
            let (mode, kind, id) = (h.next()?, h.next()?, h.next()?);
            let inside = Path::new(path).components().all(|c| matches!(c, std::path::Component::Normal(_)));
            (mode.starts_with("100") && kind == "blob" && inside).then_some((id, path))
        }).collect();
        let fail = |e: std::io::Error| Error::Git(format!("Impossible de lire cette version ({e})."));
        let mut child = self.command(false).args(["cat-file", "--batch"]).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(fail)?;
        let (Some(mut asked), Some(answer)) = (child.stdin.take(), child.stdout.take()) else { return Err(Error::Git("Impossible de lancer git.".into())) };
        let ids: String = files.iter().map(|(id, _)| format!("{id}\n")).collect();
        // Asked from another thread: Git answers while the list is still being sent.
        let ask = std::thread::spawn(move || { let _ = asked.write_all(ids.as_bytes()); });
        let mut answer = std::io::BufReader::new(answer);
        let done = (|| -> Result<()> {
            for (_, path) in &files {
                let mut head = String::new();
                answer.read_line(&mut head).map_err(fail)?;
                let size: u64 = head.trim().rsplit(' ').next().and_then(|n| n.parse().ok()).ok_or_else(|| Error::Git(format!("Version incomplète : « {path} » est introuvable.")))?;
                let to = dest.join(path);
                if let Some(p) = to.parent() {
                    std::fs::create_dir_all(p)?;
                }
                let mut file = std::io::BufWriter::new(std::fs::File::create(&to)?);
                if std::io::copy(&mut (&mut answer).take(size), &mut file).map_err(fail)? != size {
                    return Err(Error::Git("Impossible de lire cette version en entier.".into()));
                }
                file.flush()?;
                answer.read_exact(&mut [0u8]).map_err(fail)?; // line break after each file
            }
            Ok(())
        })();
        drop(answer);
        let _ = ask.join();
        let _ = child.wait();
        done
    }

    /// Puts the working folder back in the state of an old commit, **without rewriting history**:
    /// the result is staged, ready to be committed as a new commit.
    pub fn restore_version(&self, commit: &str, force: bool) -> Result<()> {
        no_option(commit)?;
        if !force {
            let dirty = self.status()?.files.iter().any(|f| f.worktree != "?" );
            if dirty {
                return Err(Error::Git(
                    "Des modifications ne sont pas encore validées : validez-les (ou annulez-les) avant de restaurer une ancienne version."
                        .into(),
                ));
            }
        }
        let current: Vec<String> =
            self.run(&["ls-files", "-z"])?.split('\0').filter(|s| !s.is_empty()).map(String::from).collect();
        let target: std::collections::HashSet<String> = self
            .run(&["ls-tree", "-r", "--name-only", "-z", commit])?
            .split('\0')
            .filter(|s| !s.is_empty())
            .map(String::from)
            .collect();
        let clobbered: Vec<String> = self
            .status()?
            .files
            .iter()
            .filter(|f| f.worktree == "?" && target.contains(&f.path))
            .map(|f| f.path.clone())
            .collect();
        if !clobbered.is_empty() {
            return Err(Error::Git(format!(
                "Ce retour en arrière écraserait des fichiers qui ne sont pas encore enregistrés dans Git ({}) : enregistrez une version d'abord, ou renommez-les.",
                clobbered.join(", ")
            )));
        }
        self.run(&["checkout", commit, "--", "."])?;
        for f in current.iter().filter(|f| !target.contains(*f)) {
            self.run(&["rm", "-f", "-q", "--", f])?;
        }
        Ok(())
    }

    pub fn diff(&self, path: &str, staged: bool) -> Result<String> {
        no_option(path)?;
        let tracked = self.exec(&["ls-files", "--error-unmatch", "--", path], false)?.0;
        if !tracked && !staged {
            let text = crate::project::read_text(&self.root, path)?;
            let body: String = text.lines().map(|l| format!("+{l}\n")).collect();
            return Ok(format!("@@ nouveau fichier @@\n{body}"));
        }
        let mut args = vec!["diff", "--no-color", "-U3"];
        if staged {
            args.push("--cached");
        }
        args.push("--");
        args.push(path);
        self.run(&args)
    }

    // ───────────── remote ─────────────

    pub fn remote_url(&self) -> Option<String> {
        let out = self.run(&["remote", "get-url", "origin"]).ok()?;
        let u = out.trim().to_string();
        (!u.is_empty()).then_some(u)
    }

    pub fn set_remote(&self, url: &str) -> Result<()> {
        no_option(url)?;
        if self.remote_url().is_some() {
            self.run(&["remote", "set-url", "origin", url])?;
        } else {
            self.run(&["remote", "add", "origin", url])?;
        }
        Ok(())
    }

    pub fn fetch(&self) -> Result<()> {
        self.run_net(&["fetch", "--tags", "origin"], true)?;
        Ok(())
    }

    pub fn push(&self) -> Result<String> {
        let has_upstream = self.exec(&["rev-parse", "--abbrev-ref", "@{upstream}"], false)?.0;
        let args: Vec<&str> = if has_upstream {
            vec!["push", "--follow-tags"]
        } else {
            vec!["push", "-u", "origin", "HEAD", "--follow-tags"]
        };
        let (ok, out, err) = self.exec(&args, true)?;
        if ok {
            return Ok(format!("{out}{err}").trim().to_string());
        }
        Err(Error::Git(clean_error(&err)))
    }

    pub fn pull(&self) -> Result<PullOutcome> {
        self.fetch()?;
        self.merge_fetched()
    }

    /// Merges what `fetch` just downloaded with this computer's versions (offline).
    pub fn merge_fetched(&self) -> Result<PullOutcome> {
        let branch = self.run(&["rev-parse", "--abbrev-ref", "HEAD"])?.trim().to_string();
        let has_upstream = self.exec(&["rev-parse", "--abbrev-ref", "@{upstream}"], false)?.0;
        if !has_upstream {
            let remote_ref = format!("origin/{branch}");
            if self.exec(&["rev-parse", "--verify", "-q", &remote_ref], false)?.0 {
                self.run(&["branch", "--set-upstream-to", &remote_ref])?;
            } else {
                return Ok(PullOutcome {
                    up_to_date: true,
                    conflicts: vec![],
                    message: "Rien à récupérer : la branche n'existe pas encore sur le dépôt distant.".into(),
                });
            }
        }
        // The remote branch is merged under its real name (origin/main): that is what the user will see
        // in the conflict resolution screen.
        let upstream = self.run(&["rev-parse", "--abbrev-ref", "@{upstream}"])?.trim().to_string();
        no_option(&upstream)?;
        self.protect_left_out(&upstream)?;
        let title = format!("Fusion des changements de GitHub ({})", upstream.strip_prefix("origin/").unwrap_or(&upstream));
        let (ok, out, err) = self.exec(&["merge", "--no-edit", "-m", &title, &upstream], false)?;
        if ok {
            let up = out.contains("Already up to date");
            return Ok(PullOutcome {
                up_to_date: up,
                conflicts: vec![],
                message: if up { "Déjà à jour".into() } else { "Changements récupérés".into() },
            });
        }
        let conflicts: Vec<String> = self.status()?.files.into_iter().filter(|f| f.conflicted).map(|f| f.path).collect();
        if conflicts.is_empty() {
            return Err(Error::Git(clean_error(&format!("{err}{out}"))));
        }
        Ok(PullOutcome {
            up_to_date: false,
            message: format!("{} fichier(s) en conflit à résoudre", conflicts.len()),
            conflicts,
        })
    }

    // ───────────── merge conflicts ─────────────

    pub fn in_merge(&self) -> bool {
        self.exec(&["rev-parse", "-q", "--verify", "MERGE_HEAD"], false).map(|r| r.0).unwrap_or(false)
    }

    pub fn conflict_segments(&self, path: &str) -> Result<Vec<Segment>> {
        let text = crate::project::read_text(&self.root, path)?;
        Ok(parse_conflicts(&text))
    }

    pub fn resolve_conflicts(&self, path: &str, choices: &[Choice]) -> Result<()> {
        let segs = self.conflict_segments(path)?;
        let n = segs.iter().filter(|s| matches!(s, Segment::Conflict { .. })).count();
        if n != choices.len() {
            return Err(Error::Git(format!("{n} conflit(s) dans le fichier, {} choix reçus", choices.len())));
        }
        crate::project::write_text(&self.root, path, &apply_choices(&segs, choices))?;
        self.run(&["add", "--", path])?;
        Ok(())
    }

    /// Binary files (images, PDF): one of the two versions is kept as a whole.
    /// If the chosen version is a deletion (one person deleted the file, the other modified it), the file
    /// is deleted: that really is "the version" being kept.
    pub fn resolve_with_side(&self, path: &str, ours: bool) -> Result<()> {
        no_option(path)?;
        // During a conflict, the index keeps the versions at stake: 1 = common ancestor, 2 = mine, 3 = theirs.
        let stage = if ours { "2" } else { "3" };
        let staged = self.run(&["ls-files", "-u", "-z", "--", path])?;
        let has_side = staged.split('\0').any(|e| e.split('\t').next().and_then(|meta| meta.split(' ').nth(2)) == Some(stage));
        if has_side {
            self.run(&["checkout", if ours { "--ours" } else { "--theirs" }, "--", path])?;
            self.run(&["add", "--", path])?;
        } else {
            self.run(&["rm", "-f", "-q", "--", path])?;
        }
        Ok(())
    }

    pub fn finish_merge(&self, message: Option<&str>) -> Result<()> {
        if self.status()?.files.iter().any(|f| f.conflicted) {
            return Err(Error::Git("Il reste des fichiers en conflit".into()));
        }
        if !self.in_merge() {
            return Ok(());
        }
        match message.filter(|m| !m.trim().is_empty()) {
            Some(m) => self.run(&["commit", "-m", m])?,
            None => self.run(&["commit", "-m", "Fusion des changements en ligne (conflits résolus)"])?,
        };
        Ok(())
    }

    pub fn abort_merge(&self) -> Result<()> {
        self.run(&["merge", "--abort"])?;
        Ok(())
    }
}

// ───────────── reading Git's output ─────────────
// Pure functions (text → data): they do not run Git, so they can be tested with tricky outputs.

fn file_status(path: &str, xy: &str, conflicted: bool) -> FileStatus {
    let mut c = xy.chars();
    let norm = |ch: Option<char>| match ch {
        Some('.') | None => " ".to_string(),
        Some(x) => x.to_string(),
    };
    FileStatus { path: path.to_string(), index: norm(c.next()), worktree: norm(c.next()), conflicted }
}

/// Reads `git status --porcelain=v2 --branch -z`. Fields that need other calls to Git (`has_remote`,
/// `in_merge`, `identity_missing`) stay `false`: `Git::status` fills them in.
pub fn parse_status(raw: &str) -> Status {
    let mut st = Status { is_repo: true, ..Default::default() };
    let mut parts = raw.split('\0');
    while let Some(p) = parts.next() {
        if let Some(rest) = p.strip_prefix("# branch.head ") {
            st.branch = rest.to_string();
        } else if let Some(rest) = p.strip_prefix("# branch.upstream ") {
            st.upstream = Some(rest.to_string());
        } else if let Some(rest) = p.strip_prefix("# branch.ab ") {
            let mut it = rest.split(' ');
            st.ahead = it.next().and_then(|a| a.trim_start_matches('+').parse().ok()).unwrap_or(0);
            st.behind = it.next().and_then(|a| a.trim_start_matches('-').parse().ok()).unwrap_or(0);
        } else if p.starts_with("1 ") {
            // 1 XY sub mH mI mW hH hI path
            let f: Vec<&str> = p.splitn(9, ' ').collect();
            if f.len() == 9 {
                st.files.push(file_status(f[8], f[1], false));
            }
        } else if p.starts_with("2 ") {
            // 2 XY sub mH mI mW hH hI Xscore path \0 old_path
            let f: Vec<&str> = p.splitn(10, ' ').collect();
            let _orig = parts.next();
            if f.len() == 10 {
                st.files.push(file_status(f[9], f[1], false));
            }
        } else if p.starts_with("u ") {
            // u XY sub m1 m2 m3 mW h1 h2 h3 path
            let f: Vec<&str> = p.splitn(11, ' ').collect();
            if f.len() == 11 {
                st.files.push(file_status(f[10], f[1], true));
            }
        } else if let Some(path) = p.strip_prefix("? ") {
            st.files.push(FileStatus { path: path.to_string(), index: " ".into(), worktree: "?".into(), conflicted: false });
        }
    }
    st
}

/// `git log` format read by [`parse_log`]: fields separated by 0x1F, commits ended by 0x1E.
pub const LOG_FORMAT: &str = "%H%x1f%h%x1f%s%x1f%an%x1f%aI%x1f%D%x1f%ae%x1f%b%x1e";

/// Reads the output of `git log --format=LOG_FORMAT`. `is_unpushed(hash)` tells whether the version has not been
/// sent yet.
pub fn parse_log(raw: &str, is_unpushed: impl Fn(&str) -> bool) -> Vec<Commit> {
    raw.split('\x1e')
        .filter(|r| !r.trim().is_empty())
        .filter_map(|r| {
            let f: Vec<&str> = r.trim_start_matches('\n').split('\x1f').collect();
            if f.len() < 7 {
                return None;
            }
            let tags = f[5].split(", ").filter_map(|d| d.trim().strip_prefix("tag: ")).map(String::from).collect();
            Some(Commit {
                hash: f[0].into(),
                short: f[1].into(),
                subject: f[2].into(),
                body: f.get(7).map(|b| b.trim().to_string()).unwrap_or_default(),
                email: f[6].trim().to_string(),
                author: f[3].into(),
                date: f[4].into(),
                tags,
                unpushed: is_unpushed(f[0]),
            })
        })
        .collect()
}

/// Reads `git diff --name-status -z`: a series of "status \0 path \0" pairs.
pub fn parse_name_status(raw: &str) -> Vec<Changed> {
    let mut parts = raw.split('\0').filter(|s| !s.is_empty());
    let mut out = vec![];
    while let (Some(st), Some(path)) = (parts.next(), parts.next()) {
        out.push(Changed { status: st.chars().take(1).collect(), path: path.to_string() });
    }
    out
}

/// A translation rule: if one of the patterns of `any` appears (and none of `not`), `friendly` is displayed.
struct Rule {
    any: &'static [&'static str],
    not: &'static [&'static str],
    friendly: &'static str,
}

/// Message when nobody is signed in to GitHub in Typhiv (used as is by the interface).
pub const NOT_SIGNED_IN: &str = "Vous n'êtes pas connecté à GitHub dans Typhiv : connectez-vous pour envoyer et récupérer votre travail. Rien n'est perdu, votre travail reste enregistré sur l'ordinateur.";

/// Rules are tried in order: the most specific first.
const RULES: &[Rule] = &[
    Rule { any: &["dubious ownership"], not: &[], friendly: "Git refuse ce dossier car il appartient à un autre utilisateur de l'ordinateur." },
    // No GitHub access was given to Git (nobody is signed in to Typhiv): Git wanted to ask for a login.
    Rule { any: &["Cannot prompt", "user interactivity has been disabled", "could not read Username", "could not read Password", "terminal prompts disabled"],
        not: &[], friendly: NOT_SIGNED_IN },
    Rule { any: &["Invalid username or password", "Authentication failed", "Authentication required", "Bad credentials", "Permission denied (publickey)",
        "password authentication was removed", "Permission to", "denied to", "returned error: 403", "returned error: 401", "error: 403", "error: 401"],
        not: &[], friendly: "GitHub a refusé votre connexion (elle a peut-être expiré, ou ce compte n'a pas accès à ce projet) : reconnectez-vous avec le compte qui a accès au projet. Votre travail reste enregistré sur l'ordinateur." },
    Rule { any: &["Repository not found", "repository not found"], not: &[], friendly: "Dépôt introuvable ou accès refusé. Reconnectez-vous à GitHub avec le compte qui a accès à ce dépôt (ou demandez au propriétaire de vous inviter)." },
    Rule { any: &["SSL certificate problem", "certificate verify failed"], not: &[], friendly: "Le certificat de sécurité de GitHub n'est pas accepté : vérifiez la date de l'ordinateur ou, sur un réseau d'entreprise, demandez à votre service informatique." },
    Rule { any: &["Could not resolve host", "Failed to connect", "Connection timed out", "Operation timed out", "Connection refused", "Network is unreachable",
        // "unable to access … returned error: 502": the internet works, it is GitHub that is down (rule below).
        "SSL connect error", "early EOF", "unable to access", "Connection was reset", "Connection reset"], not: &["403", "401", "returned error: 50"],
        friendly: "Pas de connexion à GitHub : vérifiez votre accès à internet puis réessayez. Votre travail local n'est pas affecté." },
    Rule { any: &["rate limit", "secondary rate"], not: &[], friendly: "GitHub limite temporairement le nombre de requêtes : patientez quelques minutes puis réessayez." },
    Rule { any: &["Could not read from remote repository"], not: &[], friendly: "Impossible de lire le dépôt en ligne : vérifiez l'adresse du dépôt, vos droits d'accès et votre connexion à GitHub." },
    Rule { any: &["protected branch", "GH006"], not: &[], friendly: "Cette branche est protégée sur GitHub : l'envoi direct est refusé. Passez par une demande de fusion (pull request) sur le site." },
    Rule { any: &["exceeds GitHub's file size limit", "GH001", "this exceeds GitHub"], not: &[], friendly: "Une de vos versions contient un fichier de plus de 100 Mo : GitHub refuse tout l'envoi, même si vous supprimez ce fichier maintenant. Cliquez sur « Réparer l'envoi » : il sera retiré de vos versions, mais gardé dans votre dossier." },
    Rule { any: &["non-fast-forward", "Updates were rejected", "fetch first", "tip of your current branch is behind", "stale info"], not: &[],
        friendly: "GitHub a refusé l'envoi : le dépôt en ligne contient des versions que vous n'avez pas encore. Cliquez sur « Récupérer », puis renvoyez." },
    // Refusal decided by the remote repository (rule, protection, hook): this is not a "Pull" problem.
    Rule { any: &["remote rejected", "pre-receive hook declined", "hook declined", "failed to push some refs"], not: &[],
        friendly: "GitHub a refusé l'envoi à cause d'une règle du dépôt en ligne (voir le détail technique ci-dessous pour la raison exacte)." },
    Rule { any: &["divergent branches", "Need to specify how to reconcile", "Not possible to fast-forward"], not: &[], friendly: "Votre copie et celle de GitHub ont toutes deux changé : cliquez sur « Récupérer » pour les fusionner." },
    Rule { any: &["Automatic merge failed", "CONFLICT ("], not: &[], friendly: "Deux versions modifient les mêmes lignes : résolvez le conflit (Typhiv affiche les deux versions côte à côte)." },
    Rule { any: &["unrelated histories"], not: &[], friendly: "Ce dossier et le dépôt distant n'ont pas d'historique commun : ils ne peuvent pas être fusionnés tels quels." },
    Rule { any: &["would be overwritten", "Your local changes"], not: &[], friendly: "Des modifications non enregistrées empêchent cette action : enregistrez une version (ou annulez les modifications) puis réessayez." },
    Rule { any: &["Please tell me who you are", "unable to auto-detect email", "empty ident name"], not: &[], friendly: "Votre nom et votre adresse e-mail ne sont pas encore configurés : renseignez-les dans le panneau Git." },
    Rule { any: &["has no upstream", "no upstream branch", "no tracking information"], not: &[], friendly: "Cette branche n'est pas encore publiée sur GitHub : publiez le projet depuis le panneau Partage." },
    Rule { any: &["does not have any commits yet", "src refspec", "unknown revision or path", "bad default revision", "ambiguous argument 'HEAD'"], not: &[],
        friendly: "Le projet n'a pas encore de version : enregistrez-en une d'abord (panneau Git)." },
    Rule { any: &["did not match any file", "pathspec"], not: &[], friendly: "Git ne trouve pas ce fichier : il a peut-être été supprimé ou renommé." },
    Rule { any: &["already exists and is not an empty directory"], not: &[], friendly: "Le dossier de destination existe déjà et n'est pas vide : choisissez un autre emplacement." },
    Rule { any: &["Filename too long"], not: &[], friendly: "Un nom de fichier est trop long pour Windows : raccourcissez-le (ou le dossier qui le contient)." },
    Rule { any: &["RPC failed", "returned error: 50", "error: 502", "error: 503", "HTTP 50", "The remote end hung up"], not: &[],
        friendly: "GitHub rencontre un problème temporaire (ou la connexion a été coupée) : réessayez dans un instant." },
    Rule { any: &["not a git repository"], not: &[], friendly: "Ce dossier n'est pas suivi par Git : initialisez Git d'abord." },
    Rule { any: &["nothing to commit", "no changes added to commit"], not: &[], friendly: "Il n'y a rien à enregistrer : aucun fichier n'a changé." },
    Rule { any: &["index.lock", ".lock': File exists"], not: &[], friendly: "Un autre programme utilise ce dépôt Git en ce moment, ou un verrou est resté après une coupure. Réessayez dans quelques minutes : Typhiv enlève tout seul un verrou oublié depuis plus de 10 minutes." },
];

/// Raw Git text → clear message in French. Git's original text is kept after `\n--\n`
/// so the interface can fold it ("Technical detail").
/// Translates a Git error message into plain French (original message kept as a technical detail).
pub fn explain_error(s: &str) -> String {
    clean_error(s)
}

fn clean_error(s: &str) -> String {
    let raw = s
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with("hint:"))
        .collect::<Vec<_>>()
        .join(" ")
        .replace("fatal: ", "")
        .replace("remote: ", "");
    let hit = RULES.iter().find(|r| r.any.iter().any(|n| raw.contains(n)) && !r.not.iter().any(|n| raw.contains(n)));
    let hit = hit.or_else(|| {
        // "No such file" is about Git only if the program itself is missing.
        (raw.contains("git") && ["No such file or directory", "cannot find the path", "program not found"].iter().any(|n| raw.contains(n)))
            .then_some(&Rule { any: &[], not: &[], friendly: "Git est introuvable sur cet ordinateur." })
    });
    match hit {
        Some(r) => format!("{}\n--\n{raw}", r.friendly),
        None => raw,
    }
}

/// Splits a file containing conflict markers (`<<<<<<<`, `=======`, `>>>>>>>`, and
/// `|||||||` in diff3 mode) into text segments and conflicts.
pub fn parse_conflicts(text: &str) -> Vec<Segment> {
    #[derive(PartialEq)]
    enum St {
        Text,
        Ours,
        Base,
        Theirs,
    }
    let mut segs = vec![];
    let mut st = St::Text;
    let (mut buf, mut ours, mut base, mut theirs) = (String::new(), String::new(), String::new(), String::new());
    let mut ol = String::new();
    let mut has_base = false;
    for line in text.split_inclusive('\n') {
        let bare = line.trim_end_matches(['\n', '\r']);
        match st {
            St::Text if bare.starts_with("<<<<<<< ") || bare == "<<<<<<<" => {
                if !buf.is_empty() {
                    segs.push(Segment::Text { text: std::mem::take(&mut buf) });
                }
                ol = bare.trim_start_matches('<').trim().to_string();
                st = St::Ours;
                has_base = false;
            }
            St::Ours if bare.starts_with("||||||| ") || bare == "|||||||" => {
                has_base = true;
                st = St::Base;
            }
            St::Ours | St::Base if bare == "=======" => st = St::Theirs,
            St::Theirs if bare.starts_with(">>>>>>> ") || bare == ">>>>>>>" => {
                let tl = bare.trim_start_matches('>').trim().to_string();
                segs.push(Segment::Conflict {
                    ours: std::mem::take(&mut ours),
                    theirs: std::mem::take(&mut theirs),
                    base: has_base.then(|| std::mem::take(&mut base)),
                    ours_label: std::mem::take(&mut ol),
                    theirs_label: tl,
                });
                base.clear();
                st = St::Text;
            }
            St::Text => buf.push_str(line),
            St::Ours => ours.push_str(line),
            St::Base => base.push_str(line),
            St::Theirs => theirs.push_str(line),
        }
    }
    if st != St::Text {
        // Incomplete markers: the text is kept as is rather than losing content.
        return vec![Segment::Text { text: text.to_string() }];
    }
    if !buf.is_empty() {
        segs.push(Segment::Text { text: buf });
    }
    segs
}

pub fn apply_choices(segs: &[Segment], choices: &[Choice]) -> String {
    let mut out = String::new();
    let mut i = 0;
    for s in segs {
        match s {
            Segment::Text { text } => out.push_str(text),
            Segment::Conflict { ours, theirs, .. } => {
                match &choices[i] {
                    Choice::Ours => out.push_str(ours),
                    Choice::Theirs => out.push_str(theirs),
                    Choice::Both => {
                        out.push_str(ours);
                        if !ours.ends_with('\n') && !ours.is_empty() {
                            out.push('\n');
                        }
                        out.push_str(theirs);
                    }
                    Choice::Custom { text } => out.push_str(text),
                }
                i += 1;
            }
        }
    }
    out
}

/// Parses `https://github.com/owner/repo(.git)` or `git@github.com:owner/repo.git`.
pub fn parse_github_slug(url: &str) -> Option<(String, String)> {
    let u = url.trim();
    let rest = u
        .strip_prefix("https://github.com/")
        .or_else(|| u.strip_prefix("http://github.com/"))
        .or_else(|| u.strip_prefix("git@github.com:"))
        .or_else(|| u.strip_prefix("ssh://git@github.com/"))?;
    let rest = rest.trim_end_matches('/').trim_end_matches(".git");
    let (owner, repo) = rest.split_once('/')?;
    (!owner.is_empty() && !repo.is_empty() && !repo.contains('/')).then(|| (owner.to_string(), repo.to_string()))
}

#[cfg(test)]
mod tests {
    use super::{clean_error, NOT_SIGNED_IN};

    #[test]
    fn errors_are_translated_with_details_kept() {
        let e = clean_error("remote: Repository not found.\nfatal: repository 'https://github.com/a/b.git/' not found\n");
        assert!(e.starts_with("Dépôt introuvable"), "{e}");
        assert!(e.contains("\n--\n") && e.contains("Repository not found"));
        assert!(clean_error("fatal: Authentication failed for 'https://github.com/a/b.git/'").contains("reconnectez-vous"));
        assert!(clean_error("fatal: unable to access 'https://github.com/a/b.git/': Could not resolve host: github.com")
            .starts_with("Pas de connexion"));
        assert!(clean_error("fatal: detected dubious ownership in repository at 'C:/x'").contains("autre utilisateur"));
        // An unknown message stays readable, without the "fatal:" prefix
        assert_eq!(clean_error("fatal: bizarre"), "bizarre");
    }

    #[test]
    fn missing_sign_in_says_so_plainly() {
        // What Git writes when Typhiv gave it no GitHub access (nobody is signed in).
        let raw = "Cannot prompt because user interactivity has been disabled.\nfatal: could not read Username for 'https://github.com': terminal prompts disabled\n";
        let e = clean_error(raw);
        let (main, detail) = e.split_once("\n--\n").expect("détail conservé");
        assert_eq!(main, NOT_SIGNED_IN);
        assert!(main.contains("pas connecté") && main.contains("Rien n'est perdu"), "{main}");
        // The technical detail is the original text, without a word-for-word "translation".
        assert!(detail.contains("Cannot prompt because user interactivity has been disabled"), "texte d'origine conservé : {detail}");
        assert!(!detail.contains("En clair"), "{detail}");
        // A refused password is not the same thing as not being signed in.
        let denied = clean_error("remote: Invalid username or password.\nfatal: Authentication failed for 'https://github.com/a/b.git/'");
        assert!(denied.starts_with("GitHub a refusé votre connexion"), "{denied}");
        assert!(clean_error("remote: Permission to a/b.git denied to cam.\nfatal: unable to access 'https://github.com/a/b.git/': The requested URL returned error: 403")
            .starts_with("GitHub a refusé votre connexion"));
    }

    #[test]
    fn a_passing_github_problem_is_tried_again_but_nothing_else() {
        use super::{clean_error, patient};
        use crate::Error;
        // Exact text received from the real GitHub right after an accepted invitation.
        let soon = || Error::Git(clean_error("Cloning into 'x'...\nerror: RPC failed; HTTP 404 curl 22 The requested URL returned error: 404\nfatal: expected flush after ref listing"));
        let mut n = 0;
        assert_eq!(patient(&[0, 0], || { n += 1; if n < 3 { Err(soon()) } else { Ok(n) } }).unwrap(), 3);
        let mut n = 0;
        assert!(patient(&[0, 0], || { n += 1; Err::<(), _>(soon()) }).is_err());
        assert_eq!(n, 3, "on n'insiste pas sans fin");
        let mut n = 0;
        assert!(patient(&[0, 0], || { n += 1; Err::<(), _>(Error::Git(clean_error("remote: Repository not found."))) }).is_err());
        assert_eq!(n, 1, "accès refusé : dit tout de suite");
    }

    #[test]
    fn common_git_errors_are_all_translated() {
        let cases: &[(&str, &str)] = &[
            ("! [rejected] main -> main (fetch first)\nerror: failed to push some refs to 'https://github.com/a/b.git'", "GitHub a refusé l'envoi"),
            ("error: failed to push some refs\nhint: Updates were rejected because the tip of your current branch is behind", "GitHub a refusé l'envoi"),
            ("remote: error: GH006: Protected branch update failed for refs/heads/main.", "branche est protégée"),
            ("remote: error: File big.pdf is 120.00 MB; this exceeds GitHub's file size limit of 100.00 MB", "Réparer l'envoi"),
            ("Auto-merging a.typ\nCONFLICT (content): Merge conflict in a.typ\nAutomatic merge failed; fix conflicts", "mêmes lignes"),
            ("Author identity unknown\n*** Please tell me who you are.", "pas encore configurés"),
            ("fatal: The current branch main has no upstream branch.", "pas encore publiée"),
            ("fatal: ambiguous argument 'HEAD': unknown revision or path not in the working tree.", "pas encore de version"),
            ("error: pathspec 'x.typ' did not match any file(s) known to git", "ne trouve pas ce fichier"),
            ("fatal: destination path 'proj' already exists and is not an empty directory.", "existe déjà"),
            ("error: RPC failed; HTTP 502 curl 22 The requested URL returned error: 502", "problème temporaire"),
            ("fatal: unable to access 'https://x/': SSL certificate problem: certificate has expired", "certificat"),
            ("fatal: Could not read from remote repository.\nPlease make sure you have the correct access rights", "Impossible de lire le dépôt"),
            ("hint: You have divergent branches\nfatal: Need to specify how to reconcile divergent branches.", "ont toutes deux changé"),
            ("remote: Support for password authentication was removed on August 13, 2021.\nfatal: Authentication failed", "reconnectez-vous"),
            ("error: unable to create file very/long/path: Filename too long", "trop long"),
            ("remote: API rate limit exceeded for user", "limite temporairement"),
            ("fatal: unable to access 'https://github.com/a/b.git/': The requested URL returned error: 403", "reconnectez-vous"),
            // GitHub down: this is not "no internet".
            ("fatal: unable to access 'https://github.com/a/b.git/': The requested URL returned error: 502", "problème temporaire"),
            ("fatal: unable to access 'https://github.com/a/b.git/': The requested URL returned error: 503", "problème temporaire"),
        ];
        for (raw, want) in cases {
            let e = clean_error(raw);
            assert!(e.contains(want) && e.contains("\n--\n"), "« {raw} » → {e}");
            assert!(e.split("\n--\n").next().unwrap().contains(want), "le message principal (pas seulement le détail) est en français : {e}");
        }
    }

}
