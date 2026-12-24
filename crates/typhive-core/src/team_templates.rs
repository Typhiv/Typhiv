//! Modèles partagés par une équipe, ou par une seule sous-équipe.
//!
//! Ils sont rangés dans le dépôt privé de l'espace (`typhive-equipe` ou `typhive-equipe-<sous-équipe>`, celui des rappels
//! et des discussions), dossier `modeles/`, un sous-dossier par modèle avec son `template.json`. Ils ont donc les mêmes
//! lecteurs que les rappels, et suivent la sous-équipe si on la renomme.
//!
//! Tous les membres peuvent utiliser un modèle. En ajouter, en changer ou en supprimer est réservé aux administrateurs de
//! l'équipe et, pour une sous-équipe, à ses responsables (« maintainer » sur GitHub). (C'est Typhiv qui tient cette règle : sur github.com, une personne qui a le
//! droit d'écrire dans le dépôt pourrait la contourner ; l'historique du dépôt garde alors l'ancien modèle.)
//!
//! Une copie est gardée sur l'ordinateur : hors ligne, les modèles restent utilisables.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use crate::error::{Error, Result};
use crate::github::GitHub;
use crate::team::{ensure_space, space_repo};
use crate::templates::{meta_json, read_repo_zip, slug, Files, Meta, TemplateInfo};

/// Dossier des modèles dans le dépôt de l'espace.
pub const DIR: &str = "modeles";
pub const MAX_FILES: usize = 200;
pub const MAX_FILE: usize = 10_000_000;
pub const MAX_TOTAL: usize = 25_000_000;
pub const MAX_NAME: usize = 100;

// ───────────────────────── copie gardée sur l'ordinateur ─────────────────────────

fn zip_file(data: &Path, org: &str, repo: &str) -> PathBuf {
    data.join("templates").join("teams").join(format!("{}__{repo}.zip", org.to_lowercase()))
}

/// Identifiant d'un modèle d'équipe : `team:<équipe>/<dépôt>:<dossier>`.
fn split_id(id: &str) -> Option<(&str, &str, &str)> {
    let (full, folder) = id.strip_prefix("team:")?.rsplit_once(':')?;
    let (org, repo) = full.split_once('/')?;
    let ok = |s: &str| !s.is_empty() && !s.starts_with('.') && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'));
    (ok(org) && ok(repo) && ok(folder)).then_some((org, repo, folder))
}

/// Modèles connus d'un espace (dernière copie lue ; vide si l'équipe n'en a pas). `label` : le nom montré comme origine.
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

/// Nom, description, auteur, aperçu et fichiers d'un modèle (copie locale).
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

/// Copie un modèle de l'équipe dans « Mes modèles », pour en changer le contenu. Renvoie l'identifiant `mine:x`.
pub fn copy_to_mine(data: &Path, id: &str) -> Result<String> {
    let (meta, _, files) = read(data, id)?;
    let name = if meta.name.trim().is_empty() { split_id(id).map(|x| x.2).unwrap_or("modele").to_string() } else { meta.name };
    crate::templates::add_mine(data, &name, &meta.description, &files)
}

/// Relit les modèles d'un espace. Rien n'est téléchargé s'ils n'ont pas changé. `at` : version à lire (sinon la dernière).
pub async fn refresh(gh: &GitHub, data: &Path, org: &str, sub: Option<&str>, at: Option<&str>) -> Result<()> {
    let zip = zip_file(data, org, &space_repo(sub));
    refresh_dir(gh, &zip, org, sub, at, DIR, |p| read_repo_zip(p, false, Some(DIR)).map(|_| ())).await
}

