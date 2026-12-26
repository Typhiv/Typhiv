//! Large simulation of several people working on one Git project (as with GitHub, but with a local repository
//! playing the server). Several people write, save versions, synchronise, step on each other's
//! toes (conflicts), rename, delete, place tags… in a random but **reproducible**
//! order (fixed seed). It goes through the same functions as the application, in the same order
//! as the buttons ("Synchronise" = pull then push; conflict screen = `conflict_segments` then
//! `resolve_conflicts` or, if the file cannot be read as text, `resolve_with_side`).
//!
//! What must always hold:
//! - no conflict marker (`<<<<<<<`, `=======`, `>>>>>>>`) remains in a file after resolution;
//! - a pull never touches a file that is modified but not saved in a version yet;
//! - at the end, after everyone's last synchronisation, everyone has exactly the same files;
//! - no saved version is lost from the history; all shared tags reach everyone;
//! - in the "lossless" scenario (additions only, conflicts resolved with "Keep both"), each line
//!   written by someone is found at the end, once and only once.
//!
//! The short version runs with each `cargo test`. The long version (several seeds, more people,
//! hundreds of steps) is started by hand: `cargo test -p typhive-core --test simulation_git -- --ignored`.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Once;
use typhive_core::git::*;

static INIT: Once = Once::new();
fn isolate() {
    INIT.call_once(|| {
        let home = Box::leak(Box::new(tempfile::tempdir().unwrap()));
        std::env::set_var("HOME", home.path());
        std::env::set_var("GIT_CONFIG_GLOBAL", home.path().join("gitconfig"));
        std::env::set_var("GIT_CONFIG_NOSYSTEM", "1");
    });
}

/// Tiny pseudo-random generator (xorshift64*): no dependency, and a reproducible result.
struct Rng(u64);
impl Rng {
    fn new(seed: u64) -> Self {
        Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1)
    }
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n.max(1) as u64) as usize
    }
    fn chance(&mut self, percent: usize) -> bool {
        self.below(100) < percent
    }
}

/// Git run directly (for checks only, never to simulate a user action).
fn raw(dir: &Path, args: &[&str]) -> (bool, String) {
    let o = Command::new("git").arg("-C").arg(dir).args(args).output().unwrap();
    (o.status.success(), String::from_utf8_lossy(&o.stdout).into_owned() + &String::from_utf8_lossy(&o.stderr))
}

fn head(dir: &Path) -> String {
    let (ok, out) = raw(dir, &["rev-parse", "HEAD"]);
    assert!(ok, "{out}");
    out.trim().to_string()
}

struct Person {
    name: String,
    dir: PathBuf,
    git: Git,
}

/// Content of all the files of a working folder (without `.git`), paths with `/`.
fn snapshot(dir: &Path) -> BTreeMap<String, Vec<u8>> {
    let mut out = BTreeMap::new();
    for e in walkdir::WalkDir::new(dir).into_iter().filter_entry(|e| e.file_name() != ".git") {
        let e = e.unwrap();
        if e.file_type().is_file() {
            let rel = e.path().strip_prefix(dir).unwrap().to_string_lossy().replace('\\', "/");
            out.insert(rel, std::fs::read(e.path()).unwrap());
        }
    }
    out
}

fn marker_lines(text: &str) -> Vec<String> {
    text.lines()
        .filter(|l| l.starts_with("<<<<<<<") || l.starts_with(">>>>>>>") || l.starts_with("|||||||") || l.trim_end() == "=======")
        .map(str::to_string)
        .collect()
}

fn typ_files(dir: &Path) -> Vec<String> {
    snapshot(dir).into_keys().filter(|f| f.ends_with(".typ")).collect()
}

fn write(dir: &Path, rel: &str, content: &[u8]) {
    let p = dir.join(rel);
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, content).unwrap();
}

