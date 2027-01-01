//! Project templates: bundled templates (offline), GitHub template repositories (cached list),
//! and personal templates ("Save as template").
//!
//! A template repository contains one folder per template; each folder has a `template.json`
//! (`{"name": "…", "description": "…"}`), possibly a `preview.png`, and the project files.
//! In text files, `{{name}}` is replaced by the project name.

use std::collections::BTreeMap;
use std::io::Read;
use std::path::{Path, PathBuf};

use base64::Engine;
use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};

pub const DEFAULT_REPO: &str = "typhive-app/templates";

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct TemplateInfo {
    /// `bundled:x`, `mine:x`, `repo:owner/repo:folder` or `team:team/repo:folder` (see team_templates.rs)
    pub id: String,
    pub name: String,
    pub description: String,
    /// "Inclus" (bundled), "Mes modèles" (my templates) or "owner/repo"
    pub source: String,
    /// PNG image as a data URL
    pub preview: Option<String>,
    /// GitHub login of the person who shared it (team templates only).
    pub author: Option<String>,
}

impl TemplateInfo {
    /// Template from a shared repository: the folder name is used as the name if it has none.
    pub(crate) fn shared(id: String, folder: &str, meta: Meta, source: &str, preview: Option<Vec<u8>>) -> Self {
        TemplateInfo {
            id,
            name: if meta.name.is_empty() { folder.to_string() } else { meta.name },
            description: meta.description,
            source: source.to_string(),
            preview: preview.and_then(|b| png_data_url(&b)),
            author: Some(meta.author).filter(|a| !a.is_empty()),
        }
    }
}

#[derive(Deserialize, Serialize, Default)]
pub(crate) struct Meta {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub author: String,
}

pub(crate) fn meta_json(name: &str, description: &str, author: &str) -> Result<Vec<u8>> {
    Ok(serde_json::to_vec_pretty(&Meta { name: name.trim().into(), description: description.trim().into(), author: author.into() })?)
}

pub type Files = BTreeMap<String, Vec<u8>>;

/// File of a bundled template in the requested language: `templates/…` (French), `templates/en/…`, `templates/de/…`.
macro_rules! in_lang {
    ($lang:expr, $file:literal) => {
        match $lang {
            "en" => include_str!(concat!("../templates/en/", $file)),
            "de" => include_str!(concat!("../templates/de/", $file)),
            _ => include_str!(concat!("../templates/", $file)),
        }
    };
}