/// Garde dans `zip` le dossier `dir` du dépôt de l'espace (l'archive entière, relue seulement si ce dossier a changé).
/// `check` : l'archive reçue est-elle lisible ? Sinon la copie d'avant reste.
pub(crate) async fn refresh_dir(gh: &GitHub, zip: &Path, org: &str, sub: Option<&str>, at: Option<&str>, dir: &str, check: impl Fn(&Path) -> Result<()>) -> Result<()> {
    let repo = space_repo(sub);
    let stamp = zip.with_extension("version");
    let forget = || {
        let _ = std::fs::remove_file(zip);
        let _ = std::fs::remove_file(&stamp);
    };
    let Some((branch, root)) = gh.root_entries(org, &repo, at).await? else {
        forget(); // pas encore de dépôt, ou plus d'accès à cet espace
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
    // L'archive est vérifiée avant de remplacer la copie précédente.
    if let Err(e) = check(&tmp) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    std::fs::rename(&tmp, zip)?;
    std::fs::write(&stamp, version)?;
    Ok(())
}

/// Après un envoi : pose les mêmes changements sur la copie locale, sans retélécharger tout le dépôt. Seulement si la copie
/// était bien celle d'avant l'envoi (`parent`) ; sinon (un collègue a changé un modèle entre-temps), elle est relue.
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

/// Réécrit la copie locale avec des fichiers ajoutés, remplacés ou enlevés. En cas d'échec, l'ancienne reste.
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

// ───────────────────────── modifier les fichiers d'un modèle ─────────────────────────

/// Dossier de travail où l'on change les fichiers d'un modèle de l'équipe avant de les partager.
fn work_dir(data: &Path, id: &str) -> Result<PathBuf> {
    let (org, repo, folder) = split_id(id).ok_or_else(|| Error::msg("Modèle inconnu."))?;
    Ok(data.join("templates").join("edit").join(format!("{}__{repo}", org.to_lowercase())).join(folder))
}

/// Des modifications commencées et pas encore partagées ?
pub fn started(data: &Path, id: &str) -> bool {
    work_dir(data, id).is_ok_and(|d| d.is_dir())
}

/// Prépare le dossier de travail et renvoie son chemin. `resume` : reprendre celui qui existe, sinon on repart du modèle partagé.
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

/// Oublie le dossier de travail (modifications partagées, ou abandonnées).
pub fn drop_work(data: &Path, id: &str) -> Result<()> {
    let dir = work_dir(data, id)?;
    if dir.is_dir() {
        std::fs::remove_dir_all(dir)?;
    }
    Ok(())
}

// ───────────────────────── ajouter, changer, supprimer ─────────────────────────

/// Chemin d'un fichier de modèle : relatif, sans « .. » ni dossier `.git`, en barres « / ».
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

/// Un nom de dossier libre (« rapport », sinon « rapport-2 »…) parmi les fichiers déjà présents dans le dépôt.
fn free_folder(remote: &[String], name: &str) -> String {
    let base: String = slug(name).chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').take(60).collect();
    let base = match base.trim_matches('-') {
        "" => "modele",
        b => b,
    };
    let taken = |f: &str| remote.iter().any(|p| p.to_lowercase().starts_with(&format!("{DIR}/{f}/")));
    (1..).map(|i| if i == 1 { base.to_string() } else { format!("{base}-{i}") }).find(|f| !taken(f)).unwrap()
}

/// Un changement : l'organisation, la sous-équipe (`None` : toute l'équipe) et la personne connectée.
pub struct Place<'a> {
    pub org: &'a str,
    pub sub: Option<&'a str>,
    pub who: &'a str,
}

/// Le contenu à mettre dans un modèle : ses fichiers, et l'image de sa première page si on a pu la faire.
pub struct Content {
    pub files: Files,
    pub preview: Option<Vec<u8>>,
}

/// La personne connectée gère-t-elle les modèles de cet espace ? Administrateurs de l'équipe ; responsables de la sous-équipe.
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

/// Dossier d'un modèle existant de cet espace.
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

/// Ajoute un modèle (`id` absent : `content` obligatoire), ou change celui qui existe : son nom, sa description et, si
/// `content` est donné, tous ses fichiers. La copie locale est mise à jour.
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
        // Fichiers déjà identiques dans l'équipe (polices, images…) : pas renvoyés.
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

/// Retire un modèle de l'équipe. Les projets déjà créés avec lui ne changent pas.
pub async fn remove(gh: &GitHub, data: &Path, at: &Place<'_>, id: &str) -> Result<()> {
    must_manage(gh, at).await?;
    let (folder, meta) = existing(gh, data, at, id).await?;
    let (branch, remote) = remote_files(gh, at).await?;
    let changes: Vec<_> = remote.into_iter().filter(|r| r.starts_with(&format!("{DIR}/{folder}/"))).map(|r| (r, None)).collect();
    if changes.is_empty() {
        return refresh(gh, data, at.org, at.sub, None).await; // un collègue vient de le retirer
    }
    let done = gh.commit_files_on(at.org, &space_repo(at.sub), &branch, &changes, &format!("Modèle supprimé : {}", meta.name)).await?;
    drop_work(data, id)?;
    follow(gh, data, at, done, &changes).await
}
