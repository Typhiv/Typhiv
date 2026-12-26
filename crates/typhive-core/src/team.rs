//! "Team" space: a Typhiv team is a (free) GitHub organisation. It gathers all the team's projects,
//! and internal reminders ("hand in chapter 2 on Friday") that only members see.
//!
//! Reminders are stored in a `rappels.json` file of a small private repository of the team, `typhive-equipe`,
//! created automatically with the first reminder. A copy is kept on the computer: offline, they are still visible.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};
use crate::org_admin::PendingMember;
use crate::github::{GhTeam, GitHub, Message, Org, Person, PutOutcome, Repo, Topic};

/// Technical repository of the team containing the reminders (never shown as a project).
pub const TEAM_REPO: &str = "typhive-equipe";
pub const REMINDERS_FILE: &str = "rappels.json";
/// Maximum length of a reminder (in characters).
pub const MAX_TEXT: usize = 500;
/// Maximum number of reminders not done in a team (safeguard against an oversized file).
pub const MAX_OPEN: usize = 300;
/// Done reminders disappear on their own after this number of days.
pub const KEEP_DONE_DAYS: i64 = 90;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Reminder {
    pub id: String,
    pub text: String,
    /// Due date "YYYY-MM-DD", optional.
    #[serde(default)]
    pub due: Option<String>,
    /// Team project concerned (repository name), optional.
    #[serde(default)]
    pub project: Option<String>,
    /// GitHub login of the person who wrote it.
    #[serde(default)]
    pub author: String,
    /// Creation date (ISO 8601).
    #[serde(default)]
    pub created: String,
    #[serde(default)]
    pub done_by: Option<String>,
    #[serde(default)]
    pub done_at: Option<String>,
    /// Person it is assigned to (GitHub login); absent: for everyone.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub assignee: Option<String>,
    /// Project file concerned, optional.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    /// Review request for this project (and for `file`).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub review: bool,
}

#[derive(Serialize, Deserialize)]
struct RemindersFile {
    #[serde(default)]
    version: u32,
    #[serde(default)]
    reminders: Vec<Reminder>,
}

/// Requested change to the reminders. It is applied again on the latest version of the file if someone else
/// modified it at the same time: two people each adding a reminder both keep theirs.
#[derive(Debug, Clone, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ReminderOp {
    Add {
        text: String,
        #[serde(default)]
        due: Option<String>,
        #[serde(default)]
        project: Option<String>,
        #[serde(default)]
        assignee: Option<String>,
        #[serde(default)]
        file: Option<String>,
        #[serde(default)]
        review: bool,
    },
    SetDone {
        id: String,
        done: bool,
    },
    Delete {
        id: String,
    },
}

/// Reads the reminders file. Empty = no reminder; unreadable = error (we will then never write over it).
pub fn parse_reminders(text: &str) -> Result<Vec<Reminder>> {
    if text.trim().is_empty() {
        return Ok(vec![]);
    }
    let f: RemindersFile = serde_json::from_str(text).map_err(|_| {
        Error::msg(format!("Le fichier des rappels de l'équipe ({TEAM_REPO}/{REMINDERS_FILE}) est abîmé : il n'a pas été modifié. Corrigez-le ou supprimez-le sur GitHub."))
    })?;
    Ok(f.reminders)
}

pub fn render_reminders(list: &[Reminder]) -> String {
    let f = RemindersFile { version: 1, reminders: list.to_vec() };
    serde_json::to_string_pretty(&f).unwrap_or_default() + "\n"
}

fn valid_due(d: &str) -> bool {
    d.len() == 10 && NaiveDate::parse_from_str(d, "%Y-%m-%d").is_ok()
}

