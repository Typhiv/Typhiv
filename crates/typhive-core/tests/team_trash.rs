// Corbeille d'une équipe (projets et sous-équipes) contre une imitation de GitHub qui garde un état : dépôts, étiquettes,
// archivage, sous-équipes, membres. Elle applique les règles qui comptent (dépôt archivé : aucun changement sauf le désarchiver ;
// supprimer une sous-équipe supprime celles qu'elle contient). Jamais le vrai GitHub.
use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};

use base64::{engine::general_purpose::STANDARD, Engine};
use chrono::{DateTime, NaiveDate, TimeZone, Utc};
use serde_json::{json, Value};
use typhive_core::github::{GitHub, Org, Repo};
use typhive_core::org_admin::OrgDone;
use typhive_core::team::group_teams;
use typhive_core::team_trash::{expired, trashed, trashed_team};

#[derive(Clone)]
struct Team { id: u64, slug: String, name: String, secret: bool, parent: Option<String>, members: Vec<(String, bool)>, repos: Vec<(String, String)> }

struct Hub { me: &'static str, owner: bool, scopes: &'static str, repos: Vec<Value>, files: Vec<(String, String)>, teams: Vec<Team>, people: Vec<&'static str>, next: u64, no_archive: bool, log: Vec<String> }

type H = Arc<Mutex<Hub>>;

fn repo(name: &str) -> Value {
    json!({ "name": name, "full_name": format!("labo/{name}"), "private": true, "html_url": "h", "clone_url": "c", "owner": { "login": "labo", "type": "Organization" }, "topics": ["these"], "archived": false, "permissions": { "admin": true, "push": true } })
}
fn team(id: u64, slug: &str, parent: Option<&str>, members: &[(&str, bool)], repos: &[(&str, &str)]) -> Team {
    Team { id, slug: slug.into(), name: slug.to_uppercase(), secret: false, parent: parent.map(Into::into), members: members.iter().map(|m| (m.0.into(), m.1)).collect(), repos: repos.iter().map(|r| (r.0.into(), r.1.into())).collect() }
}

impl Hub {
    fn repo(&mut self, name: &str) -> Option<&mut Value> { self.repos.iter_mut().find(|r| r["name"] == name) }
    fn below(&self, slug: &str) -> Vec<String> {
        let mut out = vec![slug.to_string()];
        let mut i = 0;
        while i < out.len() {
            let kids: Vec<String> = self.teams.iter().filter(|t| t.parent.as_deref() == Some(&out[i])).map(|t| t.slug.clone()).collect();
            out.extend(kids);
            i += 1;
        }
        out
    }
    fn team_json(&self, t: &Team) -> Value {
        let parent = t.parent.as_ref().and_then(|p| self.teams.iter().find(|x| x.slug == *p)).map(|p| json!({ "id": p.id, "slug": p.slug, "name": p.name }));
        json!({ "id": t.id, "slug": t.slug, "name": t.name, "description": "Desc", "privacy": if t.secret { "secret" } else { "closed" }, "parent": parent })
    }
    fn answer(&mut self, method: &str, path: &str, query: &str, body: Value) -> (u16, Value) {
        if method != "GET" { self.log.push(format!("{method} {path}")); }
        let parts: Vec<&str> = path.trim_matches('/').split('/').collect();
        match (method, parts.as_slice()) {
            ("GET", ["user"]) => (200, json!({ "login": self.me, "id": 1, "avatar_url": "" })),
            ("GET", ["user", "memberships", "orgs"]) => (200, json!([{ "role": if self.owner { "admin" } else { "member" }, "state": "active", "organization": { "login": "Labo" } }])),
            ("GET", ["orgs", "labo", "members"]) => (200, self.people.iter().map(|p| json!({ "login": p })).collect()),
            ("GET", ["orgs", "labo", "teams"]) => (200, self.teams.iter().map(|t| self.team_json(t)).collect()),
            ("POST", ["orgs", "labo", "teams"]) => {
                let name = body["name"].as_str().unwrap().to_string();
                let slug = name.to_lowercase();
                if self.teams.iter().any(|t| t.slug == slug) { return (422, json!({ "message": "Name must be unique for this org" })); }
                let parent = body["parent_team_id"].as_u64().and_then(|id| self.teams.iter().find(|t| t.id == id)).map(|t| t.slug.clone());
                self.next += 1;
                let t = Team { id: self.next, slug, name, secret: body["privacy"] == "secret", parent, members: vec![(self.me.into(), true)], repos: vec![] };
                self.teams.push(t.clone());
                (201, self.team_json(&t))
            }
            ("DELETE", ["orgs", "labo", "teams", slug]) => {
                let gone = self.below(slug);
                self.teams.retain(|t| !gone.contains(&t.slug));
                (204, Value::Null)
            }
            ("GET", ["orgs", "labo", "teams", slug, "members"]) => {
                let only = query.contains("role=maintainer");
                let below = self.below(slug);
                let mut names: Vec<String> = vec![];
                for t in self.teams.iter().filter(|t| below.contains(&t.slug)) {
                    for (m, boss) in &t.members {
                        if (!only || (*boss && t.slug == *slug)) && !names.contains(m) { names.push(m.clone()); }
                    }
                }
                (200, names.iter().map(|m| json!({ "login": m })).collect())
            }
            ("PUT", ["orgs", "labo", "teams", slug, "memberships", who]) => {
                let t = self.teams.iter_mut().find(|t| t.slug == *slug).unwrap();
                t.members.retain(|m| m.0 != *who);
                t.members.push((who.to_string(), body["role"] == "maintainer"));
                (200, json!({ "state": "active" }))
            }
            ("DELETE", ["orgs", "labo", "teams", slug, "memberships", who]) => {
                self.teams.iter_mut().find(|t| t.slug == *slug).unwrap().members.retain(|m| m.0 != *who);
                (204, Value::Null)
            }
            ("GET", ["orgs", "labo", "teams", slug, "repos"]) => {
                let t = self.teams.iter().find(|t| t.slug == *slug).unwrap();
                let mut all = t.repos.clone();
                if let Some(p) = t.parent.as_ref().and_then(|p| self.teams.iter().find(|x| x.slug == *p)) { all.extend(p.repos.clone()); }
                (200, all.iter().filter_map(|(n, right)| {
                    let mut r = self.repos.iter().find(|r| r["name"] == *n)?.clone();
                    r["permissions"] = json!({ "pull": true, "push": right == "push", "admin": false });
                    Some(r)
                }).collect())
            }
            ("PUT", ["orgs", "labo", "teams", slug, "repos", "labo", name]) => {
                if self.repo(name).is_none() { return (404, json!({})); }
                let right = body["permission"].as_str().unwrap().to_string();
                self.teams.iter_mut().find(|t| t.slug == *slug).unwrap().repos.push((name.to_string(), right));
                (204, Value::Null)
            }
            ("POST", ["orgs", "labo", "repos"]) => {
                let r = repo(body["name"].as_str().unwrap());
                self.repos.push(r.clone());
                (201, r)
            }
            ("GET", ["repos", "labo", name]) => self.repo(name).map(|r| (200, r.clone())).unwrap_or((404, json!({}))),
            ("DELETE", ["repos", "labo", name]) => { self.repos.retain(|r| r["name"] != *name); (204, Value::Null) }
            ("PATCH", ["repos", "labo", name]) => {
                let no_archive = self.no_archive;
                let Some(r) = self.repo(name) else { return (404, json!({})) };
                if r["archived"] == true && body["archived"] != false { return (403, json!({ "message": "Repository was archived so is read-only." })); }
                if no_archive && body["archived"] == true { return (403, json!({ "message": "non" })); }
                for (k, v) in body.as_object().unwrap() { r[k] = v.clone(); }
                r["full_name"] = json!(format!("labo/{}", r["name"].as_str().unwrap()));
                let (r, new) = (r.clone(), body["name"].as_str().map(String::from));
                if let Some(new) = new { for f in self.files.iter_mut().filter(|f| f.0 == *name) { f.0 = new.clone(); } }
                (200, r)
            }
            ("PUT", ["repos", "labo", name, "topics"]) => {
                let Some(r) = self.repo(name) else { return (404, json!({})) };
                if r["archived"] == true { return (403, json!({ "message": "Repository was archived so is read-only." })); }
                r["topics"] = body["names"].clone();
                (200, json!({}))
            }
            ("GET", ["repos", "labo", name, "contents", _]) => match self.files.iter().find(|f| f.0 == *name) {
                Some(f) => (200, json!({ "sha": "s", "content": STANDARD.encode(&f.1) })),
                None => (404, json!({})),
            },
            ("PUT", ["repos", "labo", name, "contents", _]) => {
                if self.repo(name).is_none() { return (404, json!({})); }
                let text = String::from_utf8(STANDARD.decode(body["content"].as_str().unwrap()).unwrap()).unwrap();
                self.files.retain(|f| f.0 != *name);
                self.files.push((name.to_string(), text));
                (201, json!({}))
            }
            _ => (404, json!({ "message": format!("inconnu : {method} {path}") })),
        }
    }
}

fn hub() -> (GitHub, H) {
    let h: H = Arc::new(Mutex::new(Hub {
        me: "alice", owner: true, scopes: "repo, admin:org, delete_repo",
        repos: ["these", "budget", "typhive-equipe", "typhive-equipe-redac"].map(repo).to_vec(),
        files: vec![],
        teams: vec![
            team(1, "labo-tout", None, &[], &[]),
            team(2, "redac", Some("labo-tout"), &[("lea", true), ("malik", false)], &[("these", "push"), ("typhive-equipe-redac", "push")]),
            team(3, "figures", Some("redac"), &[("zoe", false)], &[("budget", "pull")]),
        ],
        people: vec!["alice", "lea", "malik", "zoe"], next: 10, no_archive: false, log: vec![],
    }));
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let h2 = h.clone();
    std::thread::spawn(move || {
        for s in listener.incoming() {
            let Ok(mut s) = s else { return };
            let (mut buf, mut tmp) = (vec![], [0u8; 8192]);
            let end = loop {
                let n = s.read(&mut tmp).unwrap_or(0);
                if n == 0 { break buf.len(); }
                buf.extend_from_slice(&tmp[..n]);
                if let Some(p) = buf.windows(4).position(|w| w == b"\r\n\r\n") { break p + 4; }
            };
            let head = String::from_utf8_lossy(&buf[..end]).to_string();
            let len: usize = head.lines().find_map(|l| l.to_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse().unwrap())).unwrap_or(0);
            while buf.len() < end + len {
                let n = s.read(&mut tmp).unwrap_or(0);
                if n == 0 { break; }
                buf.extend_from_slice(&tmp[..n]);
            }
            let mut first = head.split(' ');
            let (method, full) = (first.next().unwrap_or(""), first.next().unwrap_or(""));
            let (path, query) = full.split_once('?').unwrap_or((full, ""));
            let mut hub = h2.lock().unwrap();
            let (status, body) = hub.answer(method, path, query, serde_json::from_slice(&buf[end..]).unwrap_or(Value::Null));
            let text = if body.is_null() { String::new() } else { body.to_string() };
            let _ = s.write_all(format!("HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nX-OAuth-Scopes: {}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{text}", hub.scopes, text.len()).as_bytes());
        }
    });
    (GitHub::new("t").with_api(url), h)
}

