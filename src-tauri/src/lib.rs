//! Coque Tauri : expose le cœur (`typhive-core`) au frontend sous forme de commandes.
//! Aucune logique métier ici — seulement de la plomberie, pour que tout reste testable dans le cœur.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use base64::Engine as _;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use typhive_core::engine::{CompileOutput, CompileRequest, Engine, JumpTarget, PreviewHit, RenderedPage};
use typhive_core::accounts::Account;
use typhive_core::guard::Stage;
use typhive_core::git::{Choice, Commit, Git, PullOutcome, Segment, Status};
use typhive_core::github::{self, Collaborator, DeviceCode, GhUser, GitHub, PollResult, Repo, TypstUpdate};
use typhive_core::project::{self, Entry, Hit, SearchOptions};
use typhive_core::session::{Renewal, Renewer, Vault};
use typhive_core::store::{Settings, Snippet, Store};
use typhive_core::{Error, Result, TYPST_VERSION};

const KEYRING_SERVICE: &str = "typhive";
const KEYRING_USER: &str = "github";

// Les commandes sont rangées par thème ; chaque fichier commence par « use super::* » pour reprendre les imports ci-dessus.
mod tokens;
mod cmd_app;
mod cmd_projects;
mod cmd_document;
mod cmd_git;
mod cmd_github;
mod cmd_ai;
mod cmd_team;
mod cmd_video;
use tokens::*;
use cmd_app::{updater_on, UPDATER_PUBKEY};

/// Met en attente une demande de mémoire démesurée au lieu de laisser Typhiv disparaître (voir `guard`).
#[global_allocator]
static MEMORY: typhive_core::guard::Careful = typhive_core::guard::Careful;

/// Document qui dévore la mémoire : l'interface enregistre les textes, puis Typhiv se relance si l'arrêt n'a pas suffi.
fn on_greedy(app: &AppHandle, stage: Stage) {
    let _ = app.emit("save-now", ());
    if stage == Stage::Restart {
        std::thread::sleep(std::time::Duration::from_millis(800));
        app.request_restart();
    }
}

pub struct AppState {
    engine: Engine,
    store: Store,
    login_cancel: Mutex<Option<Arc<AtomicBool>>>,
    /// Dossier ou fichier que l'ordinateur demande d'ouvrir (lancement, double-clic), pas encore pris par l'interface.
    opened: Mutex<Option<PathBuf>>,
    /// Renouvelle la connexion GitHub avant qu'elle n'expire.
    renewer: Renewer,
}

type S<'a> = State<'a, Arc<AppState>>;

/// Les opérations de fichiers et de git sont bloquantes : on les sort du fil principal.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| Error::msg(format!("Tâche interrompue : {e}")))?
}

fn root(p: &str) -> PathBuf {
    PathBuf::from(p)
}