fn valid_project(p: &str) -> bool {
    !p.is_empty() && p.len() <= 100 && p.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

/// Possible GitHub login (letters, digits, hyphens; "_" for accounts managed by a company).
fn valid_login(l: &str) -> bool {
    !l.is_empty() && l.len() <= 60 && l.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
}

fn valid_file(f: &str) -> bool {
    f.chars().count() <= 400 && !f.starts_with('/') && !f.contains(['\\', ':']) && f.split('/').all(|p| !p.is_empty() && p != "." && p != "..") && !f.chars().any(char::is_control)
}

/// Display order: first the reminders to do (closest due date first, without a due date at the end),
/// then the done ones (most recent first).
pub fn sort_reminders(list: &mut [Reminder]) {
    list.sort_by(|a, b| {
        let (da, db) = (a.done_by.is_some(), b.done_by.is_some());
        da.cmp(&db).then_with(|| {
            if da {
                b.done_at.cmp(&a.done_at)
            } else {
                let key = |r: &Reminder| (r.due.is_none(), r.due.clone().unwrap_or_default(), r.created.clone());
                key(a).cmp(&key(b))
            }
        })
    });
}

/// Applies a change to the list. `who` = the signed-in person, `now` = the current time, `new_id` = identifier
/// of the added reminder. A reminder not found (already deleted by a colleague): nothing changes, no error.
pub fn apply(mut list: Vec<Reminder>, op: &ReminderOp, who: &str, now: DateTime<Utc>, new_id: &str) -> Result<Vec<Reminder>> {
    let stamp = now.to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
    match op {
        ReminderOp::Add { text, due, project, assignee, file, review } => {
            let text = text.trim();
            if text.is_empty() {
                return Err(Error::msg("Le rappel est vide."));
            }
            if text.chars().count() > MAX_TEXT {
                return Err(Error::msg(format!("Rappel trop long ({MAX_TEXT} caractères au plus).")));
            }
            let due = due.as_deref().map(str::trim).filter(|d| !d.is_empty());
            if let Some(d) = due {
                if !valid_due(d) {
                    return Err(Error::msg(format!("Date invalide : « {d} » (attendu : AAAA-MM-JJ).")));
                }
            }
            let project = project.as_deref().map(str::trim).filter(|p| !p.is_empty());
            if let Some(p) = project {
                if !valid_project(p) {
                    return Err(Error::msg(format!("Projet invalide : « {p} ».")));
                }
            }
            let assignee = assignee.as_deref().map(|a| a.trim().trim_start_matches('@')).filter(|a| !a.is_empty());
            if let Some(a) = assignee {
                if !valid_login(a) {
                    return Err(Error::msg(format!("Identifiant GitHub invalide : « {a} ».")));
                }
            }
            let file = file.as_deref().map(str::trim).filter(|f| !f.is_empty());
            if let Some(f) = file {
                if !valid_file(f) {
                    return Err(Error::msg(format!("Fichier invalide : « {f} ».")));
                }
            }
            if *review && (assignee.is_none() || project.is_none()) {
                return Err(Error::msg("Une demande de relecture a besoin d'un projet et d'une personne."));
            }
            if list.iter().filter(|r| r.done_by.is_none()).count() >= MAX_OPEN {
                return Err(Error::msg(format!("Déjà {MAX_OPEN} rappels à faire dans cette équipe : cochez ou supprimez-en avant d'en ajouter.")));
            }
            list.push(Reminder {
                id: new_id.to_string(),
                text: text.to_string(),
                due: due.map(String::from),
                project: project.map(String::from),
                author: who.to_string(),
                created: stamp,
                done_by: None,
                done_at: None,
                assignee: assignee.map(String::from),
                file: file.map(String::from),
                review: *review,
            });
        }
        ReminderOp::SetDone { id, done } => {
            if let Some(r) = list.iter_mut().find(|r| &r.id == id) {
                if *done {
                    if r.done_by.is_none() {
                        r.done_by = Some(who.to_string());
                        r.done_at = Some(stamp);
                    }
                } else {
                    r.done_by = None;
                    r.done_at = None;
                }
            }
        }
        ReminderOp::Delete { id } => list.retain(|r| &r.id != id),
    }
    // Reminders done long ago disappear.
    let limit = now - chrono::Duration::days(KEEP_DONE_DAYS);
    list.retain(|r| match r.done_at.as_deref().map(DateTime::parse_from_rfc3339) {
        Some(Ok(at)) => at.with_timezone(&Utc) >= limit,
        _ => true,
    });
    sort_reminders(&mut list);
    Ok(list)
}

/// Message of the version saved on GitHub for a change.
pub fn commit_message(op: &ReminderOp) -> String {
    match op {
        ReminderOp::Add { text, review, .. } => {
            let short: String = text.trim().chars().take(60).collect();
            if *review {
                return format!("Relecture demandée : {short}");
            }
            format!("Rappel ajouté : {short}")
        }
        ReminderOp::SetDone { done: true, .. } => "Rappel fait".into(),
        ReminderOp::SetDone { done: false, .. } => "Rappel rouvert".into(),
        ReminderOp::Delete { .. } => "Rappel supprimé".into(),
    }
}

/// Identifier of a new reminder: unique in practice (person + instant to the millisecond).
pub fn new_id(who: &str, now: DateTime<Utc>) -> String {
    format!("{}-{:x}", who.to_lowercase(), now.timestamp_millis())
}

// ───────────────────────── team projects ─────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TeamRepo {
    pub name: String,
    pub full_name: String,
    pub private: bool,
    pub html_url: String,
    pub clone_url: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub pushed_at: Option<String>,
    /// Can the signed-in person push versions (otherwise: read only)?
    #[serde(default)]
    pub can_write: bool,
    /// Are they an administrator of the project (they can then rename it or assign it to a sub-team)?
    #[serde(default)]
    pub can_admin: bool,
    /// Copy already present on this computer (computed at each display, never read from the cache).
    #[serde(default)]
    pub local_path: Option<String>,
    /// In the team trash since this day (YYYY-MM-DD).
    #[serde(default)]
    pub trashed: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Team {
    pub login: String,
    #[serde(default)]
    pub avatar_url: String,
    #[serde(default)]
    pub repos: Vec<TeamRepo>,
    /// Projects sent to the trash by an administrator (`team_trash`): never in `repos`.
    #[serde(default)]
    pub trash: Vec<TeamRepo>,
    /// Deleted sub-teams, which an administrator can still restore.
    #[serde(default)]
    pub trash_teams: Vec<crate::team_trash::TrashedTeam>,
    #[serde(default)]
    pub reminders: Vec<Reminder>,
    /// The reminders could not be read (the rest of the team is displayed anyway).
    #[serde(default)]
    pub reminders_error: Option<String>,
    /// Discussion topics of the whole team.
    #[serde(default)]
    pub topics: Vec<Topic>,
    #[serde(default)]
    pub topics_error: Option<String>,
    /// All the sub-teams GitHub shows to the signed-in person, including those they cannot enter
    /// (see `SubTeam::access`).
    #[serde(default)]
    pub subteams: Vec<SubTeam>,
    /// Is the list above complete? `false`: GitHub only gave the person's own sub-teams.
    #[serde(default)]
    pub all_subteams: bool,
    /// Is the signed-in person an owner of the organisation (they can then see everything)?
    #[serde(default)]
    pub owner: bool,
    /// Do all members see all projects ("Base permissions" setting other than "No permission")?
    /// `None`: GitHub does not tell this account.
    #[serde(default)]
    pub everyone_sees_all: Option<bool>,
}

/// Why (or whether) the signed-in person can enter a sub-team.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum Access {
    /// They are a member of it.
    #[default]
    Member,
    /// They are a member of a sub-team contained in this one: GitHub gives them the same access.
    Inherited,
    /// They are not a member, but they are an owner of the organisation.
    Owner,
    /// They see that the sub-team exists, without being able to enter it.
    None,
}

