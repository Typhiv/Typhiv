//! Commandes de l'application : informations, mises à jour, réglages, snippets, journal, fichiers hors projet.
use super::*;
use crate::cmd_projects::Blob;

use typhive_core::update;

#[derive(serde::Deserialize)]
pub(crate) struct DialogFilter {
    name: String,
    extensions: Vec<String>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DialogAsk {
    /// « open », « folder » ou « save »
    mode: String,
    multiple: bool,
    title: Option<String>,
    default_path: Option<String>,
    filters: Vec<DialogFilter>,
}

/// Fenêtre « Ouvrir » ou « Enregistrer » du système ; None : annulée. Si elle ne peut pas s'ouvrir, c'est une erreur ordinaire :
/// la commande du module de Tauri plante alors (« RecvError ») sans jamais répondre à l'interface.
#[tauri::command]
pub async fn file_dialog(window: tauri::Window, ask: DialogAsk) -> Result<Option<Vec<String>>> {
    use tauri_plugin_dialog::{DialogExt, FilePath};
    for attempt in 0..2 {
        let (tx, rx) = tokio::sync::oneshot::channel::<Option<Vec<FilePath>>>();
        {
            let mut d = window.dialog().file();
            // Deuxième essai sans fenêtre parente : une de moins à pouvoir refuser.
            if attempt == 0 && cfg!(any(windows, target_os = "macos")) {
                d = d.set_parent(&window);
            }
            if let Some(t) = &ask.title {
                d = d.set_title(t);
            }
            if let Some(p) = ask.default_path.as_deref().filter(|p| !p.is_empty()) {
                let p: PathBuf = Path::new(p).components().collect();
                if p.is_dir() {
                    d = d.set_directory(p);
                } else {
                    if let Some(dir) = p.parent().filter(|x| x.components().count() > 0) {
                        d = d.set_directory(dir);
                    }
                    if let Some(n) = p.file_name() {
                        d = d.set_file_name(n.to_string_lossy());
                    }
                }
            }
            for f in &ask.filters {
                d = d.add_filter(&f.name, &f.extensions.iter().map(String::as_str).collect::<Vec<_>>());
            }
            let one = |p: Option<FilePath>| p.map(|p| vec![p]);
            match (ask.mode.as_str(), ask.multiple) {
                ("save", _) => d.save_file(move |p| drop(tx.send(one(p)))),
                ("folder", _) => d.pick_folder(move |p| drop(tx.send(one(p)))),
                (_, true) => d.pick_files(move |p| drop(tx.send(p))),
                _ => d.pick_file(move |p| drop(tx.send(one(p)))),
            }
        }
        if let Ok(picked) = rx.await {
            return Ok(picked.map(|l| l.into_iter().filter_map(|p| p.into_path().ok()).map(|p| p.to_string_lossy().to_string()).collect()));
        }
        typhive_core::journal::log("ERREUR", &format!("Fenêtre de choix de fichier ({}) : pas ouverte, essai {}", ask.mode, attempt + 1));
    }
    Err(Error::msg("La fenêtre de choix de fichier n'a pas pu s'ouvrir. Réessayez ; si cela continue, redémarrez Typhiv."))
}

#[derive(Serialize)]
pub(crate) struct AppInfo {
    version: String,
    typst: &'static str,
    git: Option<String>,
    /// `true` quand c'est le Git embarqué dans l'application qui est utilisé
    git_bundled: bool,
    os: &'static str,
    /// « dev » (cargo tauri dev, lent) ou « release » (version finale)
    profile: &'static str,
    log_path: Option<String>,
    /// Un Client ID GitHub est déjà intégré : la connexion se fait en un clic.
    client_id_builtin: bool,
    /// Mise à jour automatique disponible (clé de signature fournie à la compilation)
    updater: bool,
}

/// La mise à jour automatique n'existe que si la clé publique de signature et le dépôt des versions
/// ont été fournis à la compilation (variables TYPHIVE_UPDATER_PUBKEY et TYPHIVE_UPDATE_REPO).
pub(crate) const UPDATER_PUBKEY: Option<&str> = option_env!("TYPHIVE_UPDATER_PUBKEY");

pub(crate) const UPDATE_REPO: Option<&str> = option_env!("TYPHIVE_UPDATE_REPO");

/// Installé par le Microsoft Store (paquet MSIX) ? C'est alors le Store qui met Typhiv à jour : son dossier est protégé,
/// et notre installateur ajouterait un deuxième programme à côté.
#[cfg(windows)]
pub(crate) fn from_store() -> bool {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentPackageFullName(length: *mut u32, name: *mut u16) -> i32;
    }
    const APPMODEL_ERROR_NO_PACKAGE: i32 = 15700;
    let mut length = 0;
    // Sans place pour le nom : Windows répond seulement s'il y a un paquet ou non.
    unsafe { GetCurrentPackageFullName(&mut length, std::ptr::null_mut()) != APPMODEL_ERROR_NO_PACKAGE }
}