/// Bundled templates. `lang`: language of the sample text ("fr", "en", "de"); names and descriptions are translated by the interface.
fn bundled(lang: &str) -> Vec<(TemplateInfo, Files)> {
    let mk = |id: &str, name: &str, desc: &str, files: &[(&str, &str)]| {
        (
            TemplateInfo { id: format!("bundled:{id}"), name: name.into(), description: desc.into(), source: "Inclus".into(), preview: None, author: None },
            files.iter().map(|(p, c)| (p.to_string(), c.as_bytes().to_vec())).collect::<Files>(),
        )
    };
    vec![
        mk("report", "Rapport", "Page de titre, table des matières, chapitres numérotés et bibliographie.", &[
            ("main.typ", in_lang!(lang, "report/main.typ")),
            ("references.bib", in_lang!(lang, "report/references.bib")),
            ("assets/.gitkeep", ""),
        ]),
        mk("letter", "Lettre", "Lettre formelle avec expéditeur, destinataire, objet et signature.", &[
            ("main.typ", in_lang!(lang, "letter/main.typ")),
        ]),
        mk("semester", "Travail de semestre", "Couverture, résumé, table des matières, chapitres, en-tête courant, bibliographie et annexes.", &[
            ("main.typ", in_lang!(lang, "semester/main.typ")),
            ("references.bib", in_lang!(lang, "semester/references.bib")),
            ("images/.gitkeep", ""),
        ]),
        mk("lab", "Rapport de laboratoire", "Page de titre, objectif, théorie, protocole, tableau de mesures, figure, discussion et références.", &[
            ("main.typ", in_lang!(lang, "lab/main.typ")),
            ("references.bib", in_lang!(lang, "lab/references.bib")),
            ("images/.gitkeep", ""),
        ]),
        {
            let mut t = mk("hes", "Rapport HES-SO (non officiel)", "Page de garde, table des matières, acronymes, glossaire, annexes et signatures, pour les étudiants de la HES-SO. En français, anglais ou allemand.", &[]);
            t.1 = crate::template_hes::files(lang);
            t
        },
        mk("cv", "CV", "Une page A4 : profil, expérience, formation, compétences et langues.", &[
            ("main.typ", in_lang!(lang, "cv/main.typ")),
        ]),
        mk("minutes", "Compte rendu de réunion", "Participants, ordre du jour, décisions et tableau des actions à mener.", &[
            ("main.typ", in_lang!(lang, "minutes/main.typ")),
        ]),
        mk("slides", "Présentation", "Diaporama 16:9 : diapositive de titre, plan, colonnes, image et conclusion.", &[
            ("main.typ", in_lang!(lang, "slides/main.typ")),
            ("diapo.typ", crate::slides::DIAPO_TYP),
            ("images/.gitkeep", ""),
        ]),
        {
            let mut t = mk("demo", "Présentation de démonstration", "Neuf diapositives prêtes à modifier, qui montrent chaque fonction : notes, points un par un, schéma, vidéo, tableau.", &[
                ("main.typ", in_lang!(lang, "demo/main.typ")),
                ("diapo.typ", crate::slides::DIAPO_TYP),
                (crate::slides::VIDEO_FILE, crate::slides::VIDEO_TYP),
            ]);
            for (path, text) in crate::slides::schema_files("schema-cycle").unwrap_or_default() {
                t.1.insert(path, text.into_bytes());
            }
            // Small video and its image, drawn for Typhiv.
            t.1.insert("videos/demo.mp4".into(), include_bytes!("../templates/demo-media/demo.mp4").to_vec());
            t.1.insert("videos/demo.png".into(), include_bytes!("../templates/demo-media/demo.png").to_vec());
            t
        },
    ]
}

pub(crate) fn slug(s: &str) -> String {
    let t: String = s.chars().map(|c| if c.is_alphanumeric() { c.to_ascii_lowercase() } else { '-' }).collect();
    t.trim_matches('-').to_string()
}

fn dir(data: &Path) -> PathBuf {
    data.join("templates")
}

fn repo_zip(data: &Path, repo: &str) -> PathBuf {
    dir(data).join("repos").join(format!("{}.zip", repo.replace('/', "__")))
}

