//! Stockage des réglages et des snippets de l'utilisateur (dossier de configuration de l'application),
//! et repli de stockage du jeton si le trousseau du système n'est pas disponible.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::Result;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Snippet {
    pub id: String,
    pub name: String,
    pub category: String,
    /// Texte à taper puis Tab pour insérer (ex. « tbl »)
    #[serde(default)]
    pub prefix: String,
    /// Raccourci clavier global, ex. « Ctrl+Alt+1 »
    #[serde(default)]
    pub shortcut: String,
    pub body: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct Settings {
    /// Client ID public de l'OAuth App GitHub (Device Flow activé)
    #[serde(default)]
    pub github_client_id: Option<String>,
    #[serde(default)]
    pub recent_projects: Vec<String>,
    #[serde(default = "yes")]
    pub autosave: bool,
    /// Synchronisation Git automatique (pull puis push) toutes les N minutes ; 0 = désactivée.
    #[serde(default)]
    pub auto_sync_minutes: u32,
    /// Préférences gérées par l'interface (langue, raccourcis, modèles de code…), conservées telles quelles.
    #[serde(default)]
    pub prefs: serde_json::Map<String, serde_json::Value>,
}

fn yes() -> bool {
    true
}

pub fn default_snippets() -> Vec<Snippet> {
    let s = |id: &str, name: &str, cat: &str, prefix: &str, shortcut: &str, body: &str| Snippet {
        id: id.into(),
        name: name.into(),
        category: cat.into(),
        prefix: prefix.into(),
        shortcut: shortcut.into(),
        body: body.into(),
    };
    vec![
        s("tbl", "Tableau 3 colonnes", "Tableaux", "tbl", "Ctrl+Alt+1",
          "#table(\n  columns: 3,\n  [A], [B], [C],\n  [1], [2], [3],\n)\n"),
        s("eq", "Équation centrée", "Maths", "eq", "Ctrl+Alt+2", "$ sum_(i=1)^n x_i = S $\n"),
        s("fig", "Figure avec légende", "Mise en page", "fig", "",
          "#figure(\n  image(\"assets/image.png\", width: 80%),\n  caption: [Légende],\n)\n"),
        s("col", "Deux colonnes", "Mise en page", "col", "", "#columns(2)[\n  Texte…\n]\n"),
        s("page", "Page A4 avec marges", "Mise en page", "a4", "",
          "#set page(paper: \"a4\", margin: (x: 2.2cm, y: 2.5cm))\n"),
    ]
}

pub struct Store {
    dir: PathBuf,
}

/// Verrou commun : les enregistrements « lire, modifier, réécrire » des réglages et des comptes ne se chevauchent jamais.
pub(crate) static WRITE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

pub(crate) fn lock() -> std::sync::MutexGuard<'static, ()> {
    WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

fn write_atomic(path: &Path, content: &str) -> Result<()> {
    crate::fsx::write_atomic(path, content.as_bytes())?;
    Ok(())
}

impl Store {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self { dir: dir.into() }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn settings(&self) -> Settings {
        std::fs::read_to_string(self.dir.join("settings.json"))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_else(|| Settings { autosave: true, ..Default::default() })
    }

    pub fn save_settings(&self, s: &Settings) -> Result<()> {
        let _g = lock();
        write_atomic(&self.dir.join("settings.json"), &serde_json::to_string_pretty(s)?)
    }

    /// Lit, modifie puis réécrit les réglages sans qu'une autre écriture puisse s'intercaler.
    pub fn update_settings(&self, f: impl FnOnce(&mut Settings)) -> Result<Settings> {
        let _g = lock();
        let mut s = self.settings();
        f(&mut s);
        write_atomic(&self.dir.join("settings.json"), &serde_json::to_string_pretty(&s)?)?;
        Ok(s)
    }

    pub fn add_recent(&self, project: &str) -> Result<()> {
        self.update_settings(|s| {
            s.recent_projects.retain(|p| p != project);
            s.recent_projects.insert(0, project.to_string());
            s.recent_projects.truncate(12);
        })?;
        Ok(())
    }

    /// Change la liste des projets récents : chaque dossier est retiré, ou remplacé par sa nouvelle adresse.
    pub fn change_recent(&self, changes: &[(String, Option<String>)]) -> Result<Vec<String>> {
        let s = self.update_settings(|s| {
            for (old, new) in changes {
                match new {
                    Some(n) if !s.recent_projects.contains(n) => s.recent_projects.iter_mut().filter(|p| *p == old).for_each(|p| p.clone_from(n)),
                    _ => s.recent_projects.retain(|p| p != old),
                }
            }
        })?;
        Ok(s.recent_projects)
    }

    /// Projets récents, sans ceux dont le dossier a été supprimé. Un disque débranché (clé USB, réseau) n'est pas une
    /// suppression : ses projets restent dans la liste.
    pub fn living_recent(&self) -> Result<Vec<String>> {
        let list = self.settings().recent_projects;
        let gone = |p: &str| {
            let p = Path::new(p);
            !p.is_dir() && p.ancestors().last().is_some_and(|disk| disk.as_os_str().is_empty() || disk.exists())
        };
        let dead: Vec<_> = list.iter().filter(|p| gone(p)).map(|p| (p.clone(), None)).collect();
        if dead.is_empty() { Ok(list) } else { self.change_recent(&dead) }
    }

    /// Premier lancement : les snippets par défaut. Ensuite : ceux de l'utilisateur.
    pub fn snippets(&self) -> Vec<Snippet> {
        match std::fs::read_to_string(self.dir.join("snippets.json")) {
            Ok(s) => serde_json::from_str(&s).unwrap_or_else(|_| default_snippets()),
            Err(_) => default_snippets(),
        }
    }

