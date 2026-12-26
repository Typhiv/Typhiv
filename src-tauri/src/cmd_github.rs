//! GitHub commands: sign-in with a code, accounts, repositories, sharing, collaborators and invitations.
use super::*;

#[tauri::command]
pub async fn github_received_invitations(state: S<'_>) -> Result<Vec<typhive_core::github::ReceivedInvitation>> {
    let token = require_token(&state).await?;
    GitHub::new(token).received_invitations().await
}

#[tauri::command]
pub async fn github_org_invitations(state: S<'_>) -> Result<Vec<typhive_core::github::OrgInvitation>> {
    GitHub::new(require_token(&state).await?).org_invitations_received().await
}

#[tauri::command]
pub async fn github_answer_invitation(state: S<'_>, id: u64, accept: bool) -> Result<()> {
    let gh = GitHub::new(require_token(&state).await?);
    if accept { gh.accept_invitation(id).await } else { gh.decline_invitation(id).await }
}

#[derive(Serialize, serde::Deserialize, Clone)]
pub(crate) struct UserOut {
    login: String,
    id: u64,
    name: String,
    avatar_url: String,
    noreply_email: String,
}

impl From<GhUser> for UserOut {
    fn from(u: GhUser) -> Self {
        UserOut { name: u.display_name(), noreply_email: u.noreply_email(), login: u.login, id: u.id, avatar_url: u.avatar_url }
    }
}

#[derive(Serialize, Clone)]
pub(crate) struct LoginEvent {
    /// "done", "expired", "cancelled" or "error"
    status: &'static str,
    user: Option<UserOut>,
    error: Option<String>,
}

#[tauri::command]
pub async fn github_login_start(app: AppHandle, state: S<'_>, extra: Option<String>) -> Result<DeviceCode> {
    let cid = client_id(&state.store)?;
    // `extra`: one more permission (deleting a repository, managing a team). Those already granted are requested again
    // with it: otherwise, the new sign-in would lose them.
    let mut scopes = vec![];
    if let Some(x) = extra.as_deref().and_then(|x| github::EXTRA_SCOPES.into_iter().find(|s| *s == x)) {
        if let Ok(token) = require_token(&state).await {
            scopes = GitHub::new(token).granted_extras().await.unwrap_or_default();
        }
        if !scopes.contains(&x) {
            scopes.push(x);
        }
    }
    let dc = github::device_start(&cid, github::WEB, &scopes).await?;
    let cancel = Arc::new(AtomicBool::new(false));
    if let Some(old) = state.login_cancel.lock().unwrap().replace(cancel.clone()) {
        old.store(true, Ordering::Relaxed);
    }
    let st = state.inner().clone();
    let waiting = dc.clone();
    tauri::async_runtime::spawn(async move {
        let outcome = github::device_wait(&cid, &waiting, github::WEB, cancel.clone()).await;
        let event = match outcome {
            Ok(PollResult::Done { token, renewal }) => match GitHub::new(token.clone()).user().await {
                Ok(user) => match register_account(&st.store, &user, &token, renewal.as_ref()) {
                    Ok(()) => {
                        typhive_core::journal::log("INFO", match &renewal {
                            Some(_) => "Connexion GitHub à durée limitée : elle sera renouvelée automatiquement",
                            None => "Connexion GitHub sans renouvellement (GitHub n'a pas donné de durée)",
                        });
                        LoginEvent { status: "done", user: Some(user.into()), error: None }
                    }
                    Err(e) => LoginEvent { status: "error", user: None, error: Some(e.to_string()) },
                },
                Err(e) => LoginEvent { status: "error", user: None, error: Some(e.to_string()) },
            },
            Ok(PollResult::Expired) => LoginEvent { status: "expired", user: None, error: None },
            Ok(_) if cancel.load(Ordering::Relaxed) => LoginEvent { status: "cancelled", user: None, error: None },
            Ok(_) => LoginEvent { status: "error", user: None, error: Some("Connexion refusée sur GitHub".into()) },
            Err(e) => LoginEvent { status: "error", user: None, error: Some(e.to_string()) },
        };
        let _ = app.emit("github-login", event);
    });
    Ok(dc)
}

#[tauri::command]
pub fn github_login_cancel(state: S<'_>) {
    if let Some(c) = state.login_cancel.lock().unwrap().take() {
        c.store(true, Ordering::Relaxed);
    }
}

/// Alternative without an OAuth App: personal access token ("repo" scope).
#[tauri::command]
pub async fn github_token_login(state: S<'_>, token: String) -> Result<UserOut> {
    let token = token.trim().to_string();
    let user = GitHub::new(token.clone()).user().await?;
    register_account(&state.store, &user, &token, None)?; // its lifetime is chosen on GitHub
    Ok(user.into())
}

