//! Commands of the "Team" space: projects of a GitHub organisation and its sub-teams, one-click copy,
//! internal reminders and discussions. (The logic is in typhive_core::team; here, only the plumbing.)
//! `sub` = a sub-team (its GitHub identifier, e.g. "redaction"); absent = the whole team.
use super::*;
use typhive_core::commons::{self, CommonFile, Linked};
use typhive_core::github::{Message, Topic};
use typhive_core::org_admin::{OrgDone, OrgOp};
use typhive_core::team::{self, People, Reminder, ReminderOp, SubTeam, Team};

#[derive(Serialize, Default)]
pub(crate) struct TeamsOut {
    teams: Vec<Team>,
    /// Date of the last successful read on GitHub (ISO), `None` if never read.
    fetched_at: Option<String>,
    /// Reading from GitHub failed (offline…): `teams` is then the last known list.
    error: Option<String>,
}

/// Name of the local copy: one file per GitHub account.
fn cache_key(store: &Store) -> String {
    store.active_login().unwrap_or_else(|| "compte".into())
}

/// A failed write of the local copy prevents nothing: it is only recorded in the log.
fn log_cache(r: Result<()>) {
    if let Err(e) = r {
        typhive_core::journal::log("EQUIPE", &format!("copie locale : {e}"));
    }
}

/// Teams of the signed-in account. `refresh` = read again on GitHub (otherwise: the last known list, instant and offline).
#[tauri::command]
pub async fn team_list(app: AppHandle, state: S<'_>, refresh: bool) -> Result<TeamsOut> {
    if state.store.active_login().map(|l| account_token(&state.store, &l)).unwrap_or_else(|| legacy_token(&state.store)).is_none() {
        return Ok(TeamsOut::default()); // not signed in
    }
    let (dir, key) = (state.store.dir().to_path_buf(), cache_key(&state.store));
    let mut out = TeamsOut::default();
    if refresh {
        let read = match require_token(&state).await {
            Ok(token) => team::fetch_teams(&GitHub::new(token)).await,
            Err(e) => Err(e),
        };
        match read {
            Ok(mut teams) => {
                team::keep_on_demand(&team::load_cache(&dir, &key).teams, &mut teams);
                let at = team::now_iso();
                log_cache(team::cache_set_teams(&dir, &key, &teams, &at));
                out.teams = teams;
                out.fetched_at = Some(at);
            }
            Err(e) => out.error = Some(e.to_string()),
        }
    }
    if out.fetched_at.is_none() {
        let c = team::load_cache(&dir, &key);
        out.teams = c.teams;
        out.fetched_at = c.fetched_at;
    }
    let recent = state.store.settings().recent_projects;
    let projects_dir = cmd_app::default_projects_dir(app);
    let mut teams = std::mem::take(&mut out.teams);
    out.teams = blocking(move || {
        let pd = (!projects_dir.is_empty()).then(|| PathBuf::from(&projects_dir));
        let copies = team::local_copies(&team::candidate_dirs(&recent, pd.as_deref()));
        team::mark_local(&mut teams, &copies);
        Ok(teams)
    })
    .await?;
    Ok(out)
}

/// Content of a sub-team opened by the organisation owner (they are not a member: it is not
/// read again at each check). Also kept offline.
#[tauri::command]
pub async fn team_subteam(state: S<'_>, org: String, sub: String) -> Result<SubTeam> {
    let (dir, login) = (state.store.dir().to_path_buf(), cache_key(&state.store));
    let known = team::load_cache(&dir, &login)
        .teams
        .into_iter()
        .find(|t| t.login.eq_ignore_ascii_case(&org))
        .and_then(|t| t.subteams.into_iter().find(|s| s.slug == sub))
        .ok_or_else(|| Error::msg("Cette sous-équipe n'existe plus : actualisez la liste."))?;
    let gh = GitHub::new(require_token(&state).await?);
    let fresh = team::read_subteam(&gh, &org, &known).await?;
    log_cache(team::cache_set_subteam(&dir, &login, &org, &fresh));
    Ok(fresh)
}

