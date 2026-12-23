//! Vidéos d'une présentation (`#video("…")`, voir `video.typ`) : retrouver le fichier, vérifier qu'on a le droit de le lire,
//! puis le donner au lecteur morceau par morceau (une vidéo de 90 Mo n'est jamais chargée en mémoire).
//!
//! Un projet peut venir de quelqu'un d'autre, et le document choisit le chemin. D'où ces règles :
//! - un fichier hors du projet n'est ouvert qu'après l'accord de l'utilisateur, donné pour CE fichier (chemin réel, liens
//!   suivis) et CE projet ; la réponse est gardée sur cet ordinateur (`videos.json`, avec les réglages), jamais dans le projet ;
//! - un chemin réseau est refusé sans être touché : le seul fait de l'ouvrir enverrait le nom du compte Windows au serveur ;
//! - seul un vrai MP4 ou WebM (contenu vérifié) est donné au lecteur, par une adresse tirée au hasard, valable le temps de la lecture ;
//! - un fichier OneDrive « en ligne seulement » est reconnu à ses attributs, sans l'ouvrir : l'ouvrir le téléchargerait.
use std::collections::{BTreeMap, HashMap, VecDeque};
use std::ffi::OsString;
use std::fs::File;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};

/// Au-delà, GitHub refuse le fichier.
pub const GITHUB_MAX: u64 = 100 * 1024 * 1024;
/// Morceau envoyé au lecteur à chaque demande.
pub const CHUNK: u64 = 2 * 1024 * 1024;
/// Dossier du projet où vont les vidéos copiées.
pub const FOLDER: &str = "videos";

const NETWORK: &str = "Cette vidéo est sur un serveur du réseau : Typhiv ne l'ouvre pas. Copiez-la dans le projet ou sur cet ordinateur.";
const FORMAT: &str = "Ce format de vidéo n'est pas pris en charge : il faut un fichier .mp4 ou .webm.";
const FAKE: &str = "Ce fichier n'est pas une vraie vidéo MP4 ou WebM.";

// ───────────────────────── où chercher ─────────────────────────

/// Dossiers de l'utilisateur désignés par les raccourcis `bureau:`, `onedrive:`… (retrouvés sur chaque ordinateur).
#[derive(Debug, Clone, Default)]
pub struct Places {
    pub desktop: Option<PathBuf>,
    pub documents: Option<PathBuf>,
    pub videos: Option<PathBuf>,
    pub downloads: Option<PathBuf>,
    /// Un OneDrive personnel et ceux de l'école ou du travail.
    pub onedrive: Vec<PathBuf>,
}

/// Tous les OneDrive de l'ordinateur : ceux que Windows annonce, et les dossiers « OneDrive… » du dossier personnel.
pub fn onedrive_folders(home: Option<&Path>, announced: &[PathBuf]) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = vec![];
    let mut add = |p: PathBuf| {
        if p.is_absolute() && !is_network(&p.to_string_lossy()) && p.is_dir() && !out.iter().any(|o| key(o) == key(&p)) {
            out.push(p);
        }
    };
    announced.iter().cloned().for_each(&mut add);
    if let Some(h) = home {
        for dir in [h.to_path_buf(), h.join("Library/CloudStorage")] {
            let mut found: Vec<PathBuf> = std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).collect();
            found.sort();
            found.into_iter().filter(|p| p.file_name().is_some_and(|n| n.to_string_lossy().starts_with("OneDrive"))).for_each(&mut add);
        }
    }
    out
}

impl Places {
    /// OneDrive de cet ordinateur (les autres dossiers viennent du système, voir `cmd_video.rs`).
    pub fn system_onedrive() -> Vec<PathBuf> {
        let env: Vec<PathBuf> = ["OneDriveConsumer", "OneDriveCommercial", "OneDrive"].iter().filter_map(std::env::var_os).map(PathBuf::from).collect();
        onedrive_folders(crate::recycle::home().as_deref(), &env)
    }

