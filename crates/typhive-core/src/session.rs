//! Long-lasting GitHub sign-in: automatic renewal.
//!
//! Depending on the settings of the OAuth application on github.com, GitHub gives a token that expires after 8 hours, with
//! a "refresh token" (valid 6 months without use). Before each GitHub action, the application asks
//! for the token here: if it is about to end, it is exchanged for a new one, without asking the user anything.
//!
//! Delicate points, all tested in `tests/session.rs`:
//! - a refresh token works only **once**: two simultaneous actions (or two Typhiv windows) must not use it
//!   twice, hence the lock in the program, the file lock between programs, and reading again after waiting;
//! - offline, nothing is lost: the refresh token is kept and we will retry;
//! - a token without an end date (old sign-in, personal token) works as before.

use std::path::Path;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};
use crate::journal::log;

/// We renew a little before the end, so that a started action is not cut off.
const MARGIN_SECS: i64 = 5 * 60;
/// After a failure, wait a little before asking GitHub again (several actions often fail together).
const COOLDOWN: Duration = Duration::from_secs(20);

/// What is needed to renew an access token. Secret: stored in the same place as the token.
#[derive(Clone, Serialize, Deserialize, PartialEq)]
pub struct Renewal {
    pub refresh_token: String,
    /// OAuth application that gave the token (only it can renew it).
    pub client_id: String,
    /// End of the access token (Unix seconds, this computer's clock).
    pub expires_at: i64,
    /// Last characters of the access token this refresh token matches: if an older Typhiv saved another token
    /// in the meantime, the refresh token does not concern it.
    pub access_tail: String,
}

/// Secrets are never displayed (log, error messages, tests).
impl std::fmt::Debug for Renewal {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Renewal {{ expires_at: {}, secrets masqués }}", self.expires_at)
    }
}

fn tail(access: &str) -> String {
    let n = access.chars().count();
    access.chars().skip(n.saturating_sub(12)).collect()
}

impl Renewal {
    pub fn matches(&self, access: &str) -> bool {
        self.access_tail == tail(access)
    }
}

/// Reads a GitHub answer containing a token. Without a refresh token, the token is used as is, as before.
pub fn read_grant(v: &serde_json::Value, client_id: &str, now: i64) -> Option<(String, Option<Renewal>)> {
    let access = v["access_token"].as_str().filter(|t| !t.is_empty())?.to_string();
    let seconds = v["expires_in"].as_i64().or_else(|| v["expires_in"].as_str().and_then(|s| s.parse().ok()));
    let renewal = match (v["refresh_token"].as_str().filter(|t| !t.is_empty()), seconds) {
        (Some(r), Some(s)) if s > 0 => {
            Some(Renewal { refresh_token: r.to_string(), client_id: client_id.to_string(), expires_at: now + s, access_tail: tail(&access) })
        }
        _ => None,
    };
    Some((access, renewal))
}

/// Place where secrets are stored (system keyring in the application, memory in tests).
pub trait Vault: Send + Sync {
    fn access(&self, login: &str) -> Option<String>;
    fn renewal(&self, login: &str) -> Option<Renewal>;
    /// No `renewal`: erases the refresh token, if any.
    fn save(&self, login: &str, access: &str, renewal: Option<&Renewal>) -> Result<()>;
}

enum Exchange {
    Done(String, Option<Renewal>),
    /// The refresh token is worthless (already used, expired, permission withdrawn): the user will have to sign in
    /// again.
    Dead,
}

