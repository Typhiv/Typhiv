//! Tools of a team administrator (GitHub organisation): invite and remove members, create, rename,
//! move and delete sub-teams, assign projects to them, and rename a project on GitHub.
//! GitHub itself checks permissions at each request; the "admin:org" permission is also needed, requested only
//! once (see `scopes_allow_org_admin`).
use reqwest::Method;
use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};
use crate::github::{check, safe_name, GhTeam, GitHub, Repo};
use crate::team::{ensure_space, space_repo};
use crate::team_trash;

/// A change requested by the administrator. `sub` = GitHub identifier of a sub-team.
#[derive(Debug, Clone, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum OrgOp {
    /// Invite someone (GitHub login or e-mail address), or change a member's role.
    SetMember { who: String, admin: bool },
    RemoveMember { login: String },
    CancelInvitation { id: u64 },
    CreateTeam { name: String, description: String, parent: Option<String>, secret: bool },
    EditTeam { sub: String, name: String, description: String },
    /// No `parent`: the sub-team goes back to the top level.
    MoveTeam { sub: String, parent: Option<String> },
    DeleteTeam { sub: String },
    AddToTeam { sub: String, login: String },
    /// Make a person a maintainer of the sub-team (or not): they manage its templates.
    SetTeamRole { sub: String, login: String, manager: bool },
    RemoveFromTeam { sub: String, login: String },
    /// Assign a project ("owner/repo") to a sub-team; `write` false: read only.
    GiveProject { sub: String, repo: String, write: bool },
    TakeProject { sub: String, repo: String },
    /// Team trash (`team_trash`): `repo` = repository name, without the team in front.
    TrashProject { repo: String },
    RestoreProject { repo: String },
    RestoreTeam { repo: String },
    /// Erase forever; `expired`: only if the 30 days are over (automatic cleanup).
    PurgeTrash { repo: String, expired: bool },
}

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
pub struct OrgDone {
    /// An invitation was sent: the person must still accept it.
    pub pending: bool,
    /// Sub-team created or renamed: its (new) identifier.
    pub sub: Option<String>,
    /// Sub-team restored: what could not be, in plain words.
    pub problems: Vec<String>,
}

/// Invitation sent and not accepted yet.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PendingMember {
    pub id: u64,
    /// GitHub login, or e-mail address when the invitation was sent by e-mail.
    pub name: String,
}

/// Permissions of a token (`X-OAuth-Scopes` header) → can it manage an organisation? Without this header, GitHub will
/// decide.
pub fn scopes_allow_org_admin(header: Option<&str>) -> bool {
    header.is_none_or(|h| h.split(',').any(|s| s.trim() == "admin:org"))
}

fn org_name(org: &str) -> Result<()> {
    safe_name(org, "Équipe")
}
fn sub_name(sub: &str) -> Result<()> {
    safe_name(sub, "Sous-équipe")
}
fn person(login: &str) -> Result<&str> {
    let l = login.trim().trim_start_matches('@');
    safe_name(l, "Identifiant GitHub")?;
    Ok(l)
}
fn split_repo(full: &str) -> Result<(&str, &str)> {
    let (owner, name) = full.split_once('/').ok_or_else(|| Error::GitHub(format!("Nom de dépôt invalide : « {full} »")))?;
    safe_name(owner, "Propriétaire")?;
    safe_name(name, "Dépôt")?;
    Ok((owner, name))
}
fn team_title(name: &str) -> Result<&str> {
    let n = name.trim();
    if n.is_empty() || n.chars().count() > 100 || n.chars().any(char::is_control) {
        return Err(Error::msg("Donnez un nom à la sous-équipe (100 caractères au plus)."));
    }
    Ok(n)
}

impl GitHub {
    /// Does the current sign-in already have permission to manage a team?
    pub async fn can_manage_orgs(&self) -> Result<bool> {
        Ok(scopes_allow_org_admin(self.scopes().await?.as_deref()))
    }

    pub(crate) async fn send(&self, m: Method, path: &str, body: Option<serde_json::Value>) -> Result<reqwest::Response> {
        let mut r = self.req(m, path);
        if let Some(b) = body {
            r = r.json(&b);
        }
        let r = r.send().await?;
        match r.status().as_u16() {
            403 => {
                let v: serde_json::Value = r.json().await.unwrap_or_default();
                let why = v["message"].as_str().unwrap_or("");
                Err(Error::GitHub(format!("GitHub refuse ce changement : il faut être administrateur de l'équipe, et avoir autorisé Typhiv à la gérer. {why}").trim().to_string()))
            }
            404 => Err(Error::GitHub("GitHub ne trouve pas cette personne, cette sous-équipe ou ce projet (ou vous n'avez pas le droit de le gérer).".into())),
            _ => check(r).await,
        }
    }

