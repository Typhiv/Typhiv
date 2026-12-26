//! Trash of a team: its deleted projects and sub-teams (team administrators only).
//!
//! Project: nothing is erased right away. The repository is archived (nobody writes to it any more) and gets the GitHub
//! topic `typhiv-corbeille-YYYY-MM-DD`. It leaves everyone's project list; restoring it removes both.
//! Only an administrator of the repository can archive: a topic alone is therefore never enough to have a project erased.
//!
//! Sub-team: GitHub has no trash for them. Before deleting it, its description (members, assigned projects,
//! nested sub-teams) is written in its reminders repository; this repository is then renamed `typhive-equipe-ancien-…`
//! and stored like a project. Restoring it creates a new sub-team from this description, and gives it the repository
//! back.
use crate::github::{safe_name, GhTeam, GitHub, PutOutcome, Repo};
use crate::team::{ensure_space, is_space_repo, space_repo, TEAM_REPO};
use crate::{Error, Result};
use chrono::{DateTime, NaiveDate, Utc};
use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

const TOPIC: &str = "typhiv-corbeille-";
/// Description of a deleted sub-team, in its reminders repository.
pub const SAVED: &str = "sous-equipe.json";
/// Start of the GitHub description of the stored repository: the trash reads the real name there without opening
/// the file.
const LABEL: &str = "Corbeille Typhiv : ";
/// Days spent in the trash before erasure.
pub const KEEP_DAYS: i64 = 30;

/// A sub-team in the trash.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TrashedTeam {
    /// Repository where it is stored (without the team in front).
    pub repo: String,
    pub name: String,
    /// YYYY-MM-DD
    pub trashed: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
struct Saved {
    slug: String,
    name: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    parent: Option<String>,
    #[serde(default)]
    secret: bool,
    #[serde(default)]
    members: Vec<String>,
    #[serde(default)]
    managers: Vec<String>,
    /// (repository, permission)
    #[serde(default)]
    repos: Vec<(String, String)>,
}

/// Date sent to the trash (YYYY-MM-DD), if this repository really is there.
pub fn trashed(r: &Repo) -> Option<String> {
    let day = r.topics.iter().find_map(|t| t.strip_prefix(TOPIC))?;
    (r.archived && NaiveDate::parse_from_str(day, "%Y-%m-%d").is_ok()).then(|| day.to_string())
}

/// Is this repository a sub-team stored in the trash?
pub fn trashed_team(r: &Repo) -> Option<TrashedTeam> {
    let (_, slug) = aside_parts(&r.name)?;
    let name = r.description.as_deref().and_then(|d| d.strip_prefix(LABEL)).filter(|n| !n.trim().is_empty()).unwrap_or(slug);
    Some(TrashedTeam { repo: r.name.clone(), name: name.to_string(), trashed: trashed(r)? })
}

/// Are the 30 days over?
pub fn expired(day: &str, today: NaiveDate) -> bool {
    NaiveDate::parse_from_str(day, "%Y-%m-%d").is_ok_and(|d| (today - d).num_days() >= KEEP_DAYS)
}

fn aside(stamp: &str, slug: &str) -> String {
    space_repo(Some(&format!("ancien-{stamp}-{slug}")))
}

/// `typhive-equipe-ancien-<date>-<sub-team>` → (date, sub-team).
fn aside_parts(repo: &str) -> Option<(&str, &str)> {
    let (stamp, slug) = repo.strip_prefix(TEAM_REPO)?.strip_prefix("-ancien-")?.split_once('-')?;
    (stamp.len() == 12 && stamp.bytes().all(|b| b.is_ascii_digit()) && !slug.is_empty()).then_some((stamp, slug))
}