/// Members of a team and its sub-teams: read again on GitHub if `refresh`, otherwise (or if GitHub does not answer)
/// those kept on the computer.
#[tauri::command]
pub async fn team_people(state: S<'_>, org: String, refresh: bool) -> Result<People> {
    let (dir, login) = (state.store.dir().to_path_buf(), cache_key(&state.store));
    let cache = team::load_cache(&dir, &login);
    let known = cache.people.get(&org.to_lowercase()).cloned();
    if !refresh {
        return Ok(known.unwrap_or_default());
    }
    let here = cache.teams.iter().find(|t| t.login.eq_ignore_ascii_case(&org));
    let slugs: Vec<String> = here.map(|t| t.subteams.iter().map(|s| s.slug.clone()).collect()).unwrap_or_default();
    let owner = here.is_some_and(|t| t.owner);
    let read = match require_token(&state).await {
        Ok(token) => team::fetch_people(&GitHub::new(token), &org, &slugs, owner).await,
        Err(e) => Err(e),
    };
    match (read, known) {
        (Ok(p), _) => {
            log_cache(team::cache_set_people(&dir, &login, &org, &p));
            Ok(p)
        }
        (Err(_), Some(k)) => Ok(k),
        (Err(e), None) => Err(e),
    }
}

/// Does the sign-in already have permission to manage a team (members, sub-teams)?
#[tauri::command]
pub async fn team_can_manage(state: S<'_>) -> Result<bool> {
    GitHub::new(require_token(&state).await?).can_manage_orgs().await
}

/// Applies a change requested by a team administrator (members, sub-teams, assigned projects).
#[tauri::command]
pub async fn team_admin(state: S<'_>, org: String, op: OrgOp) -> Result<OrgDone> {
    let gh = GitHub::new(require_token(&state).await?);
    let inside = match &op {
        OrgOp::MoveTeam { sub, .. } => {
            let cache = team::load_cache(state.store.dir(), &cache_key(&state.store));
            cache.teams.iter().find(|t| t.login.eq_ignore_ascii_case(&org)).map(|t| team::inside(&t.subteams, sub)).unwrap_or_default()
        }
        _ => vec![],
    };
    let done = gh.org_admin(&org, &op, &inside, chrono::Utc::now()).await?;
    typhive_core::journal::log("EQUIPE", &format!("{org} : {op:?}"));
    Ok(done)
}

/// Copies a team project onto this computer, in one click: into the projects folder (Documents\Typhiv),
/// under a free name ("memoire", otherwise "memoire-2"…). Returns the folder created.
#[tauri::command]
pub async fn team_clone(app: AppHandle, state: S<'_>, clone_url: String, name: String) -> Result<String> {
    if !clone_url.starts_with("https://github.com/") {
        return Err(Error::msg("Adresse de projet invalide."));
    }
    let token = require_token(&state).await?;
    let parent = cmd_app::default_projects_dir(app);
    if parent.is_empty() {
        return Err(Error::msg("Dossier des projets introuvable sur cet ordinateur."));
    }
    let st = state.inner().clone();
    blocking(move || {
        let parent = PathBuf::from(parent);
        std::fs::create_dir_all(&parent)?;
        let dest = team::free_dest(&parent, &name)?;
        Git::clone_repo(&clone_url, &dest, Some(token))?;
        let p = dest.to_string_lossy().into_owned();
        st.store.add_recent(&p)?;
        Ok(p)
    })
    .await
}

/// Adds, ticks, unticks or deletes a reminder. Returns the new list (also kept offline).
#[tauri::command]
pub async fn team_reminder(state: S<'_>, org: String, sub: Option<String>, op: ReminderOp) -> Result<Vec<Reminder>> {
    let gh = GitHub::new(require_token(&state).await?);
    let who = gh.user().await?.login;
    let list = team::change_reminders_now(&gh, &org, sub.as_deref(), &who, &op).await?;
    log_cache(team::cache_set_reminders(state.store.dir(), &cache_key(&state.store), &org, sub.as_deref(), &list));
    Ok(list)
}

/// Opens a discussion topic.
#[tauri::command]
pub async fn team_topic_new(state: S<'_>, org: String, sub: Option<String>, title: String, body: String) -> Result<Topic> {
    let gh = GitHub::new(require_token(&state).await?);
    let topic = team::start_topic(&gh, &org, sub.as_deref(), &title, &body).await?;
    log_cache(team::cache_set_topic(state.store.dir(), &cache_key(&state.store), &org, sub.as_deref(), &topic));
    Ok(topic)
}