fn now() -> DateTime<Utc> { Utc.with_ymd_and_hms(2026, 12, 24, 10, 30, 0).unwrap() }
fn later(days: i64) -> DateTime<Utc> { now() + chrono::Duration::days(days) }
async fn run(gh: &GitHub, op: Value, at: DateTime<Utc>) -> typhive_core::Result<OrgDone> {
    gh.org_admin("labo", &serde_json::from_value(op).unwrap(), &[], at).await
}
fn get(h: &H, name: &str) -> Option<Repo> { h.lock().unwrap().repo(name).map(|r| serde_json::from_value(r.clone()).unwrap()) }
fn listed(h: &H) -> typhive_core::team::Team {
    let repos: Vec<Repo> = h.lock().unwrap().repos.iter().map(|r| serde_json::from_value(r.clone()).unwrap()).collect();
    let orgs: Vec<Org> = vec![];
    group_teams(&orgs, &repos).remove(0)
}
const ASIDE: &str = "typhive-equipe-ancien-202612241030-redac";

#[test]
fn thirty_days_are_counted_and_a_label_alone_is_not_enough() {
    let day = |d| NaiveDate::from_ymd_opt(2027, 1, d).unwrap();
    assert!(!expired("2026-12-24", day(22)));
    assert!(expired("2026-12-24", day(23)));
    assert!(!expired("n'importe", day(23)));
    let mut r: Repo = serde_json::from_value(repo("these")).unwrap();
    r.topics = vec!["typhiv-corbeille-2020-01-01".into()];
    assert_eq!(trashed(&r), None, "un collègue peut poser une étiquette, pas archiver");
    r.archived = true;
    assert_eq!(trashed(&r).as_deref(), Some("2020-01-01"));
    r.topics = vec!["typhiv-corbeille-2020-99-01".into()];
    assert_eq!(trashed(&r), None);
}