/// Refuses anyone who is not a team administrator (checked with GitHub, not in the interface).
async fn only_owner(gh: &GitHub, org: &str) -> Result<()> {
    safe_name(org, "Équipe")?;
    if gh.org_memberships().await?.iter().any(|m| m.organization.login.eq_ignore_ascii_case(org) && m.role == "admin") {
        return Ok(());
    }
    Err(Error::msg("Seuls les administrateurs de l'équipe peuvent supprimer un projet ou une sous-équipe, ou les remettre."))
}

async fn owned(gh: &GitHub, org: &str, repo: &str) -> Result<Repo> {
    safe_name(repo, "Dépôt")?;
    if is_space_repo(repo) && aside_parts(repo).is_none() {
        return Err(Error::msg("Ce dépôt sert à l'équipe (rappels, discussions, modèles) : il ne peut pas être supprimé d'ici."));
    }
    only_owner(gh, org).await?;
    let r = gh.get_repo(org, repo).await?;
    // Project renamed in the meantime: GitHub redirects to another name. We do not touch a repository that was not
    // chosen.
    if !r.full_name.eq_ignore_ascii_case(&format!("{org}/{repo}")) {
        return Err(Error::msg("Ce projet a changé de nom ou de place sur GitHub : actualisez la liste."));
    }
    Ok(r)
}

async fn patch(gh: &GitHub, org: &str, repo: &str, body: Value) -> Result<()> {
    gh.send(Method::PATCH, &format!("/repos/{org}/{repo}"), Some(body)).await.map(|_| ())
}

async fn set_topics(gh: &GitHub, org: &str, repo: &str, names: &[String]) -> Result<()> {
    gh.send(Method::PUT, &format!("/repos/{org}/{repo}/topics"), Some(json!({ "names": names }))).await.map(|_| ())
}

fn others(r: &Repo) -> Vec<String> {
    r.topics.iter().filter(|t| !t.starts_with(TOPIC)).cloned().collect()
}

fn with_day(r: &Repo, today: NaiveDate) -> Vec<String> {
    let mut names = others(r);
    names.truncate(19); // GitHub accepts 20 of them
    names.push(format!("{TOPIC}{}", today.format("%Y-%m-%d")));
    names
}

// ───────────────────────── projects ─────────────────────────

pub async fn put(gh: &GitHub, org: &str, repo: &str, today: NaiveDate) -> Result<()> {
    let r = owned(gh, org, repo).await?;
    if is_space_repo(repo) || trashed(&r).is_some() {
        return Ok(()); // already done, by another administrator
    }
    if r.archived {
        patch(gh, org, repo, json!({ "archived": false })).await?; // an archived repository refuses topics
    }
    set_topics(gh, org, repo, &with_day(&r, today)).await?;
    if let Err(e) = patch(gh, org, repo, json!({ "archived": true })).await {
        let _ = set_topics(gh, org, repo, &others(&r)).await;
        return Err(e);
    }
    Ok(())
}

pub async fn restore(gh: &GitHub, org: &str, repo: &str) -> Result<()> {
    let r = owned(gh, org, repo).await?;
    if trashed(&r).is_none() || is_space_repo(repo) {
        return Err(Error::msg("Ce projet n'est plus dans la corbeille."));
    }
    patch(gh, org, repo, json!({ "archived": false })).await?;
    set_topics(gh, org, repo, &others(&r)).await
}

/// Erases for good (project or sub-team). Refused if it is no longer in the trash (restored by another administrator).
/// `only_expired`: automatic erasure, only when the 30 days are over.
pub async fn purge(gh: &GitHub, org: &str, repo: &str, only_expired: Option<NaiveDate>) -> Result<()> {
    let r = owned(gh, org, repo).await?;
    let day = trashed(&r).ok_or_else(|| Error::msg("Ce projet n'est plus dans la corbeille : il n'a pas été effacé."))?;
    if only_expired.is_some_and(|today| !expired(&day, today)) {
        return Err(Error::msg("Les 30 jours ne sont pas encore passés : le projet n'a pas été effacé."));
    }
    if !gh.can_delete_repos().await? {
        return Err(Error::msg("GitHub demande une autorisation de plus pour effacer pour toujours : autorisez-la, puis recommencez."));
    }
    // Sub-team: the repositories of those it contained go with it.
    if let Some((stamp, own)) = aside_parts(repo) {
        for s in read_saved(gh, org, repo).await.unwrap_or_default().iter().filter(|s| s.slug != own) {
            let _ = gh.send(Method::DELETE, &format!("/repos/{org}/{}", aside(stamp, &s.slug)), None).await;
        }
    }
    gh.send(Method::DELETE, &format!("/repos/{org}/{repo}"), None).await.map(|_| ())
}