impl Access {
    /// The sub-team concerns them: content read at each check, reminders and messages announced.
    pub fn involved(self) -> bool {
        matches!(self, Access::Member | Access::Inherited)
    }
}

/// Sub-team (GitHub "team"): its projects, reminders and discussions, stored in its own private repository
/// `typhive-equipe-<name>`, to which only the sub-team has access.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SubTeam {
    pub slug: String,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    /// Name of the sub-team containing it, if any.
    #[serde(default)]
    pub parent: Option<String>,
    /// GitHub identifier of that parent sub-team (to draw the tree).
    #[serde(default)]
    pub parent_slug: Option<String>,
    #[serde(default)]
    pub access: Access,
    /// Secret sub-team: only its members and the owners know it exists.
    #[serde(default)]
    pub secret: bool,
    /// Page of the sub-team on GitHub (to ask to join it).
    #[serde(default)]
    pub html_url: Option<String>,
    /// Projects of the sub-team ("owner/repo").
    #[serde(default)]
    pub repos: Vec<String>,
    #[serde(default)]
    pub reminders: Vec<Reminder>,
    #[serde(default)]
    pub reminders_error: Option<String>,
    #[serde(default)]
    pub topics: Vec<Topic>,
    #[serde(default)]
    pub topics_error: Option<String>,
}

/// Technical repository of a space: the whole team (`None`) or a sub-team.
pub fn space_repo(sub: Option<&str>) -> String {
    match sub {
        None => TEAM_REPO.to_string(),
        Some(slug) => {
            let mut s = format!("{TEAM_REPO}-{slug}");
            s.truncate(100);
            s.trim_end_matches(['-', '.']).to_string()
        }
    }
}

/// Technical Typhiv repository (reminders, discussions): never presented as a project.
pub fn is_space_repo(name: &str) -> bool {
    let n = name.to_lowercase();
    n == TEAM_REPO || n.starts_with(&format!("{TEAM_REPO}-"))
}

fn team_repo(r: &Repo) -> TeamRepo {
    TeamRepo {
        name: r.name.clone(),
        full_name: r.full_name.clone(),
        private: r.private,
        html_url: r.html_url.clone(),
        clone_url: r.clone_url.clone(),
        description: r.description.clone().filter(|d| !d.trim().is_empty()),
        pushed_at: r.pushed_at.clone(),
        can_write: r.can_write().unwrap_or(false),
        can_admin: r.permissions.as_ref().is_some_and(|p| p.admin),
        local_path: None,
        trashed: crate::team_trash::trashed(r),
    }
}

fn empty_team(login: &str, avatar: &str) -> Team {
    Team {
        login: login.to_string(),
        avatar_url: avatar.to_string(),
        repos: vec![],
        trash: vec![],
        trash_teams: vec![],
        reminders: vec![],
        reminders_error: None,
        topics: vec![],
        topics_error: None,
        subteams: vec![],
        all_subteams: false,
        owner: false,
        everyone_sees_all: None,
    }
}