    fn of(&self, shortcut: Shortcut) -> Vec<PathBuf> {
        match shortcut {
            Shortcut::Desktop => self.desktop.iter().cloned().collect(),
            Shortcut::Documents => self.documents.iter().cloned().collect(),
            Shortcut::Videos => self.videos.iter().cloned().collect(),
            Shortcut::Downloads => self.downloads.iter().cloned().collect(),
            Shortcut::OneDrive => self.onedrive.clone(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Shortcut {
    Desktop,
    Documents,
    Videos,
    Downloads,
    OneDrive,
}

const SHORTCUTS: &[(Shortcut, &[&str])] = &[
    (Shortcut::Desktop, &["bureau", "desktop"]),
    (Shortcut::Documents, &["documents"]),
    (Shortcut::Videos, &["videos", "vidéos"]),
    (Shortcut::Downloads, &["telechargements", "téléchargements", "downloads"]),
    (Shortcut::OneDrive, &["onedrive"]),
];

/// Ce que désigne le texte écrit dans `#video("…")`.
#[derive(Debug, Clone, PartialEq)]
pub enum Source {
    /// Chemin depuis la racine du projet.
    Project(String),
    /// Chemin complet sur l'ordinateur.
    Absolute(String),
    Shortcut(Shortcut, String),
    /// Adresse internet ; `share` : lien de partage OneDrive ou SharePoint (une page, pas un fichier vidéo).
    Web { share: bool },
    Refused(&'static str),
}

/// `\\serveur\dossier`, `//serveur/dossier`, `\\?\UNC\…`, `\\.\…`. Seul `\\?\C:\…` (forme longue de Windows) est local.
fn is_network(path: &str) -> bool {
    let p = path.replace('\\', "/");
    match p.strip_prefix("//?/") {
        Some(rest) => !(rest.len() >= 2 && rest.as_bytes()[0].is_ascii_alphabetic() && rest.as_bytes()[1] == b':'),
        None => p.starts_with("//"),
    }
}

fn is_share_link(url: &str) -> bool {
    let rest = url.split_once("://").map(|x| x.1).unwrap_or("");
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    let host = authority.rsplit('@').next().unwrap_or("").split(':').next().unwrap_or("").to_lowercase();
    ["1drv.ms", "onedrive.live.com", "sharepoint.com"].iter().any(|d| host == *d || host.ends_with(&format!(".{d}")))
}

pub fn classify(source: &str) -> Source {
    let s = source.trim().replace('\\', "/");
    if s.is_empty() {
        return Source::Refused("Aucune vidéo n'est indiquée.");
    }
    if s.starts_with("//") {
        return Source::Refused(NETWORK);
    }
    let low = s.to_lowercase();
    if low.starts_with("https://") || low.starts_with("http://") {
        return Source::Web { share: is_share_link(&low) };
    }
    let climbs = |p: &str| p.split('/').any(|x| x == "..");
    const CLIMB: &str = "Un chemin avec « .. » n'est pas permis pour une vidéo : écrivez le chemin complet, ou un raccourci comme bureau:";
    // « fichier.mp4:cache » : sous Windows, un flux caché attaché au fichier.
    const COLON: &str = "Adresse de vidéo inconnue. Écrivez un fichier du projet, un chemin complet, ou bureau: documents: videos: telechargements: onedrive:";
    let Some((head, rest)) = s.split_once(':') else {
        return if climbs(&s) { Source::Refused(CLIMB) } else { Source::Project(s) };
    };
    if rest.contains(':') {
        return Source::Refused(COLON);
    }
    if head.len() == 1 && head.as_bytes()[0].is_ascii_alphabetic() && rest.starts_with('/') && !rest.starts_with("//") {
        return if climbs(rest) { Source::Refused(CLIMB) } else { Source::Absolute(s) };
    }
    let head = head.trim().to_lowercase();
    match SHORTCUTS.iter().find(|(_, names)| names.contains(&head.as_str())) {
        Some(_) if climbs(rest) => Source::Refused(CLIMB),
        Some((k, _)) => {
            let rest = rest.trim().trim_start_matches('/');
            if rest.is_empty() { Source::Refused("Aucune vidéo n'est indiquée.") } else { Source::Shortcut(*k, rest.to_string()) }
        }
        None => Source::Refused(COLON),
    }
}

// ───────────────────────── chemins ─────────────────────────

/// `\\?\C:\x` → `C:\x` (forme lisible, la même que dans l'Explorateur).
fn plain(p: PathBuf) -> PathBuf {
    match p.to_str().and_then(|s| s.strip_prefix(r"\\?\")) {
        Some(rest) if !is_network(&p.to_string_lossy()) => PathBuf::from(rest),
        _ => p,
    }
}

/// Clé de comparaison d'un chemin (Windows ne distingue pas les majuscules).
fn key(p: &Path) -> String {
    let s = p.to_string_lossy().replace('\\', "/");
    let s = s.trim_end_matches('/');
    if cfg!(windows) { s.to_lowercase() } else { s.to_string() }
}

/// Chemin affiché et écrit dans le document : avec des `/`, comme Typst les attend.
fn shown(p: &Path) -> String {
    if cfg!(windows) { p.to_string_lossy().replace('\\', "/") } else { p.to_string_lossy().into_owned() }
}

/// `rest` dans `base`, une étape à la fois, en suivant les liens. Un lien vers le réseau est refusé AVANT d'être ouvert.
fn follow(base: &Path, rest: &Path) -> std::result::Result<PathBuf, &'static str> {
    enum Step {
        Up,
        Into(OsString),
    }
    let steps = |p: &Path| -> Vec<Step> {
        p.components()
            .filter_map(|c| match c {
                Component::ParentDir => Some(Step::Up),
                Component::Normal(n) => Some(Step::Into(n.to_os_string())),
                _ => None,
            })
            .collect()
    };
    let mut cur = base.to_path_buf();
    let mut todo: VecDeque<Step> = steps(rest).into();
    let mut links = 0;
    while let Some(step) = todo.pop_front() {
        let name = match step {
            Step::Up => {
                cur.pop();
                continue;
            }
            Step::Into(n) => n,
        };
        let next = cur.join(name);
        if !std::fs::symlink_metadata(&next).map(|m| m.file_type().is_symlink()).unwrap_or(false) {
            cur = next;
            continue;
        }
        links += 1;
        if links > 40 {
            return Err("Ce chemin tourne en rond (liens vers eux-mêmes).");
        }
        let target = std::fs::read_link(&next).map_err(|_| "Ce lien ne peut pas être suivi.")?;
        if is_network(&target.to_string_lossy()) {
            return Err(NETWORK);
        }
        let target = plain(target);
        if target.has_root() || target.is_absolute() {
            // Un lien `\dossier` (sans lecteur) part du lecteur où il se trouve.
            let from = if target.is_absolute() { target.as_path() } else { cur.as_path() };
            cur = from.components().take_while(|c| matches!(c, Component::Prefix(_) | Component::RootDir)).collect();
        }
        for s in steps(&target).into_iter().rev() {
            todo.push_front(s);
        }
    }
    Ok(cur)
}

/// Un fichier trouvé : son vrai chemin, et s'il est dans le projet.
struct Found {
    real: PathBuf,
    inside: bool,
}

/// Fichier réel derrière un chemin ; `Ok(None)` : il n'existe pas.
fn locate(root: &Path, base: &Path, rest: &Path) -> std::result::Result<Option<Found>, &'static str> {
    let root_real = std::fs::canonicalize(root).map(plain).unwrap_or_else(|_| root.to_path_buf());
    let in_project = key(base) == key(root);
    if !in_project && is_network(&base.to_string_lossy()) {
        return Err(NETWORK);
    }
    let p = follow(base, rest)?;
    if !p.is_file() {
        return Ok(None);
    }
    // Un lecteur réseau (« Z: ») prend ici sa vraie adresse `\\serveur\…`.
    let real = std::fs::canonicalize(&p).map(plain).unwrap_or(p);
    let inside = key(&real).starts_with(&(key(&root_real) + "/"));
    if !inside && is_network(&real.to_string_lossy()) {
        return Err(NETWORK);
    }
    Ok(Some(Found { real, inside }))
}

fn split_absolute(p: &Path) -> (PathBuf, PathBuf) {
    let base: PathBuf = p.components().take_while(|c| matches!(c, Component::Prefix(_) | Component::RootDir)).collect();
    let rest = p.strip_prefix(&base).map(Path::to_path_buf).unwrap_or_default();
    (base, rest)
}

fn good_extension(p: &Path) -> bool {
    p.extension().is_some_and(|e| ["mp4", "m4v", "webm"].contains(&e.to_string_lossy().to_lowercase().as_str()))
}

/// Fichier OneDrive (ou iCloud) dont le contenu n'est pas sur l'ordinateur. Lu dans les attributs : rien n'est téléchargé.
pub fn online_only(p: &Path) -> bool {
    let Ok(m) = std::fs::metadata(p) else { return false };
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        online_attributes(m.file_attributes())
    }
    #[cfg(target_os = "macos")]
    {
        use std::os::macos::fs::MetadataExt;
        m.st_flags() & 0x4000_0000 != 0 // SF_DATALESS
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = m;
        false
    }
}

/// FILE_ATTRIBUTE_OFFLINE, _RECALL_ON_OPEN, _RECALL_ON_DATA_ACCESS (0x401620 vu sur de vrais fichiers OneDrive « nuage bleu »).
pub fn online_attributes(a: u32) -> bool {
    a & (0x1000 | 0x4_0000 | 0x40_0000) != 0
}

/// « Toujours conserver sur cet appareil » : OneDrive télécharge ensuite le fichier tout seul.
pub fn keep_offline(p: &Path) -> Result<()> {
    const BY_HAND: &str = "Typhiv n'a pas pu le demander à OneDrive : dans l'Explorateur, clic droit sur la vidéo, puis « Toujours conserver sur cet appareil ».";
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let system = std::env::var_os("SystemRoot").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
        let out = std::process::Command::new(system.join("System32").join("attrib.exe"))
            .args(["+P", "-U"])
            .arg(p)
            .creation_flags(0x0800_0000) // sans fenêtre noire
            .output();
        use std::os::windows::fs::MetadataExt;
        let pinned = std::fs::metadata(p).map(|m| m.file_attributes() & 0x8_0000 != 0).unwrap_or(false);
        if out.is_ok() && pinned { Ok(()) } else { Err(Error::msg(BY_HAND)) }
    }
    #[cfg(not(windows))]
    {
        let _ = p;
        Err(Error::msg(BY_HAND))
    }
}

// ───────────────────────── contenu ─────────────────────────

/// Type du fichier d'après ses premiers octets ; `None` : ni MP4 ni WebM.
pub fn sniff(head: &[u8]) -> Option<&'static str> {
    if head.len() >= 12 && &head[4..8] == b"ftyp" {
        // Marques d'un MP4 : la principale, puis les compatibles (une photo HEIC ou un .mov en portent d'autres).
        let end = (u32::from_be_bytes([head[0], head[1], head[2], head[3]]) as usize).clamp(12, head.len());
        let brands = std::iter::once(&head[8..12]).chain(head.get(16..end).unwrap_or(&[]).chunks_exact(4));
        let ok = brands.into_iter().any(|b| b.starts_with(b"iso") || b.starts_with(b"mp4") || b.starts_with(b"M4V") || [&b"avc1"[..], b"MSNV", b"dash", b"cmfc", b"f4v "].contains(&b));
        let picture = [&b"heic"[..], b"heix", b"mif1", b"msf1", b"avif", b"avis"].contains(&&head[8..12]);
        return (ok && !picture).then_some("video/mp4");
    }
    if head.starts_with(&[0x1A, 0x45, 0xDF, 0xA3]) {
        // En-tête Matroska : le type de document (`42 82`, longueur, « webm ») est dans les premiers octets.
        return head[..head.len().min(128)].windows(7).any(|w| w == [0x42, 0x82, 0x84, b'w', b'e', b'b', b'm']).then_some("video/webm");
    }
    None
}

fn read_at(f: &File, buf: &mut [u8], at: u64) -> std::io::Result<usize> {
    #[cfg(windows)]
    {
        std::os::windows::fs::FileExt::seek_read(f, buf, at)
    }
    #[cfg(unix)]
    {
        std::os::unix::fs::FileExt::read_at(f, buf, at)
    }
}

fn read_part(f: &File, at: u64, len: u64) -> std::io::Result<Vec<u8>> {
    let mut out = vec![0; len as usize];
    let mut n = 0;
    while n < out.len() {
        match read_at(f, &mut out[n..], at + n as u64)? {
            0 => break,
            k => n += k,
        }
    }
    out.truncate(n);
    Ok(out)
}

fn kind_of_file(f: &File) -> Option<&'static str> {
    sniff(&read_part(f, 0, 4096).ok()?)
}

