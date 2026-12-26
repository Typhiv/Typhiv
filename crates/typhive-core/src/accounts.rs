//! Several GitHub accounts on the same computer.
//! The list of accounts (without any secret) is in `accounts.json`; each token is stored separately,
//! by login, in the system keyring (handled by the application) or, failing that, in a private file.

use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};
use crate::store::Store;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Account {
    pub login: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub avatar_url: String,
    #[serde(default)]
    pub id: u64,
    /// "noreply" commit address of this account (Git identity when switching accounts offline).
    #[serde(default)]
    pub noreply_email: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
pub struct AccountBook {
    #[serde(default)]
    pub active: Option<String>,
    #[serde(default)]
    pub accounts: Vec<Account>,
}

/// GitHub logins are made of letters, digits and hyphens: anything else is refused (safe file names).
pub fn valid_login(l: &str) -> bool {
    !l.is_empty() && l.len() <= 39 && l.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

/// Maximum duration of a GitHub sign-in, in days, without a user setting: 6 months.
pub const DEFAULT_MAX_DAYS: i64 = 183;

fn same(a: &str, b: &str) -> bool {
    a.eq_ignore_ascii_case(b)
}

impl Store {
    pub fn accounts(&self) -> AccountBook {
        let mut book: AccountBook = std::fs::read_to_string(self.dir().join("accounts.json"))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        // Consistency: the active account must exist.
        if let Some(a) = &book.active {
            if !book.accounts.iter().any(|x| same(&x.login, a)) {
                book.active = book.accounts.first().map(|x| x.login.clone());
            }
        }
        book
    }

    fn save_accounts(&self, book: &AccountBook) -> Result<()> {
        crate::fsx::write_atomic(&self.dir().join("accounts.json"), serde_json::to_string_pretty(book)?.as_bytes())?;
        Ok(())
    }

    pub fn active_login(&self) -> Option<String> {
        self.accounts().active
    }

    /// Adds or updates an account (same login = same account).
    pub fn upsert_account(&self, account: Account, make_active: bool) -> Result<()> {
        let _g = crate::store::lock();
        if !valid_login(&account.login) {
            return Err(Error::GitHub("Identifiant GitHub invalide.".into()));
        }
        let mut book = self.accounts();
        match book.accounts.iter_mut().find(|a| same(&a.login, &account.login)) {
            Some(a) => *a = account.clone(),
            None => book.accounts.push(account.clone()),
        }
        if make_active || book.active.is_none() {
            book.active = Some(account.login);
        }
        self.save_accounts(&book)
    }

    pub fn set_active_account(&self, login: &str) -> Result<Account> {
        let _g = crate::store::lock();
        let mut book = self.accounts();
        let acc = book
            .accounts
            .iter()
            .find(|a| same(&a.login, login))
            .cloned()
            .ok_or_else(|| Error::GitHub(format!("Le compte « {login} » n'est pas enregistré : connectez-le d'abord.")))?;
        book.active = Some(acc.login.clone());
        self.save_accounts(&book)?;
        Ok(acc)
    }

    /// Removes an account from the list; the active account moves to the next one if any. The caller must erase the token.
    pub fn remove_account(&self, login: &str) -> Result<AccountBook> {
        let _g = crate::store::lock();
        let mut book = self.accounts();
        book.accounts.retain(|a| !same(&a.login, login));
        if book.active.as_deref().map(|a| same(a, login)).unwrap_or(false) {
            book.active = book.accounts.first().map(|a| a.login.clone());
        }
        self.save_accounts(&book)?;
        Ok(book)
    }

    // ── maximum sign-in duration (Settings) ──
    // Dates are kept apart from accounts.json: an older Typhiv, which rewrites it, does not erase them.

    fn sign_ins(&self) -> std::collections::BTreeMap<String, i64> {
        std::fs::read_to_string(self.dir().join("github-sign-ins.json")).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
    }

    /// Records the sign-in date of an account (`None`: forgets it, on sign-out).
    pub fn note_sign_in(&self, login: &str, at: Option<i64>) -> Result<()> {
        let _g = crate::store::lock();
        let mut all = self.sign_ins();
        match at {
            Some(t) => all.insert(login.to_ascii_lowercase(), t),
            None => all.remove(&login.to_ascii_lowercase()),
        };
        crate::fsx::write_atomic(&self.dir().join("github-sign-ins.json"), serde_json::to_string_pretty(&all)?.as_bytes())?;
        Ok(())
    }

    /// Duration chosen in Settings, in days; `None` = no limit. Missing or unreadable setting: 6 months.
    pub fn max_connection_days(&self) -> Option<i64> {
        match self.settings().prefs.get("githubMaxDays").and_then(|v| v.as_i64()) {
            Some(0) => None,
            Some(d) if (1..=3660).contains(&d) => Some(d),
            _ => Some(DEFAULT_MAX_DAYS),
        }
    }

    /// Has this account's sign-in exceeded the chosen maximum duration? An account signed in before this setting
    /// existed (or with a date in the future: clock changed) counts from now.
    pub fn connection_over(&self, login: &str, now: i64) -> bool {
        match self.sign_ins().get(&login.to_ascii_lowercase()) {
            Some(at) if *at <= now => self.max_connection_days().is_some_and(|d| now - at >= d * 86_400),
            _ => {
                let _ = self.note_sign_in(login, Some(now));
                false
            }
        }
    }

    // ── fallback token storage, per account ──

    fn token_path(&self, login: &str) -> Result<std::path::PathBuf> {
        if !valid_login(login) {
            return Err(Error::GitHub("Identifiant GitHub invalide.".into()));
        }
        Ok(self.dir().join("tokens").join(format!("{}.token", login.to_ascii_lowercase())))
    }

    pub fn load_account_token_file(&self, login: &str) -> Option<String> {
        let p = self.token_path(login).ok()?;
        std::fs::read_to_string(p).ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
    }

    pub fn save_account_token_file(&self, login: &str, token: &str) -> Result<()> {
        crate::fsx::write_private(&self.token_path(login)?, token.as_bytes())?;
        Ok(())
    }

    pub fn delete_account_token_file(&self, login: &str) {
        if let Ok(p) = self.token_path(login) {
            let _ = std::fs::remove_file(p);
        }
    }

    // ── fallback storage of the refresh key (see session.rs), next to the token ──

    pub fn load_renewal_file(&self, login: &str) -> Option<String> {
        let p = self.token_path(login).ok()?.with_extension("renewal");
        std::fs::read_to_string(p).ok().filter(|s| !s.trim().is_empty())
    }

    pub fn save_renewal_file(&self, login: &str, json: &str) -> Result<()> {
        crate::fsx::write_private(&self.token_path(login)?.with_extension("renewal"), json.as_bytes())?;
        Ok(())
    }

    pub fn delete_renewal_file(&self, login: &str) {
        if let Ok(p) = self.token_path(login) {
            let _ = std::fs::remove_file(p.with_extension("renewal"));
        }
    }
}
