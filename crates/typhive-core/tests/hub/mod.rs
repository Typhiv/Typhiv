// GitHub imité qui garde vraiment ses fichiers et ses versions (modèles et fichiers communs d'une équipe).
use std::collections::{BTreeMap, HashMap};
use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};

use base64::Engine;
use serde_json::{json, Value};

pub type Tree = BTreeMap<String, Vec<u8>>;

#[derive(Default)]
pub struct Hub {
    /// dépôt → identifiant de sa dernière version
    pub heads: HashMap<String, String>,
    /// versions (et version d'avant), arbres et fichiers envoyés, par identifiant
    pub commits: HashMap<String, Tree>,
    pub parents: HashMap<String, String>,
    pub trees: HashMap<String, Tree>,
    pub blobs: HashMap<String, Vec<u8>>,
    pub n: usize,
    pub log: Vec<String>,
    pub admins: Vec<&'static str>,
    /// Membres de la sous-équipe « redaction », et ses responsables.
    pub managers: Vec<&'static str>,
    /// Qui a créé chaque dépôt (il en est l'administrateur).
    pub creators: HashMap<String, String>,
    /// Un collègue envoie ce fichier juste avant notre prochaine mise à jour de la branche.
    pub rival: Option<(&'static str, &'static str)>,
    /// Seulement le droit de lecture.
    pub read_only: bool,
}

impl Hub {
    pub fn id(&mut self, kind: &str) -> String {
        self.n += 1;
        format!("{kind}{}", self.n)
    }
    pub fn commit(&mut self, repo: &str, t: Tree) {
        let c = self.id("c");
        self.commits.insert(c.clone(), t);
        self.heads.insert(repo.into(), c);
    }
    pub fn at(&self, repo: &str, at: &str) -> Option<Tree> {
        let c = if at == "main" { self.heads.get(repo)? } else { at };
        self.commits.get(c).cloned()
    }
    fn answer(&mut self, method: &str, path: &str, body: Value, who: &str) -> (u16, Vec<u8>) {
        self.log.push(format!("{method} {path}"));
        let ok = |v: Value| (200, v.to_string().into_bytes());
        let no = |s: u16, m: &str| (s, json!({ "message": m }).to_string().into_bytes());
        if path.starts_with("/user/memberships/orgs") {
            return ok(json!([{ "role": if self.admins.contains(&who) { "admin" } else { "member" }, "state": "active", "organization": { "login": "Labo" } }]));
        }
        if let Some(login) = path.strip_prefix("/orgs/labo/teams/redaction/memberships/") {
            let role = if self.managers.contains(&login) { "maintainer" } else { "member" };
            return ok(json!({ "role": role, "state": "active" }));
        }
        if path == "/orgs/labo/repos" {
            let name = body["name"].as_str().unwrap().to_string();
            assert_eq!(body["private"], true, "le dépôt d'une équipe est toujours privé");
            if self.heads.contains_key(&name) {
                return no(422, "name already exists on this account");
            }
            if !body["team_id"].is_null() && !self.admins.contains(&who) {
                return no(422, "You need admin access to the team before adding a repository to it.");
            }
            self.creators.insert(name.clone(), who.into());
            self.commit(&name, Tree::from([("README.md".into(), b"# x".to_vec())]));
            return ok(json!({ "name": name, "full_name": format!("labo/{name}"), "private": true, "html_url": "h", "clone_url": "c", "default_branch": "main" }));
        }
        if let Some(repo) = path.strip_prefix("/orgs/labo/teams/redaction/repos/labo/") {
            let admin = self.admins.contains(&who) || self.creators.get(repo).is_some_and(|c| c == who);
            return if admin { (204, vec![]) } else { no(403, "Must have admin rights to Repository.") };
        }
        let Some(rest) = path.strip_prefix("/repos/labo/") else { return no(404, "Not Found") };
        let (repo, rest) = rest.split_once('/').unwrap_or((rest, ""));
        if !self.heads.contains_key(repo) {
            return no(404, "Not Found");
        }
        if method != "GET" && self.read_only {
            return no(403, "Resource not accessible");
        }
        let parts: Vec<&str> = rest.split(['/', '?']).collect();
        match (method, parts.as_slice()) {
            ("GET", [""]) => ok(json!({ "name": repo, "full_name": format!("labo/{repo}"), "private": true, "html_url": "h", "clone_url": "c", "default_branch": "main" })),
            ("GET", ["git", "trees", at, more @ ..]) => {
                let Some(t) = self.at(repo, at) else { return no(404, "Not Found") };
                let list: Vec<Value> = if more.is_empty() {
                    // Racine : l'empreinte d'un dossier résume son contenu.
                    let mut dirs: BTreeMap<&str, Vec<(&String, &Vec<u8>)>> = BTreeMap::new();
                    for (p, b) in &t {
                        dirs.entry(p.split('/').next().unwrap()).or_default().push((p, b));
                    }
                    dirs.iter().map(|(d, c)| json!({ "path": d, "type": "tree", "sha": format!("{:x}", hash(&format!("{c:?}"))) })).collect()
                } else {
                    t.keys().map(|p| json!({ "path": p, "type": "blob", "sha": "x" })).collect()
                };
                ok(json!({ "tree": list, "truncated": false }))
            }
            ("GET", ["zipball", at]) => {
                let t = self.at(repo, at).unwrap();
                let mut z = zip::ZipWriter::new(std::io::Cursor::new(vec![]));
                for (p, b) in t {
                    z.start_file(format!("labo-{repo}-abc/{p}"), zip::write::SimpleFileOptions::default()).unwrap();
                    z.write_all(&b).unwrap();
                }
                (200, z.finish().unwrap().into_inner())
            }
            ("POST", ["git", "blobs"]) => {
                let s = self.id("b");
                self.blobs.insert(s.clone(), base64::engine::general_purpose::STANDARD.decode(body["content"].as_str().unwrap()).unwrap());
                ok(json!({ "sha": s }))
            }
            ("GET", ["git", "ref", "heads", "main"]) => ok(json!({ "object": { "sha": self.heads[repo] } })),
            ("GET", ["git", "commits", c]) => {
                let t = format!("t-{c}");
                self.trees.insert(t.clone(), self.commits[*c].clone());
                ok(json!({ "tree": { "sha": t } }))
            }
            ("POST", ["git", "trees"]) => {
                let mut t = self.trees[body["base_tree"].as_str().unwrap()].clone();
                for e in body["tree"].as_array().unwrap() {
                    let p = e["path"].as_str().unwrap().to_string();
                    if let Some(c) = e["content"].as_str() {
                        t.insert(p, c.as_bytes().to_vec());
                    } else if let Some(b) = e["sha"].as_str() {
                        t.insert(p, self.blobs[b].clone());
                    } else if t.remove(&p).is_none() {
                        return no(422, "GitRPC::BadObjectState"); // le vrai GitHub refuse de supprimer ce qui n'existe pas
                    }
                }
                let s = self.id("t");
                self.trees.insert(s.clone(), t);
                ok(json!({ "sha": s }))
            }
            ("POST", ["git", "commits"]) => {
                let s = self.id("c");
                let t = self.trees[body["tree"].as_str().unwrap()].clone();
                self.commits.insert(s.clone(), t);
                self.parents.insert(s.clone(), body["parents"][0].as_str().unwrap().into());
                ok(json!({ "sha": s }))
            }
            ("PATCH", ["git", "refs", "heads", "main"]) => {
                assert_eq!(body["force"], false, "jamais de passage en force");
                if let Some((p, text)) = self.rival.take() {
                    let mut t = self.at(repo, "main").unwrap();
                    t.insert(p.into(), text.as_bytes().to_vec());
                    self.commit(repo, t);
                }
                let c = body["sha"].as_str().unwrap().to_string();
                if self.parents[&c] != self.heads[repo] {
                    return no(422, "Update is not a fast forward");
                }
                self.heads.insert(repo.into(), c);
                ok(json!({}))
            }
            _ => no(404, "Not Found"),
        }
    }
}