    /// Administrators of an organisation, and pending invitations (visible only to them).
    pub async fn org_admins(&self, org: &str) -> Result<Vec<String>> {
        org_name(org)?;
        let v: Vec<serde_json::Value> = self.get_all(&format!("/orgs/{org}/members?role=admin")).await?;
        Ok(v.iter().filter_map(|p| p["login"].as_str().map(String::from)).collect())
    }

    pub async fn org_invitations(&self, org: &str) -> Result<Vec<PendingMember>> {
        org_name(org)?;
        let v: Vec<serde_json::Value> = self.get_all(&format!("/orgs/{org}/invitations")).await?;
        Ok(v.iter()
            .filter_map(|i| Some(PendingMember { id: i["id"].as_u64()?, name: i["login"].as_str().or_else(|| i["email"].as_str())?.to_string() }))
            .collect())
    }

    /// Renames a repository. `None`: it does not exist (or is not visible). The old address keeps working (GitHub
    /// redirects) as long as no new repository takes the old name.
    pub async fn rename_repo(&self, owner: &str, repo: &str, name: &str) -> Result<Option<Repo>> {
        safe_name(owner, "Propriétaire")?;
        safe_name(repo, "Dépôt")?;
        safe_name(name, "Nom de dépôt")?;
        let r = self.req(Method::PATCH, &format!("/repos/{owner}/{repo}")).json(&serde_json::json!({ "name": name })).send().await?;
        match r.status().as_u16() {
            404 => Ok(None),
            403 => Err(Error::GitHub(format!("GitHub refuse de renommer « {owner}/{repo} » : il faut être administrateur de ce projet."))),
            422 => Err(Error::GitHub(format!("GitHub refuse le nom « {name} » : un autre projet le porte sûrement déjà."))),
            _ => Ok(Some(check(r).await?.json().await?)),
        }
    }

    async fn team_info(&self, org: &str, sub: &str) -> Result<GhTeam> {
        sub_name(sub)?;
        Ok(self.send(Method::GET, &format!("/orgs/{org}/teams/{sub}"), None).await?.json().await?)
    }

    async fn patch_team(&self, org: &str, sub: &str, body: serde_json::Value) -> Result<GhTeam> {
        sub_name(sub)?;
        Ok(self.send(Method::PATCH, &format!("/orgs/{org}/teams/{sub}"), Some(body)).await?.json().await?)
    }