/// An "online" repository (bare repository) and `n` people each having a copy.
fn team(n: usize) -> (tempfile::TempDir, PathBuf, Vec<Person>) {
    isolate();
    let d = tempfile::tempdir().unwrap();
    let bare = d.path().join("en-ligne.git");
    let o = Command::new("git").args(["init", "--bare", "-b", "main"]).arg(&bare).output().unwrap();
    assert!(o.status.success());
    let names = ["Camille", "Dominique", "Élise", "Noé", "Yanis", "Zoé"];
    let mut people = vec![];
    for (i, name) in names.iter().take(n).enumerate() {
        let dir = d.path().join(format!("copie-{i}"));
        if i == 0 {
            std::fs::create_dir_all(&dir).unwrap();
            let g = Git::new(&dir);
            g.init().unwrap();
            g.set_identity(name, &format!("{i}@exemple.fr")).unwrap();
            g.set_remote(bare.to_str().unwrap()).unwrap();
            let mut main = String::from("#set page(width: 300pt, height: auto)\n= Rapport commun\n");
            for f in ["intro", "methode", "resultats"] {
                main.push_str(&format!("#include \"chapitres/{f}.typ\"\n"));
                let body: String = (1..=12).map(|k| format!("Ligne {k} du chapitre {f}.\n")).collect();
                write(&dir, &format!("chapitres/{f}.typ"), format!("== {f}\n{body}").as_bytes());
            }
            write(&dir, "main.typ", main.as_bytes());
            write(&dir, "images/schema.png", &binary(0, 0));
            g.stage_all().unwrap();
            g.commit("Premier jet", "").unwrap();
            g.push().unwrap();
            people.push(Person { name: name.to_string(), dir, git: g });
        } else {
            Git::clone_repo(bare.to_str().unwrap(), &dir, None).unwrap();
            let g = Git::new(&dir);
            g.set_identity(name, &format!("{i}@exemple.fr")).unwrap();
            people.push(Person { name: name.to_string(), dir, git: g });
        }
    }
    (d, bare, people)
}

/// "Image" content: not UTF-8 text (the conflict screen treats it as a binary file).
fn binary(who: usize, step: usize) -> Vec<u8> {
    let mut v = b"\x89PNG\r\n\x1a\n\0\xff\xfe".to_vec();
    v.extend_from_slice(format!("{who}-{step}").as_bytes());
    v.extend(std::iter::repeat(0xffu8).take(64));
    v
}

#[derive(Default, Debug)]
struct Stats {
    commits: usize,
    syncs: usize,
    pulls_refused_dirty: usize,
    conflicts_text: usize,
    conflicts_binary: usize,
    conflicts_without_markers: usize,
    renames: usize,
    deletions: usize,
    tags: usize,
    choices: BTreeMap<&'static str, usize>,
}

struct World {
    rng: Rng,
    people: Vec<Person>,
    /// "Lossless" scenario: only line additions, conflicts resolved by keeping both versions.
    lossless: bool,
    /// Unique lines written (lossless scenario): each must be found once at the end.
    tokens: Vec<String>,
    /// All versions saved by someone: none must disappear from the history.
    commits: BTreeSet<String>,
    tags: Vec<String>,
    /// Counter for always-new file names
    serial: usize,
    stats: Stats,
}

impl World {
    fn new(seed: u64, n: usize, lossless: bool) -> (tempfile::TempDir, PathBuf, World) {
        let (d, bare, people) = team(n);
        let first = head(&people[0].dir);
        let w = World {
            rng: Rng::new(seed),
            people,
            lossless,
            tokens: vec![],
            commits: BTreeSet::from([first]),
            tags: vec![],
            serial: 0,
            stats: Stats::default(),
        };
        (d, bare, w)
    }

    fn next_serial(&mut self) -> usize {
        self.serial += 1;
        self.serial
    }