// ───────────────────────── accords gardés sur cet ordinateur ─────────────────────────

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct Answers {
    #[serde(default)]
    allowed: Vec<String>,
    #[serde(default)]
    denied: Vec<String>,
    /// Texte écrit dans le document → fichier choisi par l'utilisateur (vidéo retrouvée, ou un OneDrive parmi plusieurs).
    #[serde(default)]
    found: BTreeMap<String, String>,
}

type Book = BTreeMap<String, Answers>;

/// Réponses de l'utilisateur, dans le dossier des réglages.
pub struct Permissions {
    file: PathBuf,
}

impl Permissions {
    pub fn new(settings_dir: &Path) -> Self {
        Self { file: settings_dir.join("videos.json") }
    }

    fn book(&self) -> Book {
        std::fs::read_to_string(&self.file).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
    }

    fn of(&self, root: &Path) -> Answers {
        self.book().remove(&key(root)).unwrap_or_default()
    }

    fn change(&self, root: &Path, f: impl FnOnce(&mut Answers)) -> Result<()> {
        let _g = crate::store::lock();
        let mut b = self.book();
        f(b.entry(key(root)).or_default());
        crate::fsx::write_atomic(&self.file, serde_json::to_string_pretty(&b)?.as_bytes())?;
        Ok(())
    }