// ───────────────────────── sub-teams ─────────────────────────

/// The sub-team then all those it contains, each parent before its children (GitHub deletes them together).
fn family(all: &[GhTeam], sub: &str) -> Vec<GhTeam> {
    let mut out: Vec<GhTeam> = all.iter().filter(|t| t.slug == sub).cloned().collect();
    let mut i = 0;
    while i < out.len() {
        let kids: Vec<GhTeam> = all
            .iter()
            .filter(|t| t.parent.as_ref().is_some_and(|p| p.slug == out[i].slug) && !out.iter().any(|o| o.slug == t.slug))
            .cloned()
            .collect();
        out.extend(kids);
        i += 1;
    }
    out
}

async fn describe(gh: &GitHub, org: &str, t: &GhTeam) -> Result<Saved> {
    safe_name(&t.slug, "Sous-équipe")?;
    let repos: Vec<Value> = gh.get_all(&format!("/orgs/{org}/teams/{}/repos", t.slug)).await?;
    Ok(Saved {
        slug: t.slug.clone(),
        name: t.name.clone(),
        description: t.description.clone().unwrap_or_default(),
        parent: t.parent.as_ref().map(|p| p.slug.clone()),
        secret: t.privacy.as_deref() == Some("secret"),
        members: gh.org_people(org, Some(&t.slug)).await?.into_iter().map(|p| p.login).collect(),
        managers: gh.team_maintainers(org, &t.slug).await?,
        repos: repos
            .iter()
            .filter(|r| r["name"].as_str().is_some_and(|n| !is_space_repo(n)) && r["owner"]["login"].as_str().is_some_and(|o| o.eq_ignore_ascii_case(org)))
            .filter_map(|r| {
                let right = ["admin", "maintain", "push", "triage"].into_iter().find(|k| r["permissions"][k] == true).unwrap_or("pull");
                Some((r["name"].as_str()?.to_string(), right.to_string()))
            })
            .collect(),
    })
}

/// GitHub counts in a sub-team the members of those it contains, and gives these its projects: what comes from
/// another one is removed, so that each gets back only what is its own.
fn untangle(list: &mut [Saved]) {
    let before = list.to_vec();
    for s in list.iter_mut() {
        let mut below = HashSet::from([s.slug.clone()]);
        for x in &before {
            if x.parent.as_ref().is_some_and(|p| below.contains(p)) {
                below.insert(x.slug.clone());
            }
        }
        below.remove(&s.slug);
        let lower: HashSet<&String> = before.iter().filter(|x| below.contains(&x.slug)).flat_map(|x| &x.members).collect();
        s.members.retain(|m| s.managers.contains(m) || !lower.contains(m));
        if let Some(p) = before.iter().find(|x| Some(&x.slug) == s.parent.as_ref()) {
            s.repos.retain(|r| !p.repos.contains(r));
        }
    }
}