/// Groups by team: known organisations + owners (organisations) of the repositories accessible as a member.
/// The technical reminders repository is never presented as a project. Most recent projects first.
pub fn group_teams(orgs: &[Org], repos: &[Repo]) -> Vec<Team> {
    let mut teams: Vec<Team> = vec![];
    let find = |teams: &mut Vec<Team>, login: &str, avatar: &str| -> usize {
        if let Some(i) = teams.iter().position(|t| t.login.eq_ignore_ascii_case(login)) {
            return i;
        }
        teams.push(empty_team(login, avatar));
        teams.len() - 1
    };
    for o in orgs {
        find(&mut teams, &o.login, &o.avatar_url);
    }
    for r in repos {
        let Some(owner) = r.owner.as_ref().filter(|o| o.kind == "Organization") else { continue };
        let i = find(&mut teams, &owner.login, "");
        if is_space_repo(&r.name) {
            teams[i].trash_teams.extend(crate::team_trash::trashed_team(r));
            continue;
        }
        let one = team_repo(r);
        let list = if one.trashed.is_some() { &mut teams[i].trash } else { &mut teams[i].repos };
        if !list.iter().any(|x| x.full_name == r.full_name) {
            list.push(one);
        }
    }
    for t in &mut teams {
        t.repos.sort_by(|a, b| b.pushed_at.cmp(&a.pushed_at).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    }
    teams.sort_by_key(|t| t.login.to_lowercase());
    teams
}

/// Builds a sub-team (still empty) from GitHub's description.
pub fn subteam_from(t: &GhTeam, access: Access) -> SubTeam {
    SubTeam {
        slug: t.slug.clone(),
        name: t.name.clone(),
        description: t.description.clone().filter(|d| !d.trim().is_empty()),
        parent: t.parent.as_ref().map(|p| if p.name.trim().is_empty() { p.slug.clone() } else { p.name.clone() }),
        parent_slug: t.parent.as_ref().map(|p| p.slug.clone()),
        access,
        secret: t.privacy.as_deref() == Some("secret"),
        html_url: t.html_url.clone().filter(|u| u.starts_with("https://")),
        repos: vec![],
        reminders: vec![],
        reminders_error: None,
        topics: vec![],
        topics_error: None,
    }
}

/// Sub-teams of an organisation, arranged like a tree read from top to bottom: each sub-team right after the one
/// containing it, in alphabetical order at each level. `visible` = all those GitHub shows, `mine` = those of which
/// the person is a member (a sub-team may be in only one of the two lists).
pub fn build_subteams(visible: &[GhTeam], mine: &[GhTeam], owner: bool) -> Vec<SubTeam> {
    let mut all: Vec<&GhTeam> = vec![];
    for t in visible.iter().chain(mine) {
        if !all.iter().any(|x| x.slug == t.slug) {
            all.push(t);
        }
    }
    let parent_of = |slug: &str| all.iter().find(|t| t.slug == slug).and_then(|t| t.parent.as_ref()).map(|p| p.slug.clone());
    // Access goes up: member of a sub-team = same access as the sub-team containing it, and so on.
    let mut inherited: Vec<String> = vec![];
    for m in mine {
        let mut up = parent_of(&m.slug);
        for _ in 0..all.len() {
            let Some(p) = up else { break };
            up = parent_of(&p);
            inherited.push(p);
        }
    }
    let access = |t: &GhTeam| {
        if mine.iter().any(|m| m.slug == t.slug) {
            Access::Member
        } else if inherited.contains(&t.slug) {
            Access::Inherited
        } else if owner {
            Access::Owner
        } else {
            Access::None
        }
    };
    all.sort_by_key(|t| t.name.to_lowercase());
    let mut out: Vec<SubTeam> = vec![];
    // Depth-first traversal; a sub-team whose parent cannot be seen is put at the top level.
    let mut todo: Vec<&GhTeam> = all.iter().rev().filter(|t| t.parent.as_ref().is_none_or(|p| !all.iter().any(|x| x.slug == p.slug))).copied().collect();
    while let Some(t) = todo.pop() {
        if out.iter().any(|x| x.slug == t.slug) {
            continue;
        }
        out.push(subteam_from(t, access(t)));
        todo.extend(all.iter().rev().filter(|x| x.parent.as_ref().is_some_and(|p| p.slug == t.slug)));
    }
    out
}

/// Sub-teams contained in `slug`, at all levels.
pub fn inside(list: &[SubTeam], slug: &str) -> Vec<String> {
    let mut out: Vec<String> = vec![slug.to_string()];
    let mut i = 0;
    while i < out.len() {
        let up = out[i].clone();
        out.extend(list.iter().filter(|s| s.parent_slug.as_deref() == Some(&up)).map(|s| s.slug.clone()).filter(|s| !out.contains(s)).collect::<Vec<_>>());
        i += 1;
    }
    out.remove(0);
    out
}

async fn read_reminders(gh: &GitHub, org: &str, sub: Option<&str>) -> (Vec<Reminder>, Option<String>) {
    match gh.get_file(org, &space_repo(sub), REMINDERS_FILE).await.and_then(|f| f.map(|(text, _)| parse_reminders(&text)).unwrap_or(Ok(vec![]))) {
        Ok(mut list) => {
            sort_reminders(&mut list);
            (list, None)
        }
        Err(e) => (vec![], Some(e.to_string())),
    }
}

async fn read_topics(gh: &GitHub, org: &str, sub: Option<&str>) -> (Vec<Topic>, Option<String>) {
    match gh.list_topics(org, &space_repo(sub)).await {
        Ok(list) => (list.unwrap_or_default(), None),
        Err(e) => (vec![], Some(e.to_string())),
    }
}

/// Fills in a sub-team: its projects, reminders and discussions. A refused read leaves the field empty
/// (or its error message), without preventing the rest.
async fn fill_subteam(gh: &GitHub, org: &str, s: &mut SubTeam) {
    s.repos = gh
        .team_repos(org, &s.slug)
        .await
        .map(|v| v.into_iter().filter(|r| !is_space_repo(&r.name) && crate::team_trash::trashed(r).is_none()).map(|r| r.full_name).collect())
        .unwrap_or_default();
    (s.reminders, s.reminders_error) = read_reminders(gh, org, Some(&s.slug)).await;
    (s.topics, s.topics_error) = read_topics(gh, org, Some(&s.slug)).await;
}

/// Reads the teams, their sub-teams, projects, reminders and discussion topics on GitHub.
/// Sub-teams the person cannot enter are only named; those they only see because they are an
/// owner are read on demand (`read_subteam`), to avoid multiplying exchanges with GitHub.
pub async fn fetch_teams(gh: &GitHub) -> Result<Vec<Team>> {
    // An old sign-in (without the "read:org" permission) may be refused the list of organisations and
    // sub-teams: teams are then found through their projects. A real failure (network, expired session) will make
    // the next read fail.
    let orgs = gh.list_orgs().await.unwrap_or_default();
    let repos = gh.org_member_repos().await?;
    let mut teams = group_teams(&orgs, &repos);
    let mine: Vec<(String, GhTeam)> =
        gh.user_teams().await.unwrap_or_default().into_iter().filter_map(|g| g.organization.clone().map(|o| (o.login, g))).collect();
    for (org, _) in &mine {
        if !teams.iter().any(|t| t.login.eq_ignore_ascii_case(org)) {
            teams.push(empty_team(org, ""));
        }
    }
    teams.sort_by_key(|t| t.login.to_lowercase());
    let places = if teams.is_empty() { vec![] } else { gh.org_memberships().await.unwrap_or_default() };
    for t in &mut teams {
        t.owner = places.iter().any(|m| m.organization.login.eq_ignore_ascii_case(&t.login) && m.role == "admin" && m.state != "pending");
        let visible = gh.org_teams(&t.login).await;
        t.all_subteams = visible.is_ok();
        let own: Vec<GhTeam> = mine.iter().filter(|(o, _)| o.eq_ignore_ascii_case(&t.login)).map(|(_, g)| g.clone()).collect();
        t.subteams = build_subteams(&visible.unwrap_or_default(), &own, t.owner);
        t.everyone_sees_all = gh.org_base_permission(&t.login).await.ok().flatten().map(|p| p != "none");
        (t.reminders, t.reminders_error) = read_reminders(gh, &t.login, None).await;
        (t.topics, t.topics_error) = read_topics(gh, &t.login, None).await;
        for s in t.subteams.iter_mut().filter(|s| s.access.involved()) {
            fill_subteam(gh, &t.login, s).await;
        }
    }
    Ok(teams)
}

/// Content of a sub-team that the organisation owner just opened (they are not a member of it).
/// `known` = the sub-team as it is in the last list.
pub async fn read_subteam(gh: &GitHub, org: &str, known: &SubTeam) -> Result<SubTeam> {
    if known.access == Access::None {
        return Err(Error::msg(format!("Vous n'êtes pas membre de la sous-équipe « {} » : GitHub n'en montre que le nom.", known.name)));
    }
    let mut s = known.clone();
    fill_subteam(gh, org, &mut s).await;
    Ok(s)
}

/// New list: sub-teams read only on demand keep the content already known.
pub fn keep_on_demand(old: &[Team], new: &mut [Team]) {
    for t in new {
        let Some(o) = old.iter().find(|o| o.login.eq_ignore_ascii_case(&t.login)) else { continue };
        for s in t.subteams.iter_mut().filter(|s| s.access == Access::Owner) {
            let Some(p) = o.subteams.iter().find(|p| p.slug == s.slug && p.access != Access::None) else { continue };
            s.repos = p.repos.clone();
            s.reminders = p.reminders.clone();
            s.reminders_error = p.reminders_error.clone();
            s.topics = p.topics.clone();
            s.topics_error = p.topics_error.clone();
        }
    }
}

// ───────────────────────── members (portraits of the organisation chart) ─────────────────────────

/// Maximum number of sub-teams whose members are read (one exchange with GitHub per sub-team).
pub const MAX_PEOPLE_TEAMS: usize = 40;

/// Members of a team: everyone, and by sub-team (absent = GitHub did not say).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct People {
    #[serde(default)]
    pub everyone: Vec<Person>,
    #[serde(default)]
    pub subteams: HashMap<String, Vec<Person>>,
    /// Team administrators (read only for an administrator, like what follows).
    #[serde(default)]
    pub admins: Vec<String>,
    /// Maintainers of each sub-team.
    #[serde(default)]
    pub managers: HashMap<String, Vec<String>>,
    /// Invitations sent, not accepted yet.
    #[serde(default)]
    pub invited: Vec<PendingMember>,
}

