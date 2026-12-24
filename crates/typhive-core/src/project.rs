//! Opérations sur le dossier d'un projet : arborescence, création, renommage (avec mise à jour
//! des références dans le code Typst), import de fichiers depuis le bureau, recherche/remplacement.

use std::collections::BTreeSet;
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};
use walkdir::WalkDir;

use crate::error::{Error, Result};

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Entry {
    /// Chemin relatif avec des `/`.
    pub path: String,
    pub is_dir: bool,
    /// "typst", "image", "pdf", "bib", "text" ou "other"
    pub kind: &'static str,
    pub size: u64,
    /// Dernière modification, en millisecondes depuis 1970 (0 : dossier, ou date inconnue) : un fichier changé par un autre
    /// programme est ainsi reconnu, même si sa taille est la même.
    pub modified: u64,
}

/// Taille et date de modification (en millisecondes).
fn size_and_time(e: &walkdir::DirEntry) -> (u64, u64) {
    let Ok(m) = e.metadata() else { return (0, 0) };
    let time = m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64);
    (m.len(), time)
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ProjectConfig {
    pub main: Option<String>,
    /// Nom du modèle si ce dossier est marqué « modèle ».
    #[serde(default)]
    pub template: Option<String>,
}

const IGNORED: &[&str] = &[".git", "build", "node_modules", ".typhive"];

pub fn kind_of(path: &str) -> &'static str {
    let ext = path.rsplit('.').next().unwrap_or("").to_lowercase();
    match ext.as_str() {
        "typ" => "typst",
        "png" | "jpg" | "jpeg" | "gif" | "svg" | "webp" => "image",
        "pdf" => "pdf",
        "bib" | "yml" | "yaml" => "bib",
        "txt" | "md" | "json" | "csv" | "toml" | "xml" => "text",
        _ => "other",
    }
}

/// Transforme un chemin relatif utilisateur en chemin absolu sûr (jamais en dehors de la racine).
pub fn resolve(root: &Path, rel: &str) -> Result<PathBuf> {
    // « \ » sépare les dossiers sous Windows : on le lit pareil partout, pour que « ..\x » soit refusé aussi sous Mac et Linux
    // (et qu'un projet se comporte de la même façon sur tous les ordinateurs).
    let rel = rel.replace('\\', "/");
    let rel = rel.trim_start_matches('/');
    let p = Path::new(rel);
    if p.components().any(|c| matches!(c, Component::ParentDir | Component::Prefix(_) | Component::RootDir)) {
        return Err(Error::msg(format!("Chemin non autorisé : {rel}")));
    }
    // Sous Windows, « notes.typ:secret » n'est pas un nom de fichier : c'est un « flux caché » attaché à notes.typ, invisible
    // dans l'explorateur et ignoré par Git (le texte écrit là serait perdu de vue), et « dossier/c: » désigne un lecteur.
    if cfg!(windows) && rel.contains(':') {
        return Err(Error::msg(format!("Les deux-points (:) ne sont pas permis dans un nom de fichier sous Windows : {rel}")));
    }
    Ok(root.join(p))
}

/// Le chemin désigne-t-il le dossier de l'historique `.git` (ou son contenu) ? Windows ignore la casse et les points
/// ou espaces finaux : « .GIT », « .git. » et « .git » sont le même dossier.
pub fn is_history_path(rel: &str) -> bool {
    let norm = normalize(&rel.replace('\\', "/"));
    norm.split('/').next().map(|first| first.trim_end_matches(['.', ' ']).eq_ignore_ascii_case(".git")).unwrap_or(false)
}

/// Chemin qu'un utilisateur peut modifier : dans le projet, et jamais dans l'historique Git.
fn user_path(root: &Path, rel: &str) -> Result<PathBuf> {
    if is_history_path(rel) {
        return Err(Error::msg("Le dossier .git contient l'historique du projet : Typhiv ne le modifie jamais directement."));
    }
    resolve(root, rel)
}