async fn save(gh: &GitHub, org: &str, sub: &str, list: &[Saved]) -> Result<()> {
    let repo = space_repo(Some(sub));
    let text = serde_json::to_string_pretty(list).unwrap_or_default();
    // After a rename, GitHub redirects the old name: without this check, we would write into another sub-team's
    // repository.
    if !gh.get_repo(org, &repo).await.is_ok_and(|r| r.name.eq_ignore_ascii_case(&repo)) {
        ensure_space(gh, org, Some(sub)).await?;
    }
    for _ in 0..3 {
        let sha = gh.get_file(org, &repo, SAVED).await?.map(|(_, sha)| sha);
        match gh.put_file(org, &repo, SAVED, &text, sha.as_deref(), "Sous-équipe mise à la corbeille").await? {
            PutOutcome::Written => return Ok(()),
            PutOutcome::Conflict | PutOutcome::NoRepo => tokio::time::sleep(std::time::Duration::from_millis(700)).await,
        }
    }
    Err(Error::msg("La sous-équipe n'a pas été supprimée : ses membres et ses projets n'ont pas pu être notés pour la remettre plus tard. Réessayez."))
}

/// Deletes a sub-team after recording everything. Nothing is deleted if the record could not be written.
pub async fn put_team(gh: &GitHub, org: &str, sub: &str, now: DateTime<Utc>) -> Result<()> {
    safe_name(sub, "Sous-équipe")?;
    only_owner(gh, org).await?;
    let teams = family(&gh.org_teams(org).await?, sub);
    if teams.is_empty() {
        return Err(Error::msg("Cette sous-équipe n'existe plus : actualisez la liste."));
    }
    let mut list = vec![];
    for t in &teams {
        list.push(describe(gh, org, t).await?);
    }
    untangle(&mut list);
    save(gh, org, sub, &list).await?;
    let repo = space_repo(Some(sub));
    let r = gh.get_repo(org, &repo).await?;
    // No effect as long as the repository is not archived.
    set_topics(gh, org, &repo, &with_day(&r, now.date_naive())).await?;
    if let Err(e) = gh.send(Method::DELETE, &format!("/orgs/{org}/teams/{sub}"), None).await {
        let _ = set_topics(gh, org, &repo, &others(&r)).await;
        return Err(e);
    }
    let stamp = now.format("%Y%m%d%H%M").to_string();
    let label = format!("{LABEL}{}", list[0].name);
    patch(gh, org, &repo, json!({ "name": aside(&stamp, sub), "archived": true, "description": label }))
        .await
        .map_err(|e| Error::msg(format!("La sous-équipe est supprimée, mais n'a pas pu être rangée dans la corbeille : sa description reste dans le dépôt « {org}/{repo} ». {e}")))?;
    for s in &list[1..] {
        // No repository: it had neither reminders nor discussions.
        let _ = patch(gh, org, &space_repo(Some(&s.slug)), json!({ "name": aside(&stamp, &s.slug), "archived": true })).await;
    }
    Ok(())
}

async fn read_saved(gh: &GitHub, org: &str, repo: &str) -> Result<Vec<Saved>> {
    let (text, _) = gh.get_file(org, repo, SAVED).await?.ok_or_else(|| Error::msg("La description de cette sous-équipe est introuvable : elle ne peut pas être remise."))?;
    let list: Vec<Saved> = serde_json::from_str(&text).map_err(|_| Error::msg("La description de cette sous-équipe est abîmée : elle ne peut pas être remise."))?;
    for s in &list {
        safe_name(&s.slug, "Sous-équipe")?;
    }
    if list.is_empty() {
        return Err(Error::msg("La description de cette sous-équipe est abîmée : elle ne peut pas être remise."));
    }
    Ok(list)
}

