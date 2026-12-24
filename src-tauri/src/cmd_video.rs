//! Vidéos des présentations : état, accords, copie, et lecture en continu par l'adresse interne `typhiv-video`.
//! Toutes les règles (fichiers permis, réseau refusé, vrai MP4…) sont dans `typhive_core::video`.
use super::*;
use typhive_core::video::{Permissions, Picked, Places, Stream, Streams, VideoStatus, Videos};

/// Vidéos ouvertes par le lecteur (une adresse au hasard chacune).
pub static STREAMS: std::sync::LazyLock<Streams> = std::sync::LazyLock::new(Streams::default);

fn with<T>(app: &AppHandle, st: &AppState, root_path: &str, f: impl FnOnce(&Videos) -> T) -> T {
    let p = app.path();
    let places = Places {
        desktop: p.desktop_dir().ok(),
        documents: p.document_dir().ok(),
        videos: p.video_dir().ok(),
        downloads: p.download_dir().ok(),
        onedrive: Places::system_onedrive(),
    };
    f(&Videos { root: Path::new(root_path), places: &places, permissions: &Permissions::new(st.store.dir()) })
}

/// Ajoute `video.typ` au projet (et met `diapo.typ` à jour s'il date d'avant les vidéos). Vrai si un fichier a changé.
#[tauri::command]
pub async fn video_helper(root_path: String) -> Result<bool> {
    blocking(move || typhive_core::slides::ensure_video(&root(&root_path))).await
}

/// Où en est chaque vidéo : prête, à autoriser, introuvable, en ligne seulement… Rien n'est téléchargé.
#[tauri::command]
pub async fn video_status(app: AppHandle, state: S<'_>, root_path: String, sources: Vec<String>) -> Result<Vec<VideoStatus>> {
    let st = state.inner().clone();
    blocking(move || Ok(with(&app, &st, &root_path, |v| sources.iter().map(|s| v.status(s)).collect()))).await
}

/// Réponse à « Autoriser ce document à lire ce fichier ? », gardée sur cet ordinateur.
#[tauri::command]
pub async fn video_decide(app: AppHandle, state: S<'_>, root_path: String, source: String, path: String, allow: bool) -> Result<VideoStatus> {
    let st = state.inner().clone();
    blocking(move || with(&app, &st, &root_path, |v| v.decide(&source, &path, allow))).await
}

/// Fichier désigné par l'utilisateur pour cette vidéo (retrouvée, choisie entre plusieurs, ou liée).
#[tauri::command]
pub async fn video_link(app: AppHandle, state: S<'_>, root_path: String, source: String, path: String) -> Result<VideoStatus> {
    let st = state.inner().clone();
    blocking(move || with(&app, &st, &root_path, |v| v.link(&source, &path))).await
}

/// Fichier choisi ou texte collé : le texte à écrire dans le document, la taille, et s'il est dans le projet.
#[tauri::command]
pub async fn video_describe(app: AppHandle, state: S<'_>, root_path: String, text: String) -> Result<Picked> {
    let st = state.inner().clone();
    blocking(move || with(&app, &st, &root_path, |v| v.describe(&text))).await
}

/// Copie la vidéo dans `videos/` du projet ; renvoie son chemin dans le projet.
#[tauri::command]
pub async fn video_copy(app: AppHandle, state: S<'_>, root_path: String, path: String) -> Result<String> {
    let st = state.inner().clone();
    blocking(move || with(&app, &st, &root_path, |v| v.copy(&path))).await
}

/// Demande à OneDrive de garder la vidéo sur l'ordinateur (il la télécharge ensuite tout seul).
#[tauri::command]
pub async fn video_keep_offline(app: AppHandle, state: S<'_>, root_path: String, source: String) -> Result<()> {
    let st = state.inner().clone();
    blocking(move || with(&app, &st, &root_path, |v| v.keep_offline(&source))).await
}

/// Ouvre une vidéo pour le lecteur : `source` (texte du document, accord vérifié) ou `picked` (fichier que l'utilisateur
/// vient de choisir). Renvoie le nom de son adresse interne.
#[tauri::command]
pub async fn video_open(app: AppHandle, state: S<'_>, root_path: String, source: Option<String>, picked: Option<String>) -> Result<String> {
    let st = state.inner().clone();
    blocking(move || {
        let s: Stream = with(&app, &st, &root_path, |v| match (source, picked) {
            (Some(s), _) => v.open(&s),
            (None, Some(p)) => v.open_picked(&p),
            _ => Err(Error::msg("Aucune vidéo n'est indiquée.")),
        })?;
        Ok(STREAMS.add(s))
    })
    .await
}

#[tauri::command]
pub fn video_close(id: String) {
    STREAMS.close(&id);
}

/// Pages de Typhiv lui-même : les seules à pouvoir lire l'image d'une vidéo (image d'aperçu).
fn own_origin(origin: &str) -> bool {
    ["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"].contains(&origin) || (cfg!(debug_assertions) && origin == "http://localhost:1420")
}

/// Répond au lecteur : un morceau de la vidéo à la fois.
pub fn serve(label: &str, req: &tauri::http::Request<Vec<u8>>) -> tauri::http::Response<Vec<u8>> {
    use tauri::http::{header, Response};
    let header_of = |h: header::HeaderName| req.headers().get(h).and_then(|v| v.to_str().ok());
    let fail = |code: u16| Response::builder().status(code).body(vec![]).unwrap_or_default();
    // L'écran du présentateur ne lit pas de vidéo : le son ne sort que de la présentation.
    // La présentation, et l'écran du présentateur qui montre la même vidéo sans son.
    if label != "main" && label != "diapositives" {
        return fail(403);
    }
    let Some(stream) = STREAMS.get(req.uri().path().trim_start_matches('/')) else { return fail(404) };
    let Ok(part) = stream.read(header_of(header::RANGE)) else { return fail(500) };
    let mut b = Response::builder()
        .status(part.status)
        .header(header::CONTENT_TYPE, part.mime)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, part.body.len())
        .header(header::CACHE_CONTROL, "no-store")
        .header("X-Content-Type-Options", "nosniff");
    if let Some(r) = &part.range {
        b = b.header(header::CONTENT_RANGE, r);
    }
    if let Some(o) = header_of(header::ORIGIN).filter(|o| own_origin(o)) {
        b = b.header(header::ACCESS_CONTROL_ALLOW_ORIGIN, o).header(header::VARY, "Origin");
    }
    b.body(part.body).unwrap_or_default()
}

/// Export « Présentation web ». `into` absent : taille du dossier seulement, rien n'est écrit.
#[tauri::command]
pub async fn export_web(app: AppHandle, state: S<'_>, request: CompileRequest, into: Option<String>, name: String, lang: String, texts: typhive_core::web_export::Texts) -> Result<typhive_core::web_export::WebExport> {
    let st = state.inner().clone();
    blocking(move || {
        let root_path = request.root.clone();
        with(&app, &st, &root_path, |v| typhive_core::web_export::export(&st.engine, &request, v, into.as_deref().map(Path::new), &name, &lang, &texts))
    }).await
}
