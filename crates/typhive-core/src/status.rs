//! Label of a project: to write, draft, to review or done. Anyone who can modify the project can change it.
//! Like suggested corrections, it is kept in small files (`.typhive/etat/`): it travels with Git versions and
//! works offline. Each person only writes in THEIR file and the most recent choice counts: two colleagues changing it at the
//! same time never create a Git conflict. (The old per-chapter tracking, `.typhive/avancement/`, is no longer read or touched.)
use crate::{fsx, Error, Result};
use chrono::{DateTime, Duration, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use std::path::Path;

const DIR: &str = ".typhive/etat";
const MAX_BYTES: u64 = 16 * 1024;
/// Possible labels; empty: none.
pub const STATES: [&str; 5] = ["", "todo", "draft", "review", "done"];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Status {
    pub state: String,
    /// Who made this choice, and when (ISO).
    #[serde(default)]
    pub by: String,
    #[serde(default)]
    pub at: String,
}

/// Last choice, even if it removed the label. A damaged file does not hide the others.
fn last(root: &Path) -> Option<Status> {
    std::fs::read_dir(root.join(DIR)).ok()?.flatten()
        .filter(|e| e.path().extension().is_some_and(|x| x == "json") && e.metadata().is_ok_and(|m| m.is_file() && m.len() <= MAX_BYTES))
        .filter_map(|e| serde_json::from_slice::<Status>(&std::fs::read(e.path()).ok()?).ok())
        .filter(|s| STATES.contains(&s.state.as_str()) && DateTime::parse_from_rfc3339(&s.at).is_ok())
        .max_by(|a, b| (&a.at, &a.by).cmp(&(&b.at, &b.by)))
}

/// Project label; `None`: it has none.
pub fn get(root: &Path) -> Option<Status> {
    last(root).filter(|s| !s.state.is_empty())
}

/// Changes the label (empty `state`: removes it). `by`: the person doing it.
pub fn set(root: &Path, state: &str, by: &str, now: DateTime<Utc>) -> Result<Option<Status>> {
    if !STATES.contains(&state) {
        return Err(Error::msg("État inconnu."));
    }
    let by = by.trim();
    if by.chars().count() > 100 {
        return Err(Error::msg("Nom trop long (100 caractères au plus)."));
    }
    if !root.is_dir() {
        return Err(Error::msg("Ce dossier n'existe pas."));
    }
    // Always after the last choice, even if a colleague's clock is ahead.
    let before = last(root).and_then(|s| DateTime::parse_from_rfc3339(&s.at).ok());
    let at = before.map_or(now, |l| (l.with_timezone(&Utc) + Duration::milliseconds(1)).max(now));
    let s = Status { state: state.into(), by: by.into(), at: at.to_rfc3339_opts(SecondsFormat::Millis, true) };
    let dir = root.join(DIR);
    std::fs::create_dir_all(&dir)?;
    let bytes = serde_json::to_vec_pretty(&s).map_err(|e| Error::msg(e.to_string()))?;
    fsx::write_atomic(&dir.join(format!("{}.json", crate::commons::fingerprint(by.as_bytes()))), &bytes)?;
    Ok(get(root))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn t(s: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(s).unwrap().with_timezone(&Utc)
    }
    const NOW: &str = "2026-12-25T10:00:00Z";
    fn state(root: &Path) -> Option<String> {
        get(root).map(|s| s.state)
    }

    #[test]
    fn the_latest_choice_wins_whoever_made_it() {
        let d = tempfile::tempdir().unwrap();
        assert_eq!(get(d.path()), None);
        set(d.path(), "draft", "emma", t("2027-06-01T00:00:00Z")).unwrap(); // clock ahead
        let s = set(d.path(), "review", "paul", t(NOW)).unwrap().unwrap();
        assert_eq!((s.state.as_str(), s.by.as_str()), ("review", "paul"));
        set(d.path(), "done", "paul", t(NOW)).unwrap();
        assert_eq!(state(d.path()).as_deref(), Some("done"));
        assert_eq!(std::fs::read_dir(d.path().join(DIR)).unwrap().count(), 2, "un fichier par personne, pas un par clic");
        assert_eq!(set(d.path(), "", "emma", t(NOW)).unwrap(), None, "étiquette enlevée");
        assert!(crate::project::list_shown(d.path()).unwrap().is_empty(), "rien dans la liste des fichiers");
    }

    #[test]
    fn refuses_nonsense_and_ignores_damaged_files() {
        let d = tempfile::tempdir().unwrap();
        assert!(set(d.path(), "peut-être", "a", t(NOW)).is_err());
        assert!(set(d.path(), "done", &"é".repeat(101), t(NOW)).is_err());
        assert!(!d.path().join(DIR).exists(), "un refus n'écrit rien");
        assert!(set(&d.path().join("absent"), "done", "a", t(NOW)).is_err());
        set(d.path(), "done", "a", t(NOW)).unwrap();
        std::fs::write(d.path().join(DIR).join("casse.json"), "<<<<<<< HEAD").unwrap();
        std::fs::write(d.path().join(DIR).join("etat.json"), r#"{"state":"zzz","at":"2030-01-01T00:00:00Z"}"#).unwrap();
        std::fs::write(d.path().join(DIR).join("date.json"), r#"{"state":"todo","at":"zzz"}"#).unwrap();
        assert_eq!(state(d.path()).as_deref(), Some("done"));
    }

    #[test]
    fn two_people_at_the_same_time_never_conflict_in_git() {
        let (a, hub, holder) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let git = |dir: &Path, args: &[&str]| {
            let o = std::process::Command::new("git").args(["-c", "user.name=T", "-c", "user.email=t@t"]).args(args).current_dir(dir).output().unwrap();
            assert!(o.status.success(), "{args:?} {}", String::from_utf8_lossy(&o.stderr));
        };
        std::fs::write(a.path().join("main.typ"), "x").unwrap();
        git(hub.path(), &["init", "-q", "--bare", "-b", "main", "."]);
        git(a.path(), &["init", "-q", "-b", "main", "."]);
        git(a.path(), &["add", "-A"]);
        git(a.path(), &["commit", "-qm", "départ"]);
        git(a.path(), &["remote", "add", "origin", &hub.path().to_string_lossy()]);
        git(a.path(), &["push", "-q", "-u", "origin", "main"]);
        git(holder.path(), &["clone", "-q", &hub.path().to_string_lossy(), "copie"]);
        let b = holder.path().join("copie");
        set(a.path(), "draft", "paul", t("2026-12-25T10:00:00Z")).unwrap();
        set(&b, "done", "emma", t("2026-12-25T11:00:00Z")).unwrap();
        for dir in [a.path(), b.as_path()] {
            git(dir, &["add", "-A"]);
            git(dir, &["commit", "-qm", "étiquette"]);
        }
        git(a.path(), &["push", "-q"]);
        git(&b, &["pull", "-q", "--no-rebase", "--no-edit"]);
        assert_eq!(state(&b).as_deref(), Some("done"));
    }
}