fn to_rel(root: &Path, abs: &Path) -> String {
    abs.strip_prefix(root)
        .unwrap_or(abs)
        .components()
        .map(|c| c.as_os_str().to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join("/")
}

pub fn list_tree(root: &Path) -> Result<Vec<Entry>> {
    let mut out = vec![];
    let walker = WalkDir::new(root).min_depth(1).sort_by_file_name().into_iter().filter_entry(|e| {
        let name = e.file_name().to_string_lossy();
        !(e.depth() == 1 && IGNORED.contains(&name.as_ref()))
    });
    for e in walker {
        let e = match e {
            Ok(e) => e,
            // Un seul dossier illisible (droits, effacé pendant la lecture) ne doit pas cacher tous les autres.
            Err(e) if e.depth() > 0 => continue,
            Err(e) => return Err(Error::msg(e.to_string())),
        };
        let path = to_rel(root, e.path());
        let is_dir = e.file_type().is_dir();
        let (size, modified) = if is_dir { (0, 0) } else { size_and_time(&e) };
        out.push(Entry { kind: if is_dir { "dir" } else { kind_of(&path) }, size, modified, path, is_dir });
    }
    // Dossiers d'abord à chaque niveau n'est pas nécessaire : le frontend construit l'arbre.
    Ok(out)
}

/// Éléments de `build/` montrés au plus : ce dossier peut être celui d'un autre outil, avec des milliers de fichiers.
const BUILD_SHOWN: usize = 500;

/// Liste du panneau Fichiers : le projet, et le dossier `build/` où vont les PDF exportés (le reste de Typhiv l'ignore :
/// recherche, IA, archives, fichier principal).
pub fn list_shown(root: &Path) -> Result<Vec<Entry>> {
    let mut out = list_tree(root)?;
    for e in WalkDir::new(root.join("build")).sort_by_file_name().into_iter().flatten().take(BUILD_SHOWN) {
        let (path, is_dir) = (to_rel(root, e.path()), e.file_type().is_dir());
        let (size, modified) = if is_dir { (0, 0) } else { size_and_time(&e) };
        out.push(Entry { kind: if is_dir { "dir" } else { kind_of(&path) }, size, modified, path, is_dir });
    }
    Ok(out)
}

/// Dernier changement d'un fichier du projet, en secondes depuis 1970 (0 : dossier vide ou disparu). Un très gros dossier
/// n'est pas lu en entier : la date est alors approximative.
pub fn last_change(root: &Path) -> i64 {
    WalkDir::new(root)
        .min_depth(1)
        .into_iter()
        .filter_entry(|e| !(e.depth() == 1 && IGNORED.contains(&e.file_name().to_string_lossy().as_ref())))
        .take(3000)
        .flatten()
        .filter(|e| e.file_type().is_file())
        .filter_map(|e| e.metadata().ok()?.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .max()
        .unwrap_or(0)
}

/// Dossiers trop généraux pour servir de projet : y ouvrir un fichier ferait lire tout ce qu'ils contiennent.
pub fn too_wide(dir: &Path, wide: &[PathBuf]) -> bool {
    dir.parent().is_none() || wide.iter().any(|w| w == dir)
}

/// Fichier ouvert depuis l'explorateur (double-clic) : dossier du projet et chemin du fichier dedans. Le projet est, dans
/// l'ordre : un projet connu qui contient le fichier (le plus proche), le premier dossier au-dessus qui a l'air d'un projet
/// (`.git`, `.typhive` ou `typst.toml`), sinon le dossier du fichier. `wide` : dossiers jamais choisis par la
/// deuxième règle (dossier personnel, Documents, Bureau…).
pub fn project_of(file: &Path, known: &[PathBuf], wide: &[PathBuf]) -> Option<(PathBuf, String)> {
    if !file.is_file() {
        return None;
    }
    let parent = file.parent()?;
    let mut best: Option<(PathBuf, String)> = None;
    for k in known {
        if let Some(rel) = crate::recycle::inside(k, file) {
            if k.is_dir() && best.as_ref().is_none_or(|(_, r)| rel.len() < r.len()) {
                best = Some((k.clone(), rel));
            }
        }
    }
    if best.is_some() {
        return best;
    }
    let looks = |d: &Path| [".git", ".typhive", "typst.toml"].iter().any(|m| d.join(m).exists());
    let root = parent.ancestors().find(|d| !too_wide(d, wide) && looks(d)).unwrap_or(parent);
    Some((root.to_path_buf(), to_rel(root, file)))
}

pub fn read_text(root: &Path, rel: &str) -> Result<String> {
    let bytes = std::fs::read(resolve(root, rel)?)?;
    String::from_utf8(bytes).map_err(|_| Error::msg(format!("{rel} n'est pas un fichier texte UTF-8")))
}

pub fn read_bytes(root: &Path, rel: &str) -> Result<Vec<u8>> {
    Ok(std::fs::read(resolve(root, rel)?)?)
}

/// Le fichier actuel utilise-t-il des fins de ligne Windows (CRLF) ? On regarde le début seulement.
fn uses_crlf(p: &Path) -> bool {
    use std::io::Read;
    let mut buf = [0u8; 8192];
    let Ok(mut f) = std::fs::File::open(p) else { return false };
    let n = f.read(&mut buf).unwrap_or(0);
    buf[..n].windows(2).any(|w| w == b"\r\n")
}

/// Enregistre un fichier texte sans jamais le laisser à moitié écrit. Si le fichier d'origine utilisait des fins de
/// ligne CRLF (l'éditeur les normalise en LF), elles sont conservées : pas de faux changement ligne par ligne dans Git.
pub fn write_text(root: &Path, rel: &str, content: &str) -> Result<()> {
    let p = user_path(root, rel)?;
    if let Some(parent) = p.parent() {
        std::fs::create_dir_all(parent)?;
    }
    if !content.contains('\r') && content.contains('\n') && uses_crlf(&p) {
        crate::fsx::write_atomic(&p, content.replace('\n', "\r\n").as_bytes())?;
    } else {
        crate::fsx::write_atomic(&p, content.as_bytes())?;
    }
    Ok(())
}

/// Enregistre un fichier binaire sans jamais en écraser un autre : si le nom existe, `-2`, `-3`… est ajouté.
/// Renvoie le chemin relatif finalement utilisé.
pub fn save_new_bytes(root: &Path, rel: &str, bytes: &[u8]) -> Result<String> {
    let rel = rel.trim_start_matches('/');
    let (stem, ext) = match rel.rsplit_once('.') {
        Some((s, e)) if !e.contains('/') => (s.to_string(), format!(".{e}")),
        _ => (rel.to_string(), String::new()),
    };
    let mut candidate = rel.to_string();
    let mut n = 2;
    while user_path(root, &candidate)?.exists() {
        candidate = format!("{stem}-{n}{ext}");
        n += 1;
    }
    let p = resolve(root, &candidate)?;
    if let Some(parent) = p.parent() {
        std::fs::create_dir_all(parent)?;
    }
    // Écrit à côté puis renommé : une coupure de courant ne laisse jamais une image à moitié écrite.
    crate::fsx::write_atomic(&p, bytes)?;
    Ok(candidate)
}

pub fn create_file(root: &Path, rel: &str, content: &str) -> Result<()> {
    let p = user_path(root, rel)?;
    if p.exists() {
        return Err(Error::msg(format!("« {rel} » existe déjà")));
    }
    write_text(root, rel, content)
}

pub fn create_dir(root: &Path, rel: &str) -> Result<()> {
    let p = user_path(root, rel)?;
    if p.exists() {
        return Err(Error::msg(format!("« {rel} » existe déjà")));
    }
    std::fs::create_dir_all(p)?;
    Ok(())
}

/// Chemin réel de `rel` s'il peut être supprimé (mêmes refus que `delete`), sans rien supprimer :
/// l'application s'en sert pour envoyer l'entrée à la corbeille de l'ordinateur.
pub fn deletable(root: &Path, rel: &str) -> Result<PathBuf> {
    let p = resolve(root, rel)?;
    // On raisonne sur le chemin normalisé : « ./.git », « . », « a/.. » ou « .git/ » ne contournent rien.
    let norm = normalize(&rel.replace('\\', "/"));
    if norm.trim_end_matches(['.', ' ']).is_empty() || is_history_path(&norm) {
        return Err(Error::msg("Suppression refusée : le projet lui-même et son historique (.git) ne se suppriment pas d'ici."));
    }
    if std::fs::symlink_metadata(&p).is_err() {
        return Err(Error::msg(format!("« {rel} » n'existe pas")));
    }
    Ok(p)
}

/// Suppression définitive (sans corbeille).
pub fn delete(root: &Path, rel: &str) -> Result<()> {
    let p = deletable(root, rel)?;
    if p.is_dir() {
        std::fs::remove_dir_all(p)?;
    } else {
        std::fs::remove_file(p)?;
    }
    Ok(())
}

/// `a` et `b` désignent-ils la même entrée du disque alors que leurs noms ne diffèrent que par la casse ?
fn same_entry(a: &Path, b: &Path) -> bool {
    let (Some(an), Some(bn)) = (a.file_name(), b.file_name()) else { return false };
    let (an, bn) = (an.to_string_lossy(), bn.to_string_lossy());
    if an == bn || an.to_lowercase() != bn.to_lowercase() || a.parent() != b.parent() {
        return false;
    }
    match (std::fs::canonicalize(a), std::fs::canonicalize(b)) {
        (Ok(x), Ok(y)) => x == y,
        _ => false,
    }
}

/// Chemin de `target` vu depuis le dossier de `from_file` (les deux relatifs à la racine).
fn relative_from(from_file: &str, target: &str) -> String {
    let from_dir: Vec<&str> = from_file.split('/').collect::<Vec<_>>();
    let from_dir = &from_dir[..from_dir.len().saturating_sub(1)];
    let t: Vec<&str> = target.split('/').collect();
    let common = from_dir.iter().zip(t.iter()).take_while(|(a, b)| a == b).count();
    let mut parts: Vec<String> = vec!["..".into(); from_dir.len() - common];
    parts.extend(t[common..].iter().map(|s| s.to_string()));
    parts.join("/")
}

/// Remplace dans `text` toute chaîne entre guillemets qui désigne `old` (en absolu ou relatif au
/// fichier `file`) par la forme équivalente pour `new`. Gère aussi le renommage d'un dossier.
pub fn rewrite_references(text: &str, file: &str, old: &str, new: &str) -> String {
    rewrite_after_rename(text, file, file, None, old, new)
}

/// Chemins entre guillemets d'un fichier `.typ` après le renommage de `old` en `new`. `origin` : où était ce fichier
/// avant le renommage ; `now` : où il est maintenant (ailleurs s'il a été déplacé avec son dossier).
///
/// Chaque chemin est **résolu** (où pointe-t-il vraiment ?) puis réécrit sous la même forme (depuis la racine
/// « /… », relatif, ou « ./… »). Un simple remplacement de texte se trompait sur les chemins qui remontent :
/// « ../../images/x.png » dans un dossier déplacé devenait « ../../nouveau/../images/x.png ».
/// Quand le fichier lui-même a bougé, ses chemins relatifs vers des fichiers existants sont recalculés depuis sa
/// nouvelle place (`root` sert à vérifier qu'ils existent : une phrase entre guillemets n'est pas un chemin).
fn rewrite_after_rename(text: &str, origin: &str, now: &str, root: Option<&Path>, old: &str, new: &str) -> String {
    let (old, new) = (old.trim_matches('/'), new.trim_matches('/'));
    let origin_dir = origin.rsplit_once('/').map(|x| x.0).unwrap_or("");
    let moved_file = origin != now;
    let rewrite = |lit: &str| -> Option<String> {
        if lit.is_empty() || lit.starts_with('@') || lit.contains(['\\', ':', '\t']) || lit.trim() != lit {
            return None;
        }
        let absolute = lit.starts_with('/');
        let target = if absolute { normalize_inside(lit) } else { normalize_inside(&format!("{origin_dir}/{lit}")) }?;
        let after = if target == old {
            new.to_string()
        } else if let Some(rest) = target.strip_prefix(&format!("{old}/")) {
            format!("{new}/{rest}")
        } else {
            target.clone()
        };
        let renamed = after != target;
        if !renamed && (absolute || !moved_file) {
            return None;
        }
        if !renamed && !root.is_some_and(|r| resolve(r, &after).map(|p| p.exists()).unwrap_or(false)) {
            return None;
        }
        let slash = if lit.ends_with('/') && !after.is_empty() { "/" } else { "" };
        if absolute {
            return Some(format!("/{after}{slash}"));
        }
        let r = relative_from(now, &after);
        let dotted = lit.starts_with("./") && !r.starts_with("..");
        Some(format!("{}{r}{slash}", if dotted { "./" } else { "" }))
    };
    // Chaque morceau entre deux guillemets d'une même ligne est un candidat (les morceaux ne se chevauchent pas :
    // un guillemet isolé dans une phrase ne décale rien).
    let mut out = String::with_capacity(text.len());
    for (i, line) in text.split('\n').enumerate() {
        if i > 0 {
            out.push('\n');
        }
        let parts: Vec<&str> = line.split('"').collect();
        for (k, part) in parts.iter().enumerate() {
            if k > 0 {
                out.push('"');
            }
            let inner = k > 0 && k + 1 < parts.len();
            match inner.then(|| rewrite(part)).flatten() {
                Some(r) => out.push_str(&r),
                None => out.push_str(part),
            }
        }
    }
    out
}

/// Comme `normalize`, mais `None` si le chemin sort du projet (plus de « .. » que de dossiers).
fn normalize_inside(path: &str) -> Option<String> {
    let mut parts: Vec<&str> = vec![];
    for p in path.split('/') {
        match p {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            x => parts.push(x),
        }
    }
    Some(parts.join("/"))
}

/// Renomme/déplace un fichier ou un dossier et met à jour les références dans tous les `.typ`.
/// Retourne la liste des fichiers dont le contenu a été réécrit.
pub fn rename(root: &Path, old: &str, new: &str) -> Result<Vec<String>> {
    let new = new.trim_matches('/');
    if new.is_empty() {
        return Err(Error::msg("Nom vide"));
    }
    let from = user_path(root, old)?;
    let to = user_path(root, new)?;
    if !from.exists() {
        return Err(Error::msg(format!("« {old} » n'existe pas")));
    }
    if to != from && to.starts_with(&from) {
        return Err(Error::msg(format!("Impossible de déplacer « {old} » dans lui-même : choisissez un autre dossier.")));
    }
    let case_only = to.exists() && same_entry(&from, &to);
    if to.exists() && !case_only {
        return Err(Error::msg(format!("« {new} » existe déjà")));
    }
    if let Some(parent) = to.parent() {
        std::fs::create_dir_all(parent)?;
    }
    // Fichier principal avant le renommage : celui choisi par l'utilisateur, ou « main.typ » par défaut.
    let main_before = main_file(root);
    if case_only {
        // Windows et macOS : « Logo.png » → « logo.png » désigne le même fichier ; on passe par un nom intermédiaire.
        let tmp = from.with_file_name(format!(".typhive-renommage-{}", std::process::id()));
        std::fs::rename(&from, &tmp)?;
        if let Err(e) = std::fs::rename(&tmp, &to) {
            let _ = std::fs::rename(&tmp, &from);
            return Err(e.into());
        }
    } else {
        std::fs::rename(&from, &to)?;
    }
    // Le fichier principal suit son renommage (ou celui de son dossier) : renommer « main.typ » en « these.typ »
    // ne doit pas faire compiler un autre fichier à sa place.
    let cfg = load_config(root);
    if let Some(m) = main_before.as_deref() {
        let moved = if m == old.trim_matches('/') {
            Some(new.to_string())
        } else {
            m.strip_prefix(&format!("{}/", old.trim_matches('/'))).map(|rest| format!("{new}/{rest}"))
        };
        if let Some(m) = moved {
            save_config(root, &ProjectConfig { main: Some(m), ..cfg })?;
        }
    }
    crate::suggestions::moved(root, old, new);
    crate::progress::moved(root, old, new);
    crate::commons::moved(root, old, new);
    let mut changed = vec![];
    for e in list_tree(root)? {
        if e.is_dir || e.kind != "typst" {
            continue;
        }
        let Ok(text) = read_text(root, &e.path) else { continue };
        // Le fichier a pu lui-même être déplacé : ses références relatives partent de son ancien emplacement.
        let origin = if e.path == new {
            old.to_string()
        } else if let Some(rest) = e.path.strip_prefix(&format!("{new}/")) {
            format!("{old}/{rest}")
        } else {
            e.path.clone()
        };
        let updated = rewrite_after_rename(&text, &origin, &e.path, Some(root), old, new);
        if updated != text {
            write_text(root, &e.path, &updated)?;
            changed.push(e.path);
        }
    }
    Ok(changed)
}

fn normalize(path: &str) -> String {
    let mut parts: Vec<&str> = vec![];
    for p in path.split('/') {
        match p {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            x => parts.push(x),
        }
    }
    parts.join("/")
}

/// Copie des fichiers ou dossiers externes (bureau, etc.) dans le projet, sans écraser l'existant.
/// Image ou PDF remplacé : son chemin (l'extension suit le nouveau fichier) et les fichiers Typst mis à jour.
#[derive(Debug, Serialize)]
pub struct Replaced {
    pub path: String,
    pub changed: Vec<String>,
}

/// Met le contenu de `source` à la place de l'image ou du PDF `rel` : même dossier, même nom. Si le format change
/// (png → jpg), l'extension suit et les références du code aussi : Typst lit le format dans l'extension.
/// `discard` fait disparaître l'ancien fichier (corbeille) ; s'il refuse, rien n'est changé.
pub fn replace_file(root: &Path, rel: &str, source: &Path, discard: impl FnOnce(&Path) -> Result<()>) -> Result<Replaced> {
    let rel = normalize(&rel.replace('\\', "/"));
    let old = user_path(root, &rel)?;
    if !old.is_file() {
        return Err(Error::msg(format!("« {rel} » n'existe pas")));
    }
    let picture = |p: &str| matches!(kind_of(p), "image" | "pdf");
    if !picture(&rel) || !picture(&source.to_string_lossy()) {
        return Err(Error::msg("Choisissez une image (PNG, JPG, GIF, SVG, WebP) ou un PDF."));
    }
    if matches!((std::fs::canonicalize(&old), std::fs::canonicalize(source)), (Ok(a), Ok(b)) if a == b) {
        return Err(Error::msg("C'est déjà ce fichier : choisissez-en un autre."));
    }
    let ext = |p: &Path| p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let same_format = |a: &str, b: &str| a == b || (matches!(a, "jpg" | "jpeg") && matches!(b, "jpg" | "jpeg"));
    let new_ext = ext(source);
    let path = if same_format(&ext(&old), &new_ext) { rel.clone() } else { format!("{}.{new_ext}", rel.rsplit_once('.').map_or(rel.as_str(), |(stem, _)| stem)) };
    if path != rel && user_path(root, &path)?.exists() {
        return Err(Error::msg(format!("« {path} » existe déjà")));
    }
    // Le nouveau contenu est lu et écrit à côté avant de toucher à l'ancien : fichier illisible ou disque plein, rien n'est perdu.
    let bytes = std::fs::read(source)?;
    if bytes.is_empty() {
        return Err(Error::msg("Ce fichier est vide : choisissez-en un autre."));
    }
    let tmp = old.with_file_name(format!(".typhive-remplacement-{}", std::process::id()));
    if let Err(e) = std::fs::write(&tmp, &bytes).map_err(Error::from).and_then(|_| discard(&old)) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    if std::fs::rename(&tmp, &old).is_err() {
        let _ = std::fs::remove_file(&tmp);
        crate::fsx::write_atomic(&old, &bytes)?;
    }
    let changed = if path == rel { vec![] } else { rename(root, &rel, &path)? };
    Ok(Replaced { path, changed })
}

pub fn import_paths(root: &Path, dest_dir: &str, sources: &[PathBuf]) -> Result<Vec<String>> {
    let dest = resolve(root, dest_dir)?;
    std::fs::create_dir_all(&dest)?;
    let mut created = vec![];
    let dest_real = std::fs::canonicalize(&dest).unwrap_or_else(|_| dest.clone());
    for src in sources {
        let name = src.file_name().ok_or_else(|| Error::msg("Nom de fichier invalide"))?;
        // Copier « chapitres » dans « chapitres » (ou plus bas) recopierait sans fin ce qu'on vient de copier.
        if src.is_dir() && std::fs::canonicalize(src).map(|s| dest_real.starts_with(&s)).unwrap_or(false) {
            return Err(Error::msg(format!(
                "Impossible de copier le dossier « {} » dans lui-même : choisissez un autre dossier de destination.",
                name.to_string_lossy()
            )));
        }
        let target = unique_path(&dest.join(name));
        if src.is_dir() {
            for e in WalkDir::new(src) {
                let e = e.map_err(|e| Error::msg(e.to_string()))?;
                let rel = e.path().strip_prefix(src).unwrap();
                let t = target.join(rel);
                if e.file_type().is_dir() {
                    std::fs::create_dir_all(&t)?;
                } else {
                    if let Some(p) = t.parent() {
                        std::fs::create_dir_all(p)?;
                    }
                    std::fs::copy(e.path(), &t)?;
                    created.push(to_rel(root, &t));
                }
            }
        } else {
            std::fs::copy(src, &target)?;
            created.push(to_rel(root, &target));
        }
    }
    Ok(created)
}

fn unique_path(p: &Path) -> PathBuf {
    if !p.exists() {
        return p.to_path_buf();
    }
    let stem = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let ext = p.extension().map(|s| format!(".{}", s.to_string_lossy())).unwrap_or_default();
    for i in 1.. {
        let c = p.with_file_name(format!("{stem} ({i}){ext}"));
        if !c.exists() {
            return c;
        }
    }
    unreachable!()
}

pub fn load_config(root: &Path) -> ProjectConfig {
    std::fs::read_to_string(root.join(".typhive/project.json"))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save_config(root: &Path, cfg: &ProjectConfig) -> Result<()> {
    std::fs::create_dir_all(root.join(".typhive"))?;
    std::fs::write(root.join(".typhive/project.json"), serde_json::to_string_pretty(cfg)?)?;
    Ok(())
}

/// Fichier principal : celui choisi par l'utilisateur, sinon `main.typ`, sinon le premier `.typ`.
pub fn main_file(root: &Path) -> Option<String> {
    let cfg = load_config(root);
    if let Some(m) = cfg.main {
        if root.join(&m).is_file() {
            return Some(m);
        }
    }
    if root.join("main.typ").is_file() {
        return Some("main.typ".into());
    }
    list_tree(root)
        .ok()?
        .into_iter()
        .find(|e| e.kind == "typst")
        .map(|e| e.path)
}

pub fn set_main_file(root: &Path, rel: &str) -> Result<()> {
    if !resolve(root, rel)?.is_file() {
        return Err(Error::msg(format!("« {rel} » n'existe pas")));
    }
    save_config(root, &ProjectConfig { main: Some(rel.to_string()), ..load_config(root) })
}

/// Nom de dossier valable sur tous les systèmes à partir du nom de projet choisi.
/// Windows refuse `< > : " / \ | ? *`, les noms finissant par un point ou une espace et les noms réservés (`CON`, `NUL`,
/// `COM1`…) : ces caractères deviennent `-`. Le nom complet reste utilisé tel quel dans le document (titre).
/// La règle est la même partout, pour qu'un projet créé sur Mac ou Linux puisse être cloné sous Windows.
pub fn folder_name(name: &str) -> Result<String> {
    // Une barre oblique désignerait un sous-dossier : c'est refusé plutôt que deviné.
    if name.contains(['/', '\\']) {
        return Err(Error::msg("Nom de projet invalide : pas de / ni de \\ dans le nom."));
    }
    let cleaned: String = name.trim().chars().map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '-' } else { c }).collect();
    let mut cleaned = cleaned.trim_end_matches(['.', ' ']).trim().to_string();
    if cleaned.is_empty() || cleaned.chars().all(|c| c == '-' || c == '.') {
        return Err(Error::msg("Nom de projet invalide"));
    }
    let stem = cleaned.split('.').next().unwrap_or("").trim().to_ascii_uppercase();
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && stem.as_bytes()[3].is_ascii_digit());
    if reserved {
        let at = cleaned.find('.').unwrap_or(cleaned.len());
        cleaned.insert(at, '_');
    }
    Ok(cleaned)
}

