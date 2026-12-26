//! Templates shared by a team, or by a single sub-team.
//!
//! They are stored in the space's private repository (`typhive-equipe` or `typhive-equipe-<sub-team>`, that of the reminders
//! and discussions), `modeles/` folder, one subfolder per template with its `template.json`. They thus have the same
//! readers as the reminders, and follow the sub-team if it is renamed.
//!
//! All members can use a template. Adding, changing or deleting one is reserved for the team's administrators
//! and, for a sub-team, its maintainers ("maintainer" on GitHub). (Typhiv enforces this rule: on github.com, a person with
//! write access to the repository could bypass it; the repository history then keeps the old template.)
//!
//! A copy is kept on the computer: offline, the templates remain usable.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use crate::error::{Error, Result};
use crate::github::GitHub;
use crate::team::{ensure_space, space_repo};
use crate::templates::{meta_json, read_repo_zip, slug, Files, Meta, TemplateInfo};

/// Template folder in the space's repository.
pub const DIR: &str = "modeles";
pub const MAX_FILES: usize = 200;
pub const MAX_FILE: usize = 10_000_000;
pub const MAX_TOTAL: usize = 25_000_000;
pub const MAX_NAME: usize = 100;

// ───────────────────────── copy kept on the computer ─────────────────────────

fn zip_file(data: &Path, org: &str, repo: &str) -> PathBuf {
    data.join("templates").join("teams").join(format!("{}__{repo}.zip", org.to_lowercase()))
}

/// Identifier of a team template: `team:<team>/<repo>:<folder>`.
fn split_id(id: &str) -> Option<(&str, &str, &str)> {
    let (full, folder) = id.strip_prefix("team:")?.rsplit_once(':')?;
    let (org, repo) = full.split_once('/')?;
    let ok = |s: &str| !s.is_empty() && !s.starts_with('.') && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'));
    (ok(org) && ok(repo) && ok(folder)).then_some((org, repo, folder))
}

/// Known templates of a space (last copy read; empty if the team has none). `label`: the name shown as origin.
pub fn list(data: &Path, org: &str, sub: Option<&str>, label: &str) -> Vec<TemplateInfo> {
    let repo = space_repo(sub);
    let zip = zip_file(data, org, &repo);
    if !zip.is_file() {
        return vec![];
    }
    let mut v: Vec<TemplateInfo> = read_repo_zip(&zip, false, Some(DIR))
        .unwrap_or_default()
        .into_iter()
        .map(|(folder, (meta, preview, _))| TemplateInfo::shared(format!("team:{org}/{repo}:{folder}"), &folder, meta, label, preview))
        .collect();
    v.sort_by_key(|t| t.name.to_lowercase());
    v
}

/// Name, description, author, preview and files of a template (local copy).
fn read(data: &Path, id: &str) -> Result<(Meta, Option<Vec<u8>>, Files)> {
    let gone = || Error::msg("Ce modèle n'est plus dans l'équipe : actualisez la liste.");
    let (org, repo, folder) = split_id(id).ok_or_else(gone)?;
    let zip = zip_file(data, org, repo);
    if !zip.is_file() {
        return Err(gone());
    }
    read_repo_zip(&zip, true, Some(DIR))?.remove(folder).ok_or_else(gone)
}

pub fn files(data: &Path, id: &str) -> Result<Files> {
    Ok(read(data, id)?.2)
}

/// Copies a team template into "My templates", to change its content. Returns the identifier `mine:x`.
pub fn copy_to_mine(data: &Path, id: &str) -> Result<String> {
    let (meta, _, files) = read(data, id)?;
    let name = if meta.name.trim().is_empty() { split_id(id).map(|x| x.2).unwrap_or("modele").to_string() } else { meta.name };
    crate::templates::add_mine(data, &name, &meta.description, &files)
}

/// Reads a space's templates again. Nothing is downloaded if they have not changed. `at`: version to read (otherwise the
/// latest).
pub async fn refresh(gh: &GitHub, data: &Path, org: &str, sub: Option<&str>, at: Option<&str>) -> Result<()> {
    let zip = zip_file(data, org, &space_repo(sub));
    refresh_dir(gh, &zip, org, sub, at, DIR, |p| read_repo_zip(p, false, Some(DIR)).map(|_| ())).await
}

