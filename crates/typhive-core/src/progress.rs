//! Avancement d'un projet : chaque chapitre a un état (à écrire, en cours, à relire, fini) et, si on veut, un responsable.
//! Comme les corrections proposées, tout est dans de petits fichiers de `.typhive/avancement/` : ils voyagent avec les versions
//! Git et marchent hors ligne. Chacun n'écrit que dans SES fichiers (un par chapitre et par personne) et le choix le plus
//! récent compte : deux collègues qui changent le même chapitre en même temps ne créent jamais de conflit Git.
use crate::project::resolve;
use crate::{fsx, Error, Result};
use chrono::{DateTime, Duration, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

const DIR: &str = ".typhive/avancement";
const MAX_BYTES: u64 = 16 * 1024;
/// États possibles ; vide : le chapitre n'est plus suivi.
pub const STATES: [&str; 5] = ["", "todo", "doing", "review", "done"];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Step {
    /// Fichier du chapitre, chemin dans le projet.
    pub path: String,
    pub state: String,
    /// Responsable : identifiant GitHub, ou nom ; vide : personne.
    #[serde(default)]
    pub who: String,
    /// Qui a fait ce choix, et quand (ISO).
    #[serde(default)]
    pub by: String,
    #[serde(default)]
    pub at: String,
}

/// Pour la barre des couvertures : chapitres finis, sur les chapitres suivis.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Count {
    pub done: usize,
    pub total: usize,
}

/// Tous les choix enregistrés, y compris ceux qui ont été remplacés. Un fichier abîmé ne cache pas les autres.
fn all(root: &Path) -> Vec<(PathBuf, Step)> {
    let Ok(dir) = std::fs::read_dir(root.join(DIR)) else { return vec![] };
    dir.flatten()
        .filter(|e| e.path().extension().is_some_and(|x| x == "json") && e.metadata().is_ok_and(|m| m.is_file() && m.len() <= MAX_BYTES))
        .filter_map(|e| {
            let s: Step = serde_json::from_slice(&std::fs::read(e.path()).ok()?).ok()?;
            (STATES.contains(&s.state.as_str()) && resolve(root, &s.path).is_ok()).then_some((e.path(), s))
        })
        .collect()
}

/// Chapitres suivis, par ordre de chemin. Un fichier supprimé du projet n'est plus compté.
pub fn list(root: &Path) -> Vec<Step> {
    let mut v: Vec<Step> = all(root).into_iter().map(|x| x.1).collect();
    v.sort_by(|a, b| (&a.path, &b.at, &b.by).cmp(&(&b.path, &a.at, &a.by)));
    v.dedup_by(|later, kept| later.path == kept.path);
    v.retain(|s| !s.state.is_empty() && resolve(root, &s.path).is_ok_and(|p| p.is_file()));
    v
}

/// `None` : aucun chapitre n'est suivi dans ce projet.
pub fn count(root: &Path) -> Option<Count> {
    let l = list(root);
    (!l.is_empty()).then(|| Count { done: l.iter().filter(|s| s.state == "done").count(), total: l.len() })
}

fn write(path: &Path, s: &Step) -> Result<()> {
    let bytes = serde_json::to_vec_pretty(s).map_err(|e| Error::msg(e.to_string()))?;
    fsx::write_atomic(path, &bytes)?;
    Ok(())
}

/// Choisit l'état et le responsable d'un chapitre. `by` : la personne qui le fait.
pub fn set(root: &Path, path: &str, state: &str, who: &str, by: &str, now: DateTime<Utc>) -> Result<Vec<Step>> {
    if !STATES.contains(&state) {
        return Err(Error::msg("État inconnu."));
    }
    let (who, by) = (who.trim(), by.trim());
    if who.chars().count() > 100 || by.chars().count() > 100 {
        return Err(Error::msg("Nom trop long (100 caractères au plus)."));
    }
    let path = path.replace('\\', "/");
    if !resolve(root, &path)?.is_file() {
        return Err(Error::msg(format!("« {path} » n'existe pas")));
    }
    let known = all(root);
    // Toujours après le dernier choix, même si l'horloge d'un collègue est en avance.
    let last = known.iter().filter(|(_, s)| s.path == path).filter_map(|(_, s)| DateTime::parse_from_rfc3339(&s.at).ok()).max();
    let at = last.map(|l| l.with_timezone(&Utc) + Duration::milliseconds(1)).map_or(now, |l| l.max(now));
    let step = Step { path: path.clone(), state: state.into(), who: who.into(), by: by.into(), at: at.to_rfc3339_opts(SecondsFormat::Millis, true) };
    let file = known.into_iter().find(|(_, s)| s.path == path && s.by == by).map(|x| x.0).unwrap_or_else(|| {
        let name = crate::commons::fingerprint(format!("{by}\n{path}").as_bytes());
        (1..).map(|i| root.join(DIR).join(if i == 1 { format!("{name}.json") } else { format!("{name}-{i}.json") })).find(|p| !p.exists()).unwrap()
    });
    std::fs::create_dir_all(root.join(DIR))?;
    write(&file, &step)?;
    Ok(list(root))
}