/// Dossier du nouveau projet `name` dans `parent` : nom rendu sûr, et refus s'il existe déjà.
pub fn new_project_dir(parent: &Path, name: &str) -> Result<PathBuf> {
    let folder = folder_name(name)?;
    let root = parent.join(&folder);
    if root.exists() {
        return Err(Error::msg(format!("Le dossier « {folder} » existe déjà")));
    }
    Ok(root)
}

/// Crée un nouveau projet prêt à l'emploi (dossier, main.typ, .gitignore), en français.
pub fn create_project(parent: &Path, name: &str) -> Result<PathBuf> {
    create_project_in(parent, name, "fr")
}

/// Le même, avec sa première phrase et la langue du document dans la langue de l'interface.
pub fn create_project_in(parent: &Path, name: &str, lang: &str) -> Result<PathBuf> {
    let (lang, start) = match lang {
        "en" => ("en", "Start writing here."),
        "de" => ("de", "Beginnen Sie hier zu schreiben."),
        _ => ("fr", "Commencez à écrire ici."),
    };
    let name = name.trim();
    let root = new_project_dir(parent, name)?;
    std::fs::create_dir_all(root.join("assets"))?;
    std::fs::write(
        root.join("main.typ"),
        format!(
            "#set page(paper: \"a4\", margin: 2.2cm)\n#set text(font: \"Libertinus Serif\", lang: \"{lang}\")\n\n= {}\n\n{start}\n",
            typst_markup_escape(name)
        ),
    )?;
    std::fs::write(root.join(".gitignore"), "build/\n.typhive/cache/\n")?;
    Ok(root)
}

