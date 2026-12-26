//! Presentation videos: state, consents, copy, and streaming through the internal address `typhiv-video`.
//! All the rules (allowed files, network refused, real MP4…) are in `typhive_core::video`.
use super::*;
use typhive_core::video::{Permissions, Picked, Places, Stream, Streams, VideoStatus, Videos};

/// Videos opened by the player (a random address each).
pub static STREAMS: std::sync::LazyLock<Streams> = std::sync::LazyLock::new(Streams::default);

pub fn with<T>(app: &AppHandle, st: &AppState, root_path: &str, f: impl FnOnce(&Videos) -> T) -> T {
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

/// Adds `video.typ` to the project (and updates `diapo.typ` if it predates videos). True if a file changed.
#[tauri::command]
pub async fn video_helper(root_path: String) -> Result<bool> {
    blocking(move || typhive_core::slides::ensure_video(&root(&root_path))).await
}

/// Where each video stands: ready, to be allowed, not found, online-only… Nothing is downloaded.
#[tauri::command]
pub async fn video_status(app: AppHandle, state: S<'_>, root_path: String, sources: Vec<String>) -> Result<Vec<VideoStatus>> {
    let st = state.inner().clone();
    blocking(move || Ok(with(&app, &st, &root_path, |v| sources.iter().map(|s| v.status(s)).collect()))).await
}

/// Answer to "Allow this document to read this file?", kept on this computer.
#[tauri::command]
pub async fn video_decide(app: AppHandle, state: S<'_>, root_path: String, source: String, path: String, allow: bool) -> Result<VideoStatus> {
    let st = state.inner().clone();
    blocking(move || with(&app, &st, &root_path, |v| v.decide(&source, &path, allow))).await
}

/// File designated by the user for this video (found again, chosen among several, or linked).
#[tauri::command]
pub async fn video_link(app: AppHandle, state: S<'_>, root_path: String, source: String, path: String) -> Result<VideoStatus> {
    let st = state.inner().clone();
    blocking(move || with(&app, &st, &root_path, |v| v.link(&source, &path))).await
}

/// File chosen or text pasted: the text to write in the document, the size, and whether it is in the project.
#[tauri::command]
pub async fn video_describe(app: AppHandle, state: S<'_>, root_path: String, text: String) -> Result<Picked> {
    let st = state.inner().clone();
    blocking(move || with(&app, &st, &root_path, |v| v.describe(&text))).await
}

/// Copies the video into the project's `videos/`; returns its path in the project.
#[tauri::command]
pub async fn video_copy(app: AppHandle, state: S<'_>, root_path: String, path: String) -> Result<String> {
    let st = state.inner().clone();
    blocking(move || with(&app, &st, &root_path, |v| v.copy(&path))).await
}

/// Asks OneDrive to keep the video on the computer (it then downloads it on its own).
#[tauri::command]
pub async fn video_keep_offline(app: AppHandle, state: S<'_>, root_path: String, source: String) -> Result<()> {
    let st = state.inner().clone();
    blocking(move || with(&app, &st, &root_path, |v| v.keep_offline(&source))).await
}

/// Opens a video for the player: `source` (document text, consent checked) or `picked` (file the user
/// just chose). Returns the name of its internal address.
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

/// Pages of Typhiv itself: the only ones that can read a video's image (preview image).
fn own_origin(origin: &str) -> bool {
    ["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"].contains(&origin) || (cfg!(debug_assertions) && origin == "http://localhost:1420")
}

/// Answers the player: one piece of the video at a time.
pub fn serve(label: &str, req: &tauri::http::Request<Vec<u8>>) -> tauri::http::Response<Vec<u8>> {
    use tauri::http::{header, Response};
    let header_of = |h: header::HeaderName| req.headers().get(h).and_then(|v| v.to_str().ok());
    let fail = |code: u16| Response::builder().status(code).body(vec![]).unwrap_or_default();
    // The presenter screen does not play video: the sound only comes from the presentation.
    // The presentation, and the presenter screen showing the same video without sound.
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

/// "Web presentation" export. No `into`: only the folder size, nothing is written.
#[tauri::command]
pub async fn export_web(app: AppHandle, state: S<'_>, request: CompileRequest, into: Option<String>, name: String, lang: String, texts: typhive_core::web_export::Texts) -> Result<typhive_core::web_export::WebExport> {
    let st = state.inner().clone();
    blocking(move || {
        let root_path = request.root.clone();
        with(&app, &st, &root_path, |v| typhive_core::web_export::export(&st.engine, &request, v, into.as_deref().map(Path::new), &name, &lang, &texts))
    }).await
}