    /// A change by person `p` (not saved in a version yet).
    fn edit(&mut self, p: usize, step: usize) {
        let dir = self.people[p].dir.clone();
        let files = typ_files(&dir);
        // Unique number (several changes may happen in the same step)
        let token = format!("⟪{}-{step}-{}⟫", self.people[p].name, self.tokens.len());
        let line = format!("Phrase de {} à l'étape {step} {token}", self.people[p].name);
        let r = self.rng.below(100);
        if self.lossless {
            if r < 8 {
                write(&dir, &format!("chapitres/nouveau-{p}-{step}-{}.typ", self.next_serial()), format!("{line}\n").as_bytes());
            } else {
                let f = files[self.rng.below(files.len())].clone();
                let text = std::fs::read_to_string(dir.join(&f)).unwrap();
                let mut lines: Vec<&str> = text.lines().collect();
                // Often at the end (the most common case, and the one causing the most conflicts), otherwise anywhere
                let at = if self.rng.chance(55) { lines.len() } else { self.rng.below(lines.len() + 1) };
                lines.insert(at, &line);
                write(&dir, &f, (lines.join("\n") + "\n").as_bytes());
            }
            self.tokens.push(token);
            return;
        }
        match r {
            0..=54 => {
                // Replace, insert or delete a line of a chapter
                // Most often in one of the initial chapters (if it still exists), towards the end: that is where people
                // collide.
                let common: Vec<&String> = files.iter().filter(|f| ["intro", "methode", "resultats"].iter().any(|c| f.ends_with(&format!("/{c}.typ")))).collect();
                let f = if !common.is_empty() && self.rng.chance(70) { common[self.rng.below(common.len())].clone() } else { files[self.rng.below(files.len())].clone() };
                let text = std::fs::read_to_string(dir.join(&f)).unwrap();
                let mut lines: Vec<String> = text.lines().map(str::to_string).collect();
                let at = if self.rng.chance(50) { lines.len().saturating_sub(1 + self.rng.below(2)) } else { self.rng.below(lines.len().max(1)) };
                match self.rng.below(3) {
                    0 if !lines.is_empty() => lines[at] = line,
                    1 if lines.len() > 3 => {
                        lines.remove(at);
                    }
                    _ => lines.insert(at.min(lines.len()), line),
                }
                write(&dir, &f, (lines.join("\n") + "\n").as_bytes());
            }
            55..=64 => write(&dir, &format!("chapitres/nouveau-{p}-{step}-{}.typ", self.next_serial()), format!("{line}\n").as_bytes()),
            65..=74 => {
                let imgs: Vec<String> = snapshot(&dir).into_keys().filter(|f| f.ends_with(".png")).collect();
                let target = if imgs.is_empty() || self.rng.chance(30) { format!("images/photo-{p}-{step}.png") } else { imgs[self.rng.below(imgs.len())].clone() };
                write(&dir, &target, &binary(p, step));
            }
            75..=84 => {
                // Delete a file (never main.typ)
                let all: Vec<String> = snapshot(&dir).into_keys().filter(|f| f != "main.typ").collect();
                if all.len() > 2 {
                    let f = &all[self.rng.below(all.len())];
                    std::fs::remove_file(dir.join(f)).unwrap();
                    self.stats.deletions += 1;
                }
            }
            _ => {
                // Rename a file (like the file manager; references are rewritten)
                let all: Vec<String> = snapshot(&dir).into_keys().filter(|f| f != "main.typ").collect();
                if !all.is_empty() {
                    let f = all[self.rng.below(all.len())].clone();
                    let ext = f.rsplit('.').next().unwrap().to_string();
                    let new = format!("{}/renomme-{p}-{step}-{}.{ext}", f.rsplit_once('/').map(|x| x.0).unwrap_or("."), self.next_serial());
                    let new = new.trim_start_matches("./").to_string();
                    typhive_core::project::rename(&dir, &f, &new).unwrap();
                    self.stats.renames += 1;
                }
            }
        }
    }

    /// "Save a version" (everything that changed).
    fn commit(&mut self, p: usize, step: usize) {
        let g = &self.people[p].git;
        if g.status().unwrap().files.is_empty() {
            return;
        }
        g.stage_all().unwrap();
        g.commit(&format!("Étape {step} de {}", self.people[p].name), "").unwrap();
        self.commits.insert(head(&self.people[p].dir));
        self.stats.commits += 1;
    }

    /// "Synchronise" button: pull, resolve conflicts if any, then push.
    fn sync(&mut self, p: usize) {
        self.stats.syncs += 1;
        let dir = self.people[p].dir.clone();
        let before = snapshot(&dir);
        let st = self.people[p].git.status().unwrap();
        assert!(!st.in_merge);
        // Files modified but not saved in a version yet: a pull must never touch them.
        let dirty: Vec<String> = st.files.iter().map(|f| f.path.clone()).collect();
        let outcome = self.people[p].git.pull();
        match outcome {
            Err(e) => {
                // Only acceptable refusal: Git protects files not saved yet. Nothing must have moved.
                assert!(!dirty.is_empty(), "récupération refusée sans fichier en cours : {e}");
                assert!(!self.people[p].git.in_merge(), "refus, mais fusion commencée : {e}");
                assert_eq!(snapshot(&dir), before, "un refus de récupération a modifié des fichiers : {e}");
                self.stats.pulls_refused_dirty += 1;
                return;
            }
            Ok(out) => {
                for f in &dirty {
                    let was = before.get(f.trim_end_matches('/'));
                    let now = std::fs::read(dir.join(f)).ok();
                    if let (Some(was), false) = (was, out.conflicts.contains(f)) {
                        assert_eq!(now.as_ref(), Some(was), "fichier en cours « {f} » modifié par une récupération");
                    }
                }
                if !out.conflicts.is_empty() {
                    self.resolve(p, &out.conflicts);
                }
            }
        }
        for f in typ_files(&dir) {
            let text = std::fs::read_to_string(dir.join(&f)).unwrap();
            assert!(marker_lines(&text).is_empty(), "marques de conflit restées dans {f} chez {} :\n{text}", self.people[p].name);
        }
        let g = &self.people[p].git;
        if g.status().unwrap().ahead > 0 {
            g.push().unwrap_or_else(|e| panic!("envoi refusé juste après une récupération : {e}"));
        }
    }

