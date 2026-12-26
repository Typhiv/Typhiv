//! Storage of the user's settings and snippets (application configuration folder),
//! and fallback storage of the token if the system keyring is not available.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::Result;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Snippet {
    pub id: String,
    pub name: String,
    pub category: String,
    /// Text to type then Tab to insert (e.g. "tbl")
    #[serde(default)]
    pub prefix: String,
    /// Global keyboard shortcut, e.g. "Ctrl+Alt+1"
    #[serde(default)]
    pub shortcut: String,
    pub body: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct Settings {
    /// Public client ID of the GitHub OAuth App (Device Flow enabled)
    #[serde(default)]
    pub github_client_id: Option<String>,
    #[serde(default)]
    pub recent_projects: Vec<String>,
    #[serde(default = "yes")]
    pub autosave: bool,
    /// Automatic Git synchronisation (pull then push) every N minutes; 0 = disabled.
    #[serde(default)]
    pub auto_sync_minutes: u32,
    /// Preferences managed by the interface (language, shortcuts, code templates…), kept as is.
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

/// Shared lock: the "read, modify, rewrite" saves of settings and accounts never overlap.
pub(crate) static WRITE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

pub(crate) fn lock() -> std::sync::MutexGuard<'static, ()> {
    WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// Age from which the spare copy of the settings and snippets is made again.
const SPARE_AGE: std::time::Duration = std::time::Duration::from_secs(3600);

/// "settings.json" → "settings.json.copie": last known good version, used if the file is damaged.
fn spare(path: &Path) -> PathBuf {
    path.with_extension("json.copie")
}

/// Reads a file of ours. `None`: never written, or damaged without a spare copy. An error means that the file exists but
/// cannot be read right now: nothing must be written over it.
fn load<T: serde::de::DeserializeOwned>(path: &Path) -> Result<Option<T>> {
    let Some(text) = crate::fsx::read_kept(path)? else { return Ok(None) };
    if let Ok(v) = serde_json::from_str(&text) {
        return Ok(Some(v));
    }
    // Damaged: kept aside for whoever would like to look at it.
    let _ = std::fs::write(path.with_extension("json.abime"), &text);
    Ok(crate::fsx::read_kept(&spare(path))?.and_then(|t| serde_json::from_str(&t).ok()))
}

/// Writes a file of ours, after having put the previous good version aside (once an hour at most).
fn save<T: Serialize + serde::de::DeserializeOwned>(path: &Path, v: &T) -> Result<()> {
    let copy = spare(path);
    let recent = std::fs::metadata(&copy).and_then(|m| m.modified()).is_ok_and(|t| t.elapsed().is_ok_and(|age| age < SPARE_AGE));
    if !recent {
        if let Some(t) = crate::fsx::read_kept(path)?.filter(|t| serde_json::from_str::<T>(t).is_ok()) {
            let _ = write_atomic(&copy, &t);
        }
    }
    write_atomic(path, &serde_json::to_string_pretty(v)?)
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
        self.read_settings().unwrap_or_else(|_| Settings { autosave: true, ..Default::default() })
    }

    fn read_settings(&self) -> Result<Settings> {
        Ok(load(&self.dir.join("settings.json"))?.unwrap_or_else(|| Settings { autosave: true, ..Default::default() }))
    }

    pub fn save_settings(&self, s: &Settings) -> Result<()> {
        let _g = lock();
        save(&self.dir.join("settings.json"), s)
    }

    /// Reads, modifies then rewrites the settings without another write being able to slip in.
    pub fn update_settings(&self, f: impl FnOnce(&mut Settings)) -> Result<Settings> {
        let _g = lock();
        let mut s = self.read_settings()?;
        f(&mut s);
        save(&self.dir.join("settings.json"), &s)?;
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

    /// Changes the list of recent projects: each folder is removed, or replaced by its new address.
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

    /// Recent projects, without those whose folder was deleted. An unplugged disk (USB stick, network) is not a
    /// deletion: its projects stay in the list.
    pub fn living_recent(&self) -> Result<Vec<String>> {
        let list = self.settings().recent_projects;
        let gone = |p: &str| {
            let p = Path::new(p);
            !p.is_dir() && p.ancestors().last().is_some_and(|disk| disk.as_os_str().is_empty() || disk.exists())
        };
        let dead: Vec<_> = list.iter().filter(|p| gone(p)).map(|p| (p.clone(), None)).collect();
        if dead.is_empty() { Ok(list) } else { self.change_recent(&dead) }
    }

    /// First launch: the default snippets. Afterwards: the user's own.
    pub fn snippets(&self) -> Vec<Snippet> {
        load(&self.dir.join("snippets.json")).ok().flatten().unwrap_or_else(default_snippets)
    }

    pub fn save_snippets(&self, list: &[Snippet]) -> Result<()> {
        let _g = lock();
        save(&self.dir.join("snippets.json"), &list.to_vec())
    }

    // Fallback for the token when there is no keyring (Linux without a secret service).
    pub fn load_token_file(&self) -> Option<String> {
        std::fs::read_to_string(self.dir.join("github.token")).ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
    }

    pub fn save_token_file(&self, token: &str) -> Result<()> {
        crate::fsx::write_private(&self.dir.join("github.token"), token.as_bytes())?;
        Ok(())
    }

    /// Last known GitHub profile, to stay "signed in" when there is no internet.
    pub fn load_user_cache(&self) -> Option<String> {
        std::fs::read_to_string(self.dir.join("github-user.json")).ok().filter(|s| !s.trim().is_empty())
    }

    /// An empty string clears the cache.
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

    /// Damaged settings (power cut, disk error): the last good version comes back, instead of empty settings saved over everything.
    #[test]
    fn damaged_settings_come_back_from_the_spare_copy() {
        let d = tempfile::tempdir().unwrap();
        let s = Store::new(d.path());
        s.add_recent("/these").unwrap();
        s.update_settings(|x| { x.prefs.insert("lang".into(), "de".into()); }).unwrap();
        for damaged in ["", "{\"recent_projects\": [\"/the", "\0\0\0\0", "{\"autosave\": \"oui\"}"] {
            std::fs::write(d.path().join("settings.json"), damaged).unwrap();
            assert_eq!(s.settings().recent_projects, ["/these"], "{damaged:?}");
            assert_eq!(s.add_recent("/autre").map(|_| s.settings().recent_projects).unwrap(), ["/autre", "/these"], "{damaged:?}");
        }
        assert!(d.path().join("settings.json.abime").exists());
        let mut l = default_snippets();
        l[0].name = "Le mien".into();
        s.save_snippets(&l).unwrap();
        s.save_snippets(&l).unwrap();
        std::fs::write(d.path().join("snippets.json"), "[{").unwrap();
        assert_eq!(s.snippets(), l);
    }

    /// Settings that cannot be read right now (here: a folder in their place): refused, never replaced with empty settings.
    #[test]
    fn unreadable_settings_are_never_overwritten() {
        let d = tempfile::tempdir().unwrap();
        let at = d.path().join("settings.json");
        std::fs::create_dir(&at).unwrap();
        assert!(Store::new(d.path()).add_recent("/p").is_err());
        assert!(at.is_dir());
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
            // A drive letter that does not exist right now.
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