/// Nouveau projet dans `parent` à partir d'un fichier Typst : il y est copié sous le nom `main.typ`, l'original ne bouge pas.
/// Le nom est déjà pris : « Lettre 2 », « Lettre 3 »…
pub fn project_from_file(parent: &Path, file: &Path) -> Result<PathBuf> {
    let stem = file.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let text = std::fs::read(file)?;
    let root = (1..1000)
        .map(|n| if n == 1 { stem.clone() } else { format!("{stem} {n}") })
        .find_map(|name| match folder_name(&name) {
            Ok(f) if parent.join(&f).exists() => None,
            r => Some(r.map(|f| parent.join(f))),
        })
        .ok_or_else(|| Error::msg("Nom de projet invalide"))??;
    std::fs::create_dir_all(root.join("assets"))?;
    std::fs::write(root.join("main.typ"), text)?;
    std::fs::write(root.join(".gitignore"), "build/\n.typhive/cache/\n")?;
    Ok(root)
}

/// Texte sûr à placer tel quel dans du contenu Typst : « Prix $5 » ou « Cours @maths » ne doivent pas être lus comme du code.
pub fn typst_markup_escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 4);
    // Début du texte (espaces mis à part) : un modèle peut placer le nom seul sur sa ligne, où « = », « - », « + »
    // et « 1. » feraient un titre ou une liste. Ailleurs ils restent tels quels (« Jean-Pierre », « v1.2 »).
    let mut start = true;
    let mut digits = false;
    for c in text.chars() {
        let c = if matches!(c, '\n' | '\r' | '\t') { ' ' } else { c };
        let lead = (start && matches!(c, '=' | '-' | '+')) || (digits && c == '.');
        if lead || matches!(c, '\\' | '#' | '$' | '@' | '*' | '_' | '`' | '<' | '>' | '[' | ']' | '~' | '/') {
            out.push('\\');
        }
        out.push(c);
        if c != ' ' {
            digits = (start || digits) && c.is_ascii_digit();
            start = false;
        }
    }
    out
}

/// Texte sûr à placer entre guillemets dans du code Typst : `"…"`.
pub fn typst_string_escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 2);
    for c in text.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' | '\r' | '\t' => out.push(' '),
            c => out.push(c),
        }
    }
    out
}

// ───────────────────────── Recherche / remplacement ─────────────────────────

/// Minuscules caractère par caractère, avec pour chaque octet du résultat l'octet de départ du caractère d'origine.
/// Ainsi `Å` (U+212B), `K` (U+212A), `İ`… dont la minuscule n'a pas la même longueur ne faussent plus les positions.
fn fold(text: &str) -> (String, Vec<usize>) {
    let mut s = String::with_capacity(text.len());
    let mut map = Vec::with_capacity(text.len());
    for (i, c) in text.char_indices() {
        for l in c.to_lowercase() {
            let before = s.len();
            s.push(l);
            map.extend(std::iter::repeat(i).take(s.len() - before));
        }
    }
    (s, map)
}