/// Replies of a topic: read again on GitHub if `refresh` (otherwise, or offline: those kept on the computer).
#[tauri::command]
pub async fn team_messages(state: S<'_>, org: String, sub: Option<String>, number: u64, refresh: bool) -> Result<Vec<Message>> {
    let (dir, login) = (state.store.dir().to_path_buf(), cache_key(&state.store));
    let key = team::topic_key(&org, sub.as_deref(), number);
    let cached = team::cache_messages(&dir, &login, &key);
    if !refresh {
        return Ok(cached);
    }
    let gh = GitHub::new(require_token(&state).await?);
    match team::read_replies(&gh, &org, sub.as_deref(), number).await {
        Ok(list) => {
            log_cache(team::cache_set_messages(&dir, &login, &key, &list));
            Ok(list)
        }
        Err(_) if !cached.is_empty() => Ok(cached),
        Err(e) => Err(e),
    }
}

#[derive(Serialize)]
pub(crate) struct ReplyOut {
    message: Message,
    /// The topic with its new activity date (so as not to announce one's own reply as new).
    topic: Topic,
}

/// Replies in a topic.
#[tauri::command]
pub async fn team_reply(state: S<'_>, org: String, sub: Option<String>, number: u64, body: String) -> Result<ReplyOut> {
    let gh = GitHub::new(require_token(&state).await?);
    let (message, topic) = team::post_reply(&gh, &org, sub.as_deref(), number, &body).await?;
    let (dir, login) = (state.store.dir().to_path_buf(), cache_key(&state.store));
    let key = team::topic_key(&org, sub.as_deref(), number);
    let mut list = team::cache_messages(&dir, &login, &key);
    if !list.iter().any(|m| m.id == message.id) {
        list.push(message.clone());
    }
    log_cache(team::cache_set_messages(&dir, &login, &key, &list));
    log_cache(team::cache_set_topic(&dir, &login, &org, sub.as_deref(), &topic));
    Ok(ReplyOut { message, topic })
}

/// Closes (`open` = false) or reopens a topic.
#[tauri::command]
pub async fn team_topic_open(state: S<'_>, org: String, sub: Option<String>, number: u64, open: bool) -> Result<Topic> {
    let gh = GitHub::new(require_token(&state).await?);
    let topic = gh.set_topic_open(&org, &team::space_repo(sub.as_deref()), number, open).await?;
    log_cache(team::cache_set_topic(state.store.dir(), &cache_key(&state.store), &org, sub.as_deref(), &topic));
    Ok(topic)
}

// ───────────── templates of the team or a sub-team (typhive_core::team_templates) ─────────────

use typhive_core::team_templates::{self, Content, Place};
use typhive_core::templates::{self, TemplateInfo};

/// Name shown as origin: "team", or "team › Sub-team".
fn space_label(team: &Team, sub: Option<&SubTeam>) -> String {
    match sub {
        None => team.login.clone(),
        Some(s) => format!("{} › {}", team.login, s.name),
    }
}

/// All known team templates of the signed-in account (without internet), for the "New project" window.
pub(crate) fn known_templates(store: &Store) -> Vec<TemplateInfo> {
    if store.active_login().is_none() {
        return vec![];
    }
    let dir = store.dir();
    let mut out = vec![];
    for t in &team::load_cache(dir, &cache_key(store)).teams {
        out.extend(team_templates::list(dir, &t.login, None, &space_label(t, None)));
        for s in t.subteams.iter().filter(|s| s.access != team::Access::None) {
            out.extend(team_templates::list(dir, &t.login, Some(&s.slug), &space_label(t, Some(s))));
        }
    }
    out
}

/// Reads again the templates of all the teams one is a member of, for the "New project" window. An unreadable space
/// does not prevent the others: its last copy stays.
#[tauri::command]
pub async fn team_templates_refresh(state: S<'_>) -> Result<()> {
    let gh = GitHub::new(require_token(&state).await?);
    let dir = state.store.dir();
    for t in &team::load_cache(dir, &cache_key(&state.store)).teams {
        let subs = t.subteams.iter().filter(|s| matches!(s.access, team::Access::Member | team::Access::Inherited)).map(|s| Some(s.slug.as_str()));
        for sub in std::iter::once(None).chain(subs) {
            let _ = team_templates::refresh(&gh, dir, &t.login, sub, None).await;
        }
    }
    Ok(())
}