/// Utilise le Git fourni avec l'application (MinGit, Windows) s'il est présent, sinon celui du système.
fn use_bundled_git(app: &AppHandle) {
    let exe = if cfg!(windows) { "cmd/git.exe" } else { "bin/git" };
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(res) = app.path().resource_dir() {
        candidates.push(res.join("resources").join("mingit").join(exe));
        candidates.push(res.join("mingit").join(exe));
    }
    if cfg!(debug_assertions) {
        candidates.push(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources").join("mingit").join(exe));
    }
    // Sans attendre : le démarrage ne doit pas patienter pour le lancement d'un programme (lent avec un antivirus).
    let used = candidates.into_iter().any(Git::use_bundled_lazy);
    typhive_core::journal::log("INFO", &format!("Git : {}", if used { "version incluse dans l'application" } else { "version du système" }));
}

/// Ramène la fenêtre devant (Typhiv relancé alors qu'il est déjà ouvert).
#[cfg(desktop)]
fn show_window(app: &AppHandle) {
    for w in app.webview_windows().values() {
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();
    // Typhiv déjà ouvert : un double-clic sur un fichier l'ouvre dans la même fenêtre. Doit rester le premier module ajouté.
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            if cmd_app::note_opened(&app.state::<Arc<AppState>>(), args.into_iter().skip(1), Path::new(&cwd)) {
                let _ = app.emit("open-path", ());
            }
            show_window(app);
        }));
    }
    builder = builder.plugin(tauri_plugin_dialog::init()).plugin(tauri_plugin_opener::init());
    if updater_on() {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().pubkey(UPDATER_PUBKEY.unwrap_or_default().trim()).build());
    }
    // Vidéos de la présentation, lues par morceaux (rien d'autre ne passe par cette adresse).
    builder = builder.register_asynchronous_uri_scheme_protocol("typhiv-video", |ctx, req, reply| {
        let label = ctx.webview_label().to_string();
        tauri::async_runtime::spawn_blocking(move || reply.respond(cmd_video::serve(&label, &req)));
    });
    builder
        .setup(|app| {
            let dir = app.path().app_config_dir()?;
            typhive_core::journal::init(&dir);
            use_bundled_git(app.handle());
            let state = AppState { engine: Engine::new(), store: Store::new(dir), login_cancel: Mutex::new(None), opened: Mutex::new(None), renewer: Renewer::new(github::WEB) };
            let handle = app.handle().clone();
            if let Some(root) = typhive_core::guard::init(state.store.dir(), move |stage| on_greedy(&handle, stage)) {
                cmd_app::note_opened(&state, [root], Path::new(""));
            }
            cmd_app::note_opened(&state, std::env::args().skip(1), &std::env::current_dir().unwrap_or_default());
            app.manage(Arc::new(state));
            Git::warm_up();
            // Charge les polices en arrière-plan, juste après l'affichage de la fenêtre : la première compilation est ainsi
            // instantanée, sans voler de processeur à l'ouverture de l'interface.
            std::thread::spawn(|| {
                std::thread::sleep(std::time::Duration::from_millis(700));
                typhive_core::world::warm_up();
            });
            Ok(())
        })
        // Fenêtre principale fermée : l'aperçu séparé et l'écran du présentateur se ferment avec elle.
        .on_window_event(|w, e| {
            if w.label() == "main" && matches!(e, tauri::WindowEvent::Destroyed) {
                w.app_handle().exit(0);
            }
        })
        // Chaque commande appelée par src/api.ts doit figurer ici (vérifié par src/lib/tauri-contract.test.ts).
        .invoke_handler(tauri::generate_handler![
            // application : réglages, journal, mises à jour, fichiers hors projet
            cmd_app::app_info, cmd_app::guide_pdf, cmd_app::guide_save, cmd_app::log_event, cmd_app::opened_path, cmd_app::project_from_file, cmd_app::default_projects_dir, cmd_app::check_typst_update, cmd_app::get_settings, cmd_app::recent_list, cmd_app::recent_change, cmd_app::save_settings,
            cmd_app::get_snippets, cmd_app::save_snippets, cmd_app::snippet_catalog, cmd_app::updater_check, cmd_app::updater_install, cmd_app::log_tail,
            cmd_app::file_dialog, cmd_app::read_external_text, cmd_app::write_external_text,
            // projets et fichiers
            cmd_projects::create_project, cmd_projects::project_cards, cmd_projects::open_project, cmd_projects::list_tree, cmd_projects::read_text, cmd_projects::read_blob, cmd_projects::write_text, cmd_projects::create_file, cmd_projects::create_dir,
            cmd_projects::delete_entry, cmd_projects::trash_project, cmd_projects::trash_lists, cmd_projects::trash_projects, cmd_projects::trash_project_restore, cmd_projects::trash_project_purge, cmd_projects::trash_restore, cmd_projects::trash_purge, cmd_projects::open_in_system, cmd_projects::rename_entry, cmd_projects::replace_file, cmd_projects::import_paths, cmd_projects::get_main_file, cmd_projects::set_main_file,
            cmd_projects::search_project, cmd_projects::replace_project, cmd_projects::project_duplicate, cmd_projects::project_relocate, cmd_projects::project_rename_right, cmd_projects::project_template_get, cmd_projects::project_template_set,
            cmd_document::save_pasted_image, cmd_projects::zip_export, cmd_projects::zip_import,
            // modèles (personnels, dépôts GitHub, catalogue Typst Universe)
            cmd_projects::template_list, cmd_projects::template_refresh, cmd_projects::template_create, cmd_projects::template_save, cmd_projects::template_delete, cmd_projects::template_rename,
            cmd_projects::template_duplicate, cmd_projects::template_preview, cmd_projects::template_path, cmd_projects::template_touch,
            cmd_projects::universe_list, cmd_projects::universe_refresh, cmd_projects::universe_thumb,
            // compilation, aperçu, export
            cmd_document::compile, cmd_document::compile_retry, cmd_document::slides_helper, cmd_document::schemas_helper, cmd_document::schema_preview, cmd_document::annotations_read, cmd_document::annotations_write, cmd_document::annotations_tidy, cmd_document::annotation_preview, cmd_document::check_compile, cmd_document::note_spots, cmd_document::note_fits, cmd_document::page_image, cmd_document::render_page, cmd_document::preview_save, cmd_document::preview_cached, cmd_document::export_pdf, cmd_document::export_pages, cmd_document::outline_document, cmd_document::preview_click, cmd_document::preview_locate, cmd_document::preview_search,
            cmd_document::hover_info, cmd_document::rename_symbol, cmd_document::signature_help, cmd_document::definition_at, cmd_document::format_typst, cmd_document::prefetch_packages, cmd_document::list_fonts,
            // vidéos des présentations
            cmd_video::video_helper, cmd_video::video_status, cmd_video::video_decide, cmd_video::video_link, cmd_video::video_describe, cmd_video::video_copy, cmd_video::video_keep_offline, cmd_video::video_open, cmd_video::video_close, cmd_video::export_web,
            // outils d'écriture : orthographe, grammaire, bibliographie, commentaires, vérifications, sauvegardes
            cmd_document::spell_zones, cmd_document::grammar_check, cmd_document::bib_analyze, cmd_document::bib_add, cmd_document::bib_doi, cmd_document::rename_label,
            cmd_document::scan_comments, cmd_document::clean_comments, cmd_document::progress_list, cmd_document::progress_set, cmd_document::suggestions_list, cmd_document::suggestion_save, cmd_document::suggestion_delete, cmd_document::export_clean_zip, cmd_document::check_files, cmd_document::reduce_images,
            cmd_document::backup_now, cmd_document::backup_list, cmd_document::backup_versions, cmd_document::backup_restore,
            // Git
            cmd_git::git_status, cmd_git::git_init, cmd_git::git_stage, cmd_git::git_stage_all, cmd_git::git_repair_push, cmd_git::git_unstage, cmd_git::git_discard, cmd_git::git_commit, cmd_git::git_log, cmd_git::git_diff,
            cmd_git::git_create_tag, cmd_git::git_delete_tag, cmd_git::git_share_tag, cmd_git::git_restore_version, cmd_git::git_file_at, cmd_git::git_changed_between,
            cmd_git::git_set_identity, cmd_git::git_fetch, cmd_git::git_pull, cmd_git::git_push, cmd_git::git_incoming,
            cmd_git::git_conflict_segments, cmd_git::git_resolve_conflicts, cmd_git::git_resolve_side, cmd_git::git_finish_merge, cmd_git::git_abort_merge,
            cmd_git::git_maintenance, cmd_git::git_repo_size, cmd_git::git_clean_preview, cmd_git::git_clean_untracked, cmd_git::git_remove_remote, cmd_git::git_remove_repo,
            cmd_git::claims_load, cmd_git::claims_set,
            // GitHub : connexion et comptes
            cmd_github::github_login_start, cmd_github::github_login_cancel, cmd_github::github_token_login, cmd_github::github_user, cmd_github::github_user_cached, cmd_github::github_logout,
            cmd_github::github_accounts, cmd_github::github_switch, cmd_github::github_best_account,
            // GitHub : dépôts, partage, invitations
            cmd_github::github_publish, cmd_github::github_list_repos, cmd_github::github_can_delete, cmd_github::github_delete_repo, cmd_github::github_clone, cmd_github::github_repo_info, cmd_github::github_rename_repo,
            cmd_github::github_set_visibility, cmd_github::github_collaborators, cmd_github::github_invite, cmd_github::github_remove_collaborator, cmd_github::github_cancel_invitation,
            cmd_github::github_received_invitations, cmd_github::github_org_invitations, cmd_github::github_answer_invitation,
            cmd_team::team_list, cmd_team::team_subteam, cmd_team::team_people, cmd_team::team_can_manage, cmd_team::team_admin, cmd_team::team_clone, cmd_team::team_reminder,
            cmd_team::team_templates, cmd_team::team_templates_refresh, cmd_team::team_template_save, cmd_team::team_template_remove, cmd_team::team_templates_manager, cmd_team::team_template_copy, cmd_team::team_template_started, cmd_team::team_template_open, cmd_team::team_template_forget, cmd_team::team_commons, cmd_team::team_commons_add, cmd_team::team_commons_remove, cmd_team::commons_status, cmd_team::commons_use, cmd_team::commons_update, cmd_team::commons_unlink, cmd_team::team_topic_new, cmd_team::team_messages, cmd_team::team_reply, cmd_team::team_topic_open,
            // assistant IA (facultatif, désactivé par défaut)
            cmd_ai::ai_key_set, cmd_ai::ai_key_status, cmd_ai::ai_chat, cmd_ai::ai_save_pasted, cmd_ai::ai_stop,
            cmd_ai::ai_files_left, cmd_ai::ai_agent_system, cmd_ai::ai_agent_step, cmd_ai::typst_docs, cmd_ai::ai_web_search, cmd_ai::ai_web_read, cmd_ai::typst_guide, cmd_ai::ai_prompt, cmd_ai::ai_models, cmd_ai::project_functions,
        ])
        .build(tauri::generate_context!())
        .expect("erreur au lancement de Typhiv")
        .run(|_app, _event| {
            // Mac : un double-clic n'arrive pas en argument, mais par cet évènement.
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            if let tauri::RunEvent::Opened { urls } = _event {
                let paths = urls.iter().filter_map(|u| u.to_file_path().ok()).map(|p| p.to_string_lossy().into_owned());
                if cmd_app::note_opened(&_app.state::<Arc<AppState>>(), paths, Path::new("/")) {
                    let _ = _app.emit("open-path", ());
                }
            }
        });
}