/// Reads the members of a team and its sub-teams. Only the general list is essential: a refused
/// sub-team is simply absent.
pub async fn fetch_people(gh: &GitHub, org: &str, slugs: &[String], owner: bool) -> Result<People> {
    let mut out = People { everyone: gh.org_people(org, None).await?, ..People::default() };
    for slug in slugs.iter().take(MAX_PEOPLE_TEAMS) {
        if let Ok(v) = gh.org_people(org, Some(slug)).await {
            if owner && !v.is_empty() {
                if let Ok(m) = gh.team_maintainers(org, slug).await {
                    out.managers.insert(slug.clone(), m);
                }
            }
            out.subteams.insert(slug.clone(), v);
        }
    }
    if owner {
        out.admins = gh.org_admins(org).await.unwrap_or_default();
        out.invited = gh.org_invitations(org).await.unwrap_or_default();
    }
    Ok(out)
}

/// Creates the private technical repository of a space (the whole team, or a sub-team given write access).
/// Another member may create it at the same moment: "already exists" is not a failure.
///
/// Two steps, not one (`team_id` at creation): GitHub reserves this shortcut to the sub-team's administrators,
/// whereas a plain member can open to their sub-team a repository they just created (they administer it).
pub async fn ensure_space(gh: &GitHub, org: &str, sub: Option<&str>) -> Result<()> {
    let repo = space_repo(sub);
    let desc = match sub {
        None => "Rappels et discussions de l'équipe (Typhiv)".to_string(),
        Some(slug) => format!("Rappels et discussions de la sous-équipe {slug} (Typhiv)"),
    };
    match gh.create_org_repo(org, &repo, true, &desc, true).await {
        Ok(_) => {
            if let Some(slug) = sub {
                open_to_team(gh, org, slug, &repo).await?;
            }
        }
        Err(e) if e.to_string().to_lowercase().contains("already exists") => {}
        Err(e) => return Err(e),
    }
    // GitHub sometimes takes a moment to make a new repository available.
    tokio::time::sleep(std::time::Duration::from_millis(800)).await;
    Ok(())
}

