//! GitHub API: sign-in (device flow), repositories, collaborators, and checking the
//! latest Typst version.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};
use crate::session::{read_grant, Renewal};

pub const API: &str = "https://api.github.com";
pub const WEB: &str = "https://github.com";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GhUser {
    pub login: String,
    pub id: u64,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub avatar_url: String,
}

impl GhUser {
    /// GitHub "noreply" address: allows signing commits without publishing one's e-mail.
    pub fn noreply_email(&self) -> String {
        format!("{}+{}@users.noreply.github.com", self.id, self.login)
    }
    pub fn display_name(&self) -> String {
        self.name.clone().filter(|n| !n.trim().is_empty()).unwrap_or_else(|| self.login.clone())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Repo {
    pub name: String,
    pub full_name: String,
    pub private: bool,
    pub html_url: String,
    pub clone_url: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub default_branch: Option<String>,
    /// Owner (person or organisation), as GitHub describes it.
    #[serde(default)]
    pub owner: Option<RepoOwner>,
    /// Last push of versions (ISO date), to sort a team's projects.
    #[serde(default)]
    pub pushed_at: Option<String>,
    /// Permissions of the signed-in person on this repository.
    #[serde(default)]
    pub permissions: Option<RepoPermissions>,
    /// Repository archived on GitHub: nobody can push versions to it any more.
    #[serde(default)]
    pub archived: bool,
    /// Repository tags ("topics"): the team trash one is stored there (`team_trash`).
    #[serde(default)]
    pub topics: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
pub struct RepoPermissions {
    #[serde(default)]
    pub admin: bool,
    #[serde(default)]
    pub push: bool,
    #[serde(default)]
    pub pull: bool,
}

/// GitHub organisation (a "team" in Typhiv).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Org {
    pub login: String,
    #[serde(default)]
    pub avatar_url: String,
}

/// GitHub sub-team (an organisation's "team"), as GitHub describes it.
#[derive(Debug, Clone, Deserialize, PartialEq)]
pub struct GhTeam {
    pub id: u64,
    pub name: String,
    pub slug: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub parent: Option<GhTeamParent>,
    #[serde(default)]
    pub organization: Option<Org>,
    /// "secret" (only its members see it) or "closed" (visible to the whole organisation).
    #[serde(default)]
    pub privacy: Option<String>,
    #[serde(default)]
    pub html_url: Option<String>,
}

/// Role of the signed-in person in an organisation.
#[derive(Debug, Clone, Deserialize, PartialEq)]
pub struct OrgMembership {
    /// "admin" (owner), "member"…
    pub role: String,
    #[serde(default)]
    pub state: String,
    pub organization: Org,
}

/// Invitation to join an organisation.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct OrgInvitation {
    pub org: String,
    /// "admin" or "member"
    pub role: String,
}

/// Member of a team or sub-team.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Person {
    pub login: String,
    #[serde(default)]
    pub avatar_url: String,
}

#[derive(Debug, Clone, Deserialize, PartialEq)]
pub struct GhTeamParent {
    pub slug: String,
    #[serde(default)]
    pub name: String,
}

/// Discussion topic (a GitHub "issue").
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Topic {
    pub number: u64,
    pub title: String,
    /// First message of the topic.
    #[serde(default)]
    pub body: String,
    pub author: String,
    pub created: String,
    /// Last activity (new reply, closing…).
    pub updated: String,
    /// Number of replies.
    #[serde(default)]
    pub replies: u64,
    pub open: bool,
}

/// Reply in a discussion topic.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Message {
    pub id: u64,
    pub author: String,
    pub body: String,
    pub created: String,
}

fn topic_from(i: &serde_json::Value) -> Option<Topic> {
    Some(Topic {
        number: i["number"].as_u64()?,
        title: i["title"].as_str()?.to_string(),
        body: i["body"].as_str().unwrap_or_default().to_string(),
        author: i["user"]["login"].as_str().unwrap_or("?").to_string(),
        created: i["created_at"].as_str().unwrap_or_default().to_string(),
        updated: i["updated_at"].as_str().unwrap_or_default().to_string(),
        replies: i["comments"].as_u64().unwrap_or(0),
        open: i["state"].as_str() != Some("closed"),
    })
}

fn message_from(c: &serde_json::Value) -> Option<Message> {
    Some(Message {
        id: c["id"].as_u64()?,
        author: c["user"]["login"].as_str().unwrap_or("?").to_string(),
        body: c["body"].as_str().unwrap_or_default().to_string(),
        created: c["created_at"].as_str().unwrap_or_default().to_string(),
    })
}

/// Result of writing a file through the GitHub API.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PutOutcome {
    Written,
    /// Someone modified the file between reading and writing: read again, then retry.
    Conflict,
    /// The repository does not exist (yet).
    NoRepo,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct RepoOwner {
    #[serde(default)]
    pub login: String,
    /// "User" (personal account) or "Organization".
    #[serde(rename = "type", default)]
    pub kind: String,
}

impl Repo {
    /// Repository of a personal account: GitHub knows only one role for collaborators there
    /// (read + write); "read only" and "admin" only exist in organisations.
    pub fn is_personal(&self) -> bool {
        self.owner.as_ref().is_some_and(|o| o.kind == "User")
    }

    /// Can the signed-in person push versions? `None` if GitHub says nothing about their permissions.
    pub fn can_write(&self) -> Option<bool> {
        if self.archived {
            return Some(false);
        }
        self.permissions.as_ref().map(|p| p.push || p.admin)
    }
}