async fn templates_of(state: &S<'_>, org: String, sub: Option<String>) -> Result<Vec<TemplateInfo>> {
    let (dir, login) = (state.store.dir().to_path_buf(), cache_key(&state.store));
    blocking(move || {
        let label = team::load_cache(&dir, &login)
            .teams
            .iter()
            .find(|t| t.login.eq_ignore_ascii_case(&org))
            .map(|t| space_label(t, t.subteams.iter().find(|s| Some(&s.slug) == sub.as_ref())))
            .unwrap_or_else(|| org.clone());
        Ok(team_templates::list(&dir, &org, sub.as_deref(), &label))
    })
    .await
}

/// Templates of a space. `refresh`: read them again on GitHub (otherwise the computer's copy, instant and offline).
#[tauri::command]
pub async fn team_templates(state: S<'_>, org: String, sub: Option<String>, refresh: bool) -> Result<Vec<TemplateInfo>> {
    if refresh {
        let gh = GitHub::new(require_token(&state).await?);
        team_templates::refresh(&gh, state.store.dir(), &org, sub.as_deref(), None).await?;
    }
    templates_of(&state, org, sub).await
}

/// Adds a template (`id` absent) or changes the existing one. `source`: where the files come from, `mine:x` (one of my
/// templates) or a project's folder; absent: the files do not change.
#[tauri::command]
pub async fn team_template_save(state: S<'_>, org: String, sub: Option<String>, id: Option<String>, name: String, description: String, source: Option<String>) -> Result<Vec<TemplateInfo>> {
    let st = state.inner().clone();
    let content = async {
        let Some(from) = source else { return Ok(None) };
                blocking(move || {
                    let files = if from.starts_with("mine:") { templates::mine_files(st.store.dir(), &from)? } else { templates::project_files(&root(&from))? };
                    if files.is_empty() {
                        return Err(Error::msg("Ce projet est vide sur cet ordinateur : ouvrez-le et récupérez ses fichiers avant d'en faire un modèle."));
                    }
                    // Without a preview (the template does not compile on its own…), it is shared anyway.
                    let preview = templates::first_page(&files, &st.engine).ok();
                    Ok(Some(Content { files, preview }))
                })
                .await
    };
    let gh = GitHub::new(require_token(&state).await?);
    // The template's image is made while GitHub answers.
    let (content, me) = tokio::join!(content, gh.user());
    let (content, who) = (content?, me?.login);
    let at = Place { org: &org, sub: sub.as_deref(), who: &who };
    team_templates::save(&gh, state.store.dir(), &at, id.as_deref(), &name, &description, content).await?;
    templates_of(&state, org, sub).await
}

/// Does the signed-in person manage this space's templates (administrator, or maintainer of the sub-team)?
#[tauri::command]
pub async fn team_templates_manager(state: S<'_>, org: String, sub: Option<String>) -> Result<bool> {
    let gh = GitHub::new(require_token(&state).await?);
    let who = gh.user().await?.login;
    team_templates::manages(&gh, &org, sub.as_deref(), &who).await
}

/// Removes a template from the team.
#[tauri::command]
pub async fn team_template_remove(state: S<'_>, org: String, sub: Option<String>, id: String) -> Result<Vec<TemplateInfo>> {
    let gh = GitHub::new(require_token(&state).await?);
    let who = gh.user().await?.login;
    team_templates::remove(&gh, state.store.dir(), &Place { org: &org, sub: sub.as_deref(), who: &who }, &id).await?;
    templates_of(&state, org, sub).await
}

/// Shared files of a space (logo, bibliography…). `refresh`: read them again on GitHub (otherwise the computer's copy).
#[tauri::command]
pub async fn team_commons(state: S<'_>, org: String, sub: Option<String>, refresh: bool) -> Result<Vec<CommonFile>> {
    if refresh {
        let gh = GitHub::new(require_token(&state).await?);
        commons::refresh(&gh, state.store.dir(), &org, sub.as_deref(), None).await?;
    }
    let dir = state.store.dir().to_path_buf();
    blocking(move || Ok(commons::list(&dir, &org, sub.as_deref()))).await
}