fn hash(s: &str) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    s.hash(&mut h);
    h.finish()
}

/// Démarre le faux GitHub. Le jeton envoyé est l'identifiant de la personne.
pub fn start() -> (String, Arc<Mutex<Hub>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let hub = Arc::new(Mutex::new(Hub { admins: vec!["chef", "lea"], managers: vec!["nora"], ..Default::default() }));
    let h2 = hub.clone();
    std::thread::spawn(move || {
        for s in listener.incoming() {
            let Ok(mut s) = s else { return };
            let (mut buf, mut tmp) = (vec![], [0u8; 65536]);
            let end = loop {
                let n = s.read(&mut tmp).unwrap_or(0);
                if n == 0 { break buf.len(); }
                buf.extend_from_slice(&tmp[..n]);
                if let Some(p) = buf.windows(4).position(|w| w == b"\r\n\r\n") { break p + 4; }
            };
            let head = String::from_utf8_lossy(&buf[..end]).to_string();
            let field = |k: &str| head.lines().find(|l| l.to_lowercase().starts_with(k)).map(|l| l[k.len()..].trim().to_string());
            let len: usize = field("content-length:").map(|v| v.parse().unwrap()).unwrap_or(0);
            while buf.len() < end + len {
                let n = s.read(&mut tmp).unwrap_or(0);
                if n == 0 { break; }
                buf.extend_from_slice(&tmp[..n]);
            }
            let who = field("authorization:").unwrap_or_default().rsplit(' ').next().unwrap().to_string();
            let mut first = head.split_whitespace();
            let (m, p) = (first.next().unwrap_or("").to_string(), first.next().unwrap_or("").to_string());
            let body = serde_json::from_slice(&buf[end..]).unwrap_or(Value::Null);
            let (status, out) = h2.lock().unwrap().answer(&m, &p, body, &who);
            let _ = s.write_all(format!("HTTP/1.1 {status} X\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", out.len()).as_bytes());
            let _ = s.write_all(&out);
        }
    });
    (url, hub)
}
