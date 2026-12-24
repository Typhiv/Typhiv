//! Corbeille d'une équipe : ses projets et ses sous-équipes supprimés (administrateurs de l'équipe seulement).
//!
//! Projet : rien n'est effacé tout de suite. Le dépôt est archivé (plus personne n'y écrit) et reçoit l'étiquette GitHub
//! `typhiv-corbeille-AAAA-MM-JJ`. Il quitte la liste des projets chez tout le monde ; le remettre enlève les deux.
//! Seul un administrateur du dépôt peut archiver : une étiquette seule ne suffit donc jamais à faire effacer un projet.
//!
//! Sous-équipe : GitHub n'a pas de corbeille pour elles. Avant de la supprimer, sa description (membres, projets confiés,
//! sous-équipes contenues) est écrite dans son dépôt de rappels ; ce dépôt est ensuite renommé `typhive-equipe-ancien-…`
//! et rangé comme un projet. La remettre crée une nouvelle sous-équipe d'après cette description, et lui rend le dépôt.
use crate::github::{safe_name, GhTeam, GitHub, PutOutcome, Repo};
use crate::team::{ensure_space, is_space_repo, space_repo, TEAM_REPO};
use crate::{Error, Result};
use chrono::{DateTime, NaiveDate, Utc};
use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

const TOPIC: &str = "typhiv-corbeille-";
/// Description d'une sous-équipe supprimée, dans son dépôt de rappels.
pub const SAVED: &str = "sous-equipe.json";
/// Début de la description GitHub du dépôt rangé : la corbeille y lit le vrai nom sans ouvrir le fichier.
const LABEL: &str = "Corbeille Typhiv : ";
/// Jours passés dans la corbeille avant l'effacement.
pub const KEEP_DAYS: i64 = 30;

/// Une sous-équipe dans la corbeille.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TrashedTeam {
    /// Dépôt où elle est rangée (sans l'équipe devant).
    pub repo: String,
    pub name: String,
    /// AAAA-MM-JJ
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
    /// (dépôt, droit)
    #[serde(default)]
    repos: Vec<(String, String)>,
}

/// Date de mise à la corbeille (AAAA-MM-JJ), si ce dépôt y est vraiment.
pub fn trashed(r: &Repo) -> Option<String> {
    let day = r.topics.iter().find_map(|t| t.strip_prefix(TOPIC))?;
    (r.archived && NaiveDate::parse_from_str(day, "%Y-%m-%d").is_ok()).then(|| day.to_string())
}

/// Ce dépôt est-il une sous-équipe rangée dans la corbeille ?
pub fn trashed_team(r: &Repo) -> Option<TrashedTeam> {
    let (_, slug) = aside_parts(&r.name)?;
    let name = r.description.as_deref().and_then(|d| d.strip_prefix(LABEL)).filter(|n| !n.trim().is_empty()).unwrap_or(slug);
    Some(TrashedTeam { repo: r.name.clone(), name: name.to_string(), trashed: trashed(r)? })
}

/// Les 30 jours sont-ils passés ?
pub fn expired(day: &str, today: NaiveDate) -> bool {
    NaiveDate::parse_from_str(day, "%Y-%m-%d").is_ok_and(|d| (today - d).num_days() >= KEEP_DAYS)
}

fn aside(stamp: &str, slug: &str) -> String {
    space_repo(Some(&format!("ancien-{stamp}-{slug}")))
}

/// `typhive-equipe-ancien-<date>-<sous-équipe>` → (date, sous-équipe).
fn aside_parts(repo: &str) -> Option<(&str, &str)> {
    let (stamp, slug) = repo.strip_prefix(TEAM_REPO)?.strip_prefix("-ancien-")?.split_once('-')?;
    (stamp.len() == 12 && stamp.bytes().all(|b| b.is_ascii_digit()) && !slug.is_empty()).then_some((stamp, slug))
}

/// Refuse toute personne qui n'est pas administratrice de l'équipe (vérifié auprès de GitHub, pas dans l'interface).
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
    // Projet renommé entre-temps : GitHub redirige vers un autre nom. On ne touche pas à un dépôt qui n'a pas été choisi.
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
    names.truncate(19); // GitHub en accepte 20
    names.push(format!("{TOPIC}{}", today.format("%Y-%m-%d")));
    names
}