    pub fn save_snippets(&self, list: &[Snippet]) -> Result<()> {
        write_atomic(&self.dir.join("snippets.json"), &serde_json::to_string_pretty(list)?)
    }

    // Repli pour le jeton quand le trousseau n'existe pas (Linux sans service de secrets).
    pub fn load_token_file(&self) -> Option<String> {
        std::fs::read_to_string(self.dir.join("github.token")).ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
    }

    pub fn save_token_file(&self, token: &str) -> Result<()> {
        crate::fsx::write_private(&self.dir.join("github.token"), token.as_bytes())?;
        Ok(())
    }

    /// Dernier profil GitHub connu, pour rester « connecté » quand il n'y a pas d'internet.
    pub fn load_user_cache(&self) -> Option<String> {
        std::fs::read_to_string(self.dir.join("github-user.json")).ok().filter(|s| !s.trim().is_empty())
    }

    /// Une chaîne vide efface le cache.
    pub fn save_user_cache(&self, json: &str) {
        let p = self.dir.join("github-user.json");
        if json.is_empty() {
            let _ = std::fs::remove_file(p);
        } else {
            let _ = write_atomic(&p, json);
        }
    }

    pub fn delete_token_file(&self) {
        let _ = std::fs::remove_file(self.dir.join("github.token"));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn snippets_roundtrip_and_defaults() {
        let d = tempfile::tempdir().unwrap();
        let s = Store::new(d.path());
        let mut list = s.snippets();
        assert!(list.iter().any(|x| x.prefix == "tbl"));
        list.push(Snippet {
            id: "x".into(), name: "Perso".into(), category: "Perso".into(),
            prefix: "p".into(), shortcut: "Ctrl+Alt+9".into(), body: "#lorem(5)".into(),
        });
        s.save_snippets(&list).unwrap();
        assert_eq!(Store::new(d.path()).snippets(), list);
    }

    #[test]
    fn corrupted_snippets_fall_back_to_defaults() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("snippets.json"), "{pas du json").unwrap();
        assert_eq!(Store::new(d.path()).snippets(), default_snippets());
    }

    #[test]
    fn recent_projects_are_deduplicated_and_capped() {
        let d = tempfile::tempdir().unwrap();
        let s = Store::new(d.path());
        for i in 0..20 {
            s.add_recent(&format!("/p/{i}")).unwrap();
        }
        s.add_recent("/p/5").unwrap();
        let r = s.settings().recent_projects;
        assert_eq!(r.len(), 12);
        assert_eq!(r[0], "/p/5");
        assert_eq!(r.iter().filter(|p| *p == "/p/5").count(), 1);
        assert!(s.settings().autosave);
    }

    #[test]
    fn deleted_projects_leave_the_recent_list_but_not_those_of_an_unplugged_disk() {
        let d = tempfile::tempdir().unwrap();
        let s = Store::new(d.path());
        let (here, gone) = (d.path().join("ici"), d.path().join("supprime"));
        std::fs::create_dir(&here).unwrap();
        std::fs::create_dir(&gone).unwrap();
        let name = |p: &Path| p.to_string_lossy().to_string();
        let mut want = vec![name(&here)];
        s.add_recent(&name(&here)).unwrap();
        if cfg!(windows) {
            // Une lettre de disque qui n'existe pas en ce moment.
            let free = ('D'..='Z').rev().find(|c| !Path::new(&format!("{c}:\\")).exists()).unwrap();
            want.insert(0, format!("{free}:\\cle-usb\\these"));
            s.add_recent(&want[0]).unwrap();
        }
        s.add_recent(&name(&gone)).unwrap();
        assert_eq!(s.living_recent().unwrap().len(), want.len() + 1, "rien ne part tant que le dossier est là");
        std::fs::remove_dir(&gone).unwrap();
        assert_eq!(s.living_recent().unwrap(), want);
        assert_eq!(Store::new(d.path()).settings().recent_projects, want, "et c'est retenu");
    }

    #[test]
    fn recent_projects_can_be_removed_or_moved() {
        let d = tempfile::tempdir().unwrap();
        let s = Store::new(d.path());
        for p in ["/c", "/b", "/a"] {
            s.add_recent(p).unwrap();
        }
        let ch = |a: &str, b: Option<&str>| (a.to_string(), b.map(String::from));
        assert_eq!(s.change_recent(&[ch("/b", Some("/b2"))]).unwrap(), ["/a", "/b2", "/c"], "déplacé : même place dans la liste");
        assert_eq!(s.change_recent(&[ch("/a", Some("/c"))]).unwrap(), ["/b2", "/c"], "jamais deux fois le même");
        assert_eq!(s.change_recent(&[ch("/inconnu", None), ch("/b2", None), ch("/c", None)]).unwrap(), Vec::<String>::new());
    }

    #[test]
    fn user_cache_roundtrip() {
        let d = tempfile::tempdir().unwrap();
        let s = Store::new(d.path());
        assert!(s.load_user_cache().is_none());
        s.save_user_cache("{\"login\":\"a\"}");
        assert_eq!(s.load_user_cache().as_deref(), Some("{\"login\":\"a\"}"));
        s.save_user_cache("");
        assert!(s.load_user_cache().is_none());
    }

    #[cfg(unix)]
    #[test]
    fn token_file_is_private() {
        use std::os::unix::fs::PermissionsExt;
        let d = tempfile::tempdir().unwrap();
        let s = Store::new(d.path());
        s.save_token_file("gho_abc").unwrap();
        assert_eq!(s.load_token_file().as_deref(), Some("gho_abc"));
        let mode = std::fs::metadata(d.path().join("github.token")).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
        s.delete_token_file();
        assert!(s.load_token_file().is_none());
    }
}