/// Un fichier ou un dossier a été renommé : l'avancement le suit.
pub fn moved(root: &Path, old: &str, new: &str) {
    for (file, s) in all(root) {
        if let Some(path) = crate::commons::follow(&s.path, old, new) {
            let _ = write(&file, &Step { path, ..s });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project() -> tempfile::TempDir {
        let d = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(d.path().join("chap")).unwrap();
        for f in ["main.typ", "chap/a.typ", "chap/b.typ"] {
            std::fs::write(d.path().join(f), "x").unwrap();
        }
        d
    }
    fn t(s: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(s).unwrap().with_timezone(&Utc)
    }
    const NOW: &str = "2026-12-24T10:00:00Z";

    #[test]
    fn counts_followed_chapters_only() {
        let d = project();
        assert_eq!(count(d.path()), None);
        set(d.path(), "chap/a.typ", "done", "emma", "paul", t(NOW)).unwrap();
        let l = set(d.path(), "chap/b.typ", "doing", "", "paul", t(NOW)).unwrap();
        assert_eq!(l.iter().map(|s| (s.path.as_str(), s.state.as_str(), s.who.as_str())).collect::<Vec<_>>(), [("chap/a.typ", "done", "emma"), ("chap/b.typ", "doing", "")]);
        assert_eq!(count(d.path()), Some(Count { done: 1, total: 2 }));
        // Plus suivi, puis fichier supprimé.
        set(d.path(), "chap/b.typ", "", "", "paul", t(NOW)).unwrap();
        assert_eq!(count(d.path()), Some(Count { done: 1, total: 1 }));
        std::fs::remove_file(d.path().join("chap/a.typ")).unwrap();
        assert_eq!(count(d.path()), None);
    }

    #[test]
    fn the_latest_choice_wins_even_with_a_wrong_clock() {
        let d = project();
        set(d.path(), "main.typ", "doing", "emma", "emma", t("2027-06-01T00:00:00Z")).unwrap(); // horloge en avance
        let l = set(d.path(), "main.typ", "done", "emma", "paul", t(NOW)).unwrap();
        assert_eq!((l.len(), l[0].state.as_str(), l[0].by.as_str()), (1, "done", "paul"));
        set(d.path(), "main.typ", "review", "emma", "paul", t(NOW)).unwrap();
        assert_eq!(std::fs::read_dir(d.path().join(DIR)).unwrap().count(), 2, "un fichier par personne, pas un par clic");
        assert_eq!(list(d.path())[0].state, "review");
    }

    #[test]
    fn refuses_nonsense_and_ignores_damaged_files() {
        let d = project();
        assert!(set(d.path(), "main.typ", "peut-être", "", "a", t(NOW)).is_err());
        assert!(set(d.path(), "../x.typ", "done", "", "a", t(NOW)).is_err());
        assert!(set(d.path(), "absent.typ", "done", "", "a", t(NOW)).is_err());
        assert!(set(d.path(), "main.typ", "done", &"é".repeat(101), "a", t(NOW)).is_err());
        assert!(!d.path().join(DIR).exists(), "un refus n'écrit rien");
        set(d.path(), "main.typ", "done", "", "a", t(NOW)).unwrap();
        let dir = d.path().join(DIR);
        std::fs::write(dir.join("casse.json"), "<<<<<<< HEAD").unwrap();
        std::fs::write(dir.join("dehors.json"), r#"{"path":"../../secret.typ","state":"done"}"#).unwrap();
        std::fs::write(dir.join("etat.json"), r#"{"path":"chap/a.typ","state":"zzz"}"#).unwrap();
        assert_eq!(list(d.path()).len(), 1);
    }

    #[test]
    fn follows_renames_and_a_new_file_with_the_old_name_starts_fresh() {
        let d = project();
        set(d.path(), "chap/a.typ", "done", "emma", "paul", t(NOW)).unwrap();
        crate::project::rename(d.path(), "chap", "parties").unwrap();
        crate::project::rename(d.path(), "parties/a.typ", "parties/z.typ").unwrap();
        assert_eq!(list(d.path())[0].path, "parties/z.typ");
        std::fs::write(d.path().join("parties/a.typ"), "nouveau").unwrap();
        let l = set(d.path(), "parties/a.typ", "todo", "", "paul", t(NOW)).unwrap();
        assert_eq!(l.iter().map(|s| (s.path.as_str(), s.state.as_str())).collect::<Vec<_>>(), [("parties/a.typ", "todo"), ("parties/z.typ", "done")]);
        assert!(crate::project::list_shown(d.path()).unwrap().iter().all(|e| !e.path.contains("avancement")));
    }

    #[test]
    fn two_people_on_the_same_chapter_never_conflict_in_git() {
        let (a, hub, holder) = (project(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let git = |dir: &Path, args: &[&str]| {
            let o = std::process::Command::new("git").args(["-c", "user.name=T", "-c", "user.email=t@t"]).args(args).current_dir(dir).output().unwrap();
            assert!(o.status.success(), "{args:?} {}", String::from_utf8_lossy(&o.stderr));
        };
        git(hub.path(), &["init", "-q", "--bare", "-b", "main", "."]);
        git(a.path(), &["init", "-q", "-b", "main", "."]);
        git(a.path(), &["add", "-A"]);
        git(a.path(), &["commit", "-qm", "départ"]);
        git(a.path(), &["remote", "add", "origin", &hub.path().to_string_lossy()]);
        git(a.path(), &["push", "-q", "-u", "origin", "main"]);
        git(holder.path(), &["clone", "-q", &hub.path().to_string_lossy(), "copie"]);
        let b = holder.path().join("copie");
        set(a.path(), "chap/a.typ", "doing", "emma", "paul", t("2026-12-24T10:00:00Z")).unwrap();
        set(&b, "chap/a.typ", "done", "emma", "emma", t("2026-12-24T11:00:00Z")).unwrap();
        for dir in [a.path(), b.as_path()] {
            git(dir, &["add", "-A"]);
            git(dir, &["commit", "-qm", "avancement"]);
        }
        git(a.path(), &["push", "-q"]);
        git(&b, &["pull", "-q", "--no-rebase", "--no-edit"]);
        assert_eq!(list(&b)[0].state, "done");
    }
}