    /// Applies a change. `inside` = sub-teams contained in the one being moved.
    pub async fn org_admin(&self, org: &str, op: &OrgOp, inside: &[String], now: chrono::DateTime<chrono::Utc>) -> Result<OrgDone> {
        org_name(org)?;
        let mut done = OrgDone::default();
        match op {
            OrgOp::SetMember { who, admin } => {
                let who = who.trim();
                if !who.starts_with('@') && who.contains('@') {
                    if who.contains(char::is_whitespace) || who.len() > 254 || !who.rsplit('@').next().unwrap_or("").contains('.') {
                        return Err(Error::msg("Cette adresse e-mail n'est pas valable."));
                    }
                    let body = serde_json::json!({ "email": who, "role": if *admin { "admin" } else { "direct_member" } });
                    self.send(Method::POST, &format!("/orgs/{org}/invitations"), Some(body)).await?;
                    done.pending = true;
                } else {
                    let body = serde_json::json!({ "role": if *admin { "admin" } else { "member" } });
                    done.pending = self.put_membership(&format!("/orgs/{org}/memberships/{}", person(who)?), body).await?;
                }
            }
            OrgOp::RemoveMember { login } => {
                self.send(Method::DELETE, &format!("/orgs/{org}/memberships/{}", person(login)?), None).await?;
            }
            OrgOp::CancelInvitation { id } => {
                self.send(Method::DELETE, &format!("/orgs/{org}/invitations/{id}"), None).await?;
            }
            OrgOp::CreateTeam { name, description, parent, secret } => {
                let mut body = serde_json::json!({
                    "name": team_title(name)?, "description": description.trim(),
                    // A sub-team contained in another cannot be secret (GitHub rule).
                    "privacy": if *secret && parent.is_none() { "secret" } else { "closed" },
                });
                if let Some(p) = parent {
                    body["parent_team_id"] = serde_json::json!(self.team_info(org, p).await?.id);
                }
                let t: GhTeam = self.send(Method::POST, &format!("/orgs/{org}/teams"), Some(body)).await?.json().await?;
                self.own_space(org, &t.slug).await;
                done.sub = Some(t.slug);
            }
            OrgOp::EditTeam { sub, name, description } => {
                let name = team_title(name)?;
                let before = self.team_info(org, sub).await?;
                let after = self.patch_team(org, sub, serde_json::json!({ "name": name, "description": description.trim() })).await?;
                if after.slug != *sub {
                    // Reminders and discussions are in a repository named after the sub-team's identifier: it follows.
                    match self.rename_repo(org, &space_repo(Some(sub)), &space_repo(Some(&after.slug))).await {
                        Ok(Some(_)) => {}
                        Ok(None) => self.own_space(org, &after.slug).await, // no reminder or discussion for now
                        Err(e) => {
                            let back = serde_json::json!({ "name": before.name, "description": before.description.unwrap_or_default() });
                            self.patch_team(org, &after.slug, back).await?;
                            return Err(Error::GitHub(format!("La sous-équipe garde son nom : ses rappels et discussions n'ont pas pu suivre. {e}")));
                        }
                    }
                }
                done.sub = Some(after.slug);
            }
            OrgOp::MoveTeam { sub, parent } => {
                let body = match parent {
                    Some(p) if p == sub || inside.contains(p) => return Err(Error::msg("Une sous-équipe ne peut pas être placée dans elle-même.")),
                    Some(p) => serde_json::json!({ "parent_team_id": self.team_info(org, p).await?.id, "privacy": "closed" }),
                    None => serde_json::json!({ "parent_team_id": null }),
                };
                done.sub = Some(self.patch_team(org, sub, body).await?.slug);
            }
            // Trash: members, assigned projects and reminders are kept for 30 days.
            OrgOp::DeleteTeam { sub } => team_trash::put_team(self, org, sub, now).await?,
            OrgOp::RestoreTeam { repo } => {
                let (sub, problems) = team_trash::restore_team(self, org, repo).await?;
                (done.sub, done.problems) = (Some(sub), problems);
            }
            OrgOp::TrashProject { repo } => team_trash::put(self, org, repo, now.date_naive()).await?,
            OrgOp::RestoreProject { repo } => team_trash::restore(self, org, repo).await?,
            OrgOp::PurgeTrash { repo, expired } => team_trash::purge(self, org, repo, expired.then(|| now.date_naive())).await?,
            OrgOp::AddToTeam { sub, login } => {
                sub_name(sub)?;
                let path = format!("/orgs/{org}/teams/{sub}/memberships/{}", person(login)?);
                done.pending = self.put_membership(&path, serde_json::json!({ "role": "member" })).await?;
            }
            OrgOp::SetTeamRole { sub, login, manager } => {
                sub_name(sub)?;
                let path = format!("/orgs/{org}/teams/{sub}/memberships/{}", person(login)?);
                done.pending = self.put_membership(&path, serde_json::json!({ "role": if *manager { "maintainer" } else { "member" } })).await?;
            }
            OrgOp::RemoveFromTeam { sub, login } => {
                sub_name(sub)?;
                self.send(Method::DELETE, &format!("/orgs/{org}/teams/{sub}/memberships/{}", person(login)?), None).await?;
            }
            OrgOp::GiveProject { sub, repo, write } => {
                sub_name(sub)?;
                let (owner, name) = split_repo(repo)?;
                let body = serde_json::json!({ "permission": if *write { "push" } else { "pull" } });
                self.send(Method::PUT, &format!("/orgs/{org}/teams/{sub}/repos/{owner}/{name}"), Some(body)).await?;
            }
            OrgOp::TakeProject { sub, repo } => {
                sub_name(sub)?;
                let (owner, name) = split_repo(repo)?;
                self.send(Method::DELETE, &format!("/orgs/{org}/teams/{sub}/repos/{owner}/{name}"), None).await?;
            }
        }
        Ok(done)
    }

    /// After a rename, GitHub redirects the old name of a repository to the new one. A sub-team reusing a previous name
    /// would thus see another one's reminders: its own repository is created at once, which cuts the redirection.
    async fn own_space(&self, org: &str, slug: &str) {
        let name = space_repo(Some(slug));
        if self.get_repo(org, &name).await.is_ok_and(|r| !r.name.eq_ignore_ascii_case(&name)) {
            let _ = ensure_space(self, org, Some(slug)).await;
        }
    }

    /// `true`: the person must still accept the invitation.
    async fn put_membership(&self, path: &str, body: serde_json::Value) -> Result<bool> {
        let v: serde_json::Value = self.send(Method::PUT, path, Some(body)).await?.json().await?;
        Ok(v["state"].as_str() == Some("pending"))
    }
}