#[tokio::test]
async fn a_project_leaves_the_list_comes_back_and_is_erased_only_when_asked_or_after_thirty_days() {
    let (gh, h) = hub();
    run(&gh, json!({ "kind": "trash_project", "repo": "these" }), now()).await.unwrap();
    let t = listed(&h);
    assert_eq!(t.repos.iter().map(|r| r.name.as_str()).collect::<Vec<_>>(), ["budget"]);
    assert_eq!((t.trash[0].name.as_str(), t.trash[0].trashed.as_deref()), ("these", Some("2026-12-24")));
    // Une deuxième fois (autre administrateur) : la date ne change pas.
    run(&gh, json!({ "kind": "trash_project", "repo": "these" }), later(5)).await.unwrap();
    assert_eq!(listed(&h).trash[0].trashed.as_deref(), Some("2026-12-24"));
    run(&gh, json!({ "kind": "restore_project", "repo": "these" }), now()).await.unwrap();
    let r = get(&h, "these").unwrap();
    assert!(!r.archived);
    assert_eq!(r.topics, ["these"], "ses autres étiquettes sont gardées");
    // Remis : ni le ménage, ni un vieux bouton « Effacer » ne peuvent plus l'effacer.
    for expired in [true, false] {
        assert!(run(&gh, json!({ "kind": "purge_trash", "repo": "these", "expired": expired }), later(90)).await.is_err());
    }
    run(&gh, json!({ "kind": "trash_project", "repo": "these" }), now()).await.unwrap();
    assert!(run(&gh, json!({ "kind": "purge_trash", "repo": "these", "expired": true }), later(29)).await.is_err());
    assert!(get(&h, "these").is_some());
    run(&gh, json!({ "kind": "purge_trash", "repo": "these", "expired": true }), later(30)).await.unwrap();
    assert!(get(&h, "these").is_none());
    assert!(get(&h, "budget").is_some());
}