#[cfg(not(windows))]
pub(crate) fn from_store() -> bool {
    false
}

#[cfg(test)]
#[test]
fn a_program_outside_the_store_keeps_its_updates() {
    assert!(!from_store());
}

pub(crate) fn updater_on() -> bool {
    !from_store() && UPDATER_PUBKEY.is_some_and(|k| !k.trim().is_empty()) && UPDATE_REPO.is_some_and(|r| r.contains('/'))
}

#[derive(Serialize)]
pub(crate) struct UpdateInfo {
    version: String,
    notes: Option<String>,
}

pub(crate) async fn find_update(app: &AppHandle) -> Result<Option<tauri_plugin_updater::Update>> {
    use tauri_plugin_updater::UpdaterExt;
    if !updater_on() {
        return Ok(None);
    }
    let url = format!("https://github.com/{}/releases/latest/download/latest.json", UPDATE_REPO.unwrap_or_default());
    let url = url.parse().map_err(|_| Error::msg("Adresse de mise à jour invalide."))?;
    let updater = app
        .updater_builder()
        .endpoints(vec![url])
        .map_err(|e| Error::msg(format!("Mise à jour : {e}")))?
        .build()
        .map_err(|e| Error::msg(format!("Mise à jour : {e}")))?;
    // Le réseau flanche parfois (wifi, réseau d'école…) : jusqu'à 3 essais avant d'abandonner.
    let mut attempt = 0;
    loop {
        match updater.check().await {
            Ok(u) => {
                *LAST_UPDATE.lock().unwrap_or_else(|e| e.into_inner()) = u.clone();
                return Ok(u);
            }
            Err(e) => {
                let raw = e.to_string();
                if attempt < update::RETRY_DELAYS_MS.len() && update::is_network_error(&raw) {
                    tokio::time::sleep(std::time::Duration::from_millis(update::RETRY_DELAYS_MS[attempt])).await;
                    attempt += 1;
                    continue;
                }
                typhive_core::journal::log("MISE-A-JOUR", &format!("recherche : {raw}"));
                return Err(Error::msg(update::friendly_error(update::Stage::Check, &raw)));
            }
        }
    }
}

/// Dernière mise à jour trouvée : « Mettre à jour » la télécharge directement, sans redemander à GitHub.
static LAST_UPDATE: std::sync::Mutex<Option<tauri_plugin_updater::Update>> = std::sync::Mutex::new(None);

#[tauri::command]
pub async fn updater_check(app: AppHandle) -> Result<Option<UpdateInfo>> {
    Ok(find_update(&app).await?.map(|u| UpdateInfo { version: u.version.clone(), notes: u.body.clone() }))
}

/// Avancement du téléchargement, envoyé à l'interface (événement « update-progress », en pourcents).
#[derive(Clone, Serialize)]
struct UpdateProgress {
    percent: Option<u8>,
}