/// Adds these files from the computer to the shared files (same name: replaced).
#[tauri::command]
pub async fn team_commons_add(state: S<'_>, org: String, sub: Option<String>, sources: Vec<String>) -> Result<Vec<CommonFile>> {
    let gh = GitHub::new(require_token(&state).await?);
    let who = gh.user().await?.login;
    commons::add(&gh, state.store.dir(), &Place { org: &org, sub: sub.as_deref(), who: &who }, &sources.iter().map(PathBuf::from).collect::<Vec<_>>()).await?;
    Ok(commons::list(state.store.dir(), &org, sub.as_deref()))
}

#[tauri::command]
pub async fn team_commons_remove(state: S<'_>, org: String, sub: Option<String>, name: String) -> Result<Vec<CommonFile>> {
    let gh = GitHub::new(require_token(&state).await?);
    let who = gh.user().await?.login;
    commons::remove(&gh, state.store.dir(), &Place { org: &org, sub: sub.as_deref(), who: &who }, &name).await?;
    Ok(commons::list(state.store.dir(), &org, sub.as_deref()))
}

/// Where the shared files copied into this project stand. `refresh`: first read the originals again on GitHub; an
/// unreadable space (offline, no longer a member) prevents nothing, its last copy is used.
#[tauri::command]
pub async fn commons_status(state: S<'_>, root_path: String, refresh: bool) -> Result<Vec<Linked>> {
    let dir = state.store.dir().to_path_buf();
    if refresh {
        let r = root(&root_path);
        let spaces = blocking(move || Ok(commons::spaces(&r))).await?;
        if !spaces.is_empty() {
            // Not signed in: the last copy is used too.
            if let Ok(token) = require_token(&state).await {
                let gh = GitHub::new(token);
                for (org, sub) in &spaces {
                    let _ = commons::refresh(&gh, &dir, org, sub.as_deref(), None).await;
                }
            }
        }
    }
    blocking(move || Ok(commons::status(&dir, &root(&root_path)))).await
}

/// Copies shared files into the project. Returns their paths.
#[tauri::command]
pub async fn commons_use(state: S<'_>, root_path: String, org: String, sub: Option<String>, names: Vec<String>) -> Result<Vec<String>> {
    let dir = state.store.dir().to_path_buf();
    blocking(move || commons::use_in(&dir, &root(&root_path), &org, sub.as_deref(), &names)).await
}

/// Updates these copies; an edited copy is kept alongside.
#[tauri::command]
pub async fn commons_update(state: S<'_>, root_path: String, paths: Vec<String>) -> Result<Vec<Linked>> {
    let dir = state.store.dir().to_path_buf();
    blocking(move || commons::update(&dir, &root(&root_path), &paths)).await
}

/// Stop following the original: the copy becomes an ordinary file.
#[tauri::command]
pub async fn commons_unlink(state: S<'_>, root_path: String, path: String) -> Result<Vec<Linked>> {
    let dir = state.store.dir().to_path_buf();
    blocking(move || commons::unlink(&dir, &root(&root_path), &path)).await
}

/// Copies a team template into "My templates" (to change its content). Returns its identifier.
#[tauri::command]
pub async fn team_template_started(state: S<'_>, id: String) -> Result<bool> {
    let dir = state.store.dir().to_path_buf();
    blocking(move || Ok(team_templates::started(&dir, &id))).await
}

/// Work folder to change the files of a team template (nothing is shared before "Save for the team").
#[tauri::command]
pub async fn team_template_open(state: S<'_>, id: String, resume: bool) -> Result<String> {
    let dir = state.store.dir().to_path_buf();
    blocking(move || Ok(team_templates::open_work(&dir, &id, resume)?.to_string_lossy().into_owned())).await
}

#[tauri::command]
pub async fn team_template_forget(state: S<'_>, id: String) -> Result<()> {
    let dir = state.store.dir().to_path_buf();
    blocking(move || team_templates::drop_work(&dir, &id)).await
}

#[tauri::command]
pub async fn team_template_copy(state: S<'_>, id: String) -> Result<String> {
    let dir = state.store.dir().to_path_buf();
    blocking(move || team_templates::copy_to_mine(&dir, &id)).await
}