async fn exchange(web: &str, r: &Renewal, now: i64) -> Result<Exchange> {
    // Quick connection or nothing; but once the request has left, we allow time to answer: the refresh token may
    // already be consumed, and the answer contains the next one.
    let http = reqwest::Client::builder()
        .user_agent(concat!("typhive/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(30))
        .build()?;
    let resp = http
        .post(format!("{web}/login/oauth/access_token"))
        .header("Accept", "application/json")
        .form(&[("client_id", r.client_id.as_str()), ("grant_type", "refresh_token"), ("refresh_token", r.refresh_token.as_str())])
        .send()
        .await?;
    let status = resp.status();
    let v: serde_json::Value = serde_json::from_str(&resp.text().await?).unwrap_or_default();
    if let Some((access, renewal)) = read_grant(&v, &r.client_id, now) {
        return Ok(Exchange::Done(access, renewal));
    }
    // A clear refusal by GitHub ("bad_refresh_token"…) is final. A failure or a foreign page (public Wi-Fi
    // portal, proxy) is not: the refresh token is kept.
    match v["error"].as_str() {
        Some(code) if !status.is_server_error() && status.as_u16() != 429 => {
            log("ERREUR", &format!("Renouvellement refusé par GitHub : {code}"));
            Ok(Exchange::Dead)
        }
        _ => Err(Error::Msg(format!("Erreur réseau : GitHub n'a pas pu renouveler la connexion pour l'instant (HTTP {}).", status.as_u16()))),
    }
}

/// Lock between several open Typhivs. Cannot be set (disk, permissions): go on without it.
async fn file_lock(dir: &Path) -> Option<std::fs::File> {
    let _ = std::fs::create_dir_all(dir);
    let f = std::fs::OpenOptions::new().create(true).truncate(false).write(true).open(dir.join("github-refresh.lock")).ok()?;
    for _ in 0..400 {
        match f.try_lock() {
            Ok(()) => return Some(f), // released when the file closes, even if the program crashes
            Err(std::fs::TryLockError::WouldBlock) => tokio::time::sleep(Duration::from_millis(100)).await,
            Err(std::fs::TryLockError::Error(_)) => return None,
        }
    }
    None
}

struct Failure {
    login: String,
    at: Instant,
    message: String,
}

/// Gives a usable token, renewed if needed. One per application.
pub struct Renewer {
    web: String,
    gate: tokio::sync::Mutex<Option<Failure>>,
}

impl Renewer {
    pub fn new(web: impl Into<String>) -> Self {
        Self { web: web.into(), gate: tokio::sync::Mutex::new(None) }
    }

    /// Token of the account `login`, ready to use (`None`: not signed in). `refused`: a token GitHub just refused,
    /// to be replaced even if it did not seem finished (wrong clock…).
    ///
    /// Error only if the token is finished **and** GitHub cannot be reached: nothing is lost, we will retry.
    pub async fn token(&self, vault: &dyn Vault, dir: &Path, login: &str, refused: Option<&str>) -> Result<Option<String>> {
        let now = || chrono::Utc::now().timestamp();
        // What is stored: (token, refresh token to use now if it must be renewed).
        let read = || {
            let access = vault.access(login)?;
            let due = vault
                .renewal(login)
                .filter(|r| r.matches(&access) && (r.expires_at - MARGIN_SECS <= now() || refused == Some(access.as_str())));
            Some((access, due))
        };
        match read() {
            None => return Ok(None),
            Some((access, None)) => return Ok(Some(access)),
            Some(_) => {}
        }
        // One request at a time; after waiting we read again: someone else may already have renewed it.
        let mut last = self.gate.lock().await;
        let _between_apps = file_lock(dir).await;
        let (access, due) = match read() {
            None => return Ok(None),
            Some((access, None)) => return Ok(Some(access)),
            Some((access, Some(due))) => (access, due),
        };
        let usable = due.expires_at > now() && refused != Some(access.as_str());
        let failed = last.as_ref().filter(|f| f.login.eq_ignore_ascii_case(login) && f.at.elapsed() < COOLDOWN).map(|f| f.message.clone());
        let outcome = match failed {
            Some(m) => Err(Error::Msg(m)),
            None => exchange(&self.web, &due, now()).await,
        };
        // During the request, the user may have signed out or in again: their choice comes first.
        let current = vault.access(login);
        if current.as_deref() != Some(access.as_str()) {
            return Ok(current);
        }
        match outcome {
            Ok(Exchange::Done(fresh, renewal)) => {
                *last = None;
                // The old token is already worthless: even if storing fails, the new one is at least used for this action.
                if let Err(e) = vault.save(login, &fresh, renewal.as_ref()) {
                    log("ERREUR", &format!("Connexion renouvelée de {login} impossible à ranger : {e}"));
                }
                log("INFO", &format!("Connexion GitHub de {login} renouvelée automatiquement"));
                Ok(Some(fresh))
            }
            Ok(Exchange::Dead) => {
                log("ERREUR", &format!("GitHub refuse de renouveler la connexion de {login} : une reconnexion sera nécessaire"));
                vault.save(login, &access, None)?;
                Ok(Some(access))
            }
            Err(e) => {
                let message = e.to_string();
                if last.as_ref().is_none_or(|f| f.at.elapsed() >= COOLDOWN || !f.login.eq_ignore_ascii_case(login)) {
                    log("ERREUR", &format!("Renouvellement de la connexion GitHub de {login} impossible pour l'instant : {message}"));
                    *last = Some(Failure { login: login.to_string(), at: Instant::now(), message: message.clone() });
                }
                if usable { Ok(Some(access)) } else { Err(Error::Msg(message)) }
            }
        }
    }
}