#[tauri::command]
pub async fn updater_install(app: AppHandle) -> Result<()> {
    use tauri::Emitter;
    let known = LAST_UPDATE.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let update = match known {
        Some(u) => u,
        None => match find_update(&app).await? {
            Some(u) => u,
            None => return Ok(()),
        },
    };
    let mut attempt = 0;
    loop {
        let mut done: u64 = 0;
        let mut last: Option<u8> = None;
        let progress = app.clone();
        let result = update
            .download_and_install(
                move |chunk, total| {
                    done += chunk as u64;
                    let percent = total.filter(|t| *t > 0).map(|t| (done.saturating_mul(100) / t).min(100) as u8);
                    if percent != last {
                        last = percent;
                        let _ = progress.emit("update-progress", UpdateProgress { percent });
                    }
                },
                || {},
            )
            .await;
        match result {
            Ok(()) => break,
            Err(e) => {
                let raw = e.to_string();
                if attempt < update::RETRY_DELAYS_MS.len() && update::is_network_error(&raw) {
                    tokio::time::sleep(std::time::Duration::from_millis(update::RETRY_DELAYS_MS[attempt])).await;
                    attempt += 1;
                    continue;
                }
                typhive_core::journal::log("MISE-A-JOUR", &format!("installation : {raw}"));
                return Err(Error::msg(update::friendly_error(update::Stage::Install, &raw)));
            }
        }
    }
    app.restart();
}

#[tauri::command]
pub async fn app_info(app: AppHandle) -> Result<AppInfo> {
    // Numéro de l'application installée (tauri.conf.json, réglé par l'étiquette de publication).
    let version = app.package_info().version.to_string();
    blocking(move || Ok(app_info_now(version))).await
}

pub(crate) fn app_info_now(version: String) -> AppInfo {
    AppInfo {
        version,
        typst: TYPST_VERSION,
        git: Git::available(),
        git_bundled: Git::is_bundled(),
        os: std::env::consts::OS,
        profile: if cfg!(debug_assertions) { "dev" } else { "release" },
        log_path: typhive_core::journal::path().map(|p| p.to_string_lossy().into_owned()),
        client_id_builtin: builtin_client_id().is_some(),
        updater: updater_on(),
    }
}

/// Guide complet (docs/guide), dans le programme : lisible sans internet, et dans toutes les versions (GitHub, Store).
fn guide_bytes(lang: &str) -> Result<&'static [u8]> {
    match lang {
        "fr" => Ok(include_bytes!("../../docs/guide/guide-typhiv.pdf")),
        "en" => Ok(include_bytes!("../../docs/guide/typhiv-guide-en.pdf")),
        "de" => Ok(include_bytes!("../../docs/guide/typhiv-handbuch-de.pdf")),
        _ => Err(Error::msg("Ce guide n'existe pas dans cette langue.")),
    }
}

#[tauri::command]
pub async fn guide_pdf(lang: String) -> Result<Blob> {
    blocking(move || Ok(Blob { mime: "application/pdf", data: base64::engine::general_purpose::STANDARD.encode(guide_bytes(&lang)?) })).await
}

/// « Télécharger le PDF… » : le guide à l'endroit choisi par l'utilisateur.
#[tauri::command]
pub async fn guide_save(lang: String, path: String) -> Result<()> {
    blocking(move || Ok(typhive_core::fsx::write_atomic(Path::new(&path), guide_bytes(&lang)?)?)).await
}

/// Le frontend y envoie ses propres erreurs pour qu'elles se retrouvent dans le même journal.
#[tauri::command]
pub fn log_event(level: String, message: String) {
    let level = if level.len() > 24 { "INFO".to_string() } else { level };
    typhive_core::journal::log(&level, &message.chars().take(4000).collect::<String>());
}

/// Ce que l'ordinateur demande d'ouvrir : un dossier (`typhiv C:\projet`) ou un fichier Typst (double-clic).
#[derive(Serialize)]
pub struct Opened {
    root: String,
    /// Fichier à montrer, dans `root`.
    file: Option<String>,
    /// Fichier posé seul dans un grand dossier (Bureau, Téléchargements…) : l'interface demande avant d'ouvrir tout ce dossier.
    loose: Option<String>,
}

/// Note le dossier ou le fichier demandé parmi des arguments de lancement ; `cwd` : dossier d'où ils ont été écrits.
pub fn note_opened(state: &AppState, args: impl IntoIterator<Item = String>, cwd: &Path) -> bool {
    let Some(p) = openable(args, cwd) else { return false };
    *state.opened.lock().unwrap_or_else(|e| e.into_inner()) = Some(p);
    true
}

fn openable(args: impl IntoIterator<Item = String>, cwd: &Path) -> Option<PathBuf> {
    args.into_iter().filter(|a| !a.starts_with('-') && !a.is_empty()).map(|a| cwd.join(a)).find(|p| p.is_dir() || (p.is_file() && p.extension().is_some_and(|e| e.eq_ignore_ascii_case("typ"))))
}