    /// Conflict screen: each file, then "Finish the merge".
    fn resolve(&mut self, p: usize, conflicts: &[String]) {
        let dir = self.people[p].dir.clone();
        let mut left: Vec<String> = conflicts.to_vec();
        let mut guard = 0;
        while let Some(path) = left.first().cloned() {
            guard += 1;
            assert!(guard < 200, "la résolution ne se termine pas : {left:?}");
            let g = &self.people[p].git;
            match g.conflict_segments(&path) {
                Err(_) => {
                    // Binary (or missing) file: the screen offers "My version" / "Remote version".
                    self.stats.conflicts_binary += 1;
                    let ours = self.lossless || self.rng.chance(50);
                    *self.stats.choices.entry(if ours { "binaire : la mienne" } else { "binaire : la leur" }).or_default() += 1;
                    g.resolve_with_side(&path, ours).unwrap_or_else(|e| panic!("« {} » sur {path} : {e}", if ours { "Ma version" } else { "Version distante" }));
                }
                Ok(segs) => {
                    let mut choices = vec![];
                    let mut expect: Vec<String> = vec![];
                    for s in &segs {
                        if let Segment::Conflict { ours, theirs, .. } = s {
                            let c = if self.lossless { 2 } else { self.rng.below(4) };
                            let (choice, name) = match c {
                                0 => (Choice::Ours, "la mienne"),
                                1 => (Choice::Theirs, "la leur"),
                                2 => (Choice::Both, "les deux"),
                                _ => {
                                    let text = format!("Texte réécrit à la main ⟪résolution-{p}-{}⟫\n", self.stats.conflicts_text);
                                    (Choice::Custom { text }, "réécrite")
                                }
                            };
                            match &choice {
                                Choice::Ours => expect.push(ours.clone()),
                                Choice::Theirs => expect.push(theirs.clone()),
                                Choice::Both => {
                                    expect.push(ours.clone());
                                    expect.push(theirs.clone());
                                }
                                Choice::Custom { text } => expect.push(text.clone()),
                            }
                            *self.stats.choices.entry(name).or_default() += 1;
                            choices.push(choice);
                        }
                    }
                    if choices.is_empty() {
                        self.stats.conflicts_without_markers += 1;
                    } else {
                        self.stats.conflicts_text += 1;
                    }
                    g.resolve_conflicts(&path, &choices).unwrap();
                    let text = std::fs::read_to_string(dir.join(&path)).unwrap();
                    assert!(marker_lines(&text).is_empty(), "{path} :\n{text}");
                    for e in expect {
                        assert!(text.contains(e.trim_end()), "le choix fait pour {path} n'est pas dans le résultat :\n{e}\n---\n{text}");
                    }
                }
            }
            let st = g.status().unwrap();
            left = st.files.iter().filter(|f| f.conflicted).map(|f| f.path.clone()).collect();
        }
        self.people[p].git.finish_merge(None).unwrap();
        assert!(!self.people[p].git.in_merge());
        self.commits.insert(head(&dir));
    }

    fn tag(&mut self, p: usize, step: usize) {
        let name = format!("v{step}-{}", self.people[p].name.to_lowercase().replace('é', "e"));
        let g = &self.people[p].git;
        g.create_tag(&name, "HEAD", Some("Étiquette de la simulation")).unwrap();
        // Like the application online: sent at once (even if the version is not online yet).
        if g.share_tag(&name, false).is_ok() {
            self.tags.push(name);
            self.stats.tags += 1;
        }
    }