/// Message shown when GitHub refuses a role on a personal repository.
pub const PERSONAL_ROLES: &str = "Ce dépôt appartient à un compte personnel : GitHub n'y permet qu'un seul rôle pour les collaborateurs (lecture et écriture). Les rôles « Lecture » et « Admin » n'existent que pour les dépôts d'une organisation GitHub.";

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Collaborator {
    pub login: String,
    pub avatar_url: String,
    /// "read", "write" or "admin"
    pub role: String,
    /// Invitation sent but not accepted yet
    pub pending: bool,
    pub invitation_id: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceCode {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum PollResult {
    Pending,
    SlowDown,
    /// `renewal`: what is needed to renew the token when GitHub limits its lifetime (see session.rs).
    Done { token: String, #[serde(skip)] renewal: Option<Renewal> },
    Expired,
    Denied,
}

#[derive(Debug, Clone, Serialize)]
pub struct TypstUpdate {
    pub current: String,
    pub latest: String,
    pub update_available: bool,
    pub url: String,
}

/// GitHub names only contain letters, digits, `-`, `_` and `.`: anything else is refused
/// before building a URL.
pub(crate) fn safe_name(s: &str, what: &str) -> Result<()> {
    let ok = !s.is_empty()
        && s.len() <= 100
        && s != "."
        && s != ".."
        && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'));
    if ok {
        Ok(())
    } else {
        Err(Error::GitHub(format!("{what} invalide : « {s} » (lettres, chiffres, - _ . uniquement)")))
    }
}

/// Permissions of a token (`X-OAuth-Scopes`, e.g. "repo, delete_repo, read:user") → is deleting repositories allowed?
/// Without this header ("fine-grained" token), GitHub says nothing: we let GitHub decide when deleting.
pub fn scopes_allow_delete(header: Option<&str>) -> bool {
    match header {
        None => true,
        Some(h) => h.split(',').any(|s| s.trim() == "delete_repo"),
    }
}

/// Several signed-in accounts: which one to use for this repository? The first in the list that can modify it,
/// otherwise the first that can read it, otherwise `None` (nothing changes).
pub async fn best_account(candidates: Vec<(String, GitHub)>, owner: &str, repo: &str) -> Result<Option<String>> {
    let mut reader = None;
    for (login, gh) in candidates {
        match gh.reach(owner, repo).await? {
            Some(true) => return Ok(Some(login)),
            Some(false) => reader = reader.or(Some(login)),
            None => {}
        }
    }
    Ok(reader)
}

/// Renaming a project is reserved for its administrator. Returns the account that is one and the repository name
/// ("owner/name"). The repository owner always is, even offline; for the others, GitHub answers.
/// `known`: all signed-in accounts; `candidates`: those whose sign-in is usable right now.
pub async fn rename_account(known: &[String], candidates: Vec<(String, GitHub)>, owner: &str, repo: &str) -> Result<(String, String)> {
    let full = format!("{owner}/{repo}");
    if let Some(login) = known.iter().find(|l| l.eq_ignore_ascii_case(owner)) {
        return Ok((login.clone(), full));
    }
    if known.is_empty() {
        return Err(Error::GitHub(format!("Connectez-vous à GitHub : seul un administrateur du projet « {full} » peut le renommer.")));
    }
    if candidates.is_empty() {
        return Err(Error::GitHub(format!("Impossible de vérifier que vous êtes administrateur du projet « {full} » : il n'est pas renommé. {}", "Reconnectez-vous à GitHub.")));
    }
    for (login, gh) in candidates {
        match gh.visible_repo(owner, repo).await {
            Ok(Some(r)) if r.permissions.as_ref().is_some_and(|p| p.admin) => return Ok((login, r.full_name)),
            Ok(_) => {}
            Err(e) => return Err(Error::GitHub(format!("Impossible de vérifier que vous êtes administrateur du projet « {full} » : il n'est pas renommé. {e}"))),
        }
    }
    Err(Error::GitHub(format!("Seul un administrateur du projet « {full} » peut le renommer.")))
}

/// Order in which accounts are tried: the one already associated with the project, the repository owner, the active
/// account, then the others.
pub fn account_order(known: &[String], prefer: Option<&str>, owner: &str, active: Option<&str>) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for want in [prefer, Some(owner), active].into_iter().flatten().map(str::to_string).chain(known.iter().cloned()) {
        if let Some(k) = known.iter().find(|k| k.eq_ignore_ascii_case(&want)) {
            if !out.contains(k) {
                out.push(k.clone());
            }
        }
    }
    out
}

pub struct GitHub {
    token: String,
    api: String,
    http: reqwest::Client,
}

fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent(concat!("typhive/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(30))
        .build()
        .expect("client HTTP")
}

pub(crate) async fn check(resp: reqwest::Response) -> Result<reqwest::Response> {
    let status = resp.status();
    if status.is_success() {
        return Ok(resp);
    }
    let body = resp.text().await.unwrap_or_default();
    let v: serde_json::Value = serde_json::from_str(&body).unwrap_or_default();
    let detail = v["message"].as_str().unwrap_or("").to_string();
    let extra = v["errors"]
        .as_array()
        .and_then(|a| a.first())
        .and_then(|e| e["message"].as_str().map(String::from).or_else(|| e.as_str().map(String::from)))
        .unwrap_or_default();
    let msg = match status.as_u16() {
        401 => "Session GitHub expirée ou invalide : reconnectez-vous.".to_string(),
        403 => format!("Action refusée par GitHub (droits insuffisants ou limite atteinte). {detail}"),
        404 => "Introuvable, ou vous n'avez pas accès à ce dépôt.".to_string(),
        422 => format!("{detail} {extra}").trim().to_string(),
        c => format!("HTTP {c} {detail}"),
    };
    Err(Error::GitHub(msg))
}

impl GitHub {
    pub fn new(token: impl Into<String>) -> Self {
        Self { token: token.into(), api: API.into(), http: client() }
    }

    pub fn with_api(mut self, api: impl Into<String>) -> Self {
        self.api = api.into();
        self
    }

    pub(crate) fn req(&self, m: reqwest::Method, path: &str) -> reqwest::RequestBuilder {
        self.http
            .request(m, format!("{}{}", self.api, path))
            .bearer_auth(&self.token)
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28")
    }

    pub async fn user(&self) -> Result<GhUser> {
        Ok(check(self.req(reqwest::Method::GET, "/user").send().await?).await?.json().await?)
    }

    pub async fn create_repo(&self, name: &str, private: bool, description: &str) -> Result<Repo> {
        safe_name(name, "Nom de dépôt")?;
        let body = serde_json::json!({ "name": name, "private": private, "description": description, "auto_init": false });
        let r = self.req(reqwest::Method::POST, "/user/repos").json(&body).send().await?;
        Ok(check(r).await?.json().await?)
    }

    /// Reads all pages of a GitHub list (100 items per page, 30 pages at most).
    pub(crate) async fn get_all<T: serde::de::DeserializeOwned>(&self, path: &str) -> Result<Vec<T>> {
        let sep = if path.contains('?') { '&' } else { '?' };
        let mut all: Vec<T> = vec![];
        for page in 1..=30 {
            let r = self.req(reqwest::Method::GET, &format!("{path}{sep}per_page=100&page={page}")).send().await?;
            let items: Vec<T> = check(r).await?.json().await?;
            let n = items.len();
            all.extend(items);
            if n < 100 {
                break;
            }
        }
        Ok(all)
    }

    pub async fn list_repos(&self) -> Result<Vec<Repo>> {
        self.get_all("/user/repos?sort=updated&affiliation=owner,collaborator,organization_member").await
    }

    /// Organisations of which the signed-in person is a member.
    pub async fn list_orgs(&self) -> Result<Vec<Org>> {
        self.get_all("/user/orgs").await
    }

    /// Repositories accessible through membership of an organisation (with our permissions on each).
    pub async fn org_member_repos(&self) -> Result<Vec<Repo>> {
        self.get_all("/user/repos?sort=pushed&affiliation=organization_member").await
    }

    /// Creates a repository belonging to an organisation (a team).
    pub async fn create_org_repo(&self, org: &str, name: &str, private: bool, description: &str, auto_init: bool) -> Result<Repo> {
        safe_name(org, "Équipe")?;
        safe_name(name, "Nom de dépôt")?;
        // No `team_id` here: GitHub refuses it to anyone who does not administer the sub-team. Access is given afterwards
        // (`grant_team`).
        let body = serde_json::json!({ "name": name, "private": private, "description": description, "auto_init": auto_init, "has_issues": true });
        let r = self.req(reqwest::Method::POST, &format!("/orgs/{org}/repos")).json(&body).send().await?;
        if r.status().as_u16() == 403 {
            return Err(Error::GitHub(format!(
                "GitHub refuse de créer un projet dans l'équipe « {org} » : un administrateur de l'équipe doit autoriser les membres à créer des dépôts, ou Typhiv doit être autorisé pour cette équipe."
            )));
        }
        Ok(check(r).await?.json().await?)
    }

    /// Reads a text file of a repository: `None` if the file (or the repository) does not exist. Also returns its fingerprint
    /// (`sha`), needed to rewrite it without overwriting a change made in the meantime by someone else.
    pub async fn get_file(&self, owner: &str, repo: &str, path: &str) -> Result<Option<(String, String)>> {
        safe_name(owner, "Propriétaire")?;
        safe_name(repo, "Dépôt")?;
        safe_name(path, "Fichier")?;
        let r = self.req(reqwest::Method::GET, &format!("/repos/{owner}/{repo}/contents/{path}")).send().await?;
        if r.status().as_u16() == 404 {
            return Ok(None);
        }
        let v: serde_json::Value = check(r).await?.json().await?;
        let sha = v["sha"].as_str().unwrap_or_default().to_string();
        let b64: String = v["content"].as_str().unwrap_or_default().chars().filter(|c| !c.is_whitespace()).collect();
        use base64::Engine;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(b64)
            .map_err(|_| Error::GitHub(format!("Fichier « {path} » illisible (réponse GitHub inattendue).")))?;
        let text = String::from_utf8(bytes).map_err(|_| Error::GitHub(format!("Fichier « {path} » : ce n'est pas du texte.")))?;
        Ok(Some((text, sha)))
    }

    /// Writes (creates or replaces) a text file of a repository, in one version. `sha` = fingerprint read just
    /// before (`None` for a new file): if the file has changed since, nothing is written and we get `Conflict`.
    pub async fn put_file(&self, owner: &str, repo: &str, path: &str, text: &str, sha: Option<&str>, message: &str) -> Result<PutOutcome> {
        safe_name(owner, "Propriétaire")?;
        safe_name(repo, "Dépôt")?;
        safe_name(path, "Fichier")?;
        use base64::Engine;
        let mut body = serde_json::json!({ "message": message, "content": base64::engine::general_purpose::STANDARD.encode(text) });
        if let Some(s) = sha {
            body["sha"] = serde_json::Value::String(s.to_string());
        }
        let r = self.req(reqwest::Method::PUT, &format!("/repos/{owner}/{repo}/contents/{path}")).json(&body).send().await?;
        match r.status().as_u16() {
            404 => return Ok(PutOutcome::NoRepo),
            409 => return Ok(PutOutcome::Conflict),
            422 => {
                // "sha wasn't supplied" / "does not match": the file was created or modified in the meantime.
                let body = r.text().await.unwrap_or_default();
                if body.to_lowercase().contains("sha") {
                    return Ok(PutOutcome::Conflict);
                }
                let v: serde_json::Value = serde_json::from_str(&body).unwrap_or_default();
                return Err(Error::GitHub(v["message"].as_str().unwrap_or("Écriture refusée par GitHub.").to_string()));
            }
            _ => {}
        }
        check(r).await?;
        Ok(PutOutcome::Written)
    }

    // ───────────── sub-teams (GitHub "teams" of an organisation) ─────────────

    /// Sub-teams of which the signed-in person is a member, across all organisations ("read:org" permission).
    pub async fn user_teams(&self) -> Result<Vec<GhTeam>> {
        self.get_all("/user/teams").await
    }

    /// All sub-teams of an organisation that the signed-in person may see, even those they are not
    /// a member of (GitHub keeps quiet about other people's secret sub-teams).
    pub async fn org_teams(&self, org: &str) -> Result<Vec<GhTeam>> {
        safe_name(org, "Équipe")?;
        self.get_all(&format!("/orgs/{org}/teams")).await
    }

    /// Role of the signed-in person in each of their organisations (owner or plain member).
    pub async fn org_memberships(&self) -> Result<Vec<OrgMembership>> {
        self.get_all("/user/memberships/orgs?state=active").await
    }

    /// Organisations inviting the signed-in person that they have not joined yet. (Acceptance happens on GitHub's
    /// page: accepting from here would need one more permission, which GitHub often refuses to applications.)
    pub async fn org_invitations_received(&self) -> Result<Vec<OrgInvitation>> {
        let v: Vec<OrgMembership> = self.get_all("/user/memberships/orgs?state=pending").await?;
        Ok(v.into_iter().filter(|m| m.state == "pending").map(|m| OrgInvitation { org: m.organization.login, role: m.role }).collect())
    }

    /// Members of an organisation (`slug` = `None`) or of one of its sub-teams (nested sub-teams included).
    pub async fn org_people(&self, org: &str, slug: Option<&str>) -> Result<Vec<Person>> {
        safe_name(org, "Équipe")?;
        match slug {
            None => self.get_all(&format!("/orgs/{org}/members")).await,
            Some(s) => {
                safe_name(s, "Sous-équipe")?;
                self.get_all(&format!("/orgs/{org}/teams/{s}/members")).await
            }
        }
    }

    /// Maintainers of a sub-team ("maintainer" on GitHub).
    pub async fn team_maintainers(&self, org: &str, slug: &str) -> Result<Vec<String>> {
        safe_name(org, "Équipe")?;
        safe_name(slug, "Sous-équipe")?;
        let v: Vec<Person> = self.get_all(&format!("/orgs/{org}/teams/{slug}/members?role=maintainer")).await?;
        Ok(v.into_iter().map(|p| p.login).collect())
    }

    /// Is this person a maintainer of the sub-team? (GitHub answers 404 if they are not a member.)
    pub async fn is_team_maintainer(&self, org: &str, slug: &str, login: &str) -> Result<bool> {
        safe_name(org, "Équipe")?;
        safe_name(slug, "Sous-équipe")?;
        safe_name(login, "Identifiant GitHub")?;
        let r = self.req(reqwest::Method::GET, &format!("/orgs/{org}/teams/{slug}/memberships/{login}")).send().await?;
        if r.status().as_u16() == 404 {
            return Ok(false);
        }
        let v: serde_json::Value = check(r).await?.json().await?;
        Ok(v["role"] == "maintainer" && v["state"] == "active")
    }

    /// Projects a sub-team has access to.
    pub async fn team_repos(&self, org: &str, slug: &str) -> Result<Vec<Repo>> {
        safe_name(org, "Équipe")?;
        safe_name(slug, "Sous-équipe")?;
        self.get_all(&format!("/orgs/{org}/teams/{slug}/repos")).await
    }

    /// Gives a sub-team a permission on a repository (`permission`: "pull", "push"…). One must administer the repository
    /// (which is the case of whoever just created it).
    pub async fn grant_team(&self, org: &str, slug: &str, owner: &str, repo: &str, permission: &str) -> Result<()> {
        safe_name(org, "Équipe")?;
        safe_name(slug, "Sous-équipe")?;
        safe_name(owner, "Propriétaire")?;
        safe_name(repo, "Dépôt")?;
        let r = self
            .req(reqwest::Method::PUT, &format!("/orgs/{org}/teams/{slug}/repos/{owner}/{repo}"))
            .json(&serde_json::json!({ "permission": permission }))
            .send()
            .await?;
        check(r).await.map(|_| ())
    }

    /// Base permission of members on all the organisation's repositories ("read", "write", "admin" or "none").
    /// GitHub only shows it to some accounts: `None` = unknown.
    pub async fn org_base_permission(&self, org: &str) -> Result<Option<String>> {
        safe_name(org, "Équipe")?;
        let r = self.req(reqwest::Method::GET, &format!("/orgs/{org}")).send().await?;
        let v: serde_json::Value = check(r).await?.json().await?;
        Ok(v["default_repository_permission"].as_str().map(String::from))
    }

    // ───────────── discussions (GitHub "issues" of a private team repository) ─────────────

    /// Discussion topics of a repository, most recently active first (open and closed, 100 at most).
    /// `None`: the repository does not exist yet (no topic).
    pub async fn list_topics(&self, owner: &str, repo: &str) -> Result<Option<Vec<Topic>>> {
        safe_name(owner, "Propriétaire")?;
        safe_name(repo, "Dépôt")?;
        let r = self
            .req(reqwest::Method::GET, &format!("/repos/{owner}/{repo}/issues?state=all&sort=updated&direction=desc&per_page=100"))
            .send()
            .await?;
        if r.status().as_u16() == 404 {
            return Ok(None);
        }
        let v: Vec<serde_json::Value> = check(r).await?.json().await?;
        Ok(Some(v.iter().filter(|i| i.get("pull_request").is_none()).filter_map(topic_from).collect()))
    }

    /// A topic (to know its last activity date after a reply).
    pub async fn get_topic(&self, owner: &str, repo: &str, number: u64) -> Result<Topic> {
        safe_name(owner, "Propriétaire")?;
        safe_name(repo, "Dépôt")?;
        let r = self.req(reqwest::Method::GET, &format!("/repos/{owner}/{repo}/issues/{number}")).send().await?;
        let v: serde_json::Value = check(r).await?.json().await?;
        topic_from(&v).ok_or_else(|| Error::GitHub("Réponse GitHub inattendue.".into()))
    }

    /// Replies of a topic, in order.
    pub async fn topic_replies(&self, owner: &str, repo: &str, number: u64) -> Result<Vec<Message>> {
        safe_name(owner, "Propriétaire")?;
        safe_name(repo, "Dépôt")?;
        let v: Vec<serde_json::Value> = self.get_all(&format!("/repos/{owner}/{repo}/issues/{number}/comments")).await?;
        Ok(v.iter().filter_map(message_from).collect())
    }

    /// Opens a topic. `None`: the repository does not exist yet.
    pub async fn create_topic(&self, owner: &str, repo: &str, title: &str, body: &str) -> Result<Option<Topic>> {
        safe_name(owner, "Propriétaire")?;
        safe_name(repo, "Dépôt")?;
        let r = self
            .req(reqwest::Method::POST, &format!("/repos/{owner}/{repo}/issues"))
            .json(&serde_json::json!({ "title": title, "body": body }))
            .send()
            .await?;
        if r.status().as_u16() == 404 {
            return Ok(None);
        }
        let v: serde_json::Value = check(r).await?.json().await?;
        Ok(topic_from(&v))
    }

    pub async fn reply_topic(&self, owner: &str, repo: &str, number: u64, body: &str) -> Result<Message> {
        safe_name(owner, "Propriétaire")?;
        safe_name(repo, "Dépôt")?;
        let r = self
            .req(reqwest::Method::POST, &format!("/repos/{owner}/{repo}/issues/{number}/comments"))
            .json(&serde_json::json!({ "body": body }))
            .send()
            .await?;
        let v: serde_json::Value = check(r).await?.json().await?;
        message_from(&v).ok_or_else(|| Error::GitHub("Réponse GitHub inattendue.".into()))
    }

    /// Closes (or reopens) a topic.
    pub async fn set_topic_open(&self, owner: &str, repo: &str, number: u64, open: bool) -> Result<Topic> {
        safe_name(owner, "Propriétaire")?;
        safe_name(repo, "Dépôt")?;
        let r = self
            .req(reqwest::Method::PATCH, &format!("/repos/{owner}/{repo}/issues/{number}"))
            .json(&serde_json::json!({ "state": if open { "open" } else { "closed" } }))
            .send()
            .await?;
        let v: serde_json::Value = check(r).await?.json().await?;
        topic_from(&v).ok_or_else(|| Error::GitHub("Réponse GitHub inattendue.".into()))
    }

    // ───────────── several files in a single version (GitHub's "Git" API) ─────────────

    /// Main branch of a repository; `None`: it does not exist, or this account cannot see it.
    async fn main_branch(&self, owner: &str, repo: &str) -> Result<Option<String>> {
        safe_name(owner, "Propriétaire")?;
        safe_name(repo, "Dépôt")?;
        let r = self.req(reqwest::Method::GET, &format!("/repos/{owner}/{repo}")).send().await?;
        if r.status().as_u16() == 404 {
            return Ok(None);
        }
        let info: Repo = check(r).await?.json().await?;
        let branch = info.default_branch.unwrap_or_else(|| "main".into());
        safe_name(&branch, "Branche")?;
        Ok(Some(branch))
    }

    /// Content of a Git tree: (path, type, fingerprint). Empty if the repository has no version yet.
    async fn tree(&self, owner: &str, repo: &str, at: &str, recursive: bool) -> Result<Vec<(String, String, String)>> {
        safe_name(at, "Version")?;
        let more = if recursive { "?recursive=1" } else { "" };
        let r = self.req(reqwest::Method::GET, &format!("/repos/{owner}/{repo}/git/trees/{at}{more}")).send().await?;
        if matches!(r.status().as_u16(), 404 | 409) {
            return Ok(vec![]);
        }
        let v: serde_json::Value = check(r).await?.json().await?;
        if v["truncated"].as_bool() == Some(true) {
            return Err(Error::GitHub(format!("Le dépôt « {owner}/{repo} » contient trop de fichiers pour être lu en une fois.")));
        }
        let text = |e: &serde_json::Value, k: &str| e[k].as_str().unwrap_or_default().to_string();
        Ok(v["tree"].as_array().map(|a| a.iter().map(|e| (text(e, "path"), text(e, "type"), text(e, "sha"))).collect()).unwrap_or_default())
    }

    /// Main branch, and name and fingerprint of what is at the root of the repository (a folder's fingerprint changes as
    /// soon as its content does). `at`: a given version. `None`: the repository does not exist (or no access).
    pub async fn root_entries(&self, owner: &str, repo: &str, at: Option<&str>) -> Result<Option<(String, Vec<(String, String)>)>> {
        let Some(branch) = self.main_branch(owner, repo).await? else { return Ok(None) };
        let list = self.tree(owner, repo, at.unwrap_or(&branch), false).await?;
        Ok(Some((branch, list.into_iter().map(|(path, _, sha)| (path, sha)).collect())))
    }

    /// Fingerprint of the folder `dir` (at the root) in a given version; `None`: it is not there.
    pub(crate) async fn dir_version(&self, owner: &str, repo: &str, at: &str, dir: &str) -> Result<Option<String>> {
        Ok(self.tree(owner, repo, at, false).await?.into_iter().find(|(path, _, _)| path == dir).map(|(_, _, sha)| sha))
    }

    /// Main branch and list of all the files of a repository. `None`: the repository does not exist (or no access).
    pub async fn repo_files(&self, owner: &str, repo: &str) -> Result<Option<(String, Vec<String>)>> {
        let Some(branch) = self.main_branch(owner, repo).await? else { return Ok(None) };
        let list = self.tree(owner, repo, &branch, true).await?;
        Ok(Some((branch, list.into_iter().filter(|(_, kind, _)| kind == "blob").map(|(path, _, _)| path).collect())))
    }

    /// Zip archive of a repository, at a given version (60 MB at most).
    pub async fn archive(&self, owner: &str, repo: &str, at: &str) -> Result<Vec<u8>> {
        safe_name(owner, "Propriétaire")?;
        safe_name(repo, "Dépôt")?;
        safe_name(at, "Version")?;
        let r = check(self.req(reqwest::Method::GET, &format!("/repos/{owner}/{repo}/zipball/{at}")).send().await?).await?;
        let bytes = r.bytes().await?;
        if bytes.len() > 60_000_000 {
            return Err(Error::GitHub("Dépôt de modèles trop volumineux.".into()));
        }
        Ok(bytes.to_vec())
    }

    /// Saves in a single version files added or replaced (`Some(content)`) and deleted (`None`), on the branch
    /// `branch`. If someone pushed a version in the meantime, we start again from theirs (3 attempts): nothing is
    /// overwritten. Returns the identifier of the new version. On failure, nothing changed in the repository.
    pub async fn commit_files(&self, owner: &str, repo: &str, branch: &str, changes: &[(String, Option<Vec<u8>>)], message: &str) -> Result<String> {
        Ok(self.commit_files_on(owner, repo, branch, changes, message).await?.0)
    }

    /// Like `commit_files`; also returns the version the changes were applied on.
    pub async fn commit_files_on(&self, owner: &str, repo: &str, branch: &str, changes: &[(String, Option<Vec<u8>>)], message: &str) -> Result<(String, String)> {
        use base64::Engine;
        safe_name(owner, "Propriétaire")?;
        safe_name(repo, "Dépôt")?;
        safe_name(branch, "Branche")?;
        let sha_of = |v: &serde_json::Value| v.as_str().map(String::from).ok_or_else(|| Error::GitHub("Réponse GitHub inattendue.".into()));
        let mut entries = vec![];
        // Images and fonts: sent several at a time (one by one, a template with its fonts took very long).
        const AT_ONCE: usize = 5;
        let mut sending: tokio::task::JoinSet<(usize, Result<serde_json::Value>)> = tokio::task::JoinSet::new();
        let mut sent: Vec<(usize, serde_json::Value)> = vec![];
        for (path, content) in changes {
            let mut e = serde_json::json!({ "path": path, "mode": "100644", "type": "blob" });
            match content {
                None => e["sha"] = serde_json::Value::Null,
                // Text leaves with the list; an image or font is sent first, separately.
                Some(b) if b.len() <= 500_000 && std::str::from_utf8(b).is_ok() => e["content"] = serde_json::json!(String::from_utf8_lossy(b)),
                Some(b) => {
                    let blob = serde_json::json!({ "content": base64::engine::general_purpose::STANDARD.encode(b), "encoding": "base64" });
                    let request = self.req(reqwest::Method::POST, &format!("/repos/{owner}/{repo}/git/blobs")).json(&blob);
                    if sending.len() >= AT_ONCE {
                        if let Some(done) = sending.join_next().await {
                            let (k, r) = done.map_err(|e| Error::msg(e.to_string()))?;
                            sent.push((k, r?));
                        }
                    }
                    let at = entries.len();
                    sending.spawn(async move {
                        let answer = async { Ok(check(request.send().await?).await?.json::<serde_json::Value>().await?) };
                        (at, answer.await)
                    });
                }
            }
            entries.push(e);
        }
        while let Some(done) = sending.join_next().await {
            let (k, r) = done.map_err(|e| Error::msg(e.to_string()))?;
            sent.push((k, r?));
        }
        for (k, answer) in sent {
            entries[k]["sha"] = serde_json::json!(sha_of(&answer["sha"])?);
        }
        for _ in 0..3 {
            let r = self.req(reqwest::Method::GET, &format!("/repos/{owner}/{repo}/git/ref/heads/{branch}")).send().await?;
            let parent = sha_of(&check(r).await?.json::<serde_json::Value>().await?["object"]["sha"])?;
            let r = self.req(reqwest::Method::GET, &format!("/repos/{owner}/{repo}/git/commits/{parent}")).send().await?;
            let base = sha_of(&check(r).await?.json::<serde_json::Value>().await?["tree"]["sha"])?;
            let body = serde_json::json!({ "base_tree": base, "tree": entries });
            let r = self.req(reqwest::Method::POST, &format!("/repos/{owner}/{repo}/git/trees")).json(&body).send().await?;
            let tree = sha_of(&check(r).await?.json::<serde_json::Value>().await?["sha"])?;
            let body = serde_json::json!({ "message": message, "tree": tree, "parents": [parent] });
            let r = self.req(reqwest::Method::POST, &format!("/repos/{owner}/{repo}/git/commits")).json(&body).send().await?;
            let commit = sha_of(&check(r).await?.json::<serde_json::Value>().await?["sha"])?;
            let body = serde_json::json!({ "sha": commit, "force": false });
            let r = self.req(reqwest::Method::PATCH, &format!("/repos/{owner}/{repo}/git/refs/heads/{branch}")).json(&body).send().await?;
            // The branch moved in the meantime: start again from the new version.
            if matches!(r.status().as_u16(), 409 | 422) {
                continue;
            }
            check(r).await?;
            return Ok((commit, parent));
        }
        Err(Error::GitHub("L'équipe envoie beaucoup de changements en ce moment : réessayez dans un instant.".into()))
    }

    pub async fn get_repo(&self, owner: &str, repo: &str) -> Result<Repo> {
        safe_name(owner, "Propriétaire")?;
        safe_name(repo, "Dépôt")?;
        let r = self.req(reqwest::Method::GET, &format!("/repos/{owner}/{repo}")).send().await?;
        Ok(check(r).await?.json().await?)
    }

    /// The repository as this account sees it; `None` if it does not (invisible repository, expired sign-in).
    /// A network or GitHub failure is an error: nothing is concluded.
    async fn visible_repo(&self, owner: &str, repo: &str) -> Result<Option<Repo>> {
        safe_name(owner, "Propriétaire")?;
        safe_name(repo, "Dépôt")?;
        let r = self.req(reqwest::Method::GET, &format!("/repos/{owner}/{repo}")).send().await?;
        if matches!(r.status().as_u16(), 401 | 403 | 404 | 451) {
            return Ok(None);
        }
        Ok(Some(check(r).await?.json().await?))
    }

    /// What this account can do with a repository: `Some(true)` modify it, `Some(false)` only read it, `None` nothing.
    pub async fn reach(&self, owner: &str, repo: &str) -> Result<Option<bool>> {
        Ok(self.visible_repo(owner, repo).await?.map(|r| r.can_write().unwrap_or(false)))
    }

    /// Does the current sign-in already have the right to delete repositories? Read from the `X-OAuth-Scopes`
    /// header that GitHub returns with each answer: the sign-in is thus asked again only if this right is really
    /// missing.
    pub async fn can_delete_repos(&self) -> Result<bool> {
        Ok(scopes_allow_delete(self.scopes().await?.as_deref()))
    }

    /// Permissions of the current sign-in, as announced by GitHub (`None`: it does not say).
    pub(crate) async fn scopes(&self) -> Result<Option<String>> {
        let r = check(self.req(reqwest::Method::GET, "/user").send().await?).await?;
        Ok(r.headers().get("x-oauth-scopes").and_then(|v| v.to_str().ok()).map(str::to_string))
    }

    /// Optional permissions already granted (see `EXTRA_SCOPES`): to be requested again with the next one, otherwise the
    /// new sign-in would lose them.
    pub async fn granted_extras(&self) -> Result<Vec<&'static str>> {
        let have = self.scopes().await?.unwrap_or_default();
        Ok(EXTRA_SCOPES.into_iter().filter(|x| have.split(',').any(|s| s.trim() == *x)).collect())
    }

    /// Permanently deletes a repository on GitHub (requires the "delete_repo" permission).
    pub async fn delete_repo(&self, owner: &str, repo: &str) -> Result<()> {
        safe_name(owner, "Propriétaire")?;
        safe_name(repo, "Dépôt")?;
        // Safeguard on the engine side (not only in the interface): only repositories of the signed-in account can be deleted.
        let me = self.user().await?;
        if !me.login.eq_ignore_ascii_case(owner) {
            return Err(Error::GitHub(format!("Seuls vos propres dépôts peuvent être supprimés depuis Typhiv : « {owner}/{repo} » appartient à un autre compte.")));
        }
        let r = self.req(reqwest::Method::DELETE, &format!("/repos/{owner}/{repo}")).send().await?;
        if r.status().as_u16() == 403 {
            return Err(Error::GitHub("GitHub refuse la suppression : autorisez-la d'abord (bouton « Autoriser la suppression ») ou vérifiez que vous êtes propriétaire du dépôt.".into()));
        }
        check(r).await.map(|_| ())
    }

    pub async fn set_visibility(&self, owner: &str, repo: &str, private: bool) -> Result<Repo> {
        safe_name(owner, "Propriétaire")?;
        safe_name(repo, "Dépôt")?;
        let r = self
            .req(reqwest::Method::PATCH, &format!("/repos/{owner}/{repo}"))
            .json(&serde_json::json!({ "private": private }))
            .send()
            .await?;
        Ok(check(r).await?.json().await?)
    }

    /// Active collaborators, then pending invitations.
    pub async fn collaborators(&self, owner: &str, repo: &str) -> Result<Vec<Collaborator>> {
        safe_name(owner, "Propriétaire")?;
        safe_name(repo, "Dépôt")?;
        let list: Vec<serde_json::Value> = self.get_all(&format!("/repos/{owner}/{repo}/collaborators")).await?;
        let mut out: Vec<Collaborator> = list
            .iter()
            .map(|c| Collaborator {
                login: c["login"].as_str().unwrap_or("").into(),
                avatar_url: c["avatar_url"].as_str().unwrap_or("").into(),
                role: role_from(c["role_name"].as_str(), &c["permissions"]),
                pending: false,
                invitation_id: None,
            })
            .collect();
        // Pending invitations are only visible to administrators.
        // Invitations are only visible to administrators: an error answer is not a failure here.
        if let Ok(inv) = self.get_all::<serde_json::Value>(&format!("/repos/{owner}/{repo}/invitations")).await {
            out.extend(inv.iter().map(|i| Collaborator {
                login: i["invitee"]["login"].as_str().unwrap_or("").into(),
                avatar_url: i["invitee"]["avatar_url"].as_str().unwrap_or("").into(),
                role: role_from(i["permissions"].as_str(), &serde_json::Value::Null),
                pending: true,
                invitation_id: i["id"].as_u64(),
            }));
        }
        Ok(out)
    }

    /// `role`: "read", "write" or "admin". Also works to change a collaborator's role.
    pub async fn invite(&self, owner: &str, repo: &str, username: &str, role: &str) -> Result<bool> {
        safe_name(owner, "Propriétaire")?;
        safe_name(repo, "Dépôt")?;
        let username = username.trim().trim_start_matches('@');
        safe_name(username, "Identifiant GitHub")?;
        let permission = match role {
            "read" => "pull",
            "write" => "push",
            "admin" => "admin",
            other => return Err(Error::GitHub(format!("Rôle inconnu : {other}"))),
        };
        let r = self
            .req(reqwest::Method::PUT, &format!("/repos/{owner}/{repo}/collaborators/{username}"))
            .json(&serde_json::json!({ "permission": permission }))
            .send()
            .await?;
        let status = r.status();
        if status.as_u16() == 422 && role != "write" {
            // Repository of a personal account: GitHub refuses any role other than "write" with a mere "Validation Failed",
            // without further detail. If it gives a precise reason (person already invited…), that is what is displayed.
            let body = r.text().await.unwrap_or_default();
            let v: serde_json::Value = serde_json::from_str(&body).unwrap_or_default();
            let reason = v["errors"]
                .as_array()
                .and_then(|a| a.first())
                .and_then(|e| e["message"].as_str().map(String::from).or_else(|| e.as_str().map(String::from)))
                .unwrap_or_default();
            if reason.trim().is_empty() {
                return Err(Error::GitHub(PERSONAL_ROLES.into()));
            }
            let detail = v["message"].as_str().unwrap_or("");
            return Err(Error::GitHub(format!("{detail} {reason}").trim().to_string()));
        }
        check(r).await?;
        // 201 = invitation sent; 204 = already a collaborator (role updated)
        Ok(status.as_u16() == 201)
    }

    pub async fn remove_collaborator(&self, owner: &str, repo: &str, username: &str) -> Result<()> {
        safe_name(owner, "Propriétaire")?;
        safe_name(repo, "Dépôt")?;
        safe_name(username, "Identifiant GitHub")?;
        let r = self
            .req(reqwest::Method::DELETE, &format!("/repos/{owner}/{repo}/collaborators/{username}"))
            .send()
            .await?;
        check(r).await?;
        Ok(())
    }

    /// Collaboration invitations received by the signed-in user.
    pub async fn received_invitations(&self) -> Result<Vec<ReceivedInvitation>> {
        let v: Vec<serde_json::Value> = self.get_all("/user/repository_invitations").await?;
        Ok(v.iter()
            .filter_map(|i| {
                Some(ReceivedInvitation {
                    id: i["id"].as_u64()?,
                    repo: i["repository"]["full_name"].as_str()?.to_string(),
                    html_url: i["repository"]["html_url"].as_str().unwrap_or_default().to_string(),
                    clone_url: i["repository"]["clone_url"].as_str().unwrap_or_default().to_string(),
                    inviter: i["inviter"]["login"].as_str().unwrap_or("?").to_string(),
                    inviter_avatar: i["inviter"]["avatar_url"].as_str().unwrap_or_default().to_string(),
                    role: role_from(i["permissions"].as_str(), &serde_json::Value::Null),
                    created_at: i["created_at"].as_str().unwrap_or_default().to_string(),
                })
            })
            .collect())
    }

    pub async fn accept_invitation(&self, id: u64) -> Result<()> {
        let r = self.req(reqwest::Method::PATCH, &format!("/user/repository_invitations/{id}")).send().await?;
        check(r).await?;
        Ok(())
    }

    pub async fn decline_invitation(&self, id: u64) -> Result<()> {
        let r = self.req(reqwest::Method::DELETE, &format!("/user/repository_invitations/{id}")).send().await?;
        check(r).await?;
        Ok(())
    }

    pub async fn cancel_invitation(&self, owner: &str, repo: &str, id: u64) -> Result<()> {
        safe_name(owner, "Propriétaire")?;
        safe_name(repo, "Dépôt")?;
        let r = self.req(reqwest::Method::DELETE, &format!("/repos/{owner}/{repo}/invitations/{id}")).send().await?;
        check(r).await?;
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct ReceivedInvitation {
    pub id: u64,
    /// "owner/repo"
    pub repo: String,
    pub html_url: String,
    pub clone_url: String,
    pub inviter: String,
    pub inviter_avatar: String,
    pub role: String,
    pub created_at: String,
}

fn role_from(name: Option<&str>, perms: &serde_json::Value) -> String {
    match name {
        Some("admin") => "admin".into(),
        Some("write") | Some("push") | Some("maintain") => "write".into(),
        Some("read") | Some("pull") | Some("triage") => "read".into(),
        _ => {
            if perms["admin"].as_bool() == Some(true) {
                "admin".into()
            } else if perms["push"].as_bool() == Some(true) {
                "write".into()
            } else {
                "read".into()
            }
        }
    }
}

// ───────────── Sign-in with a code (device flow) ─────────────
// No secret embedded in the application: only the (public) `client_id` of an "OAuth App"
// with "Device Flow" enabled is needed.

/// Permissions requested only when needed: deleting a repository, managing a team.
pub const EXTRA_SCOPES: [&str; 2] = ["delete_repo", "admin:org"];

/// `extra`: optional permissions to request in addition (see `EXTRA_SCOPES`).
pub async fn device_start(client_id: &str, web: &str, extra: &[&str]) -> Result<DeviceCode> {
    if client_id.trim().is_empty() {
        return Err(Error::GitHub("Aucun Client ID GitHub configuré (voir Réglages).".into()));
    }
    let scope = ["repo"].into_iter().chain(extra.iter().copied()).chain(["read:org", "read:user", "user:email"]).collect::<Vec<_>>().join(" ");
    let r = client()
        .post(format!("{web}/login/device/code"))
        .header("Accept", "application/json")
        .form(&[("client_id", client_id), ("scope", scope.as_str())])
        .send()
        .await?;
    let v: serde_json::Value = check(r).await?.json().await?;
    if let Some(e) = v["error"].as_str() {
        let hint = match e {
            "device_flow_disabled" => " : activez « Device Flow » dans les réglages de votre OAuth App.",
            "incorrect_client_credentials" => " : Client ID incorrect.",
            _ => "",
        };
        return Err(Error::GitHub(format!("{e}{hint}")));
    }
    Ok(serde_json::from_value(v)?)
}

pub async fn device_poll(client_id: &str, device_code: &str, web: &str) -> Result<PollResult> {
    let r = client()
        .post(format!("{web}/login/oauth/access_token"))
        .header("Accept", "application/json")
        .form(&[
            ("client_id", client_id),
            ("device_code", device_code),
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
        ])
        .send()
        .await?;
    let v: serde_json::Value = check(r).await?.json().await?;
    if let Some((token, renewal)) = read_grant(&v, client_id, chrono::Utc::now().timestamp()) {
        return Ok(PollResult::Done { token, renewal });
    }
    Ok(match v["error"].as_str() {
        Some("authorization_pending") => PollResult::Pending,
        Some("slow_down") => PollResult::SlowDown,
        Some("expired_token") => PollResult::Expired,
        Some("access_denied") => PollResult::Denied,
        Some(other) => return Err(Error::GitHub(format!("Connexion refusée : {other}"))),
        None => return Err(Error::GitHub("Réponse GitHub inattendue".into())),
    })
}

/// Error very likely to go away on its own: network, timeout, GitHub failure (5xx), temporary limit.
pub fn is_transient(e: &Error) -> bool {
    match e {
        Error::Http(_) => true,
        Error::GitHub(m) => m.starts_with("HTTP 5") || m.starts_with("HTTP 429") || m.contains("limite atteinte"),
        _ => false,
    }
}

/// Waits for the user to enter the code on github.com. Stops if `cancel` becomes true.
pub async fn device_wait(
    client_id: &str,
    dc: &DeviceCode,
    web: &str,
    cancel: Arc<AtomicBool>,
) -> Result<PollResult> {
    let mut interval = dc.interval.max(1);
    let deadline = std::time::Instant::now() + Duration::from_secs(dc.expires_in);
    loop {
        tokio::time::sleep(Duration::from_secs(interval)).await;
        if cancel.load(Ordering::Relaxed) {
            return Ok(PollResult::Denied);
        }
        if std::time::Instant::now() > deadline {
            return Ok(PollResult::Expired);
        }
        match device_poll(client_id, &dc.device_code, web).await {
            Ok(PollResult::Pending) => {}
            Ok(PollResult::SlowDown) => interval += 5,
            Ok(other) => return Ok(other),
            // Network cut or temporary GitHub failure while waiting: we retry until the code expires
            // (the user may be entering the code on their phone).
            Err(e) if is_transient(&e) => {}
            Err(e) => return Err(e),
        }
    }
}

// ───────────── Typst version ─────────────

fn parse_ver(v: &str) -> Vec<u64> {
    v.trim_start_matches('v').split('.').filter_map(|p| p.parse().ok()).collect()
}

pub async fn check_typst_update(api: &str) -> Result<TypstUpdate> {
    let r = client()
        .get(format!("{api}/repos/typst/typst/releases/latest"))
        .header("Accept", "application/vnd.github+json")
        .send()
        .await?;
    let v: serde_json::Value = check(r).await?.json().await?;
    let latest = v["tag_name"].as_str().unwrap_or("").trim_start_matches('v').to_string();
    Ok(TypstUpdate {
        update_available: !latest.is_empty() && parse_ver(&latest) > parse_ver(crate::TYPST_VERSION),
        current: crate::TYPST_VERSION.into(),
        url: v["html_url"].as_str().unwrap_or("https://github.com/typst/typst/releases").into(),
        latest,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_ordering() {
        assert!(parse_ver("v0.15.10") > parse_ver("0.15.2"));
        assert!(parse_ver("0.16.0") > parse_ver("0.15.9"));
        assert!(parse_ver("0.15.1") == parse_ver("v0.15.1"));
    }

    #[test]
    fn names_are_validated_before_building_urls() {
        assert!(safe_name("camroux", "x").is_ok());
        assert!(safe_name("mon-depot_1.2", "x").is_ok());
        assert!(safe_name("a/b", "x").is_err());
        assert!(safe_name("../etc", "x").is_err());
        assert!(safe_name("a?b=1", "x").is_err());
        assert!(safe_name("", "x").is_err());
    }

    #[test]
    fn noreply_email() {
        let u = GhUser { login: "cam".into(), id: 42, name: None, email: None, avatar_url: "".into() };
        assert_eq!(u.noreply_email(), "42+cam@users.noreply.github.com");
        assert_eq!(u.display_name(), "cam");
    }
}