/// Dossier ou fichier demandé au lancement, ou par un double-clic pendant que Typhiv était ouvert. Donné une seule fois.
#[tauri::command]
pub async fn opened_path(app: AppHandle, state: S<'_>) -> Result<Option<Opened>> {
    let st = state.inner().clone();
    let Some(path) = st.opened.lock().unwrap_or_else(|e| e.into_inner()).take() else { return Ok(None) };
    let p = app.path();
    let wide: Vec<PathBuf> = [p.home_dir(), p.document_dir(), p.desktop_dir(), p.download_dir()].into_iter().flatten().collect();
    blocking(move || {
        let text = |p: &Path| p.to_string_lossy().into_owned();
        if path.is_dir() {
            return Ok(Some(Opened { root: text(&path), file: None, loose: None }));
        }
        let known: Vec<PathBuf> = st.store.settings().recent_projects.iter().map(PathBuf::from).collect();
        let Some((root, rel)) = project::project_of(&path, &known, &wide) else { return Ok(None) };
        let loose = (project::too_wide(&root, &wide) && !known.contains(&root)).then(|| text(&path));
        Ok(Some(Opened { root: text(&root), file: Some(rel), loose }))
    })
    .await
}

/// Nouveau projet à partir d'un fichier Typst posé ailleurs : le fichier est copié, l'original ne bouge pas.
#[tauri::command]
pub async fn project_from_file(parent: String, file: String) -> Result<String> {
    blocking(move || Ok(project::project_from_file(Path::new(&parent), Path::new(&file))?.to_string_lossy().into_owned())).await
}

#[cfg(test)]
#[test]
fn opens_the_folder_or_the_typst_file_of_the_command_line() {
    let d = std::env::temp_dir().join(format!("typhiv-ouvrir-{}", std::process::id()));
    std::fs::create_dir_all(&d).unwrap();
    for f in ["Mon mémoire.TYP", "photo.png"] {
        std::fs::write(d.join(f), "x").unwrap();
    }
    let ask = |a: &[&str]| openable(a.iter().map(|s| s.to_string()), &d);
    assert_eq!(ask(&["--quiet", "", "absent.typ", "photo.png", "Mon mémoire.TYP"]), Some(d.join("Mon mémoire.TYP")));
    assert_eq!(ask(&[&d.join("Mon mémoire.TYP").to_string_lossy()]), Some(d.join("Mon mémoire.TYP")));
    assert_eq!(ask(&[&d.to_string_lossy()]), Some(d.clone()));
    assert_eq!(ask(&["photo.png", "absent.typ"]), None);
    std::fs::remove_dir_all(&d).unwrap();
}

/// « Documents\Typhiv », ou « Documents\Typhive » (ancien nom de l'application) s'il existe déjà : les projets restent ensemble.
fn projects_dir(documents: &Path) -> std::path::PathBuf {
    let old = documents.join("Typhive");
    if old.is_dir() { old } else { documents.join("Typhiv") }
}

#[cfg(test)]
#[test]
fn projects_stay_in_the_folder_of_the_old_name() {
    let d = std::env::temp_dir().join(format!("typhiv-dossier-{}", std::process::id()));
    assert_eq!(projects_dir(&d), d.join("Typhiv"));
    std::fs::create_dir_all(d.join("Typhive")).unwrap();
    assert_eq!(projects_dir(&d), d.join("Typhive"));
    std::fs::remove_dir_all(&d).unwrap();
}

#[tauri::command]
pub fn default_projects_dir(app: AppHandle) -> String {
    app.path()
        .document_dir()
        .or_else(|_| app.path().home_dir())
        .map(|d| projects_dir(&d).to_string_lossy().into_owned())
        .unwrap_or_default()
}

#[tauri::command]
pub async fn check_typst_update() -> Result<TypstUpdate> {
    github::check_typst_update(github::API).await
}

#[tauri::command]
pub fn get_settings(state: S<'_>) -> Settings {
    state.store.settings()
}