/// Opens a brand new repository to its sub-team. GitHub sometimes takes a moment to know it: three attempts.
async fn open_to_team(gh: &GitHub, org: &str, slug: &str, repo: &str) -> Result<()> {
    let mut last = None;
    for wait in [0, 600, 1500] {
        tokio::time::sleep(std::time::Duration::from_millis(wait)).await;
        match gh.grant_team(org, slug, org, repo, "push").await {
            Ok(()) => return Ok(()),
            Err(e) => last = Some(e),
        }
    }
    let why = last.map(|e| e.to_string()).unwrap_or_default();
    Err(Error::msg(format!("L'espace de la sous-équipe « {slug} » est créé, mais ses autres membres n'y ont pas accès : un administrateur peut leur donner l'accès au dépôt « {org}/{repo} » sur GitHub. {why}")))
}

/// Applies a change to a space's reminders on GitHub: reads the latest version, applies, writes. If a colleague
/// wrote in the meantime, read again and retry (5 attempts). The space's repository is created with the first reminder.
pub async fn change_reminders(gh: &GitHub, org: &str, sub: Option<&str>, who: &str, op: &ReminderOp, now: DateTime<Utc>) -> Result<Vec<Reminder>> {
    let id = new_id(who, now);
    let repo = space_repo(sub);
    let mut created_repo = false;
    for _ in 0..5 {
        let (list, sha) = match gh.get_file(org, &repo, REMINDERS_FILE).await? {
            Some((text, sha)) => (parse_reminders(&text)?, Some(sha)),
            None => (vec![], None),
        };
        let next = apply(list, op, who, now, &id)?;
        match gh.put_file(org, &repo, REMINDERS_FILE, &render_reminders(&next), sha.as_deref(), &commit_message(op)).await? {
            PutOutcome::Written => return Ok(next),
            PutOutcome::Conflict => continue,
            PutOutcome::NoRepo if !created_repo => {
                created_repo = true;
                ensure_space(gh, org, sub).await?;
            }
            PutOutcome::NoRepo => {
                return Err(Error::msg(format!("Impossible d'enregistrer les rappels : le dépôt « {org}/{repo} » est introuvable ou vous n'y avez pas accès.")))
            }
        }
    }
    Err(Error::msg("Les rappels de l'équipe changent beaucoup en ce moment : réessayez dans un instant."))
}

// ───────────────────────── discussions ─────────────────────────

/// Maximum length of a topic title and of a message (in characters).
pub const MAX_TITLE: usize = 200;
pub const MAX_BODY: usize = 20_000;

fn check_title(title: &str) -> Result<String> {
    let t = title.trim();
    if t.is_empty() {
        return Err(Error::msg("Donnez un titre à la discussion."));
    }
    if t.chars().count() > MAX_TITLE {
        return Err(Error::msg(format!("Titre trop long ({MAX_TITLE} caractères au plus).")));
    }
    Ok(t.to_string())
}

fn check_body(body: &str, allow_empty: bool) -> Result<String> {
    let b = body.trim();
    if b.is_empty() && !allow_empty {
        return Err(Error::msg("Le message est vide."));
    }
    if b.chars().count() > MAX_BODY {
        return Err(Error::msg(format!("Message trop long ({MAX_BODY} caractères au plus).")));
    }
    Ok(b.to_string())
}