pub(crate) fn user_of(a: &Account) -> UserOut {
    UserOut { login: a.login.clone(), id: a.id, name: if a.name.is_empty() { a.login.clone() } else { a.name.clone() }, avatar_url: a.avatar_url.clone(), noreply_email: a.noreply_email.clone() }
}

/// Active account as saved on this computer, without any network access: used to show "signed in"
/// at once on opening. The token's validity is checked afterwards, in the background, by `github_user`.
#[tauri::command]
pub async fn github_user_cached(state: S<'_>) -> Result<Option<UserOut>> {
    let st = state.inner().clone();
    blocking(move || {
        let book = st.store.accounts();
        let Some(active) = book.active.clone() else { return Ok(None) };
        let Some(acc) = book.accounts.iter().find(|a| a.login.eq_ignore_ascii_case(&active)) else { return Ok(None) };
        // The token must exist here; otherwise signing in again will be needed, better say so at once.
        if account_token(&st.store, &acc.login).is_none() {
            typhive_core::journal::log("ERREUR", &format!("Jeton GitHub introuvable pour {} (trousseau et fichier privé)", acc.login));
            return Ok(None);
        }
        Ok(Some(user_of(acc)))
    })
    .await
}

/// Signed-in user (active account), or `None` (no token, or token refused by GitHub).
/// A network or GitHub failure never signs out: the last known profile is kept.
#[tauri::command]
pub async fn github_user(state: S<'_>) -> Result<Option<UserOut>> {
    let book = state.store.accounts();
    // First opening after the update: the old single token becomes the first account.
    if book.accounts.is_empty() {
        let Some(token) = legacy_token(&state.store) else { return Ok(None) };
        return match GitHub::new(token.clone()).user().await {
            Ok(u) => {
                register_account(&state.store, &u, &token, None)?;
                Ok(Some(u.into()))
            }
            Err(e) if e.to_string().contains("reconnectez-vous") => Ok(None),
            Err(_) => Ok(state.store.load_user_cache().and_then(|j| serde_json::from_str(&j).ok())),
        };
    }
    let Some(active) = book.active.clone() else { return Ok(None) };
    let known = book.accounts.iter().find(|a| a.login.eq_ignore_ascii_case(&active)).cloned();
    let offline = || Ok(known.as_ref().map(user_of));
    // Maximum duration chosen in Settings: we only sign out if GitHub answers. Offline, signing in again would be
    // impossible, and the work in progress must go on.
    if connection_over(&state.store, &active) {
        let Some(token) = account_token(&state.store, &active) else { return Ok(None) };
        if matches!(GitHub::new(token).user().await, Err(e) if github::is_transient(&e)) {
            return offline();
        }
        clear_account_token(&state.store, &active);
        typhive_core::journal::log("INFO", &format!("Durée maximale de connexion atteinte pour {active} : reconnexion demandée"));
        return Ok(None);
    }
    let token = match fresh_token(&state, &active, None).await {
        Ok(Some(t)) => t,
        Ok(None) => return Ok(None),
        Err(_) => return offline(),
    };
    let mut answer = GitHub::new(token.clone()).user().await;
    // Refused while it still seemed good (wrong clock, renewed in the meantime by another action): one attempt with
    // a new token before asking to sign in again.
    if matches!(&answer, Err(e) if e.to_string().contains("reconnectez-vous")) {
        match fresh_token(&state, &active, Some(&token)).await {
            Ok(Some(t)) if t != token => answer = GitHub::new(t).user().await,
            Ok(_) => {}
            Err(_) => return offline(),
        }
    }
    match answer {
        Ok(u) => {
            let _ = state.store.upsert_account(
                Account { login: u.login.clone(), name: u.display_name(), avatar_url: u.avatar_url.clone(), id: u.id, noreply_email: u.noreply_email() },
                true,
            );
            Ok(Some(u.into()))
        }
        // Token refused: the user must sign in again.
        Err(e) if e.to_string().contains("reconnectez-vous") => {
            typhive_core::journal::log("ERREUR", &format!("GitHub a refusé le jeton de {active} (401) : reconnexion nécessaire"));
            Ok(None)
        }
        // No internet: we stay "signed in" with this account's last known profile, local work goes on.
        Err(_) => offline(),
    }
}

#[derive(Serialize)]
pub(crate) struct AccountsOut {
    active: Option<String>,
    accounts: Vec<UserOut>,
    /// Accounts signed out because the maximum duration chosen in Settings was reached.
    over: Vec<String>,
}

#[tauri::command]
pub fn github_accounts(state: S<'_>) -> AccountsOut {
    let b = state.store.accounts();
    let over = b.accounts.iter().filter(|a| connection_over(&state.store, &a.login)).map(|a| a.login.clone()).collect();
    AccountsOut { active: b.active, accounts: b.accounts.iter().map(user_of).collect(), over }
}