    fn answer(&self, root: &Path, real: &Path, allow: bool) -> Result<()> {
        let k = key(real);
        self.change(root, |a| {
            a.allowed.retain(|x| *x != k);
            a.denied.retain(|x| *x != k);
            if allow { a.allowed.push(k) } else { a.denied.push(k) }
        })
    }
}

// ───────────────────────── état d'une vidéo ─────────────────────────

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    /// Peut être lue.
    Ready,
    /// Hors du projet : l'utilisateur doit l'autoriser.
    Ask,
    /// L'utilisateur a refusé.
    Denied,
    /// Même fichier dans plusieurs OneDrive : lequel ?
    Choose,
    Missing,
    /// OneDrive « en ligne seulement ».
    Online,
    /// Jamais lue : réseau, format, faux fichier, adresse inconnue.
    Refused,
    /// Adresse internet : s'ouvre dans le navigateur.
    Web,
}

#[derive(Debug, Clone, Serialize)]
pub struct VideoStatus {
    pub source: String,
    pub state: State,
    /// Vrai chemin du fichier (liens suivis), ou l'endroit où il est attendu.
    pub path: Option<String>,
    pub name: String,
    pub size: u64,
    pub inside: bool,
    pub online: bool,
    /// Lien de partage OneDrive / SharePoint.
    pub share: bool,
    pub choices: Vec<String>,
    pub message: Option<String>,
}