/// Opens a discussion topic in a space (the space's repository is created with the first topic).
pub async fn start_topic(gh: &GitHub, org: &str, sub: Option<&str>, title: &str, body: &str) -> Result<Topic> {
    let (title, body) = (check_title(title)?, check_body(body, true)?);
    let repo = space_repo(sub);
    if let Some(t) = gh.create_topic(org, &repo, &title, &body).await? {
        return Ok(t);
    }
    ensure_space(gh, org, sub).await?;
    gh.create_topic(org, &repo, &title, &body)
        .await?
        .ok_or_else(|| Error::msg(format!("Impossible d'ouvrir la discussion : le dépôt « {org}/{repo} » est introuvable ou vous n'y avez pas accès.")))
}

/// Replies in a topic. Returns the message and the updated topic (its last activity date).
pub async fn post_reply(gh: &GitHub, org: &str, sub: Option<&str>, number: u64, body: &str) -> Result<(Message, Topic)> {
    let body = check_body(body, false)?;
    let repo = space_repo(sub);
    let m = gh.reply_topic(org, &repo, number, &body).await?;
    let t = gh.get_topic(org, &repo, number).await?;
    Ok((m, t))
}

/// Replies of a topic.
pub async fn read_replies(gh: &GitHub, org: &str, sub: Option<&str>, number: u64) -> Result<Vec<Message>> {
    gh.topic_replies(org, &space_repo(sub), number).await
}

/// Key of a topic in the local copy and for "already read": "team/repo#number" in lowercase.
pub fn topic_key(org: &str, sub: Option<&str>, number: u64) -> String {
    format!("{}/{}#{number}", org.to_lowercase(), space_repo(sub))
}

// ───────────────────────── copy kept on the computer ─────────────────────────

/// Maximum number of topics whose messages are kept offline.
pub const MAX_CACHED_TOPICS: usize = 200;

#[derive(Serialize, Deserialize, Default)]
pub struct TeamCache {
    #[serde(default)]
    pub fetched_at: Option<String>,
    #[serde(default)]
    pub teams: Vec<Team>,
    /// Messages of topics already opened (key: `topic_key`), to read them again offline.
    #[serde(default)]
    pub messages: HashMap<String, Vec<Message>>,
    /// Members of each team (key: its name in lowercase).
    #[serde(default)]
    pub people: HashMap<String, People>,
}

fn cache_file(dir: &Path, login: &str) -> PathBuf {
    let safe: String = login.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_').collect();
    dir.join("teams").join(format!("{}.json", safe.to_lowercase()))
}

