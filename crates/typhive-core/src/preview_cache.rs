//! Dernier aperçu connu de chaque projet, gardé sur l'ordinateur (dossier de données de Typhiv, jamais dans le projet) :
//! les premières pages s'affichent dès l'ouverture, pendant que Typst compile, et la première page sert de couverture sur
//! l'accueil. Tout peut être effacé sans rien perdre : la compilation suivante le refait.

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::engine::{Engine, Snapshot};
use crate::error::Result;

/// Pages dont l'image est gardée (les suivantes : seulement leur taille, pour que le défilement ne saute pas).
pub const PAGES: usize = 6;
/// Place maximale pour un projet, puis pour tous.
const MAX_PROJECT_BYTES: usize = 12_000_000;
const MAX_TOTAL_BYTES: u64 = 200_000_000;
const MAX_PROJECTS: usize = 80;
const INDEX: &str = "index.json";
const COVER: &str = "cover.png";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CachedPage {
    pub width: f64,
    pub height: f64,
    /// "svg" ou "png" ; absent : page sans image gardée.
    pub kind: Option<String>,
    /// Sur le disque : nom du fichier. Vers l'interface : contenu (texte SVG ou adresse `data:`).
    pub data: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Cached {
    /// Fichier principal compilé (`main.typ`).
    pub main: String,
    pub words: usize,
    pub pages: Vec<CachedPage>,
}

/// Ce que montre la carte d'un projet sur l'accueil.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Card {
    /// Première page (adresse `data:`), si le projet a déjà été compilé.
    pub cover: Option<String>,
    /// Dernier changement d'un fichier du projet, en secondes depuis 1970 ; 0 : inconnu.
    pub modified: i64,
    /// Chapitres finis, si le projet suit son avancement.
    pub progress: Option<crate::progress::Count>,
}

fn base(data: &Path) -> PathBuf {
    data.join("apercus")
}

fn project_dir(data: &Path, root: &Path) -> PathBuf {
    let mut key = root.to_string_lossy().replace('\\', "/").trim_end_matches('/').to_string();
    if cfg!(windows) {
        key = key.to_lowercase();
    }
    let mut h = DefaultHasher::new();
    key.hash(&mut h);
    base(data).join(format!("{:016x}", h.finish()))
}

fn read_index(dir: &Path) -> Option<Cached> {
    serde_json::from_slice(&std::fs::read(dir.join(INDEX)).ok()?).ok()
}

/// Garde l'aperçu de la dernière compilation réussie de `root`, si c'est bien celle de `main`. `false` : rien à garder.
pub fn save(data: &Path, engine: &Engine, root: &str, main: &str) -> Result<bool> {
    let Some(Snapshot { words, pages, cover }) = engine.snapshot(root, main, PAGES) else { return Ok(false) };
    let dir = project_dir(data, Path::new(root));
    std::fs::create_dir_all(&dir)?;
    let mut left = MAX_PROJECT_BYTES;
    let mut kept = vec![];
    let mut out = vec![];
    for (i, p) in pages.into_iter().enumerate() {
        let mut page = CachedPage { width: p.width, height: p.height, kind: None, data: None };
        if let Some((kind, bytes)) = p.image.filter(|(_, b)| b.len() <= left) {
            left -= bytes.len();
            let mut h = DefaultHasher::new();
            bytes.hash(&mut h);
            let name = format!("p{i}-{:016x}.{kind}", h.finish());
            // Même image déjà là : rien à réécrire.
            if !dir.join(&name).is_file() {
                crate::fsx::write_atomic(&dir.join(&name), &bytes)?;
            }
            page.kind = Some(kind.to_string());
            page.data = Some(name.clone());
            kept.push(name);
        }
        out.push(page);
    }
    if let Some(c) = cover {
        crate::fsx::write_atomic(&dir.join(COVER), &c)?;
    }
    // La liste est écrite après les images, et les anciennes images enlevées après la liste : une coupure ne laisse rien de cassé.
    let index = serde_json::to_vec(&Cached { main: main.to_string(), words, pages: out }).map_err(|e| crate::Error::msg(e.to_string()))?;
    crate::fsx::write_atomic(&dir.join(INDEX), &index)?;
    for e in std::fs::read_dir(&dir)?.flatten() {
        let n = e.file_name().to_string_lossy().into_owned();
        if n != INDEX && n != COVER && !kept.contains(&n) {
            let _ = std::fs::remove_file(e.path());
        }
    }
    tidy(data, &dir);
    Ok(true)
}

/// Dernier aperçu de `main`, prêt à afficher.
pub fn load(data: &Path, root: &Path, main: &str) -> Option<Cached> {
    let dir = project_dir(data, root);
    let mut c = read_index(&dir).filter(|c| c.main == main && !c.pages.is_empty())?;
    for p in &mut c.pages {
        p.data = p.data.take().and_then(|name| {
            // Le nom vient de notre liste ; un nom abîmé ne doit jamais faire lire un autre fichier.
            if !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.') || name.contains("..") {
                return None;
            }
            let bytes = std::fs::read(dir.join(name)).ok()?;
            if p.kind.as_deref() == Some("svg") { String::from_utf8(bytes).ok() } else { Some(data_url(&bytes)) }
        });
        if p.data.is_none() {
            p.kind = None;
        }
    }
    Some(c)
}

fn data_url(png: &[u8]) -> String {
    use base64::Engine as _;
    format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png))
}

/// Cartes de l'accueil, dans le même ordre que `roots`.
pub fn cards(data: &Path, roots: &[PathBuf]) -> Vec<Card> {
    roots
        .iter()
        .map(|r| Card {
            cover: std::fs::read(project_dir(data, r).join(COVER)).ok().map(|b| data_url(&b)),
            modified: crate::project::last_change(r),
            progress: crate::progress::count(r),
        })
        .collect()
}

/// Le projet a changé de nom ou de dossier : son aperçu le suit.
pub fn follow(data: &Path, from: &Path, to: &Path) {
    let (a, b) = (project_dir(data, from), project_dir(data, to));
    if a != b && a.is_dir() {
        let _ = std::fs::remove_dir_all(&b);
        let _ = std::fs::rename(a, b);
    }
}

/// Enlève les aperçus les plus anciens au-delà de la place permise ; celui qu'on vient d'écrire reste toujours.
fn tidy(data: &Path, current: &Path) {
    let Ok(list) = std::fs::read_dir(base(data)) else { return };
    let mut all: Vec<(std::time::SystemTime, u64, PathBuf)> = list
        .flatten()
        .filter(|e| e.path() != current && e.path().is_dir())
        .map(|e| {
            let when = std::fs::metadata(e.path().join(INDEX)).and_then(|m| m.modified()).unwrap_or(std::time::UNIX_EPOCH);
            (when, size(&e.path()), e.path())
        })
        .collect();
    all.sort_by(|a, b| b.0.cmp(&a.0));
    let (mut total, mut n) = (size(current), 1);
    for (_, bytes, dir) in all {
        total += bytes;
        n += 1;
        if n > MAX_PROJECTS || total > MAX_TOTAL_BYTES {
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}

fn size(dir: &Path) -> u64 {
    std::fs::read_dir(dir).map(|l| l.flatten().filter_map(|e| e.metadata().ok()).map(|m| m.len()).sum()).unwrap_or(0)
}