#[tokio::test]
async fn only_an_administrator_and_never_the_team_space() {
    let (gh, h) = hub();
    for name in ["typhive-equipe", "typhive-equipe-redac"] {
        assert!(run(&gh, json!({ "kind": "trash_project", "repo": name }), now()).await.is_err());
        assert!(run(&gh, json!({ "kind": "purge_trash", "repo": name, "expired": false }), now()).await.is_err());
    }
    h.lock().unwrap().owner = false;
    for op in [json!({ "kind": "trash_project", "repo": "these" }), json!({ "kind": "restore_project", "repo": "these" }), json!({ "kind": "purge_trash", "repo": "these", "expired": false }), json!({ "kind": "delete_team", "sub": "redac" }), json!({ "kind": "restore_team", "repo": ASIDE })] {
        let e = run(&gh, op, now()).await.unwrap_err().to_string();
        assert!(e.contains("administrateurs"), "{e}");
    }
    assert!(h.lock().unwrap().log.is_empty(), "rien n'a été changé");
}

#[tokio::test]
async fn an_archived_project_goes_too_and_a_refusal_leaves_nothing_behind() {
    let (gh, h) = hub();
    h.lock().unwrap().repo("these").unwrap()["archived"] = json!(true);
    run(&gh, json!({ "kind": "trash_project", "repo": "these" }), now()).await.unwrap();
    assert!(trashed(&get(&h, "these").unwrap()).is_some());
    h.lock().unwrap().no_archive = true;
    assert!(run(&gh, json!({ "kind": "trash_project", "repo": "budget" }), now()).await.is_err());
    assert_eq!(get(&h, "budget").unwrap().topics, ["these"]);
}