/// Last known list of this account's teams (empty if never read or unreadable).
pub fn load_cache(dir: &Path, login: &str) -> TeamCache {
    std::fs::read_to_string(cache_file(dir, login)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

pub fn save_cache(dir: &Path, login: &str, cache: &TeamCache) -> Result<()> {
    let f = cache_file(dir, login);
    if let Some(p) = f.parent() {
        std::fs::create_dir_all(p)?;
    }
    let mut c = TeamCache { fetched_at: cache.fetched_at.clone(), teams: cache.teams.clone(), messages: cache.messages.clone(), people: cache.people.clone() };
    for t in &mut c.teams {
        for r in &mut t.repos {
            r.local_path = None;
        }
    }
    crate::fsx::write_atomic(&f, serde_json::to_string_pretty(&c).unwrap_or_default().as_bytes())?;
    Ok(())
}

/// New list read on GitHub: replaces the teams, keeps the messages already known.
pub fn cache_set_teams(dir: &Path, login: &str, teams: &[Team], fetched_at: &str) -> Result<()> {
    let mut c = load_cache(dir, login);
    c.teams = teams.to_vec();
    c.fetched_at = Some(fetched_at.to_string());
    save_cache(dir, login, &c)
}

/// Replaces a sub-team read on demand in the local copy.
pub fn cache_set_subteam(dir: &Path, login: &str, org: &str, sub: &SubTeam) -> Result<()> {
    let mut c = load_cache(dir, login);
    if let Some(s) = c.teams.iter_mut().find(|t| t.login.eq_ignore_ascii_case(org)).and_then(|t| t.subteams.iter_mut().find(|s| s.slug == sub.slug)) {
        *s = sub.clone();
        save_cache(dir, login, &c)?;
    }
    Ok(())
}

/// Keeps a team's members to see them again offline.
pub fn cache_set_people(dir: &Path, login: &str, org: &str, people: &People) -> Result<()> {
    let mut c = load_cache(dir, login);
    c.people.insert(org.to_lowercase(), people.clone());
    save_cache(dir, login, &c)
}

fn space_mut<'a>(c: &'a mut TeamCache, org: &str, sub: Option<&str>) -> Option<(&'a mut Vec<Reminder>, &'a mut Option<String>, &'a mut Vec<Topic>)> {
    let t = c.teams.iter_mut().find(|t| t.login.eq_ignore_ascii_case(org))?;
    match sub {
        None => Some((&mut t.reminders, &mut t.reminders_error, &mut t.topics)),
        Some(slug) => {
            let s = t.subteams.iter_mut().find(|s| s.slug == slug)?;
            Some((&mut s.reminders, &mut s.reminders_error, &mut s.topics))
        }
    }
}

/// Replaces a space's reminders in the local copy (after a successful change).
pub fn cache_set_reminders(dir: &Path, login: &str, org: &str, sub: Option<&str>, list: &[Reminder]) -> Result<()> {
    let mut c = load_cache(dir, login);
    if let Some((reminders, error, _)) = space_mut(&mut c, org, sub) {
        *reminders = list.to_vec();
        *error = None;
        save_cache(dir, login, &c)?;
    }
    Ok(())
}

/// Adds or updates a topic in the local copy (most recently active first).
pub fn cache_set_topic(dir: &Path, login: &str, org: &str, sub: Option<&str>, topic: &Topic) -> Result<()> {
    let mut c = load_cache(dir, login);
    if let Some((_, _, topics)) = space_mut(&mut c, org, sub) {
        upsert_topic(topics, topic);
        save_cache(dir, login, &c)?;
    }
    Ok(())
}

/// Adds or replaces a topic in a list, most recently active first.
pub fn upsert_topic(topics: &mut Vec<Topic>, topic: &Topic) {
    topics.retain(|t| t.number != topic.number);
    topics.push(topic.clone());
    topics.sort_by(|a, b| b.updated.cmp(&a.updated).then_with(|| b.number.cmp(&a.number)));
}

/// Messages of a topic kept on the computer (empty if never opened).
pub fn cache_messages(dir: &Path, login: &str, key: &str) -> Vec<Message> {
    load_cache(dir, login).messages.get(key).cloned().unwrap_or_default()
}

/// Keeps a topic's messages to read them again offline (at most `MAX_CACHED_TOPICS` topics).
pub fn cache_set_messages(dir: &Path, login: &str, key: &str, list: &[Message]) -> Result<()> {
    let mut c = load_cache(dir, login);
    if !c.messages.contains_key(key) && c.messages.len() >= MAX_CACHED_TOPICS {
        // The topic whose last message is the oldest is forgotten.
        let oldest = c.messages.iter().min_by_key(|(_, m)| m.last().map(|x| x.created.clone()).unwrap_or_default()).map(|(k, _)| k.clone());
        if let Some(k) = oldest {
            c.messages.remove(&k);
        }
    }
    c.messages.insert(key.to_string(), list.to_vec());
    save_cache(dir, login, &c)
}

// ───────────────────────── copies present on the computer ─────────────────────────

/// Address of the `origin` repository read from a `.git/config` file (without running Git, for speed).
pub fn origin_from_git_config(text: &str) -> Option<String> {
    let mut in_origin = false;
    for line in text.lines() {
        let l = line.trim();
        if l.starts_with('[') {
            in_origin = l.replace(char::is_whitespace, "") == "[remote\"origin\"]";
            continue;
        }
        if in_origin {
            if let Some((k, v)) = l.split_once('=') {
                if k.trim() == "url" {
                    return Some(v.trim().to_string());
                }
            }
        }
    }
    None
}

/// For each given folder that is a copy of a GitHub repository: "owner/repo" (in lowercase) → folder.
/// The first folder found wins (recent projects are passed first).
pub fn local_copies(candidates: &[PathBuf]) -> HashMap<String, String> {
    let mut out = HashMap::new();
    for dir in candidates {
        let Ok(text) = std::fs::read_to_string(dir.join(".git").join("config")) else { continue };
        let Some((owner, repo)) = origin_from_git_config(&text).as_deref().and_then(crate::git::parse_github_slug) else { continue };
        out.entry(format!("{owner}/{repo}").to_lowercase()).or_insert_with(|| dir.to_string_lossy().into_owned());
    }
    out
}

/// Folders in which to look for copies: recent projects, then each subfolder of the projects folder.
pub fn candidate_dirs(recent: &[String], projects_dir: Option<&Path>) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = recent.iter().map(PathBuf::from).collect();
    if let Some(Ok(rd)) = projects_dir.map(std::fs::read_dir) {
        let mut kids: Vec<PathBuf> = rd.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect();
        kids.sort();
        v.extend(kids);
    }
    v
}

/// Records on each project the folder where it already is on this computer.
pub fn mark_local(teams: &mut [Team], copies: &HashMap<String, String>) {
    for t in teams {
        for r in &mut t.repos {
            r.local_path = copies.get(&r.full_name.to_lowercase()).cloned();
        }
    }
}

/// Free folder to copy a project to: `parent/name`, otherwise `parent/name-2`, `name-3`…
pub fn free_dest(parent: &Path, name: &str) -> Result<PathBuf> {
    let base: String = name.chars().filter(|c| !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|')).collect();
    let base = base.trim().trim_matches('.');
    if base.is_empty() {
        return Err(Error::msg("Nom de projet invalide."));
    }
    for i in 1..=99 {
        let p = if i == 1 { parent.join(base) } else { parent.join(format!("{base}-{i}")) };
        if !p.exists() {
            return Ok(p);
        }
    }
    Err(Error::msg(format!("Trop de dossiers « {base} » existent déjà dans {}", parent.display())))
}

/// Current time (ISO 8601), to date the local copy.
pub fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}

/// `change_reminders` at the current time.
pub async fn change_reminders_now(gh: &GitHub, org: &str, sub: Option<&str>, who: &str, op: &ReminderOp) -> Result<Vec<Reminder>> {
    change_reminders(gh, org, sub, who, op, Utc::now()).await
}