    fn run(&mut self, steps: usize) {
        for step in 1..=steps {
            let p = self.rng.below(self.people.len());
            match self.rng.below(100) {
                0..=49 => {
                    self.edit(p, step);
                    if self.lossless || self.rng.chance(75) {
                        self.commit(p, step);
                    }
                }
                50..=89 => {
                    if self.lossless || self.rng.chance(80) {
                        self.commit(p, step);
                    }
                    self.sync(p);
                }
                90..=94 if !self.lossless => {
                    self.commit(p, step);
                    self.tag(p, step);
                }
                _ => {
                    // Several changes in a row before synchronising
                    for _ in 0..3 {
                        self.edit(p, step);
                    }
                    self.commit(p, step);
                }
            }
        }
        // End of the day: everyone saves what is left and synchronises, two full rounds.
        for _ in 0..2 {
            for p in 0..self.people.len() {
                self.commit(p, steps + 1);
                self.sync(p);
            }
        }
    }

    fn check_final(&self, bare: &Path) {
        let remote = {
            let (ok, out) = raw(bare, &["rev-parse", "main"]);
            assert!(ok, "{out}");
            out.trim().to_string()
        };
        let reference = snapshot(&self.people[0].dir);
        for p in &self.people {
            let st = p.git.status().unwrap();
            assert!(st.files.is_empty(), "{} a encore des fichiers non enregistrés : {:?}", p.name, st.files);
            assert_eq!((st.ahead, st.behind, st.in_merge), (0, 0, false), "{}", p.name);
            assert_eq!(head(&p.dir), remote, "{} n'a pas la même version que le dépôt en ligne", p.name);
            let snap = snapshot(&p.dir);
            assert_eq!(snap.keys().collect::<Vec<_>>(), reference.keys().collect::<Vec<_>>(), "{} : fichiers différents", p.name);
            assert!(snap == reference, "{} : contenu différent", p.name);
            for t in &self.tags {
                assert!(raw(&p.dir, &["rev-parse", "-q", "--verify", &format!("refs/tags/{t}")]).0, "{} n'a pas reçu l'étiquette {t}", p.name);
            }
            // The tag is visible in the list of versions (where the application displays it)
            if let Some(t) = self.tags.last() {
                assert!(p.git.log(100_000).unwrap().iter().any(|c| c.tags.contains(t)), "{} : étiquette {t} absente de l'historique affiché", p.name);
            }
        }
        // No version lost
        for c in &self.commits {
            let (ok, out) = raw(&self.people[0].dir, &["merge-base", "--is-ancestor", c, "HEAD"]);
            assert!(ok, "version {c} perdue de l'historique : {out}");
        }
        let shown = self.people[0].git.log(100_000).unwrap();
        assert!(shown.len() >= self.commits.len(), "historique affiché : {} versions, {} enregistrées", shown.len(), self.commits.len());
        assert!(shown.iter().all(|c| !c.unpushed));
        // Lossless scenario: each sentence written is there, once and only once.
        if self.lossless {
            let all: String = reference.iter().filter(|(k, _)| k.ends_with(".typ")).map(|(_, v)| String::from_utf8_lossy(v).into_owned()).collect::<Vec<_>>().join("\n");
            let mut missing = vec![];
            let mut doubled = vec![];
            for t in &self.tokens {
                match all.matches(t.as_str()).count() {
                    0 => missing.push(t.clone()),
                    1 => {}
                    _ => doubled.push(t.clone()),
                }
            }
            assert!(missing.is_empty(), "phrases perdues : {missing:?}");
            assert!(doubled.is_empty(), "phrases en double : {doubled:?}");
            // And the initial lines too
            for f in ["intro", "methode", "resultats"] {
                for k in 1..=12 {
                    assert_eq!(all.matches(&format!("Ligne {k} du chapitre {f}.")).count(), 1, "ligne {k} de {f}");
                }
            }
        }
    }
}

fn simulate(seed: u64, people: usize, steps: usize, lossless: bool) -> Stats {
    let (_d, bare, mut w) = World::new(seed, people, lossless);
    w.run(steps);
    w.check_final(&bare);
    eprintln!("graine {seed}, {people} personnes, {steps} étapes, sans perte = {lossless} : {:?}", w.stats);
    w.stats
}

#[test]
fn trois_personnes_sans_perte() {
    let s = simulate(1, 3, 36, true);
    assert!(s.conflicts_text > 0, "la simulation doit provoquer des conflits pour être utile : {s:?}");
}

#[test]
fn trois_personnes_dans_le_desordre() {
    let s = simulate(7, 3, 44, false);
    assert!(s.conflicts_text > 0 && s.renames > 0 && s.deletions > 0 && s.tags > 0, "{s:?}");
}