pub struct Videos<'a> {
    pub root: &'a Path,
    pub places: &'a Places,
    pub permissions: &'a Permissions,
}

impl Videos<'_> {
    pub fn status(&self, source: &str) -> VideoStatus {
        self.examine(source).0
    }

    fn examine(&self, source: &str) -> (VideoStatus, Option<PathBuf>) {
        let what = classify(source);
        let mut st = VideoStatus {
            source: source.to_string(),
            state: State::Refused,
            path: None,
            name: source.trim().replace('\\', "/").rsplit(['/', ':']).next().unwrap_or("").to_string(),
            size: 0,
            inside: false,
            online: false,
            share: false,
            choices: vec![],
            message: None,
        };
        let refuse = |mut st: VideoStatus, why: &str| {
            st.message = Some(why.to_string());
            (st, None)
        };
        // Endroits possibles : (dossier de départ, reste du chemin).
        let spots: Vec<(PathBuf, PathBuf)> = match &what {
            Source::Refused(why) => return refuse(st, why),
            Source::Web { share } => {
                st.state = State::Web;
                st.share = *share;
                return (st, None);
            }
            Source::Project(rel) => {
                let mut v = vec![(self.root.to_path_buf(), PathBuf::from(rel.trim_start_matches('/')))];
                // Mac et Linux : « /Users/… » est un chemin complet, sauf si le projet contient ce dossier.
                if cfg!(unix) && rel.starts_with('/') && !v[0].0.join(&v[0].1).exists() {
                    v = vec![split_absolute(Path::new(rel))];
                }
                v
            }
            Source::Absolute(p) if cfg!(windows) => vec![split_absolute(Path::new(p))],
            Source::Absolute(_) => vec![], // « C:/… » sur un Mac ou sous Linux : introuvable ici
            Source::Shortcut(k, rel) => self.places.of(*k).into_iter().map(|b| (b, PathBuf::from(rel))).collect(),
        };
        let answers = self.permissions.of(self.root);
        let mut hits: Vec<Found> = vec![];
        let mut blocked = None;
        // Fichier déjà désigné par l'utilisateur pour ce texte.
        if let Some(p) = answers.found.get(source) {
            let (b, r) = split_absolute(Path::new(p));
            if let Ok(Some(f)) = locate(self.root, &b, &r) {
                hits.push(f);
            }
        }
        if hits.is_empty() {
            for (b, r) in &spots {
                match locate(self.root, b, r) {
                    Ok(Some(f)) if !hits.iter().any(|h| key(&h.real) == key(&f.real)) => hits.push(f),
                    Ok(_) => {}
                    Err(why) => blocked = Some(why),
                }
            }
        }
        if hits.len() > 1 {
            st.state = State::Choose;
            st.choices = hits.iter().map(|h| shown(&h.real)).collect();
            return (st, None);
        }
        let Some(found) = hits.pop() else {
            if let Some(why) = blocked {
                return refuse(st, why);
            }
            if !good_extension(Path::new(&st.name)) {
                return refuse(st, FORMAT);
            }
            st.state = State::Missing;
            st.path = spots.first().map(|(b, r)| shown(&b.join(r)));
            return (st, None);
        };
        let real = found.real;
        st.path = Some(shown(&real));
        st.name = real.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or(st.name);
        st.inside = found.inside;
        st.size = std::fs::metadata(&real).map(|m| m.len()).unwrap_or(0);
        st.online = online_only(&real);
        if !good_extension(&real) {
            return refuse(st, FORMAT);
        }
        if !found.inside {
            let k = key(&real);
            if !answers.allowed.contains(&k) {
                st.state = if answers.denied.contains(&k) { State::Denied } else { State::Ask };
                return (st, Some(real));
            }
        }
        if st.online {
            st.state = State::Online;
            return (st, Some(real));
        }
        match File::open(&real) {
            Ok(f) if kind_of_file(&f).is_some() => st.state = State::Ready,
            Ok(_) => return refuse(st, FAKE),
            Err(e) => {
                st.message = Some(Error::from(e).to_string());
                return (st, None);
            }
        }
        (st, Some(real))
    }

    /// Réponse à « Autoriser ce document à lire ce fichier ? ». `path` : celui qui était affiché ; s'il a changé entre-temps
    /// (lien modifié, autre fichier), la réponse ne vaut pas.
    pub fn decide(&self, source: &str, path: &str, allow: bool) -> Result<VideoStatus> {
        match self.examine(source) {
            (st, Some(real)) if key(&real) == key(Path::new(path)) => {
                if !st.inside {
                    self.permissions.answer(self.root, &real, allow)?;
                }
                Ok(self.status(source))
            }
            _ => Err(Error::msg("Ce fichier a changé entre-temps : rien n'a été autorisé.")),
        }
    }

    /// L'utilisateur désigne lui-même le fichier de cette vidéo (« Retrouver la vidéo… », choix entre deux OneDrive, « Lier »).
    pub fn link(&self, source: &str, path: &str) -> Result<VideoStatus> {
        let real = self.picked(path)?;
        self.permissions.change(self.root, |a| {
            a.found.insert(source.to_string(), shown(&real));
        })?;
        self.permissions.answer(self.root, &real, true)?;
        Ok(self.status(source))
    }

    /// Vrai chemin d'un fichier choisi par l'utilisateur, s'il est acceptable.
    fn picked(&self, path: &str) -> Result<PathBuf> {
        if is_network(path) && !key(Path::new(path)).starts_with(&(key(self.root) + "/")) {
            return Err(Error::msg(NETWORK));
        }
        let p = Path::new(path);
        if !p.is_absolute() {
            return Err(Error::msg("Il faut le chemin complet de la vidéo."));
        }
        let (b, r) = split_absolute(p);
        let f = match key(p).strip_prefix(&(key(self.root) + "/")) {
            Some(_) => locate(self.root, self.root, p.strip_prefix(self.root).unwrap_or(&r)),
            None => locate(self.root, &b, &r),
        };
        let f = f.map_err(Error::msg)?.ok_or_else(|| Error::msg(format!("Vidéo introuvable : {}", shown(p))))?;
        if !good_extension(&f.real) {
            return Err(Error::msg(FORMAT));
        }
        if !online_only(&f.real) && kind_of_file(&File::open(&f.real)?).is_none() {
            return Err(Error::msg(FAKE));
        }
        Ok(f.real)
    }

    /// Ce que l'utilisateur vient de choisir ou de coller (chemin Windows avec `\` et guillemets compris), prêt à écrire.
    pub fn describe(&self, text: &str) -> Result<Picked> {
        let text = clean_input(text);
        let web = |share| Picked { source: text.clone(), path: None, name: text.clone(), size: 0, inside: false, online: false, web: true, share };
        let path = match classify(&text) {
            Source::Web { share } => return Ok(web(share)),
            Source::Refused(why) => return Err(Error::msg(why)),
            Source::Absolute(p) => p,
            Source::Project(p) if cfg!(unix) && p.starts_with('/') && Path::new(&p).is_file() => p,
            // Déjà un chemin du projet ou un raccourci : gardé tel quel.
            _ => {
                let st = self.status(&text);
                return match st.state {
                    State::Missing => Err(Error::msg(format!("Vidéo introuvable : {}", st.path.unwrap_or(text)))),
                    State::Refused => Err(Error::msg(st.message.unwrap_or_default())),
                    State::Choose => Err(Error::msg("Ce fichier existe dans plusieurs OneDrive : choisissez-le avec « Choisir un fichier… ».")),
                    _ => Ok(Picked { source: text, path: st.path, name: st.name, size: st.size, inside: st.inside, online: st.online, web: false, share: false }),
                };
            }
        };
        let real = self.picked(&path)?;
        let root = std::fs::canonicalize(self.root).map(plain).unwrap_or_else(|_| self.root.to_path_buf());
        let rel = |base: &Path| -> Option<String> {
            let n = base.components().count();
            key(&real).starts_with(&(key(base) + "/")).then(|| shown(&real.components().skip(n).collect::<PathBuf>()))
        };
        let inside = rel(&root);
        let source = inside.clone().unwrap_or_else(|| self.shortcut(&real).unwrap_or_else(|| shown(&real)));
        Ok(Picked {
            source,
            name: real.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
            size: std::fs::metadata(&real).map(|m| m.len()).unwrap_or(0),
            inside: inside.is_some(),
            online: online_only(&real),
            path: Some(shown(&real)),
            web: false,
            share: false,
        })
    }

    /// `bureau:…`, `onedrive:…` : le raccourci du dossier le plus proche du fichier (il marche aussi sur un autre ordinateur).
    fn shortcut(&self, real: &Path) -> Option<String> {
        let mut best: Option<(usize, String)> = None;
        for (k, names) in SHORTCUTS {
            for base in self.places.of(*k) {
                let base = std::fs::canonicalize(&base).map(plain).unwrap_or(base);
                let n = base.components().count();
                if key(real).starts_with(&(key(&base) + "/")) && best.as_ref().is_none_or(|(m, _)| n > *m) {
                    best = Some((n, format!("{}:{}", names[0], shown(&real.components().skip(n).collect::<PathBuf>()))));
                }
            }
        }
        best.map(|b| b.1)
    }

    /// Copie la vidéo dans le dossier `videos/` du projet. Renvoie son chemin dans le projet. La même vidéo déjà copiée n'est
    /// pas copiée deux fois.
    pub fn copy(&self, path: &str) -> Result<String> {
        let real = self.picked(path)?;
        let root = std::fs::canonicalize(self.root).map(plain).unwrap_or_else(|_| self.root.to_path_buf());
        if let Some(rest) = key(&real).strip_prefix(&(key(&root) + "/")) {
            let whole = shown(&real);
            return Ok(whole.get(whole.len() - rest.len()..).unwrap_or(rest).to_string());
        }
        if online_only(&real) {
            return Err(Error::msg("Cette vidéo est encore « en ligne seulement » dans OneDrive : rendez-la disponible hors connexion, puis réessayez."));
        }
        let name = real.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let dir = crate::project::resolve(self.root, FOLDER)?;
        std::fs::create_dir_all(&dir)?;
        let (stem, ext) = name.rsplit_once('.').unwrap_or((&name, "mp4"));
        let mut dest = dir.join(&name);
        let mut n = 1;
        while dest.exists() {
            if same_content(&real, &dest).unwrap_or(false) {
                break;
            }
            dest = dir.join(format!("{stem} ({n}).{ext}"));
            n += 1;
        }
        if !dest.exists() {
            if let Err(e) = std::fs::copy(&real, &dest) {
                let _ = std::fs::remove_file(&dest); // disque plein : pas de moitié de vidéo
                return Err(e.into());
            }
        }
        Ok(format!("{FOLDER}/{}", dest.file_name().unwrap_or_default().to_string_lossy()))
    }

    /// Ouvre la vidéo pour le lecteur. Même contrôle que `status`, refait sur le fichier ouvert (il reste ouvert : le remplacer
    /// ensuite ne change pas ce qui est lu).
    pub fn open(&self, source: &str) -> Result<Stream> {
        match self.examine(source) {
            (VideoStatus { state: State::Ready, .. }, Some(real)) => Stream::new(&real),
            (st, _) => Err(Error::msg(st.message.unwrap_or_else(|| "Cette vidéo ne peut pas être lue pour le moment.".into()))),
        }
    }

    /// Fichier que l'utilisateur vient de choisir, pour le lui montrer avant de l'ajouter (rien n'est retenu).
    pub fn open_picked(&self, path: &str) -> Result<Stream> {
        let real = self.picked(path)?;
        if online_only(&real) {
            return Err(Error::msg("Cette vidéo est « en ligne seulement » dans OneDrive."));
        }
        Stream::new(&real)
    }

    pub fn keep_offline(&self, source: &str) -> Result<()> {
        match self.examine(source) {
            (VideoStatus { state: State::Online, .. }, Some(real)) => keep_offline(&real),
            (VideoStatus { state: State::Ready, .. }, _) => Ok(()),
            _ => Err(Error::msg("Cette vidéo ne peut pas être lue pour le moment.")),
        }
    }
}