/// Restores a sub-team and those it contained. Returns its identifier and what could not be restored.
pub async fn restore_team(gh: &GitHub, org: &str, repo: &str) -> Result<(String, Vec<String>)> {
    let r = owned(gh, org, repo).await?;
    let (Some((stamp, _)), Some(_)) = (aside_parts(repo), trashed(&r)) else {
        return Err(Error::msg("Cette sous-équipe n'est plus dans la corbeille."));
    };
    let list = read_saved(gh, org, repo).await?;
    let me = gh.user().await?.login;
    // Someone who left the team is not invited back by surprise.
    let here: HashSet<String> = gh.org_people(org, None).await?.into_iter().map(|p| p.login.to_lowercase()).collect();
    let mut ids: HashMap<String, u64> = gh.org_teams(org).await?.into_iter().map(|t| (t.slug, t.id)).collect();
    let mut problems = vec![];
    let mut first = String::new();
    for (i, s) in list.iter().enumerate() {
        let parent = s.parent.as_ref().and_then(|p| ids.get(p)).copied();
        if s.parent.is_some() && parent.is_none() {
            problems.push(format!("« {} » est revenue au premier niveau : la sous-équipe qui la contenait n'existe plus.", s.name));
        }
        let mut body = json!({ "name": s.name, "description": s.description, "privacy": if s.secret && parent.is_none() { "secret" } else { "closed" } });
        if let Some(p) = parent {
            body["parent_team_id"] = json!(p);
        }
        let made = async { Ok::<GhTeam, Error>(gh.send(Method::POST, &format!("/orgs/{org}/teams"), Some(body)).await?.json().await?) }.await;
        let t = match made {
            Ok(t) => t,
            // Nothing has changed yet: it stays in the trash.
            Err(e) if i == 0 => return Err(Error::msg(format!("« {} » n'a pas pu être remise (une autre sous-équipe porte peut-être déjà ce nom). {e}", s.name))),
            Err(e) => {
                problems.push(format!("Sous-équipe « {} » : {e}", s.name));
                continue;
            }
        };
        ids.insert(s.slug.clone(), t.id);
        if i == 0 {
            first = t.slug.clone();
        }
        let base = format!("/orgs/{org}/teams/{}", t.slug);
        for who in s.members.iter().chain(s.managers.iter().filter(|m| !s.members.contains(m))) {
            if safe_name(who, "Identifiant GitHub").is_err() || !here.contains(&who.to_lowercase()) {
                problems.push(format!("{who} n'est plus dans l'équipe."));
                continue;
            }
            let role = if s.managers.contains(who) { "maintainer" } else { "member" };
            if let Err(e) = gh.send(Method::PUT, &format!("{base}/memberships/{who}"), Some(json!({ "role": role }))).await {
                problems.push(format!("{who} : {e}"));
            }
        }
        // GitHub adds the person creating it, even if they were not a member.
        if !s.members.iter().chain(&s.managers).any(|m| m.eq_ignore_ascii_case(&me)) {
            let _ = gh.send(Method::DELETE, &format!("{base}/memberships/{me}"), None).await;
        }
        for (name, right) in &s.repos {
            let right = if ["admin", "maintain", "push", "triage"].contains(&right.as_str()) { right } else { "pull" };
            if let Err(e) = gh.grant_team(org, &t.slug, org, name, right).await {
                problems.push(format!("Projet « {name} » : {e}"));
            }
        }
        if let Err(e) = give_space_back(gh, org, &aside(stamp, &s.slug), &t.slug, i == 0).await {
            problems.push(format!("Rappels et discussions de « {} » : {e}", s.name));
        }
    }
    Ok((first, problems))
}

/// Gives the recreated sub-team back its reminders and discussions repository.
async fn give_space_back(gh: &GitHub, org: &str, from: &str, slug: &str, main: bool) -> Result<()> {
    if !main && gh.get_repo(org, from).await.is_err() {
        return Ok(()); // it had none
    }
    let to = space_repo(Some(slug));
    patch(gh, org, from, json!({ "archived": false })).await?;
    patch(gh, org, from, json!({ "name": to, "description": format!("Rappels et discussions de la sous-équipe {slug} (Typhiv)") })).await?;
    if main {
        let r = gh.get_repo(org, &to).await?;
        set_topics(gh, org, &to, &others(&r)).await?;
    }
    gh.grant_team(org, slug, org, &to, "push").await
}