/// Switches to another account already signed in.
#[tauri::command]
pub async fn github_switch(state: S<'_>, login: String) -> Result<Option<UserOut>> {
    state.store.set_active_account(&login)?;
    github_user(state).await
}

/// Several signed-in accounts: the one that can modify this project (`prefer` = the one already associated, tried
/// first). `None`: no GitHub repository, or no account has access to it.
#[tauri::command]
pub async fn github_best_account(state: S<'_>, root_path: String, prefer: Option<String>) -> Result<Option<String>> {
    let url = blocking(move || Ok(Git::new(root(&root_path)).remote_url())).await?;
    let Some((owner, name)) = url.as_deref().and_then(typhive_core::git::parse_github_slug) else { return Ok(None) };
    github::best_account(all_accounts(&state, prefer.as_deref(), &owner).await, &owner, &name).await
}

/// The signed-in accounts, in the order in which to try them for a repository of `owner`.
pub(crate) async fn all_accounts(state: &AppState, prefer: Option<&str>, owner: &str) -> Vec<(String, GitHub)> {
    let book = state.store.accounts();
    let known: Vec<String> = book.accounts.iter().map(|a| a.login.clone()).collect();
    let mut out = vec![];
    for login in github::account_order(&known, prefer, owner, book.active.as_deref()) {
        if let Ok(Some(token)) = fresh_token(state, &login, None).await {
            out.push((login, GitHub::new(token)));
        }
    }
    out
}

/// Signs out an account (the active one by default): its token is erased from this computer.
#[tauri::command]
pub fn github_logout(state: S<'_>, login: Option<String>) -> AccountsOut {
    let target = login.or_else(|| state.store.active_login());
    if let Some(l) = target {
        clear_account_token(&state.store, &l);
        let _ = state.store.remove_account(&l);
        let _ = state.store.note_sign_in(&l, None);
    } else {
        clear_legacy_token(&state.store);
    }
    state.store.save_user_cache("");
    github_accounts(state)
}

#[derive(Serialize)]
pub(crate) struct Published {
    repo: Repo,
    pushed: bool,
    note: Option<String>,
}

/// Creates the repository on GitHub (private or public), links it to the folder and pushes the content.
#[tauri::command]
pub async fn github_publish(state: S<'_>, root_path: String, name: String, private: bool, description: String, owner: Option<String>, team: Option<String>) -> Result<Published> {
    let token = require_token(&state).await?;
    let gh = GitHub::new(token.clone());
    let user = gh.user().await?;
    // `owner` = a team (GitHub organisation): the project belongs to it and all its members see it.
    let mut grant_note: Option<String> = None;
    let repo = match owner.as_deref().map(str::trim).filter(|o| !o.is_empty() && !o.eq_ignore_ascii_case(&user.login)) {
        Some(org) => {
            let repo = gh.create_org_repo(org, &name, private, &description, false).await?;
            // `team` = a sub-team: it gets write access to this new project.
            // A failure here does not prevent the project from being pushed: it is only reported.
            if let Some(slug) = team.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                if let Err(e) = gh.grant_team(org, slug, org, &repo.name, "push").await {
                    grant_note = Some(format!("Projet publié dans l'équipe, mais la sous-équipe « {slug} » n'a pas reçu l'accès (un administrateur peut le donner sur GitHub). {e}"));
                }
            }
            repo
        }
        None => gh.create_repo(&name, private, &description).await?,
    };
    let clone_url = repo.clone_url.clone();
    let g = git_net(&state, &root_path).await;
    let note = blocking(move || {
        if !g.is_repo() {
            g.init()?;
        }
        if g.identity().is_none() {
            g.set_identity(&user.display_name(), &user.noreply_email())?;
        }
        g.set_remote(&clone_url)?;
        if !g.has_commits() {
            g.stage_all()?;
            if g.status()?.files.is_empty() {
                return Ok(Some("Dépôt créé et relié. Ajoutez des fichiers puis validez pour envoyer le premier commit.".to_string()));
            }
            g.commit("Premier commit", "")?;
        }
        g.push()?;
        Ok(None)
    })
    .await?;
    Ok(Published { pushed: note.is_none(), repo, note: note.or(grant_note) })
}

#[tauri::command]
pub async fn github_list_repos(state: S<'_>) -> Result<Vec<Repo>> {
    GitHub::new(require_token(&state).await?).list_repos().await
}

/// Can the current GitHub sign-in already delete repositories? (otherwise: a single new sign-in)
#[tauri::command]
pub async fn github_can_delete(state: S<'_>) -> Result<bool> {
    GitHub::new(require_token(&state).await?).can_delete_repos().await
}