/// Keeps in `zip` the folder `dir` of the space's repository (the whole archive, read again only if this folder
/// changed). `check`: is the received archive readable? Otherwise the previous copy stays.
pub(crate) async fn refresh_dir(gh: &GitHub, zip: &Path, org: &str, sub: Option<&str>, at: Option<&str>, dir: &str, check: impl Fn(&Path) -> Result<()>) -> Result<()> {
    let repo = space_repo(sub);
    let stamp = zip.with_extension("version");
    let forget = || {
        let _ = std::fs::remove_file(zip);
        let _ = std::fs::remove_file(&stamp);
    };
    let Some((branch, root)) = gh.root_entries(org, &repo, at).await? else {
        forget(); // no repository yet, or no more access to this space
        return Ok(());
    };
    let Some(version) = root.into_iter().find(|(name, _)| name == dir).map(|(_, sha)| sha) else {
        forget();
        return Ok(());
    };
    if zip.is_file() && std::fs::read_to_string(&stamp).is_ok_and(|v| v == version) {
        return Ok(());
    }
    let bytes = gh.archive(org, &repo, at.unwrap_or(&branch)).await?;
    std::fs::create_dir_all(zip.parent().unwrap())?;
    let tmp = zip.with_extension("part");
    std::fs::write(&tmp, &bytes)?;
    // The archive is checked before replacing the previous copy.
    if let Err(e) = check(&tmp) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    std::fs::rename(&tmp, zip)?;
    std::fs::write(&stamp, version)?;
    Ok(())
}

/// After a push: applies the same changes to the local copy, without downloading the whole repository again. Only if the
/// copy really was the one before the push (`parent`); otherwise (a colleague changed a template in the meantime), it is
/// read again.
async fn follow(gh: &GitHub, data: &Path, at: &Place<'_>, (commit, parent): (String, String), changes: &[(String, Option<Vec<u8>>)]) -> Result<()> {
    let repo = space_repo(at.sub);
    let zip = zip_file(data, at.org, &repo);
    let stamp = zip.with_extension("version");
    let (before, after) = tokio::join!(gh.dir_version(at.org, &repo, &parent, DIR), gh.dir_version(at.org, &repo, &commit, DIR));
    let mine = std::fs::read_to_string(&stamp).ok().filter(|_| zip.is_file());
    if let (Ok(before), Ok(Some(after))) = (before, after) {
        if before == mine && patch_zip(&zip, changes).is_ok() {
            std::fs::write(&stamp, after)?;
            return Ok(());
        }
    }
    refresh(gh, data, at.org, at.sub, Some(&commit)).await
}

/// Rewrites the local copy with files added, replaced or removed. On failure, the old one stays.
fn patch_zip(zip: &Path, changes: &[(String, Option<Vec<u8>>)]) -> Result<()> {
    use std::io::Write;
    let bad = |e: zip::result::ZipError| Error::msg(e.to_string());
    std::fs::create_dir_all(zip.parent().unwrap())?;
    let tmp = zip.with_extension("part");
    let mut out = zip::ZipWriter::new(std::fs::File::create(&tmp)?);
    let mut top = "equipe".to_string();
    if zip.is_file() {
        let mut old = zip::ZipArchive::new(std::fs::File::open(zip)?).map_err(bad)?;
        for i in 0..old.len() {
            let f = old.by_index_raw(i).map_err(bad)?;
            let Some((first, rel)) = f.name().split_once('/').map(|(a, b)| (a.to_string(), b.to_string())) else { continue };
            top = first;
            if !f.is_dir() && !changes.iter().any(|(p, _)| *p == rel) {
                out.raw_copy_file(f).map_err(bad)?;
            }
        }
    }
    for (path, bytes) in changes {
        if let Some(b) = bytes {
            out.start_file(format!("{top}/{path}"), zip::write::SimpleFileOptions::default()).map_err(bad)?;
            out.write_all(b)?;
        }
    }
    out.finish().map_err(bad)?;
    read_repo_zip(&tmp, false, Some(DIR))?;
    std::fs::rename(&tmp, zip)?;
    Ok(())
}

// ───────────────────────── editing a template's files ─────────────────────────

/// Work folder where a team template's files are changed before sharing them.
fn work_dir(data: &Path, id: &str) -> Result<PathBuf> {
    let (org, repo, folder) = split_id(id).ok_or_else(|| Error::msg("Modèle inconnu."))?;
    Ok(data.join("templates").join("edit").join(format!("{}__{repo}", org.to_lowercase())).join(folder))
}

/// Changes started and not shared yet?
pub fn started(data: &Path, id: &str) -> bool {
    work_dir(data, id).is_ok_and(|d| d.is_dir())
}