// ───────────────────────── projets ─────────────────────────

pub async fn put(gh: &GitHub, org: &str, repo: &str, today: NaiveDate) -> Result<()> {
    let r = owned(gh, org, repo).await?;
    if is_space_repo(repo) || trashed(&r).is_some() {
        return Ok(()); // déjà fait, par un autre administrateur
    }
    if r.archived {
        patch(gh, org, repo, json!({ "archived": false })).await?; // un dépôt archivé refuse les étiquettes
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

/// Efface pour de bon (projet ou sous-équipe). Refusé si ce n'est plus dans la corbeille (remis par un autre administrateur).
/// `only_expired` : effacement automatique, seulement quand les 30 jours sont passés.
pub async fn purge(gh: &GitHub, org: &str, repo: &str, only_expired: Option<NaiveDate>) -> Result<()> {
    let r = owned(gh, org, repo).await?;
    let day = trashed(&r).ok_or_else(|| Error::msg("Ce projet n'est plus dans la corbeille : il n'a pas été effacé."))?;
    if only_expired.is_some_and(|today| !expired(&day, today)) {
        return Err(Error::msg("Les 30 jours ne sont pas encore passés : le projet n'a pas été effacé."));
    }
    if !gh.can_delete_repos().await? {
        return Err(Error::msg("GitHub demande une autorisation de plus pour effacer pour toujours : autorisez-la, puis recommencez."));
    }
    // Sous-équipe : les dépôts de celles qu'elle contenait partent avec elle.
    if let Some((stamp, own)) = aside_parts(repo) {
        for s in read_saved(gh, org, repo).await.unwrap_or_default().iter().filter(|s| s.slug != own) {
            let _ = gh.send(Method::DELETE, &format!("/repos/{org}/{}", aside(stamp, &s.slug)), None).await;
        }
    }
    gh.send(Method::DELETE, &format!("/repos/{org}/{repo}"), None).await.map(|_| ())
}

// ───────────────────────── sous-équipes ─────────────────────────

/// La sous-équipe puis toutes celles qu'elle contient, chaque parente avant ses enfants (GitHub les supprime ensemble).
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

/// GitHub compte dans une sous-équipe les membres de celles qu'elle contient, et donne à celles-ci ses projets : ce qui
/// vient d'une autre est retiré, pour ne remettre à chacune que ce qui est à elle.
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
    // Après un renommage, GitHub redirige l'ancien nom : sans cette vérification, on écrirait chez une autre sous-équipe.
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

/// Supprime une sous-équipe après avoir tout noté. Rien n'est supprimé si la note n'a pas pu être écrite.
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
    // Sans effet tant que le dépôt n'est pas archivé.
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
        // Pas de dépôt : elle n'avait ni rappel ni discussion.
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

/// Remet une sous-équipe et celles qu'elle contenait. Renvoie son identifiant et ce qui n'a pas pu être remis.
pub async fn restore_team(gh: &GitHub, org: &str, repo: &str) -> Result<(String, Vec<String>)> {
    let r = owned(gh, org, repo).await?;
    let (Some((stamp, _)), Some(_)) = (aside_parts(repo), trashed(&r)) else {
        return Err(Error::msg("Cette sous-équipe n'est plus dans la corbeille."));
    };
    let list = read_saved(gh, org, repo).await?;
    let me = gh.user().await?.login;
    // Quelqu'un qui a quitté l'équipe n'y est pas réinvité par surprise.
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
            // Rien n'a encore changé : elle reste dans la corbeille.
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
        // GitHub y ajoute la personne qui la crée, même si elle n'en était pas membre.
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

/// Rend à la sous-équipe recréée son dépôt de rappels et de discussions.
async fn give_space_back(gh: &GitHub, org: &str, from: &str, slug: &str, main: bool) -> Result<()> {
    if !main && gh.get_repo(org, from).await.is_err() {
        return Ok(()); // elle n'en avait pas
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