fn png_data_url(bytes: &[u8]) -> Option<String> {
    (bytes.len() < 400_000).then(|| format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

pub fn valid_repo(r: &str) -> bool {
    let mut p = r.split('/');
    let ok = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_alphanumeric() || c == '-' || c == '_' || c == '.');
    matches!((p.next(), p.next(), p.next()), (Some(a), Some(b), None) if ok(a) && ok(b))
}

/// Maximum memory taken by the decompressed content of a template repository.
const MAX_UNPACKED: u64 = 120_000_000;

/// Replaces `{{name}}` with the project name, taking the place into account: in a comment it is left as is,
/// in quotes it is escaped as a string, elsewhere as Typst text ("Prix $5" or "Cours @maths"
/// must not be read as code).
pub fn fill_name(text: &str, name: &str) -> String {
    const TAG: &str = "{{name}}";
    let plain: String = name.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    let mut out = String::with_capacity(text.len() + 16);
    for line in text.split_inclusive('\n') {
        if !line.contains(TAG) {
            out.push_str(line);
            continue;
        }
        let in_comment = line.trim_start().starts_with("//");
        let mut rest = line;
        while let Some(i) = rest.find(TAG) {
            let (before, after) = (&rest[..i], &rest[i + TAG.len()..]);
            out.push_str(before);
            let quoted = before.ends_with('"') && after.starts_with('"');
            if in_comment {
                out.push_str(&plain);
            } else if quoted {
                out.push_str(&crate::project::typst_string_escape(&plain));
            } else {
                out.push_str(&crate::project::typst_markup_escape(&plain));
            }
            rest = after;
        }
        out.push_str(rest);
    }
    out
}

/// Reads a repository zip: { folder -> (meta, files) }. With `with_files = false`, only names,
/// metadata and previews are read (enough to display the list). `inside`: the templates are in this folder of the
/// repository, not at its root.
pub(crate) fn read_repo_zip(path: &Path, with_files: bool, inside: Option<&str>) -> Result<BTreeMap<String, (Meta, Option<Vec<u8>>, Files)>> {
    let mut za = zip::ZipArchive::new(std::fs::File::open(path)?).map_err(|e| Error::msg(format!("Archive de modèles : {e}")))?;
    let mut out: BTreeMap<String, (Meta, Option<Vec<u8>>, Files)> = BTreeMap::new();
    let mut unpacked = 0u64;
    for i in 0..za.len() {
        let mut f = za.by_index(i).map_err(|e| Error::msg(e.to_string()))?;
        if f.is_dir() || f.size() > 20_000_000 {
            continue;
        }
        let Some(p) = f.enclosed_name() else { continue };
        let mut parts: Vec<String> = p.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect();
        if let Some(d) = inside {
            if parts.get(1).map(String::as_str) != Some(d) {
                continue;
            }
            parts.remove(1);
        }
        // parts[0] = root folder of the zipball, parts[1] = template folder
        if parts.len() < 3 || parts[1].starts_with('.') {
            continue;
        }
        let rel = parts[2..].join("/");
        let needed = matches!(rel.as_str(), "template.json" | "preview.png") || with_files;
        if !needed {
            out.entry(parts[1].clone()).or_default().2.insert(rel, vec![]);
            continue;
        }
        unpacked += f.size();
        if unpacked > MAX_UNPACKED {
            return Err(Error::msg("Dépôt de modèles trop volumineux une fois décompressé."));
        }
        let mut buf = vec![];
        f.read_to_end(&mut buf)?;
        let entry = out.entry(parts[1].clone()).or_default();
        match rel.as_str() {
            "template.json" => entry.0 = serde_json::from_slice(&buf).unwrap_or_default(),
            "preview.png" => entry.1 = Some(buf),
            _ => {
                entry.2.insert(rel, buf);
            }
        }
    }
    out.retain(|_, v| !v.2.is_empty());
    Ok(out)
}

pub fn list(data: &Path, repos: &[String]) -> Vec<TemplateInfo> {
    let mut v: Vec<TemplateInfo> = bundled("fr").into_iter().map(|b| b.0).collect();
    if let Ok(rd) = std::fs::read_dir(dir(data).join("mine")) {
        let mut mine: Vec<_> = rd.flatten().filter(|e| e.path().is_dir()).collect();
        mine.sort_by_key(|e| e.file_name());
        for e in mine {
            let meta: Meta = std::fs::read_to_string(e.path().join("template.json")).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
            let id = e.file_name().to_string_lossy().into_owned();
            v.push(TemplateInfo {
                id: format!("mine:{id}"),
                name: if meta.name.is_empty() { id.clone() } else { meta.name },
                description: meta.description,
                source: "Mes modèles".into(),
                preview: std::fs::read(e.path().join("preview.png")).ok().and_then(|b| png_data_url(&b)),
                author: None,
            });
        }
    }
    for repo in repos.iter().filter(|r| valid_repo(r)) {
        let zip = repo_zip(data, repo);
        if !zip.is_file() {
            continue;
        }
        if let Ok(map) = read_repo_zip(&zip, false, None) {
            for (d, (meta, prev, _)) in map {
                v.push(TemplateInfo::shared(format!("repo:{repo}:{d}"), &d, Meta { author: String::new(), ..meta }, repo, prev));
            }
        }
    }
    v
}

/// Downloads (or updates) the local copy of a template repository.
pub async fn refresh_repo(data: &Path, repo: &str, token: Option<&str>) -> Result<()> {
    if !valid_repo(repo) {
        return Err(Error::msg("Dépôt de modèles invalide : écrivez-le sous la forme « propriétaire/dépôt »."));
    }
    let client = reqwest::Client::builder()
        .user_agent(concat!("typhive/", env!("CARGO_PKG_VERSION")))
        .timeout(std::time::Duration::from_secs(60))
        .build()
        .map_err(|e| Error::msg(e.to_string()))?;
    let mut req = client.get(format!("https://api.github.com/repos/{repo}/zipball"));
    if let Some(t) = token {
        req = req.bearer_auth(t);
    }
    let resp = req.send().await.map_err(|e| Error::msg(format!("Réseau indisponible : {e}")))?;
    if !resp.status().is_success() {
        return Err(Error::msg(format!("Dépôt de modèles « {repo} » introuvable ou privé ({}).", resp.status().as_u16())));
    }
    let bytes = resp.bytes().await.map_err(|e| Error::msg(e.to_string()))?;
    if bytes.len() > 60_000_000 {
        return Err(Error::msg("Dépôt de modèles trop volumineux."));
    }
    let dest = repo_zip(data, repo);
    std::fs::create_dir_all(dest.parent().unwrap())?;
    let tmp = dest.with_extension("part");
    std::fs::write(&tmp, &bytes)?;
    read_repo_zip(&tmp, false, None)?; // check before replacing the previous copy
    std::fs::rename(&tmp, &dest)?;
    Ok(())
}

fn files_of(data: &Path, id: &str) -> Result<Files> {
    files_in(data, id, "fr")
}

/// Files of a template; `lang` only matters for bundled templates.
fn files_in(data: &Path, id: &str, lang: &str) -> Result<Files> {
    if id.starts_with("team:") {
        return crate::team_templates::files(data, id);
    }
    if let Some(b) = id.strip_prefix("bundled:") {
        if b == "hes" {
            crate::template_hes::install();
        }
        return bundled(lang).into_iter().find(|t| t.0.id.strip_prefix("bundled:") == Some(b)).map(|t| t.1).ok_or_else(|| Error::msg("Modèle inconnu."));
    }
    if let Some(m) = id.strip_prefix("mine:") {
        if m.contains(['/', '\\']) || m.contains("..") {
            return Err(Error::msg("Modèle inconnu."));
        }
        let root = dir(data).join("mine").join(m);
        let mut files = Files::new();
        for e in walkdir::WalkDir::new(&root).into_iter().filter_map(|e| e.ok()).filter(|e| e.file_type().is_file()) {
            let rel = e.path().strip_prefix(&root).unwrap().to_string_lossy().replace('\\', "/");
            if rel != "template.json" && rel != "preview.png" && !crate::tools::is_skipped(Path::new(&rel), false) {
                files.insert(rel, std::fs::read(e.path())?);
            }
        }
        return if files.is_empty() { Err(Error::msg("Modèle inconnu.")) } else { Ok(files) };
    }
    if let Some(r) = id.strip_prefix("repo:") {
        let (repo, d) = r.rsplit_once(':').ok_or_else(|| Error::msg("Modèle inconnu."))?;
        if !valid_repo(repo) {
            return Err(Error::msg("Modèle inconnu."));
        }
        let mut map = read_repo_zip(&repo_zip(data, repo), true, None)?;
        return map.remove(d).map(|t| t.2).ok_or_else(|| Error::msg("Modèle introuvable dans la copie locale : actualisez la liste."));
    }
    Err(Error::msg("Modèle inconnu."))
}

/// Writes a template's files into a folder (`name`: the project name to put in place of `{{name}}`).
fn write_files(root: &Path, files: &Files, name: Option<&str>) -> Result<()> {
    std::fs::create_dir_all(root)?;
    for (rel, bytes) in files {
        let p = Path::new(rel);
        if p.is_absolute() || p.components().any(|c| matches!(c, std::path::Component::ParentDir | std::path::Component::Prefix(_))) {
            continue;
        }
        let out = root.join(p);
        std::fs::create_dir_all(out.parent().unwrap())?;
        match (name, std::str::from_utf8(bytes)) {
            (Some(n), Ok(t)) if rel.ends_with(".typ") || rel.ends_with(".md") || rel.ends_with(".bib") => std::fs::write(out, fill_name(t, n))?,
            _ => std::fs::write(out, bytes)?,
        }
    }
    Ok(())
}

/// Creates `parent/name` from a template, with the sample text in French.
pub fn instantiate(data: &Path, id: &str, parent: &Path, name: &str) -> Result<PathBuf> {
    instantiate_in(data, id, parent, name, "fr")
}

/// Creates `parent/name` from a template; a bundled template is written in the interface language.
pub fn instantiate_in(data: &Path, id: &str, parent: &Path, name: &str, lang: &str) -> Result<PathBuf> {
    let name = name.trim();
    let root = crate::project::new_project_dir(parent, name)?;
    write_files(&root, &files_in(data, id, lang)?, Some(name))?;
    if !root.join(".gitignore").exists() {
        std::fs::write(root.join(".gitignore"), "build/\n.typhive/cache/\n")?;
    }
    Ok(root)
}

/// Saves the project as a personal template.
pub fn save_mine(data: &Path, project: &Path, name: &str, description: &str) -> Result<String> {
    let id = slug(name);
    if id.is_empty() {
        return Err(Error::msg("Donnez un nom au modèle."));
    }
    let dest = dir(data).join("mine").join(&id);
    // Update of an existing template: without a new description, the old one is kept.
    let description = if description.trim().is_empty() {
        std::fs::read_to_string(dest.join("template.json")).ok().and_then(|s| serde_json::from_str::<Meta>(&s).ok()).map(|m| m.description).unwrap_or_default()
    } else {
        description.to_string()
    };
    let description = description.as_str();
    // The new version is written entirely beside the old one, which only leaves once everything is there: a full disk or
    // a locked file must not cost the template.
    let new = dir(data).join(format!("nouveau-{id}"));
    let _ = std::fs::remove_dir_all(&new); // leftover of an interrupted attempt
    let made = copy_project(project, &new).and_then(|_| Ok(std::fs::write(new.join("template.json"), meta_json(name, description, "")?)?)).and_then(|_| swap(&new, &dest));
    if made.is_err() {
        let _ = std::fs::remove_dir_all(&new);
    }
    made.map(|_| format!("mine:{id}"))
}

fn copy_project(project: &Path, to: &Path) -> Result<()> {
    std::fs::create_dir_all(to)?;
    for e in walkdir::WalkDir::new(project).into_iter().filter_map(|e| e.ok()) {
        let Ok(rel) = e.path().strip_prefix(project) else { continue };
        if rel.as_os_str().is_empty() || crate::tools::is_skipped(rel, false) {
            continue;
        }
        let out = to.join(rel);
        if e.file_type().is_dir() {
            std::fs::create_dir_all(&out)?;
        } else if e.file_type().is_file() {
            std::fs::copy(e.path(), &out)?;
        }
    }
    Ok(())
}

/// Puts the folder `new` in the place of `dest`; if that fails, `dest` comes back as it was.
fn swap(new: &Path, dest: &Path) -> Result<()> {
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let old = new.with_extension("ancien");
    if old.exists() {
        // Interrupted between the two renames last time: the old one is then the only good copy.
        if dest.exists() { std::fs::remove_dir_all(&old)? } else { std::fs::rename(&old, dest)? }
    }
    let had = dest.exists();
    if had {
        std::fs::rename(dest, &old)?;
    }
    if let Err(e) = std::fs::rename(new, dest) {
        if had {
            let _ = std::fs::rename(&old, dest);
        }
        return Err(e.into());
    }
    let _ = std::fs::remove_dir_all(&old);
    Ok(())
}

/// Adds a personal template from files already read, never replacing an existing template.
pub fn add_mine(data: &Path, name: &str, description: &str, files: &Files) -> Result<String> {
    let id = free_id(data, &slug(name));
    let dest = dir(data).join("mine").join(&id);
    write_files(&dest, files, None)?;
    std::fs::write(dest.join("template.json"), meta_json(name, description, "")?)?;
    Ok(format!("mine:{id}"))
}

/// A project's files, as they would go into a template (without the Git history or generated files).
pub fn project_files(project: &Path) -> Result<Files> {
    let mut files = Files::new();
    for e in walkdir::WalkDir::new(project).into_iter().filter_entry(|e| !e.path().strip_prefix(project).is_ok_and(|r| crate::tools::is_skipped(r, false))) {
        let e = e.map_err(|x| Error::msg(format!("Dossier illisible : {x}")))?;
        if e.file_type().is_file() {
            let rel = e.path().strip_prefix(project).unwrap().to_string_lossy().replace('\\', "/");
            if rel != "template.json" && rel != "preview.png" {
                if files.len() >= 2_000 || e.metadata().is_ok_and(|m| m.len() > 100_000_000) {
                    return Err(Error::msg("Ce dossier est trop gros pour devenir un modèle."));
                }
                files.insert(rel, std::fs::read(e.path())?);
            }
        }
    }
    Ok(files)
}

/// One of "my templates", with its files and its preview if already made.
pub fn mine_files(data: &Path, id: &str) -> Result<Files> {
    mine_dir(data, id)?;
    files_of(data, id)
}
pub fn delete_mine(data: &Path, id: &str) -> Result<()> {
    let Some(m) = id.strip_prefix("mine:") else { return Err(Error::msg("Seuls vos modèles personnels peuvent être supprimés.")) };
    if m.is_empty() || m.contains(['/', '\\']) || m.contains("..") {
        return Err(Error::msg("Modèle inconnu."));
    }
    let d = dir(data).join("mine").join(m);
    if d.is_dir() {
        std::fs::remove_dir_all(d)?;
    }
    Ok(())
}

/// Folder of a personal template (identifier `mine:x`), after checking the name.
pub fn mine_dir(data: &Path, id: &str) -> Result<PathBuf> {
    let Some(m) = id.strip_prefix("mine:") else { return Err(Error::msg("Seuls vos modèles personnels peuvent être modifiés.")) };
    if m.is_empty() || m.contains(['/', '\\']) || m.contains("..") {
        return Err(Error::msg("Modèle inconnu."));
    }
    let d = dir(data).join("mine").join(m);
    if d.is_dir() { Ok(d) } else { Err(Error::msg("Modèle inconnu.")) }
}

fn read_meta(d: &Path) -> Meta {
    std::fs::read_to_string(d.join("template.json")).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

/// A free identifier in `mine/` based on `base` ("base", "base-2", "base-3"…).
fn free_id(data: &Path, base: &str) -> String {
    let root = dir(data).join("mine");
    let base = if base.is_empty() { "modele".to_string() } else { base.to_string() };
    if !root.join(&base).exists() {
        return base;
    }
    (2..).map(|n| format!("{base}-{n}")).find(|c| !root.join(c).exists()).unwrap()
}

/// Changes the name and/or description of a personal template. Returns its (new) identifier.
pub fn rename_mine(data: &Path, id: &str, name: &str, description: &str) -> Result<String> {
    let name = name.trim();
    if name.is_empty() {
        return Err(Error::msg("Donnez un nom au modèle."));
    }
    let d = mine_dir(data, id)?;
    let wanted = slug(name);
    if wanted.is_empty() {
        return Err(Error::msg("Ce nom ne contient aucun caractère utilisable."));
    }
    let old = id.trim_start_matches("mine:");
    let target = if wanted == old {
        d.clone()
    } else {
        if dir(data).join("mine").join(&wanted).exists() {
            return Err(Error::msg(format!("Vous avez déjà un modèle nommé « {name} »")));
        }
        let t = dir(data).join("mine").join(&wanted);
        std::fs::rename(&d, &t)?;
        t
    };
    std::fs::write(target.join("template.json"), meta_json(name, description, "")?)?;
    Ok(format!("mine:{}", target.file_name().unwrap().to_string_lossy()))
}

/// Copies a personal template under the name "… (copie)". Returns the copy's identifier.
pub fn duplicate_mine(data: &Path, id: &str) -> Result<String> {
    let src = mine_dir(data, id)?;
    let meta = read_meta(&src);
    let old = id.trim_start_matches("mine:");
    let base_name = if meta.name.is_empty() { old.to_string() } else { meta.name };
    let name = format!("{base_name} (copie)");
    let new_id = free_id(data, &slug(&name));
    let dest = dir(data).join("mine").join(&new_id);
    for e in walkdir::WalkDir::new(&src).into_iter().filter_map(|e| e.ok()) {
        let rel = e.path().strip_prefix(&src).unwrap();
        let out = dest.join(rel);
        if e.file_type().is_dir() {
            std::fs::create_dir_all(&out)?;
        } else if e.file_type().is_file() {
            std::fs::copy(e.path(), &out)?;
        }
    }
    std::fs::create_dir_all(&dest)?;
    std::fs::write(dest.join("template.json"), meta_json(&name, &meta.description, "")?)?;
    Ok(format!("mine:{new_id}"))
}

/// To be called when a template's content has changed: the saved preview is no longer up to date.
pub fn touch_mine(data: &Path, id: &str) -> Result<()> {
    let d = mine_dir(data, id)?;
    let _ = std::fs::remove_file(d.join("preview.png"));
    Ok(())
}

/// Preview (first page) of a template, as a PNG data URL. Personal templates keep their preview in cache.
pub fn preview_of(data: &Path, id: &str, engine: &crate::engine::Engine) -> Result<String> {
    let cache = id.starts_with("mine:").then(|| mine_dir(data, id).map(|d| d.join("preview.png"))).transpose()?;
    if let Some(c) = &cache {
        if let Some(u) = std::fs::read(c).ok().and_then(|b| png_data_url(&b)) {
            return Ok(u);
        }
    }
    let bytes = first_page(&files_of(data, id)?, engine)?;
    if let Some(c) = &cache {
        let _ = std::fs::write(c, &bytes);
    }
    Ok(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

/// PNG image of a template's first page, with "Aperçu" as the project name.
pub fn first_page(files: &Files, engine: &crate::engine::Engine) -> Result<Vec<u8>> {
    let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let tmp = std::env::temp_dir().join(format!("typhive-apercu-{}-{nanos}", std::process::id()));
    std::fs::create_dir_all(&tmp)?;
    let result = render_first_page(files, &tmp, engine);
    let _ = std::fs::remove_dir_all(&tmp);
    result
}

fn render_first_page(files: &Files, tmp: &Path, engine: &crate::engine::Engine) -> Result<Vec<u8>> {
    let root = tmp.join("Aperçu");
    write_files(&root, files, Some("Aperçu"))?;
    let main = ["main.typ"].into_iter().find(|m| root.join(m).is_file()).map(String::from)
        .or_else(|| crate::project::main_file(&root))
        .ok_or_else(|| Error::msg("Ce modèle n'a pas de fichier principal à afficher."))?;
    let out = tmp.join("apercu.png");
    let req = crate::engine::CompileRequest { root: root.to_string_lossy().into(), main, overlay: Default::default() };
    let written = engine.export(&req, &out, "png", 70)?;
    let first = written.first().ok_or_else(|| Error::msg("Aucune page à afficher."))?;
    Ok(std::fs::read(first)?)
}