/// Prepares the work folder and returns its path. `resume`: resume the existing one, otherwise start from the shared template.
pub fn open_work(data: &Path, id: &str, resume: bool) -> Result<PathBuf> {
    let dir = work_dir(data, id)?;
    if dir.is_dir() && resume {
        return Ok(dir);
    }
    let files = files(data, id)?;
    drop_work(data, id)?;
    for (rel, bytes) in files.iter().filter(|(p, _)| safe_path(p)) {
        let to = dir.join(rel);
        std::fs::create_dir_all(to.parent().unwrap_or(&dir))?;
        std::fs::write(to, bytes)?;
    }
    Ok(dir)
}

/// Forgets the work folder (changes shared, or abandoned).
pub fn drop_work(data: &Path, id: &str) -> Result<()> {
    let dir = work_dir(data, id)?;
    if dir.is_dir() {
        std::fs::remove_dir_all(dir)?;
    }
    Ok(())
}

// ───────────────────────── add, change, delete ─────────────────────────

/// Path of a template file: relative, without ".." or a `.git` folder, with "/" separators.
fn safe_path(p: &str) -> bool {
    p.len() <= 300 && !p.contains(['\\', ':', '\0']) && p.split('/').all(|c| !c.is_empty() && c != "." && c != ".." && !c.eq_ignore_ascii_case(".git"))
}

fn check_name(name: &str) -> Result<&str> {
    let n = name.trim();
    if n.is_empty() {
        return Err(Error::msg("Donnez un nom au modèle."));
    }
    if n.chars().count() > MAX_NAME {
        return Err(Error::msg(format!("Nom de modèle trop long ({MAX_NAME} caractères au plus).")));
    }
    Ok(n)
}

fn check_files(files: &Files) -> Result<()> {
    if files.is_empty() {
        return Err(Error::msg("Ce modèle ne contient aucun fichier."));
    }
    if files.len() > MAX_FILES {
        return Err(Error::msg(format!("Ce modèle contient trop de fichiers ({} ; {MAX_FILES} au plus).", files.len())));
    }
    if let Some(p) = files.keys().find(|p| !safe_path(p)) {
        return Err(Error::msg(format!("Nom de fichier refusé dans le modèle : « {p} ».")));
    }
    if let Some(p) = files.iter().find(|(_, b)| b.len() > MAX_FILE).map(|(p, _)| p) {
        return Err(Error::msg(format!("Fichier trop lourd dans le modèle : « {p} » ({} Mo au plus).", MAX_FILE / 1_000_000)));
    }
    if files.values().map(Vec::len).sum::<usize>() > MAX_TOTAL {
        return Err(Error::msg(format!("Modèle trop lourd ({} Mo au plus) : allégez d'abord ses images.", MAX_TOTAL / 1_000_000)));
    }
    Ok(())
}

/// A free folder name ("rapport", otherwise "rapport-2"…) among the files already in the repository.
fn free_folder(remote: &[String], name: &str) -> String {
    let base: String = slug(name).chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').take(60).collect();
    let base = match base.trim_matches('-') {
        "" => "modele",
        b => b,
    };
    let taken = |f: &str| remote.iter().any(|p| p.to_lowercase().starts_with(&format!("{DIR}/{f}/")));
    (1..).map(|i| if i == 1 { base.to_string() } else { format!("{base}-{i}") }).find(|f| !taken(f)).unwrap()
}

/// A change: the organisation, the sub-team (`None`: the whole team) and the signed-in person.
pub struct Place<'a> {
    pub org: &'a str,
    pub sub: Option<&'a str>,
    pub who: &'a str,
}

/// The content to put in a template: its files, and the image of its first page if it could be made.
pub struct Content {
    pub files: Files,
    pub preview: Option<Vec<u8>>,
}

/// Does the signed-in person manage this space's templates? Team administrators; maintainers of the sub-team.
pub async fn manages(gh: &GitHub, org: &str, sub: Option<&str>, who: &str) -> Result<bool> {
    if gh.org_memberships().await?.iter().any(|m| m.organization.login.eq_ignore_ascii_case(org) && m.role == "admin") {
        return Ok(true);
    }
    match sub {
        Some(s) => gh.is_team_maintainer(org, s, who).await,
        None => Ok(false),
    }
}

async fn must_manage(gh: &GitHub, at: &Place<'_>) -> Result<()> {
    if manages(gh, at.org, at.sub, at.who).await? {
        return Ok(());
    }
    Err(Error::msg(match at.sub {
        None => "Seuls les administrateurs de l'équipe gèrent ses modèles.",
        Some(_) => "Seuls les administrateurs de l'équipe et les responsables de la sous-équipe gèrent ces modèles.",
    }))
}