fn same_content(a: &Path, b: &Path) -> std::io::Result<bool> {
    let (fa, fb) = (File::open(a)?, File::open(b)?);
    let len = fa.metadata()?.len();
    if len != fb.metadata()?.len() {
        return Ok(false);
    }
    let mut at = 0;
    while at < len {
        if read_part(&fa, at, CHUNK)? != read_part(&fb, at, CHUNK)? {
            return Ok(false);
        }
        at += CHUNK;
    }
    Ok(true)
}

/// Vidéo choisie par l'utilisateur, avec le texte à écrire dans `#video("…")`.
#[derive(Debug, Clone, Serialize)]
pub struct Picked {
    pub source: String,
    pub path: Option<String>,
    pub name: String,
    pub size: u64,
    pub inside: bool,
    pub online: bool,
    pub web: bool,
    pub share: bool,
}

/// Texte collé : guillemets de « Copier en tant que chemin d'accès », espaces autour, `file:///`.
pub fn clean_input(text: &str) -> String {
    let t = text.trim().trim_matches(['"', '\'', '«', '»', '“', '”']).trim();
    match t.strip_prefix("file:///") {
        Some(rest) => {
            let p = percent_decode(rest);
            if cfg!(windows) { p } else { format!("/{p}") }
        }
        None => t.to_string(),
    }
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = vec![];
    let mut i = 0;
    while i < b.len() {
        let hex = (b[i] == b'%').then(|| s.get(i + 1..i + 3)).flatten().and_then(|h| u8::from_str_radix(h, 16).ok());
        match hex {
            Some(x) => {
                out.push(x);
                i += 3;
            }
            None => {
                out.push(b[i]);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

// ───────────────────────── lecture en continu ─────────────────────────

pub struct Stream {
    file: File,
    len: u64,
    mime: &'static str,
}

/// Réponse à une demande du lecteur.
#[derive(Debug)]
pub struct Part {
    pub status: u16,
    pub mime: &'static str,
    /// `Content-Range`, sauf pour une réponse entière.
    pub range: Option<String>,
    pub body: Vec<u8>,
}

impl Stream {
    fn new(path: &Path) -> Result<Self> {
        let file = File::open(path)?;
        let mime = kind_of_file(&file).ok_or_else(|| Error::msg(FAKE))?;
        let len = file.metadata()?.len();
        Ok(Self { file, len, mime })
    }

    /// Copie dans un nouveau fichier, morceau par morceau, depuis le fichier déjà vérifié.
    pub fn save(&self, dest: &Path) -> Result<()> {
        use std::io::Write;
        let mut out = std::fs::OpenOptions::new().write(true).create_new(true).open(dest)?;
        let mut at = 0;
        while at < self.len {
            let part = read_part(&self.file, at, CHUNK.min(self.len - at))?;
            if part.is_empty() {
                return Err(Error::msg("La vidéo a changé pendant la copie."));
            }
            out.write_all(&part)?;
            at += part.len() as u64;
        }
        Ok(out.sync_all()?)
    }

    /// `range` : en-tête `Range` du lecteur (« bytes=1000- »). Jamais plus de `CHUNK` octets à la fois : le lecteur redemande la suite.
    pub fn read(&self, range: Option<&str>) -> std::io::Result<Part> {
        let (from, to) = match range.map(|r| byte_range(r, self.len)) {
            None | Some(Range::Ignored) => (0, self.len.saturating_sub(1)),
            Some(Range::Bytes(a, b)) => (a, b),
            Some(Range::Outside) => return Ok(Part { status: 416, mime: self.mime, range: Some(format!("bytes */{}", self.len)), body: vec![] }),
        };
        let to = to.min(from + CHUNK - 1);
        let body = read_part(&self.file, from, if self.len == 0 { 0 } else { to - from + 1 })?;
        if from == 0 && body.len() as u64 == self.len && range.is_none() {
            return Ok(Part { status: 200, mime: self.mime, range: None, body });
        }
        let last = from + (body.len() as u64).max(1) - 1;
        Ok(Part { status: 206, mime: self.mime, range: Some(format!("bytes {from}-{last}/{}", self.len)), body })
    }
}

#[derive(Debug, PartialEq)]
pub enum Range {
    /// Premier et dernier octet, compris.
    Bytes(u64, u64),
    Outside,
    /// Demande incomprise, ou plusieurs morceaux à la fois : comme s'il n'y en avait pas.
    Ignored,
}

pub fn byte_range(header: &str, len: u64) -> Range {
    let Some((a, b)) = header.trim().strip_prefix("bytes=").filter(|r| !r.contains(',')).and_then(|r| r.split_once('-')) else { return Range::Ignored };
    let num = |s: &str| s.trim().parse::<u64>().ok();
    match (a.trim(), b.trim()) {
        ("", n) => match num(n) {
            Some(n) if n > 0 && len > 0 => Range::Bytes(len.saturating_sub(n), len - 1),
            Some(_) => Range::Outside,
            None => Range::Ignored,
        },
        (a, b) => match (num(a), b.is_empty(), num(b)) {
            (Some(a), _, _) if a >= len => Range::Outside,
            (Some(a), true, _) => Range::Bytes(a, len - 1),
            (Some(a), false, Some(b)) if b >= a => Range::Bytes(a, b.min(len - 1)),
            _ => Range::Ignored,
        },
    }
}

/// Vidéos en cours de lecture, chacune sous un nom tiré au hasard : une page ne peut pas deviner l'adresse d'un fichier.
#[derive(Default)]
pub struct Streams(Mutex<HashMap<String, Arc<Stream>>>);

impl Streams {
    pub fn add(&self, s: Stream) -> String {
        use std::hash::{BuildHasher, Hasher, RandomState};
        let part = || RandomState::new().build_hasher().finish();
        let id = format!("{:016x}{:016x}", part(), part());
        self.0.lock().unwrap_or_else(|e| e.into_inner()).insert(id.clone(), Arc::new(s));
        id
    }

    pub fn get(&self, id: &str) -> Option<Arc<Stream>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).get(id).cloned()
    }

    pub fn close(&self, id: &str) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).remove(id);
    }
}