#[tauri::command]
pub async fn github_delete_repo(state: S<'_>, full_name: String) -> Result<()> {
    let (owner, name) = full_name.split_once('/').ok_or_else(|| Error::msg("Nom de dépôt invalide."))?;
    GitHub::new(require_token(&state).await?).delete_repo(owner, name).await
}

#[tauri::command]
pub async fn github_clone(state: S<'_>, clone_url: String, parent: String) -> Result<String> {
    let token = load_token(&state).await?;
    let st = state.inner().clone();
    blocking(move || {
        let name = clone_url.trim_end_matches('/').rsplit('/').next().unwrap_or("projet").trim_end_matches(".git").to_string();
        let dest = Path::new(&parent).join(&name);
        if dest.exists() {
            return Err(Error::msg(format!("Le dossier « {name} » existe déjà dans {parent}")));
        }
        Git::clone_repo(&clone_url, &dest, token)?;
        let p = dest.to_string_lossy().into_owned();
        st.store.add_recent(&p)?;
        Ok(p)
    })
    .await
}

#[derive(Serialize)]
pub(crate) struct RepoInfo {
    owner: String,
    name: String,
    private: bool,
    html_url: String,
    /// Repository of a personal account: a single possible role for collaborators.
    personal: bool,
    /// Can the signed-in account push versions? (`true` if GitHub does not say: we never lock by mistake.)
    can_write: bool,
    /// Is it an administrator of the project (it can then rename it on GitHub)?
    can_admin: bool,
}

/// GitHub repository linked to the folder (through `origin`), or `None`.
#[tauri::command]
pub async fn github_repo_info(state: S<'_>, root_path: String) -> Result<Option<RepoInfo>> {
    let rp = root_path.clone();
    let url = blocking(move || Ok(Git::new(root(&rp)).remote_url())).await?;
    let Some((owner, name)) = url.as_deref().and_then(typhive_core::git::parse_github_slug) else {
        return Ok(None);
    };
    let token = require_token(&state).await?;
    let repo = GitHub::new(token).get_repo(&owner, &name).await?;
    let personal = repo.is_personal();
    let can_write = repo.can_write().unwrap_or(true);
    let can_admin = repo.permissions.as_ref().is_some_and(|p| p.admin);
    // Someone renamed the project on GitHub: GitHub redirects the old address, the new one is recorded in this copy.
    let (owner, name) = match repo.full_name.split_once('/') {
        Some((o, n)) if !(o.eq_ignore_ascii_case(&owner) && n.eq_ignore_ascii_case(&name)) && repo.clone_url.starts_with("https://github.com/") => {
            let (rp, to) = (root_path.clone(), repo.clone_url.clone());
            let _ = blocking(move || Git::new(root(&rp)).set_remote(&to)).await;
            (o.to_string(), n.to_string())
        }
        _ => (owner, name),
    };
    Ok(Some(RepoInfo { owner, name, can_admin, private: repo.private, html_url: repo.html_url, personal, can_write }))
}

/// Renames a project on GitHub only (it is not on this computer).
#[tauri::command]
pub async fn github_rename_repo(state: S<'_>, full_name: String, name: String) -> Result<String> {
    let gh = GitHub::new(require_token(&state).await?);
    let (owner, repo) = full_name.split_once('/').ok_or_else(|| Error::msg("Nom de dépôt invalide."))?;
    let r = gh.rename_repo(owner, repo, &name).await?.ok_or_else(|| Error::msg("Ce projet est introuvable sur GitHub."))?;
    Ok(r.full_name)
}

#[tauri::command]
pub async fn github_set_visibility(state: S<'_>, root_path: String, private: bool) -> Result<bool> {
    let (gh, owner, name) = slug(&state, &root_path).await?;
    Ok(gh.set_visibility(&owner, &name, private).await?.private)
}

#[tauri::command]
pub async fn github_collaborators(state: S<'_>, root_path: String) -> Result<Vec<Collaborator>> {
    let (gh, owner, name) = slug(&state, &root_path).await?;
    gh.collaborators(&owner, &name).await
}

#[tauri::command]
pub async fn github_invite(state: S<'_>, root_path: String, username: String, role: String) -> Result<bool> {
    let (gh, owner, name) = slug(&state, &root_path).await?;
    gh.invite(&owner, &name, &username, &role).await
}

#[tauri::command]
pub async fn github_remove_collaborator(state: S<'_>, root_path: String, username: String) -> Result<()> {
    let (gh, owner, name) = slug(&state, &root_path).await?;
    gh.remove_collaborator(&owner, &name, &username).await
}

#[tauri::command]
pub async fn github_cancel_invitation(state: S<'_>, root_path: String, id: u64) -> Result<()> {
    let (gh, owner, name) = slug(&state, &root_path).await?;
    gh.cancel_invitation(&owner, &name, id).await
}
