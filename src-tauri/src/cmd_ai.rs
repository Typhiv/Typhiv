//! AI assistant (optional, off by default): keys in the keyring, never sent back to the interface.
use super::*;

pub(crate) fn ai_keyring(provider: &str) -> Option<keyring::Entry> {
    keyring::Entry::new(KEYRING_SERVICE, &format!("ai:{provider}")).ok()
}

pub(crate) fn ai_key(store: &Store, provider: &str) -> Option<String> {
    ai_keyring(provider)
        .and_then(|e| e.get_password().ok())
        .filter(|k| !k.trim().is_empty())
        .or_else(|| typhive_core::ai::load_key_file(store.dir(), provider))
}

/// Saves (or, if empty, erases) the key of an AI service.
#[tauri::command]
pub async fn ai_key_set(state: S<'_>, provider: String, key: String) -> Result<()> {
    if !typhive_core::ai::valid_provider(&provider) {
        return Err(Error::msg("Service d'IA inconnu."));
    }
    let key = key.trim().to_string();
    let entry = ai_keyring(&provider);
    if key.is_empty() {
        if let Some(e) = entry {
            let _ = e.delete_credential();
        }
        typhive_core::ai::delete_key_file(state.store.dir(), &provider);
        return Ok(());
    }
    let in_keyring = entry.map(|e| e.set_password(&key).is_ok() && e.get_password().map(|k| k == key).unwrap_or(false)).unwrap_or(false);
    if in_keyring {
        typhive_core::ai::delete_key_file(state.store.dir(), &provider);
        Ok(())
    } else {
        typhive_core::ai::save_key_file(state.store.dir(), &provider, &key)
    }
}

/// Is a key saved for this service? (the key itself never leaves this part of the application)
#[tauri::command]
pub async fn ai_key_status(state: S<'_>, provider: String) -> Result<bool> {
    Ok(typhive_core::ai::valid_provider(&provider) && ai_key(&state.store, &provider).is_some())
}