/// Folder of an existing template of this space.
async fn existing(gh: &GitHub, data: &Path, at: &Place<'_>, id: &str) -> Result<(String, Meta)> {
    refresh(gh, data, at.org, at.sub, None).await?;
    let (meta, _, _) = read(data, id)?;
    let (org, repo, folder) = split_id(id).ok_or_else(|| Error::msg("Modèle inconnu."))?;
    if !org.eq_ignore_ascii_case(at.org) || repo != space_repo(at.sub) {
        return Err(Error::msg("Modèle inconnu."));
    }
    Ok((folder.to_string(), meta))
}

pub(crate) async fn remote_files(gh: &GitHub, at: &Place<'_>) -> Result<(String, Vec<String>)> {
    let repo = space_repo(at.sub);
    if let Some(x) = gh.repo_files(at.org, &repo).await? {
        return Ok(x);
    }
    ensure_space(gh, at.org, at.sub).await?;
    gh.repo_files(at.org, &repo)
        .await?
        .ok_or_else(|| Error::msg(format!("Impossible d'enregistrer : le dépôt « {}/{repo} » est introuvable ou vous n'y avez pas accès.", at.org)))
}

/// Adds a template (`id` absent: `content` required), or changes the existing one: its name, description and, if
/// `content` is given, all its files. The local copy is updated.
pub async fn save(gh: &GitHub, data: &Path, at: &Place<'_>, id: Option<&str>, name: &str, description: &str, content: Option<Content>) -> Result<()> {
    let name = check_name(name)?;
    if let Some(c) = &content {
        check_files(&c.files)?;
    } else if id.is_none() {
        return Err(Error::msg("Ce modèle ne contient aucun fichier."));
    }
    must_manage(gh, at).await?;
    let old = async {
        match id {
            Some(id) => existing(gh, data, at, id).await.map(Some),
            None => Ok(None),
        }
    };
    let (old, remote) = tokio::join!(old, remote_files(gh, at));
    let (old, (branch, remote)) = (old?, remote?);
    let (folder, author, verb) = match &old {
        Some((folder, meta)) => (folder.clone(), meta.author.clone(), "modifié"),
        None => (free_folder(&remote, name), at.who.to_string(), "ajouté"),
    };
    let base = format!("{DIR}/{folder}");
    let mut changes: BTreeMap<String, Option<Vec<u8>>> = BTreeMap::new();
    if let Some(c) = content {
        // Files already identical in the team (fonts, images…): not sent again.
        let (_, shot, same) = match (&old, id) {
            (Some(_), Some(id)) => read(data, id)?,
            _ => Default::default(),
        };
        for r in remote.iter().filter(|r| r.starts_with(&format!("{base}/"))) {
            changes.insert(r.clone(), None);
        }
        let mut put = |path: String, b: Vec<u8>, known: Option<&Vec<u8>>| {
            if known == Some(&b) && remote.contains(&path) {
                changes.remove(&path);
            } else {
                changes.insert(path, Some(b));
            }
        };
        for (p, b) in c.files {
            let known = same.get(&p);
            put(format!("{base}/{p}"), b, known);
        }
        if let Some(p) = c.preview.filter(|p| p.len() < 400_000) {
            put(format!("{base}/preview.png"), p, shot.as_ref());
        }
    }
    changes.insert(format!("{base}/template.json"), Some(meta_json(name, description, &author)?));
    let changes: Vec<_> = changes.into_iter().collect();
    let done = gh.commit_files_on(at.org, &space_repo(at.sub), &branch, &changes, &format!("Modèle {verb} : {name}")).await?;
    follow(gh, data, at, done, &changes).await
}

/// Removes a template from the team. Projects already created with it do not change.
pub async fn remove(gh: &GitHub, data: &Path, at: &Place<'_>, id: &str) -> Result<()> {
    must_manage(gh, at).await?;
    let (folder, meta) = existing(gh, data, at, id).await?;
    let (branch, remote) = remote_files(gh, at).await?;
    let changes: Vec<_> = remote.into_iter().filter(|r| r.starts_with(&format!("{DIR}/{folder}/"))).map(|r| (r, None)).collect();
    if changes.is_empty() {
        return refresh(gh, data, at.org, at.sub, None).await; // a colleague just removed it
    }
    let done = gh.commit_files_on(at.org, &space_repo(at.sub), &branch, &changes, &format!("Modèle supprimé : {}", meta.name)).await?;
    drop_work(data, id)?;
    follow(gh, data, at, done, &changes).await
}