/// Positions (en octets du texte d'origine) de toutes les occurrences de `query`, sans tenir compte de la casse.
pub fn find_ci(text: &str, query: &str) -> Vec<(usize, usize)> {
    if query.is_empty() {
        return vec![];
    }
    let (hay, map) = fold(text);
    let (q, _) = fold(query);
    if q.is_empty() {
        return vec![];
    }
    let mut out = vec![];
    let mut from = 0;
    while let Some(f) = hay[from..].find(&q) {
        let s = from + f;
        let e = s + q.len();
        // Une occurrence ne peut ni commencer ni finir au milieu de la minuscule d'un même caractère.
        let ok_start = s == 0 || map[s] != map[s - 1];
        let ok_end = e >= hay.len() || map[e] != map[e - 1];
        if ok_start && ok_end {
            let end = if e >= hay.len() { text.len() } else { map[e] };
            out.push((map[s], end));
            from = e;
        } else {
            from = s + hay[s..].chars().next().map(|c| c.len_utf8()).unwrap_or(1);
        }
    }
    out
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Hit {
    pub path: String,
    /// À partir de 1
    pub line: usize,
    pub column: usize,
    pub text: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SearchOptions {
    pub query: String,
    #[serde(default)]
    pub case_sensitive: bool,
    /// Restreint à ces fichiers (chemins relatifs) ; vide = tout le projet.
    #[serde(default)]
    pub only: Vec<String>,
}

fn text_files(root: &Path, only: &[String]) -> Result<Vec<String>> {
    let set: BTreeSet<&String> = only.iter().collect();
    Ok(list_tree(root)?
        .into_iter()
        .filter(|e| !e.is_dir && e.kind != "image" && e.kind != "pdf" && e.size < 2_000_000)
        .filter(|e| set.is_empty() || set.contains(&e.path))
        .map(|e| e.path)
        .collect())
}

pub fn search(root: &Path, opts: &SearchOptions) -> Result<Vec<Hit>> {
    if opts.query.is_empty() {
        return Ok(vec![]);
    }
    let mut hits = vec![];
    for path in text_files(root, &opts.only)? {
        let Ok(text) = read_text(root, &path) else { continue };
        for (i, line) in text.lines().enumerate() {
            let found: Vec<(usize, usize)> = if opts.case_sensitive {
                line.match_indices(&opts.query).map(|(s, m)| (s, s + m.len())).collect()
            } else {
                find_ci(line, &opts.query)
            };
            for (start, _) in found {
                hits.push(Hit {
                    path: path.clone(),
                    line: i + 1,
                    column: line[..start].chars().count() + 1,
                    text: line.trim().chars().take(200).collect(),
                });
            }
        }
    }
    Ok(hits)
}

/// Remplace toutes les occurrences. Retourne le nombre de remplacements par fichier modifié.
pub fn replace_all(root: &Path, opts: &SearchOptions, with: &str) -> Result<Vec<(String, usize)>> {
    if opts.query.is_empty() {
        return Ok(vec![]);
    }
    let mut done = vec![];
    for path in text_files(root, &opts.only)? {
        let Ok(text) = read_text(root, &path) else { continue };
        let (new, n) = replace_in(&text, &opts.query, with, opts.case_sensitive);
        if n > 0 {
            write_text(root, &path, &new)?;
            done.push((path, n));
        }
    }
    Ok(done)
}

pub fn replace_in(text: &str, query: &str, with: &str, case_sensitive: bool) -> (String, usize) {
    if query.is_empty() {
        return (text.to_string(), 0);
    }
    if case_sensitive {
        let n = text.matches(query).count();
        return (text.replace(query, with), n);
    }
    let found = find_ci(text, query);
    let mut out = String::with_capacity(text.len());
    let mut last = 0;
    for &(s, e) in &found {
        out.push_str(&text[last..s]);
        out.push_str(with);
        last = e;
    }
    out.push_str(&text[last..]);
    (out, found.len())
}

// ───────────────────────── Plan du document ─────────────────────────

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Heading {
    pub level: usize,
    pub title: String,
    pub line: usize,
}

/// Titre du plan d'un document complet : il indique de quel fichier il vient.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct DocHeading {
    pub file: String,
    pub level: usize,
    pub title: String,
    pub line: usize,
}

/// Plan du document entier : les titres de `main`, et à l'endroit de chaque `#include "x.typ"` ceux du fichier inclus.
/// `overrides` : textes non enregistrés (fichier → contenu).
pub fn outline_document(root: &Path, main: &str, overrides: &std::collections::HashMap<String, String>) -> Vec<DocHeading> {
    use typst_syntax::{parse, LinkedNode, SyntaxKind};
    fn walk(root: &Path, file: &str, ov: &std::collections::HashMap<String, String>, depth: usize, seen: &mut Vec<String>, out: &mut Vec<DocHeading>) {
        if depth > 12 || seen.iter().any(|f| f == file) {
            return;
        }
        let text = match ov.get(file) {
            Some(t) => t.clone(),
            None => match resolve(root, file).ok().and_then(|p| std::fs::read_to_string(p).ok()) {
                Some(t) => t,
                None => return,
            },
        };
        seen.push(file.to_string());
        let tree = parse(&text);
        fn rec(n: &LinkedNode, text: &str, root: &Path, file: &str, ov: &std::collections::HashMap<String, String>, depth: usize, seen: &mut Vec<String>, out: &mut Vec<DocHeading>) {
            match n.kind() {
                SyntaxKind::Heading => {
                    let src = &text[n.range()];
                    let level = src.chars().take_while(|c| *c == '=').count();
                    let title = src[level..].trim().lines().next().unwrap_or("").trim().to_string();
                    if level > 0 && !title.is_empty() {
                        out.push(DocHeading { file: file.to_string(), level, title, line: text[..n.offset()].matches('\n').count() + 1 });
                    }
                    return;
                }
                SyntaxKind::ModuleInclude => {
                    let target = n.children().find(|c| c.kind() == SyntaxKind::Str).map(|c| text[c.range()].trim_matches('"').to_string());
                    if let Some(t) = target {
                        if !t.starts_with('@') {
                            let dir = file.rsplit_once('/').map(|x| x.0).unwrap_or("");
                            let path = if let Some(r) = t.strip_prefix('/') { normalize(r) } else { normalize(&format!("{dir}/{t}")) };
                            walk(root, &path, ov, depth + 1, seen, out);
                        }
                    }
                    return;
                }
                _ => {}
            }
            for c in n.children() {
                rec(&c, text, root, file, ov, depth, seen, out);
            }
        }
        rec(&LinkedNode::new(&tree), &text, root, file, ov, depth, seen, out);
        seen.pop();
    }
    let mut out = vec![];
    walk(root, main, overrides, 0, &mut vec![], &mut out);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn un_fichier_change_ailleurs_se_reconnait_meme_a_taille_egale() {
        let d = tempfile::tempdir().unwrap();
        std::fs::create_dir(d.path().join("sous")).unwrap();
        std::fs::write(d.path().join("sous/a.typ"), "deux").unwrap();
        let read = || list_tree(d.path()).unwrap().into_iter().find(|e| e.path == "sous/a.typ").unwrap();
        let (one, same) = (read(), read());
        assert!(one.modified > 1_600_000_000_000, "millisecondes : {}", one.modified);
        assert_eq!((one.size, one.modified), (same.size, same.modified));
        std::thread::sleep(std::time::Duration::from_millis(30));
        std::fs::write(d.path().join("sous/a.typ"), "DEUX").unwrap();
        let two = read();
        assert_eq!(two.size, one.size);
        assert!(two.modified > one.modified);
        assert!(list_shown(d.path()).unwrap().iter().any(|e| e.path == "sous/a.typ" && e.modified == two.modified));
    }

    #[test]
    fn a_picture_is_replaced_under_the_same_name() {
        let (d, src) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let r = d.path();
        std::fs::create_dir_all(r.join("figures")).unwrap();
        std::fs::write(r.join("figures/a.png"), "ancien").unwrap();
        std::fs::write(r.join("main.typ"), "#image(\"figures/a.png\")").unwrap();
        for (n, c) in [("x.PNG", "png"), ("x.jpg", "jpg"), ("x.JPEG", "jpeg"), ("x.pdf", "pdf"), ("vide.png", ""), ("x.txt", "t")] {
            std::fs::write(src.path().join(n), c).unwrap();
        }
        let gone = |p: &Path| -> Result<()> { Ok(std::fs::remove_file(p)?) };
        let read = |p: &str| std::fs::read_to_string(r.join(p)).unwrap();
        let x = replace_file(r, "figures/a.png", &src.path().join("x.PNG"), gone).unwrap();
        assert_eq!((x.path.as_str(), x.changed.len(), read("figures/a.png").as_str()), ("figures/a.png", 0, "png"));
        // Refus : l'ancien reste, aucun fichier temporaire ne traîne.
        assert!(replace_file(r, "figures/a.png", &src.path().join("x.pdf"), |_| Err(Error::msg("non"))).is_err());
        for bad in ["vide.png", "x.txt", "absent.png"] {
            assert!(replace_file(r, "figures/a.png", &src.path().join(bad), gone).is_err(), "{bad}");
        }
        assert!(replace_file(r, "figures/a.png", &r.join("figures/a.png"), gone).is_err());
        assert!(replace_file(r, "main.typ", &src.path().join("x.pdf"), gone).is_err());
        assert!(replace_file(r, "../a.png", &src.path().join("x.PNG"), gone).is_err());
        assert_eq!(read("figures/a.png"), "png");
        assert_eq!(std::fs::read_dir(r.join("figures")).unwrap().count(), 1);
        // Autre format : l'extension suit, dans le code aussi ; jpg et jpeg sont le même format.
        let x = replace_file(r, "figures/a.png", &src.path().join("x.jpg"), gone).unwrap();
        assert_eq!((x.path.as_str(), x.changed), ("figures/a.jpg", vec!["main.typ".to_string()]));
        assert_eq!(read("main.typ"), "#image(\"figures/a.jpg\")");
        assert_eq!(replace_file(r, "figures/a.jpg", &src.path().join("x.JPEG"), gone).unwrap().path, "figures/a.jpg");
        // Le nouveau nom est déjà pris : refusé, rien ne change.
        std::fs::write(r.join("figures/a.pdf"), "autre").unwrap();
        assert!(replace_file(r, "figures/a.jpg", &src.path().join("x.pdf"), gone).is_err());
        assert_eq!((read("figures/a.jpg").as_str(), read("figures/a.pdf").as_str()), ("jpeg", "autre"));
    }

    fn tmp() -> tempfile::TempDir {
        let d = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(d.path().join("chapitres")).unwrap();
        std::fs::create_dir_all(d.path().join("assets")).unwrap();
        std::fs::write(d.path().join("assets/schema.png"), b"png").unwrap();
        std::fs::write(
            d.path().join("main.typ"),
            "#include \"chapitres/intro.typ\"\n#image(\"assets/schema.png\")\n#image(\"/assets/schema.png\")\n",
        )
        .unwrap();
        std::fs::write(
            d.path().join("chapitres/intro.typ"),
            "= Intro\n#image(\"../assets/schema.png\")\n",
        )
        .unwrap();
        d
    }

    #[test]
    fn rejects_path_escape() {
        assert!(resolve(Path::new("/tmp/x"), "../etc/passwd").is_err());
        assert!(resolve(Path::new("/tmp/x"), "a/../../b").is_err());
        assert!(resolve(Path::new("/tmp/x"), "a/b.typ").is_ok());
    }

    #[test]
    fn rename_file_updates_all_reference_forms() {
        let d = tmp();
        let changed = rename(d.path(), "assets/schema.png", "assets/figure.png").unwrap();
        assert_eq!(changed.len(), 2);
        let main = read_text(d.path(), "main.typ").unwrap();
        assert!(main.contains("\"assets/figure.png\""));
        assert!(main.contains("\"/assets/figure.png\""));
        let intro = read_text(d.path(), "chapitres/intro.typ").unwrap();
        assert!(intro.contains("\"../assets/figure.png\""), "{intro}");
        assert!(d.path().join("assets/figure.png").exists());
    }

    #[test]
    fn rename_folder_updates_references_inside() {
        let d = tmp();
        rename(d.path(), "assets", "images").unwrap();
        let main = read_text(d.path(), "main.typ").unwrap();
        assert!(main.contains("\"images/schema.png\""), "{main}");
        let intro = read_text(d.path(), "chapitres/intro.typ").unwrap();
        assert!(intro.contains("\"../images/schema.png\""), "{intro}");
    }

    #[test]
    fn moving_a_typ_file_rebases_its_own_relative_references() {
        let d = tmp();
        rename(d.path(), "chapitres/intro.typ", "intro.typ").unwrap();
        let intro = read_text(d.path(), "intro.typ").unwrap();
        assert!(intro.contains("\"assets/schema.png\""), "{intro}");
        let main = read_text(d.path(), "main.typ").unwrap();
        assert!(main.contains("#include \"intro.typ\""), "{main}");
    }

    #[test]
    fn rename_refuses_to_overwrite() {
        let d = tmp();
        assert!(rename(d.path(), "main.typ", "chapitres/intro.typ").is_err());
    }

    #[test]
    fn imports_without_overwriting() {
        let d = tmp();
        let src = tempfile::tempdir().unwrap();
        std::fs::write(src.path().join("photo.png"), b"1").unwrap();
        std::fs::create_dir_all(src.path().join("dossier/sous")).unwrap();
        std::fs::write(src.path().join("dossier/sous/a.pdf"), b"%PDF").unwrap();
        let a = import_paths(d.path(), "assets", &[src.path().join("photo.png")]).unwrap();
        let b = import_paths(d.path(), "assets", &[src.path().join("photo.png"), src.path().join("dossier")]).unwrap();
        assert_eq!(a, vec!["assets/photo.png"]);
        assert_eq!(b, vec!["assets/photo (1).png", "assets/dossier/sous/a.pdf"]);
    }

    #[test]
    fn tree_hides_git_and_classifies() {
        let d = tmp();
        std::fs::create_dir_all(d.path().join(".git")).unwrap();
        std::fs::write(d.path().join(".git/HEAD"), "x").unwrap();
        let t = list_tree(d.path()).unwrap();
        assert!(t.iter().all(|e| !e.path.starts_with(".git")));
        assert_eq!(t.iter().find(|e| e.path == "assets/schema.png").unwrap().kind, "image");
        assert_eq!(t.iter().find(|e| e.path == "main.typ").unwrap().kind, "typst");
    }

    #[test]
    fn a_folder_made_elsewhere_is_listed_even_empty_and_a_missing_project_is_an_error() {
        let d = tmp();
        std::fs::create_dir_all(d.path().join("nouveau/vide")).unwrap();
        let t = list_tree(d.path()).unwrap();
        for p in ["nouveau", "nouveau/vide"] {
            assert!(t.iter().any(|e| e.path == p && e.is_dir), "{p}");
        }
        // Projet disparu (clé USB retirée) : une erreur, jamais une liste vide.
        assert!(list_tree(&d.path().join("absent")).is_err());
    }

    #[test]
    fn the_files_panel_shows_exported_pdfs_and_nothing_else_uses_them() {
        let d = tmp();
        assert!(list_shown(d.path()).unwrap().iter().all(|e| !e.path.starts_with("build")), "pas encore d'export");
        std::fs::create_dir_all(d.path().join("build/images")).unwrap();
        std::fs::write(d.path().join("build/main.pdf"), "12345").unwrap();
        std::fs::write(d.path().join("build/images/p1.png"), "x").unwrap();
        let shown = list_shown(d.path()).unwrap();
        let find = |p: &str| shown.iter().find(|e| e.path == p).unwrap_or_else(|| panic!("{p}"));
        assert!(find("build").is_dir && find("build/images").is_dir);
        assert_eq!((find("build/main.pdf").kind, find("build/main.pdf").size), ("pdf", 5));
        assert_eq!(find("build/images/p1.png").kind, "image");
        assert!(list_tree(d.path()).unwrap().iter().all(|e| !e.path.starts_with("build")));
        assert!(shown.iter().all(|e| !e.path.starts_with(".git")));
        for i in 0..700 {
            std::fs::write(d.path().join(format!("build/{i}.o")), "").unwrap();
        }
        assert_eq!(list_shown(d.path()).unwrap().iter().filter(|e| e.path.starts_with("build")).count(), BUILD_SHOWN);
    }

    #[cfg(unix)]
    #[test]
    fn one_unreadable_folder_does_not_hide_the_others() {
        use std::os::unix::fs::PermissionsExt;
        let d = tmp();
        let shut = d.path().join("ferme");
        std::fs::create_dir_all(shut.join("x")).unwrap();
        std::fs::set_permissions(&shut, std::fs::Permissions::from_mode(0o000)).unwrap();
        let t = list_tree(d.path());
        std::fs::set_permissions(&shut, std::fs::Permissions::from_mode(0o755)).unwrap();
        assert!(t.unwrap().iter().any(|e| e.path == "main.typ"));
    }

    #[test]
    fn main_file_detection_and_override() {
        let d = tmp();
        assert_eq!(main_file(d.path()).as_deref(), Some("main.typ"));
        set_main_file(d.path(), "chapitres/intro.typ").unwrap();
        assert_eq!(main_file(d.path()).as_deref(), Some("chapitres/intro.typ"));
        assert!(set_main_file(d.path(), "nope.typ").is_err());
    }

    #[test]
    fn search_and_replace() {
        let d = tmp();
        let o = SearchOptions { query: "SCHEMA".into(), case_sensitive: false, only: vec![] };
        assert_eq!(search(d.path(), &o).unwrap().len(), 3);
        let o2 = SearchOptions { query: "SCHEMA".into(), case_sensitive: true, only: vec![] };
        assert!(search(d.path(), &o2).unwrap().is_empty());
        let done = replace_all(d.path(), &o, "figure").unwrap();
        assert_eq!(done.iter().map(|x| x.1).sum::<usize>(), 3);
        assert!(read_text(d.path(), "main.typ").unwrap().contains("figure.png"));
        assert_eq!(replace_in("Abc abc", "ABC", "x", false), ("x x".into(), 2));
    }

    #[test]
    fn creates_project_with_template() {
        let d = tempfile::tempdir().unwrap();
        let p = create_project(d.path(), "Mon rapport").unwrap();
        assert!(p.join("main.typ").exists() && p.join(".gitignore").exists());
        assert!(create_project(d.path(), "Mon rapport").is_err());
        assert!(create_project(d.path(), "../x").is_err());
    }
}

/// Renomme une étiquette `<ancien>` et toutes ses références `@ancien` dans les fichiers .typ du projet.
/// Renvoie les fichiers modifiés. Refuse un nom invalide ou déjà utilisé.
pub fn rename_label(root: &Path, old: &str, new: &str) -> Result<Vec<String>> {
    use typst_syntax::{parse, LinkedNode, SyntaxKind};
    // Une lettre ou _ au début (« @:a » ou « @-a » ne sont pas des références) ; un point ou deux-points final n'appartient
    // pas à la référence : « @fin. » se lit « @fin » suivi d'un point.
    let valid = |n: &str| {
        !n.is_empty()
            && n.chars().all(|c| c.is_alphanumeric() || matches!(c, '_' | '-' | ':' | '.'))
            && n.starts_with(|c: char| c.is_alphabetic() || c == '_')
            && !n.ends_with(['.', ':'])
    };
    if !valid(new) {
        return Err(Error::msg("Nom d'étiquette invalide : commencez par une lettre, puis lettres, chiffres, - _ : ou . (ni . ni : à la fin)"));
    }
    if old == new {
        return Ok(vec![]);
    }
    fn collect(src: &str, node: &LinkedNode, old: &str, out: &mut Vec<(std::ops::Range<usize>, bool)>, found_new: &mut bool, new: &str) {
        match node.kind() {
            SyntaxKind::Label => {
                let t = &src[node.range()];
                if t.trim_start_matches('<').trim_end_matches('>') == old {
                    out.push((node.range(), true));
                } else if t.trim_start_matches('<').trim_end_matches('>') == new {
                    *found_new = true;
                }
            }
            SyntaxKind::RefMarker => {
                let name = src[node.range()].trim_start_matches('@');
                if name == old {
                    out.push((node.range(), false));
                }
            }
            _ => {}
        }
        for c in node.children() {
            collect(src, &c, old, out, found_new, new);
        }
    }
    let mut files = Vec::new();
    let mut edits: Vec<(PathBuf, String, Vec<(std::ops::Range<usize>, bool)>)> = Vec::new();
    for e in WalkDir::new(root).into_iter().filter_entry(|e| !crate::tools::is_skipped(e.path().strip_prefix(root).unwrap_or(e.path()), false)).flatten() {
        if !e.file_type().is_file() || e.path().extension().and_then(|x| x.to_str()) != Some("typ") {
            continue;
        }
        let Ok(text) = std::fs::read_to_string(e.path()) else { continue };
        let tree = parse(&text);
        let mut hits = Vec::new();
        let mut found_new = false;
        collect(&text, &LinkedNode::new(&tree), old, &mut hits, &mut found_new, new);
        if found_new {
            return Err(Error::msg(format!("L'étiquette <{new}> existe déjà.")));
        }
        if !hits.is_empty() {
            edits.push((e.path().to_path_buf(), text, hits));
        }
    }
    for (path, text, mut hits) in edits {
        hits.sort_by_key(|(r, _)| std::cmp::Reverse(r.start));
        let mut out = text;
        for (r, is_label) in hits {
            out.replace_range(r, &if is_label { format!("<{new}>") } else { format!("@{new}") });
        }
        std::fs::write(&path, out)?;
        files.push(path.strip_prefix(root).unwrap_or(&path).to_string_lossy().replace('\\', "/"));
    }
    Ok(files)
}

/// Renomme une fonction ou une variable du projet (`#let nom…`) partout : chaque utilisation dans le code, l'écriture
/// `#nom` dans le texte et `nom` dans les formules. Le texte ordinaire qui contient le même mot n'est jamais touché
/// (on suit l'analyseur de Typst). Refusé si `old` n'est défini nulle part dans le projet ou si `new` y existe déjà.
pub fn rename_symbol(root: &Path, old: &str, new: &str) -> Result<Vec<String>> {
    use typst_syntax::{ast, parse, LinkedNode, SyntaxKind};
    let ident = |n: &str| {
        let mut c = n.chars();
        c.next().is_some_and(|f| f.is_alphabetic() || f == '_') && c.all(|x| x.is_alphanumeric() || x == '_' || x == '-') && !n.ends_with('-')
    };
    const KEYWORDS: &[&str] = &["let", "set", "show", "if", "else", "for", "in", "while", "break", "continue", "return", "import", "include", "context", "none", "auto", "true", "false", "not", "and", "or", "as"];
    if !ident(new) || KEYWORDS.contains(&new) {
        return Err(Error::msg("Nom invalide : commencez par une lettre, puis lettres, chiffres, - ou _ (sans espace)."));
    }
    if old == new {
        return Ok(vec![]);
    }
    /// Noms définis par `#let` (fonctions et variables) dans un fichier.
    fn defined(node: &LinkedNode, out: &mut Vec<String>) {
        if let Some(b) = node.cast::<ast::LetBinding>() {
            match b.kind() {
                ast::LetBindingKind::Closure(id) => out.push(id.get().to_string()),
                ast::LetBindingKind::Normal(ast::Pattern::Normal(ast::Expr::Ident(id))) => out.push(id.get().to_string()),
                _ => {}
            }
        }
        for c in node.children() {
            defined(&c, out);
        }
    }
    fn uses(node: &LinkedNode, old: &str, out: &mut Vec<std::ops::Range<usize>>) {
        let name = node.cast::<ast::Ident>().map(|i| i.get().clone()).or_else(|| node.cast::<ast::MathIdent>().map(|i| i.get().clone()));
        if name.as_deref() == Some(old) {
            // `x.old` : un champ d'autre chose (ex. `calc.old`), pas notre nom. `(old: 1)` : un nom d'argument.
            let field = node.parent().is_some_and(|p| p.kind() == SyntaxKind::FieldAccess && node.index() > 0);
            let named_arg = node.parent().is_some_and(|p| p.kind() == SyntaxKind::Named && node.index() == 0);
            if !field && !named_arg {
                out.push(node.range());
            }
        }
        for c in node.children() {
            uses(&c, old, out);
        }
    }
    let mut files_text = Vec::new();
    let (mut has_old, mut has_new) = (false, false);
    for e in WalkDir::new(root).into_iter().filter_entry(|e| !crate::tools::is_skipped(e.path().strip_prefix(root).unwrap_or(e.path()), false)).flatten() {
        if !e.file_type().is_file() || e.path().extension().and_then(|x| x.to_str()) != Some("typ") {
            continue;
        }
        let Ok(text) = std::fs::read_to_string(e.path()) else { continue };
        let tree = parse(&text);
        let mut names = vec![];
        defined(&LinkedNode::new(&tree), &mut names);
        has_old |= names.iter().any(|n| n == old);
        has_new |= names.iter().any(|n| n == new);
        let mut hits = vec![];
        uses(&LinkedNode::new(&tree), old, &mut hits);
        if !hits.is_empty() {
            files_text.push((e.path().to_path_buf(), text, hits));
        }
    }
    if !has_old {
        return Err(Error::msg(format!("« {old} » n'est pas défini dans ce projet (#let) : seuls vos propres noms peuvent être renommés.")));
    }
    if has_new {
        return Err(Error::msg(format!("« {new} » existe déjà dans ce projet.")));
    }
    let mut files = vec![];
    for (path, text, mut hits) in files_text {
        hits.sort_by_key(|r| std::cmp::Reverse(r.start));
        let mut out = text;
        for r in hits {
            out.replace_range(r, new);
        }
        std::fs::write(&path, out)?;
        files.push(path.strip_prefix(root).unwrap_or(&path).to_string_lossy().replace('\\', "/"));
    }
    files.sort();
    Ok(files)
}


/// Nom du modèle si le dossier est marqué comme modèle.
pub fn template_flag(root: &Path) -> Option<String> {
    load_config(root).template
}

pub fn set_template_flag(root: &Path, name: Option<String>) -> Result<()> {
    save_config(root, &ProjectConfig { template: name.filter(|n| !n.trim().is_empty()), ..load_config(root) })
}

/// Résultat d'un renommage ou d'un déplacement de projet.
#[derive(Debug, Clone, PartialEq)]
pub struct Moved {
    pub path: PathBuf,
    /// Déplacé vers un autre disque, mais l'ancien dossier n'a pas pu être entièrement supprimé (fichier ouvert ailleurs).
    pub left_behind: bool,
}

/// Renomme ou déplace le dossier d'un projet vers `parent/name`. Tout ou rien : en cas d'échec, l'ancien dossier est intact.
pub fn relocate(root: &Path, parent: &Path, name: &str) -> Result<Moved> {
    if !root.is_dir() {
        return Err(Error::msg(format!("Dossier introuvable : {}", root.display())));
    }
    let folder = folder_name(name)?;
    let dest = parent.join(&folder);
    let done = |path: PathBuf, left_behind| Ok(Moved { path, left_behind });
    if dest == root {
        return done(dest, false);
    }
    // Sous Windows et Mac, « Thèse » et « thèse » sont le même dossier : changer seulement la casse est permis.
    let same_folder = dest.exists() && matches!((dest.canonicalize(), root.canonicalize()), (Ok(a), Ok(b)) if a == b);
    if dest.exists() && !same_folder {
        return Err(Error::msg(format!("Le dossier « {folder} » existe déjà à cet endroit.")));
    }
    if !same_folder && dest.starts_with(root) {
        return Err(Error::msg("Choisissez un dossier en dehors du projet."));
    }
    std::fs::create_dir_all(parent)?;
    // Windows refuse de renommer un dossier dont un fichier est ouvert : la compilation ou l'antivirus en lâchent un
    // vite, on réessaie donc un peu avant d'abandonner.
    let mut last = None;
    for i in 0..12 {
        match std::fs::rename(root, &dest) {
            Ok(()) => return done(dest, false),
            Err(e) if e.kind() == std::io::ErrorKind::CrossesDevices => return move_by_copy(root, &dest),
            Err(e) => last = Some(e),
        }
        std::thread::sleep(std::time::Duration::from_millis(if i < 4 { 50 } else { 200 }));
    }
    let why = last.map(|e| e.to_string()).unwrap_or_default();
    Err(Error::msg(format!("Le dossier n'a pas pu être changé : un de ses fichiers est sans doute ouvert dans un autre programme (PDF, explorateur, antivirus). Fermez-le puis réessayez. ({why})")))
}

/// Déplacement vers un autre disque : copie complète, vérifiée fichier par fichier, puis suppression de l'original.
pub fn move_by_copy(root: &Path, dest: &Path) -> Result<Moved> {
    let copy = || -> Result<()> {
        for e in WalkDir::new(root) {
            let e = e.map_err(|e| Error::msg(format!("Dossier illisible : {e}")))?;
            let rel = e.path().strip_prefix(root).map_err(|e| Error::msg(e.to_string()))?;
            let out = dest.join(rel);
            if e.file_type().is_dir() {
                std::fs::create_dir_all(&out)?;
            } else if e.file_type().is_file() {
                let n = std::fs::copy(e.path(), &out)?;
                if n != e.metadata().map_err(|e| Error::msg(e.to_string()))?.len() || std::fs::metadata(&out)?.len() != n {
                    return Err(Error::msg(format!("Copie incomplète de « {} ».", rel.display())));
                }
            } else {
                return Err(Error::msg(format!("« {} » est un raccourci (lien) : déplacez ce projet à la main.", rel.display())));
            }
        }
        Ok(())
    };
    if let Err(e) = copy() {
        let _ = remove_tree(dest);
        return Err(e);
    }
    let left_behind = remove_tree(root).is_err();
    Ok(Moved { path: dest.to_path_buf(), left_behind })
}

/// Supprime un dossier, y compris les fichiers protégés (ceux de Git le sont sous Windows).
fn remove_tree(dir: &Path) -> std::io::Result<()> {
    for e in WalkDir::new(dir).into_iter().flatten().filter(|e| e.file_type().is_file()) {
        if let Ok(m) = e.metadata() {
            let mut perm = m.permissions();
            if perm.readonly() {
                #[allow(clippy::permissions_set_readonly_false)]
                perm.set_readonly(false);
                let _ = std::fs::set_permissions(e.path(), perm);
            }
        }
    }
    std::fs::remove_dir_all(dir)
}

/// Copie le projet dans `parent/name` (sans `build/` ni `node_modules`) ; l'historique Git n'est copié que si `with_git`.
/// La copie n'est jamais marquée « modèle ».
pub fn duplicate(src: &Path, parent: &Path, name: &str, with_git: bool) -> Result<PathBuf> {
    let dest = new_project_dir(parent, name)?;
    if dest.starts_with(src) {
        return Err(Error::msg("Choisissez un dossier en dehors du projet."));
    }
    std::fs::create_dir_all(&dest)?;
    for e in WalkDir::new(src).into_iter().filter_entry(|e| !crate::tools::is_skipped(e.path().strip_prefix(src).unwrap_or(e.path()), with_git)).flatten() {
        let Ok(rel) = e.path().strip_prefix(src) else { continue };
        if rel.as_os_str().is_empty() {
            continue;
        }
        let out = dest.join(rel);
        if e.file_type().is_dir() {
            std::fs::create_dir_all(&out)?;
        } else if e.file_type().is_file() {
            std::fs::copy(e.path(), &out)?;
        }
    }
    // `.typhive/` est ignoré par la copie : on ne reprend que la configuration (fichier principal).
    if src.join(".typhive/project.json").is_file() {
        std::fs::create_dir_all(dest.join(".typhive"))?;
        std::fs::copy(src.join(".typhive/project.json"), dest.join(".typhive/project.json"))?;
    }
    if load_config(&dest).template.is_some() {
        set_template_flag(&dest, None)?;
    }
    if !with_git && !dest.join(".gitignore").exists() {
        std::fs::write(dest.join(".gitignore"), "build/\n.typhive/cache/\n")?;
    }
    Ok(dest)
}