/// Long version: 16 simulations (8 seeds × lossless or not), 2 to 5 people, 200 steps each,
/// four at a time (Git is slow to start on Windows: allow half an hour to an hour).
#[test]
#[ignore]
fn simulation_longue() {
    let runs: Vec<(u64, bool)> = (100..108u64).flat_map(|s| [(s, true), (s, false)]).collect();
    let next = std::sync::atomic::AtomicUsize::new(0);
    let failures = std::sync::Mutex::new(vec![]);
    std::thread::scope(|scope| {
        for _ in 0..4 {
            scope.spawn(|| loop {
                let i = next.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                let Some(&(seed, lossless)) = runs.get(i) else { break };
                let people = 2 + (seed as usize % 4);
                if let Err(e) = std::panic::catch_unwind(|| simulate(seed, people, 200, lossless)) {
                    let msg = e.downcast_ref::<String>().cloned().or_else(|| e.downcast_ref::<&str>().map(|s| s.to_string())).unwrap_or_default();
                    failures.lock().unwrap().push(format!("graine {seed}, sans perte = {lossless} : {msg}"));
                }
            });
        }
    });
    let f = failures.into_inner().unwrap();
    assert!(f.is_empty(), "{}", f.join("\n\n"));
}

// ───────────── specific cases seen during the simulation ─────────────

/// Two people, with an image file: one deletes it, the other modifies it. The conflict screen offers
/// "My version" / "Remote version": both buttons must work, including when the chosen version
/// is… the deletion.
#[test]
fn image_supprimee_d_un_cote_modifiee_de_l_autre() {
    for (who_deletes, keep_ours) in [(0usize, true), (0, false), (1, true), (1, false)] {
        let (_d, bare, mut w) = World::new(3, 2, false);
        let (a, b) = (0usize, 1usize);
        let img = "images/schema.png";
        // a pushes the change first, b works on the old version then synchronises
        let deleter = if who_deletes == 0 { a } else { b };
        let editor = 1 - deleter;
        std::fs::remove_file(w.people[deleter].dir.join(img)).unwrap();
        write(&w.people[editor].dir, img, &binary(9, 9));
        w.commit(a, 1);
        w.sync(a);
        w.commit(b, 2);
        let out = w.people[b].git.pull().unwrap();
        assert_eq!(out.conflicts, vec![img.to_string()], "cas {who_deletes}/{keep_ours}");
        let g = &w.people[b].git;
        assert!(g.conflict_segments(img).is_err(), "une image se traite comme un fichier binaire");
        g.resolve_with_side(img, keep_ours).unwrap_or_else(|e| panic!("supprimé par {deleter}, garder la mienne = {keep_ours} : {e}"));
        g.finish_merge(None).unwrap();
        // b deleted and keeps their version → no more image; b modified and keeps their version → their image, etc.
        let b_deleted = deleter == b;
        let expect_present = if keep_ours { !b_deleted } else { b_deleted };
        assert_eq!(w.people[b].dir.join(img).exists(), expect_present, "supprimé par {deleter}, garder la mienne = {keep_ours}");
        if expect_present {
            assert_eq!(std::fs::read(w.people[b].dir.join(img)).unwrap(), binary(9, 9));
        }
        w.commits.insert(head(&w.people[b].dir));
        w.people[b].git.push().unwrap();
        w.sync(a);
        w.check_final(&bare);
    }
}

/// Same situation with a text file: the screen shows no conflicting area (the modified file is there,
/// whole). "Mark as resolved" keeps the text: nothing the other person wrote is lost.
#[test]
fn texte_supprime_d_un_cote_modifie_de_l_autre() {
    let (_d, bare, mut w) = World::new(4, 2, false);
    let f = "chapitres/methode.typ";
    std::fs::remove_file(w.people[0].dir.join(f)).unwrap();
    write(&w.people[1].dir, f, "== methode\nTexte réécrit par Dominique.\n".as_bytes());
    w.commit(0, 1);
    w.sync(0);
    w.commit(1, 2);
    let out = w.people[1].git.pull().unwrap();
    assert_eq!(out.conflicts, vec![f.to_string()]);
    let segs = w.people[1].git.conflict_segments(f).unwrap();
    assert!(segs.iter().all(|s| matches!(s, Segment::Text { .. })));
    w.people[1].git.resolve_conflicts(f, &[]).unwrap();
    w.people[1].git.finish_merge(None).unwrap();
    assert!(std::fs::read_to_string(w.people[1].dir.join(f)).unwrap().contains("Texte réécrit par Dominique."));
    w.commits.insert(head(&w.people[1].dir));
    w.people[1].git.push().unwrap();
    w.sync(0);
    w.check_final(&bare);
}