#[tokio::test]
async fn erasing_without_the_permission_is_refused_and_explained() {
    let (gh, h) = hub();
    run(&gh, json!({ "kind": "trash_project", "repo": "these" }), now()).await.unwrap();
    h.lock().unwrap().scopes = "repo, admin:org";
    assert!(run(&gh, json!({ "kind": "purge_trash", "repo": "these", "expired": false }), now()).await.unwrap_err().to_string().contains("autorisation"));
    assert!(get(&h, "these").is_some());
}

#[tokio::test]
async fn a_subteam_comes_back_with_its_people_projects_reminders_and_inner_teams() {
    let (gh, h) = hub();
    run(&gh, json!({ "kind": "delete_team", "sub": "redac" }), now()).await.unwrap();
    assert_eq!(h.lock().unwrap().teams.len(), 1, "figures, contenue dedans, part aussi");
    let aside = get(&h, ASIDE).unwrap();
    assert!(aside.archived);
    assert_eq!(trashed_team(&aside).unwrap().name, "REDAC");
    let t = listed(&h);
    assert_eq!(t.trash_teams.len(), 1);
    assert!(t.trash.is_empty());
    assert_eq!(t.repos.len(), 2, "les projets restent dans l'équipe");

    h.lock().unwrap().people = vec!["alice", "lea", "zoe"]; // malik a quitté l'équipe entre-temps
    let done = run(&gh, json!({ "kind": "restore_team", "repo": ASIDE }), now()).await.unwrap();
    assert_eq!(done.sub.as_deref(), Some("redac"));
    assert_eq!(done.problems, ["malik n'est plus dans l'équipe."]);
    let g = h.lock().unwrap();
    let redac = g.teams.iter().find(|t| t.slug == "redac").unwrap();
    assert_eq!(redac.parent.as_deref(), Some("labo-tout"));
    assert_eq!(redac.members, [("lea".to_string(), true)], "ni alice (qui l'a remise) ni zoe (membre de figures)");
    assert_eq!(redac.repos, [("these".to_string(), "push".to_string()), ("typhive-equipe-redac".into(), "push".into())]);
    let figures = g.teams.iter().find(|t| t.slug == "figures").unwrap();
    assert_eq!(figures.parent.as_deref(), Some("redac"));
    assert_eq!(figures.members, [("zoe".to_string(), false)]);
    assert_eq!(figures.repos, [("budget".to_string(), "pull".to_string())], "« these » vient de redac");
    drop(g);
    let back = get(&h, "typhive-equipe-redac").unwrap();
    assert!(!back.archived && back.topics == ["these"]);
    assert!(listed(&h).trash_teams.is_empty());
}

#[tokio::test]
async fn a_name_taken_meanwhile_leaves_the_subteam_in_the_trash() {
    let (gh, h) = hub();
    run(&gh, json!({ "kind": "delete_team", "sub": "redac" }), now()).await.unwrap();
    h.lock().unwrap().teams.push(team(8, "redac", None, &[], &[]));
    let e = run(&gh, json!({ "kind": "restore_team", "repo": ASIDE }), now()).await.unwrap_err().to_string();
    assert!(e.contains("porte peut-être déjà ce nom"), "{e}");
    assert_eq!(listed(&h).trash_teams.len(), 1);
}

#[tokio::test]
async fn a_subteam_without_reminders_can_also_come_back_and_be_erased() {
    let (gh, h) = hub();
    run(&gh, json!({ "kind": "delete_team", "sub": "figures" }), now()).await.unwrap(); // son dépôt est créé pour l'occasion
    let name = "typhive-equipe-ancien-202612241030-figures";
    assert_eq!(listed(&h).trash_teams[0].repo, name);
    assert!(run(&gh, json!({ "kind": "purge_trash", "repo": name, "expired": true }), later(10)).await.is_err());
    assert!(run(&gh, json!({ "kind": "restore_project", "repo": name }), now()).await.is_err(), "une sous-équipe se remet autrement");
    run(&gh, json!({ "kind": "purge_trash", "repo": name, "expired": true }), later(31)).await.unwrap();
    assert!(get(&h, name).is_none());
    assert_eq!(h.lock().unwrap().repos.len(), 4, "rien d'autre n'est effacé");
}
