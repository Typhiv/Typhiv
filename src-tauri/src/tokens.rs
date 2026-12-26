//! GitHub token (system keyring, otherwise old private file), saved accounts and Git's network access.
//! (Part of the Tauri shell: see lib.rs for the list of commands.)
use super::*;

pub(crate) fn keyring_entry(login: Option<&str>) -> Option<keyring::Entry> {
    let user = match login {
        Some(l) => format!("{KEYRING_USER}:{}", l.to_ascii_lowercase()),
        None => KEYRING_USER.to_string(), // old location, before multiple accounts
    };
    keyring::Entry::new(KEYRING_SERVICE, &user).ok()
}

/// Token of the old version (a single account): taken over, then stored under the account's login at the first sign-in.
pub(crate) fn legacy_token(store: &Store) -> Option<String> {
    keyring_entry(None).and_then(|e| e.get_password().ok()).filter(|t| !t.is_empty()).or_else(|| store.load_token_file())
}

pub(crate) fn clear_legacy_token(store: &Store) {
    if let Some(e) = keyring_entry(None) {
        let _ = e.delete_credential();
    }
    store.delete_token_file();
}

/// Reads the token from the keyring. A temporary error (keyring locked, busy when the session starts)
/// is retried twice; "no entry" is not.
pub(crate) fn keyring_token(login: &str) -> Option<String> {
    let e = keyring_entry(Some(login))?;
    for attempt in 0..3 {
        match e.get_password() {
            Ok(t) if !t.is_empty() => return Some(t),
            Ok(_) | Err(keyring::Error::NoEntry) => return None,
            Err(err) => {
                typhive_core::journal::log("ERREUR", &format!("Trousseau : lecture du jeton de {login} impossible (essai {}) : {err}", attempt + 1));
                std::thread::sleep(std::time::Duration::from_millis(150));
            }
        }
    }
    None
}

pub(crate) fn account_token(store: &Store, login: &str) -> Option<String> {
    keyring_token(login).or_else(|| store.load_account_token_file(login))
}

/// Refresh token of an account: in the keyring, separate from the token (an older Typhiv, which does not
/// know it, thus keeps reading the token).
fn renewal_entry(login: &str) -> Option<keyring::Entry> {
    keyring::Entry::new(KEYRING_SERVICE, &format!("{KEYRING_USER}-renewal:{}", login.to_ascii_lowercase())).ok()
}

/// This computer's secrets, as seen by the automatic renewal (typhive_core::session).
pub(crate) struct SystemVault<'a>(pub(crate) &'a Store);

impl Vault for SystemVault<'_> {
    fn access(&self, login: &str) -> Option<String> {
        account_token(self.0, login)
    }

    fn renewal(&self, login: &str) -> Option<Renewal> {
        let json = renewal_entry(login).and_then(|e| e.get_password().ok()).filter(|s| !s.is_empty()).or_else(|| self.0.load_renewal_file(login))?;
        serde_json::from_str(&json).ok()
    }

    fn save(&self, login: &str, access: &str, renewal: Option<&Renewal>) -> Result<()> {
        save_account_token(self.0, login, access)?;
        let Some(r) = renewal else {
            clear_renewal(self.0, login);
            return Ok(());
        };
        let json = serde_json::to_string(r)?;
        let in_keyring = renewal_entry(login)
            .map(|e| e.set_password(&json).is_ok() && e.get_password().map(|s| s == json).unwrap_or(false))
            .unwrap_or(false);
        if in_keyring {
            self.0.delete_renewal_file(login);
            Ok(())
        } else {
            // An outdated refresh token left in the keyring would take precedence over the file: it is erased.
            if let Some(e) = renewal_entry(login) {
                let _ = e.delete_credential();
            }
            self.0.save_renewal_file(login, &json)
        }
    }
}

fn clear_renewal(store: &Store, login: &str) {
    if let Some(e) = renewal_entry(login) {
        let _ = e.delete_credential();
    }
    store.delete_renewal_file(login);
}

/// Token of the active account (or, as long as nothing was migrated, of the old location), renewed if about to end.
/// Error only if the token is finished and GitHub cannot be reached.
pub(crate) async fn load_token(state: &AppState) -> Result<Option<String>> {
    match state.store.active_login() {
        Some(login) => fresh_token(state, &login, None).await,
        None => Ok(legacy_token(&state.store)),
    }
}

/// Has the maximum sign-in duration chosen in Settings been exceeded for this account?
pub(crate) fn connection_over(store: &Store, login: &str) -> bool {
    store.connection_over(login, chrono::Utc::now().timestamp())
}

/// Token of a given account. `refused`: the one GitHub just refused.
pub(crate) async fn fresh_token(state: &AppState, login: &str, refused: Option<&str>) -> Result<Option<String>> {
    if connection_over(&state.store, login) {
        return Err(Error::msg("La durée maximale de connexion choisie dans les Réglages est atteinte : reconnectez-vous à GitHub."));
    }
    state.renewer.token(&SystemVault(&state.store), state.store.dir(), login, refused).await
}