/// Projets récents dont le dossier existe encore.
#[tauri::command]
pub async fn recent_list(state: S<'_>) -> Result<Vec<String>> {
    let st = state.inner().clone();
    blocking(move || st.store.living_recent()).await
}

/// Retire des projets de la liste des récents, ou note leur nouvelle adresse (`[ancienne, nouvelle ou null]`).
#[tauri::command]
pub async fn recent_change(state: S<'_>, changes: Vec<(String, Option<String>)>) -> Result<Vec<String>> {
    state.store.change_recent(&changes)
}

#[tauri::command]
pub fn save_settings(state: S<'_>, settings: Settings) -> Result<()> {
    // La liste des projets récents appartient au moteur : l'interface en a une copie qui peut être en retard
    // (un projet ouvert pendant l'enregistrement d'un réglage ne doit pas disparaître de la liste).
    state.store.update_settings(|s| {
        let recent = std::mem::take(&mut s.recent_projects);
        *s = settings;
        s.recent_projects = recent;
    })?;
    Ok(())
}

#[tauri::command]
pub fn get_snippets(state: S<'_>) -> Vec<Snippet> {
    state.store.snippets()
}

#[tauri::command]
pub fn save_snippets(state: S<'_>, snippets: Vec<Snippet>) -> Result<()> {
    state.store.save_snippets(&snippets)
}

/// Met à jour les copies locales des dépôts de modèles. Renvoie les messages d'échec (jamais bloquant : hors ligne, on garde la copie).
pub(crate) fn snippet_repos(store: &Store) -> Vec<String> {
    let prefs = store.settings().prefs;
    let mut repos = vec![typhive_core::templates::DEFAULT_REPO.to_string()];
    if let Some(list) = prefs.get("snippetRepos").and_then(|v| v.as_array()) {
        repos.extend(list.iter().filter_map(|v| v.as_str()).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()));
    }
    repos.sort();
    repos.dedup();
    repos
}

#[derive(serde::Serialize)]
pub(crate) struct SnippetCatalog {
    items: Vec<typhive_core::snippet_catalog::CatalogItem>,
    problems: Vec<String>,
}

/// Catalogue de snippets : copie locale, mise à jour depuis GitHub si `refresh` (sinon hors ligne = cache).
#[tauri::command]
pub async fn snippet_catalog(state: S<'_>, refresh: bool) -> Result<SnippetCatalog> {
    let dir = state.store.dir().to_path_buf();
    let (mut items, mut problems) = (vec![], vec![]);
    for repo in snippet_repos(&state.store) {
        let got = if refresh {
            match typhive_core::snippet_catalog::refresh(&dir, &repo).await {
                Ok(v) => v,
                Err(e) => {
                    problems.push(format!("{repo} : {e}"));
                    typhive_core::snippet_catalog::cached(&dir, &repo)
                }
            }
        } else {
            typhive_core::snippet_catalog::cached(&dir, &repo)
        };
        items.extend(got);
    }
    Ok(SnippetCatalog { items, problems })
}

/// Dernières lignes du journal (jetons et mots de passe déjà masqués), pour le rapport de problème.
#[tauri::command]
pub fn log_tail(lines: usize) -> String {
    let Some(p) = typhive_core::journal::path() else { return String::new() };
    let text = std::fs::read_to_string(p).unwrap_or_default();
    let all: Vec<&str> = text.lines().collect();
    let from = all.len().saturating_sub(lines.min(300));
    typhive_core::journal::redact(&all[from..].join("\n"))
}

/// Lit un fichier choisi par l'utilisateur dans une boîte de dialogue (hors projet) : texte seulement, taille limitée.
#[tauri::command]
pub fn read_external_text(path: String) -> Result<String> {
    let meta = std::fs::metadata(&path)?;
    if meta.len() > 5_000_000 {
        return Err(Error::msg("Ce fichier est trop gros pour être lu ici."));
    }
    Ok(std::fs::read_to_string(&path)?)
}

#[tauri::command]
pub fn write_external_text(dir: String, name: String, content: String) -> Result<()> {
    if name.contains(['/', '\\']) {
        return Err(Error::msg("Nom de fichier invalide."));
    }
    typhive_core::fsx::write_atomic(&Path::new(&dir).join(name), content.as_bytes())?;
    Ok(())
}