/// Asks the service whether the saved key is right: "ok", "bad" or "unknown". The key is only sent to its own service.
#[tauri::command]
pub async fn ai_key_check(state: S<'_>, provider: String, kind: typhive_core::ai::Kind, base: Option<String>) -> Result<&'static str> {
    let key = if typhive_core::ai::valid_provider(&provider) { ai_key(&state.store, &provider) } else { None };
    let Some(key) = key else { return Ok("bad") };
    Ok(match typhive_core::ai::key_works(&provider, kind, base.as_deref(), &key).await { Some(true) => "ok", Some(false) => "bad", None => "unknown" })
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AiRequest {
    provider: String,
    kind: typhive_core::ai::Kind,
    base: Option<String>,
    model: String,
    lang: String,
    scope: typhive_core::ai::Scope,
    root_path: Option<String>,
    main: Option<String>,
    active: Option<String>,
    line: Option<usize>,
    #[serde(default)]
    problems: Option<String>,
    #[serde(default)]
    compiles: bool,
    #[serde(default)]
    mentioned: Vec<String>,
    #[serde(default)]
    only_listed: bool,
    /// The whole project is allowed, even if a single file is attached (short request).
    #[serde(default)]
    whole: bool,
    #[serde(default)]
    debug: bool,
    /// Number of the question, to be able to stop it ("Stop" button).
    #[serde(default)]
    request_id: Option<String>,
    #[serde(default)]
    unsaved: std::collections::HashMap<String, String>,
    messages: Vec<typhive_core::ai::ChatMsg>,
    /// Short request about a text (correct, rephrase, translate): a single answer, reduced thinking.
    #[serde(default)]
    quick: bool,
    /// Review of the whole document: the text is in the question, with instructions made for it.
    #[serde(default)]
    review: bool,
    /// The AI consults the project itself: the files it is allowed to read.
    #[serde(default)]
    readable: Option<Vec<String>>,
}

pub(crate) async fn ai_system(req: &AiRequest) -> Result<String> {
    let w = typhive_core::ai::Where { debug: req.debug, only_listed: req.only_listed, whole: req.whole, budget: (req.kind == typhive_core::ai::Kind::Ollama).then_some(typhive_core::ai::OLLAMA_BUDGET), mentioned: req.mentioned.clone(), main: req.main.clone(), active: req.active.clone(), line: req.line, problems: req.problems.clone(), compiles: req.compiles };
    let (root_path, scope, unsaved, lang) = (req.root_path.clone(), req.scope, req.unsaved.clone(), req.lang.clone());
    if let (Some(readable), Some(root)) = (req.readable.clone(), root_path.clone()) {
        return blocking(move || Ok(typhive_core::ai::build_agent_system(std::path::Path::new(&root), &lang, &w, &readable, &unsaved))).await;
    }
    if req.review {
        return blocking(move || Ok(typhive_core::ai::build_review_system(root_path.as_deref().map(std::path::Path::new), &lang, &unsaved))).await;
    }
    if req.quick {
        return blocking(move || Ok(typhive_core::ai::build_quick_system(root_path.as_deref().map(std::path::Path::new), &lang, scope, &w, &unsaved))).await;
    }
    blocking(move || Ok(typhive_core::ai::build_system(root_path.as_deref().map(std::path::Path::new), &lang, scope, &w, &unsaved))).await
}

/// Sends a conversation to the chosen service, with the requested project context.
#[tauri::command]
pub async fn ai_chat(app: tauri::AppHandle, state: S<'_>, req: AiRequest) -> Result<String> {
    let key = if typhive_core::ai::valid_provider(&req.provider) { ai_key(&state.store, &req.provider) } else { None };
    // Preparation included: "Stop" works from the start, even while reading a large project.
    let call = async {
        let system = ai_system(&req).await?;
        if req.quick {
            // A single new attempt, at once: afterwards, the interface moves to the service's other model if there is
            // one.
            let pauses = [std::time::Duration::from_secs(1)];
            return typhive_core::ai::chat_quick(req.kind, req.base.as_deref(), &req.model, key.as_deref(), &system, &req.messages, &pauses).await;
        }
        typhive_core::ai::chat_with(req.kind, req.base.as_deref(), &req.model, key.as_deref(), &system, &req.messages, &[std::time::Duration::from_secs(1)]).await
    };
    let Some(id) = req.request_id.clone() else { return call.await };
    let stop = AI_RUNNING.start(&id);
    let out = typhive_core::ai::until_stopped(typhive_core::ai::watched(live(app, &id), call), stop).await;
    AI_RUNNING.done(&id);
    out
}

/// Attachments of a discussion that still exist (the others were moved or deleted).
#[tauri::command]
pub async fn ai_files_left(files: Vec<String>) -> Result<Vec<String>> {
    blocking(move || Ok(files.into_iter().filter(|f| std::path::Path::new(f).is_file()).collect())).await
}

/// Starting instructions of the "the AI consults the project itself" mode (once per question).
#[tauri::command]
pub async fn ai_agent_system(req: AiRequest) -> Result<String> {
    ai_system(&req).await
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AiStepRequest {
    provider: String,
    kind: typhive_core::ai::Kind,
    base: Option<String>,
    model: String,
    system: String,
    messages: Vec<typhive_core::ai::AgentMsg>,
    tools: Vec<typhive_core::ai::ToolSpec>,
    request_id: String,
    /// The quick answer was not enough: full thinking.
    #[serde(default)]
    deep: bool,
}

/// One step: the model answers, or requests tools (run by the interface, never writing anything).
#[tauri::command]
pub async fn ai_agent_step(app: tauri::AppHandle, state: S<'_>, req: AiStepRequest) -> Result<typhive_core::ai::AgentStep> {
    let key = if typhive_core::ai::valid_provider(&req.provider) { ai_key(&state.store, &req.provider) } else { None };
    // A single new attempt: afterwards the interface moves to the other model, then pauses (src/lib/ai-relay.ts).
    let pauses = [std::time::Duration::from_secs(1)];
    let call = typhive_core::ai::step_with(req.kind, req.base.as_deref(), &req.model, key.as_deref(), &req.system, &req.messages, &req.tools, &pauses, req.deep);
    let stop = AI_RUNNING.start(&req.request_id);
    let out = typhive_core::ai::until_stopped(typhive_core::ai::watched(live(app, &req.request_id), call), stop).await;
    AI_RUNNING.done(&req.request_id);
    out
}

/// Typst documentation (offline) of a function, or search by English words.
#[tauri::command]
pub async fn typst_docs(query: String) -> Result<Option<String>> {
    blocking(move || Ok(typhive_core::typst_docs::lookup(&query))).await
}

/// Internet for the AI: searches the official documentation and the "Typst Examples Book".
#[tauri::command]
pub async fn ai_web_search(query: String) -> Result<String> {
    typhive_core::ai_web::search(&query).await
}

/// Reads a web page; unknown site: returns the address to be accepted (`allowed`).
#[tauri::command]
pub async fn ai_web_read(url: String, part: usize, allowed: bool) -> Result<typhive_core::ai_web::WebPage> {
    typhive_core::ai_web::read(&url, part, allowed).await
}

/// A chapter of the "how to code in Typst" guide (offline), for the AI.
#[tauri::command]
pub async fn typst_guide(topic: String) -> Result<String> {
    Ok(typhive_core::typst_guide::chapter(&topic))
}

/// Piece of answer shown while the AI writes (same shape in src/lib/ai-live.ts).
#[derive(Clone, serde::Serialize)]
struct AiLive {
    id: String,
    kind: &'static str,
    text: String,
}

/// Sends the interface what the AI writes, in small batches (one message per letter would slow the display down).
fn live(app: tauri::AppHandle, id: &str) -> typhive_core::ai::Watcher {
    use tauri::Emitter;
    let id = id.to_string();
    let waiting = std::sync::Mutex::new((std::time::Instant::now(), "start", String::new()));
    std::sync::Arc::new(move |kind, text| {
        let mut w = waiting.lock().unwrap_or_else(|e| e.into_inner());
        let send = |kind, text: String| { let _ = app.emit("ai-live", AiLive { id: id.clone(), kind, text }); };
        if kind == "start" {
            w.2.clear();
            return send(kind, String::new());
        }
        if w.1 != kind {
            let old = std::mem::take(&mut w.2);
            if !old.is_empty() {
                send(w.1, old);
            }
            w.1 = kind;
        }
        w.2.push_str(text);
        if w.0.elapsed().as_millis() >= 80 {
            w.0 = std::time::Instant::now();
            send(kind, std::mem::take(&mut w.2));
        }
    })
}

static AI_RUNNING: std::sync::LazyLock<typhive_core::ai::Running> = std::sync::LazyLock::new(Default::default);

/// "Stop" button: cuts the answer in progress (the connection to the service is closed).
#[tauri::command]
pub async fn ai_stop(request_id: String) -> Result<bool> {
    Ok(AI_RUNNING.stop(&request_id))
}

/// Image pasted into the question (screenshot): stored in a temporary folder, outside the project, to be attached.
#[tauri::command]
pub async fn ai_save_pasted(data: String, ext: String, name: Option<String>) -> Result<String> {
    use base64::Engine as _;
    let ext = match ext.to_ascii_lowercase().as_str() {
        "png" => "png",
        "jpg" | "jpeg" => "jpg",
        "webp" => "webp",
        "gif" => "gif",
        "pdf" => "pdf",
        _ => return Err(Error::msg("Seuls les PDF et les images (PNG, JPG, WebP, GIF) peuvent être joints.")),
    };
    blocking(move || {
        let bytes = base64::engine::general_purpose::STANDARD.decode(data.trim()).map_err(|_| Error::msg("Image collée illisible."))?;
        let dir = std::env::temp_dir().join("typhive-ia");
        std::fs::create_dir_all(&dir)?;
        let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
        // File chosen or dropped: its name is kept, the AI mentions it in its answer.
        let stem: String = name.as_deref().and_then(|n| std::path::Path::new(n).file_stem()).map(|s| s.to_string_lossy().chars().filter(|c| c.is_alphanumeric() || " -_.".contains(*c)).take(80).collect()).unwrap_or_default();
        let path = if stem.trim().is_empty() { dir.join(format!("capture-{stamp}.{ext}")) } else {
            let own = dir.join(stamp.to_string());
            std::fs::create_dir_all(&own)?;
            own.join(format!("{}.{ext}", stem.trim()))
        };
        std::fs::write(&path, bytes)?;
        Ok(path.to_string_lossy().to_string())
    })
    .await
}

/// Functions defined in the project (`#let name(…)`): hover tooltip and list given to the AI.
#[tauri::command]
pub async fn project_functions(root_path: String, unsaved: std::collections::HashMap<String, String>) -> Result<Vec<typhive_core::ai::FnDef>> {
    blocking(move || Ok(typhive_core::ai::project_functions(std::path::Path::new(&root_path), &unsaved))).await
}

/// The full request, as text, to paste into a web AI.
#[tauri::command]
pub async fn ai_prompt(req: AiRequest) -> Result<String> {
    let system = ai_system(&req).await?;
    Ok(typhive_core::ai::web_prompt(&system, &req.messages))
}

#[tauri::command]
pub async fn ai_models(state: S<'_>, provider: String, kind: typhive_core::ai::Kind, base: Option<String>) -> Result<Vec<String>> {
    let key = if typhive_core::ai::valid_provider(&provider) { ai_key(&state.store, &provider) } else { None };
    typhive_core::ai::list_models(kind, base.as_deref(), key.as_deref()).await
}