fn save_account_token(store: &Store, login: &str, token: &str) -> Result<()> {
    // The keyring is only used if the token can be read back at once: otherwise (keyring missing, locked, silent
    // refusal) the token goes into a private file and the sign-in survives a restart in any case.
    let in_keyring = keyring_entry(Some(login))
        .map(|e| e.set_password(token).is_ok() && e.get_password().map(|t| t == token).unwrap_or(false))
        .unwrap_or(false);
    typhive_core::journal::log("INFO", &format!("Jeton GitHub de {login} : rangé dans {}", if in_keyring { "le trousseau du système" } else { "un fichier privé (trousseau indisponible)" }));
    if in_keyring {
        store.delete_account_token_file(login);
        Ok(())
    } else {
        store.save_account_token_file(login, token)
    }
}

pub(crate) fn clear_account_token(store: &Store, login: &str) {
    if let Some(e) = keyring_entry(Some(login)) {
        let _ = e.delete_credential();
    }
    store.delete_account_token_file(login);
    clear_renewal(store, login);
}

/// Saves the account that just signed in (token + record) and makes it active.
pub(crate) fn register_account(store: &Store, user: &GhUser, token: &str, renewal: Option<&Renewal>) -> Result<()> {
    SystemVault(store).save(&user.login, token, renewal)?;
    store.upsert_account(
        Account { login: user.login.clone(), name: user.display_name(), avatar_url: user.avatar_url.clone(), id: user.id, noreply_email: user.noreply_email() },
        true,
    )?;
    store.note_sign_in(&user.login, Some(chrono::Utc::now().timestamp()))?;
    clear_legacy_token(store);
    Ok(())
}

pub(crate) async fn require_token(state: &AppState) -> Result<String> {
    load_token(state).await?.ok_or_else(|| Error::GitHub("Connectez-vous à GitHub d'abord (panneau Partage).".into()))
}

/// Client ID built into the application: environment variable at compile time, otherwise `github-client-id.txt`.
pub(crate) fn builtin_client_id() -> Option<String> {
    let from_file = include_str!("../github-client-id.txt")
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty() && !l.starts_with('#'))
        .map(String::from);
    option_env!("TYPHIVE_GITHUB_CLIENT_ID")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or(from_file)
        .filter(|s| s.starts_with("Ov23li") || s.len() >= 16)
}

pub(crate) fn client_id(store: &Store) -> Result<String> {
    store
        .settings()
        .github_client_id
        .filter(|c| !c.trim().is_empty())
        .or_else(builtin_client_id)
        .ok_or_else(|| {
            Error::GitHub(
                "Aucun Client ID GitHub configuré. Créez une « OAuth App » avec Device Flow activé puis collez son Client ID dans les réglages, ou utilisez un jeton personnel."
                    .into(),
            )
        })
}

/// Git with GitHub access. GitHub unreachable for renewal: the token is kept as is, Git itself will say what is
/// wrong (and a repository that is not on GitHub does not need it).
pub(crate) async fn git_net(state: &AppState, root_path: &str) -> Git {
    let token = match load_token(state).await {
        Ok(t) => t,
        Err(_) => state.store.active_login().filter(|l| !connection_over(&state.store, l)).and_then(|l| account_token(&state.store, &l)),
    };
    Git::new(root(root_path)).with_token(token)
}

pub(crate) async fn slug(state: &AppState, root_path: &str) -> Result<(GitHub, String, String)> {
    let rp = root_path.to_string();
    let url = blocking(move || Ok(Git::new(root(&rp)).remote_url())).await?;
    let (owner, name) = url
        .as_deref()
        .and_then(typhive_core::git::parse_github_slug)
        .ok_or_else(|| Error::GitHub("Ce dossier n'est pas relié à un dépôt GitHub.".into()))?;
    Ok((GitHub::new(require_token(state).await?), owner, name))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Round trip in the real system keyring (or, if there is none, in private files), with a fake account.
    #[test]
    fn key_survives_a_restart_and_disappears_on_sign_out() {
        let d = std::env::temp_dir().join(format!("typhive-test-{}", std::process::id()));
        let login = format!("typhive-essai-{}", std::process::id());
        let answer = serde_json::json!({ "access_token": format!("gho_{}", "a".repeat(36)), "expires_in": 28800, "refresh_token": format!("ghr_{}", "b".repeat(76)) });
        let (access, renewal) = typhive_core::session::read_grant(&answer, "Ov23liEssai", 1_000).unwrap();
        let store = Store::new(d.clone());
        SystemVault(&store).save(&login, &access, renewal.as_ref()).unwrap();
        // "Restart": everything is read again from the computer.
        let store = Store::new(d.clone());
        let v = SystemVault(&store);
        let (read_access, read_renewal) = (v.access(&login), v.renewal(&login));
        // A sign-in without a refresh token (personal token) erases the old one.
        v.save(&login, "ghp_personnel", None).unwrap();
        let after_personal = (v.access(&login), v.renewal(&login));
        v.save(&login, &access, renewal.as_ref()).unwrap();
        clear_account_token(&store, &login);
        let after_sign_out = (v.access(&login), v.renewal(&login));
        let _ = std::fs::remove_dir_all(&d);

        assert_eq!(read_access.as_deref(), Some(access.as_str()));
        assert_eq!(read_renewal, renewal);
        assert_eq!(after_personal, (Some("ghp_personnel".to_string()), None));
        assert_eq!(after_sign_out, (None, None));
    }
}
