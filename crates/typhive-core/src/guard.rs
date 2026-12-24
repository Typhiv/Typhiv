//! Protège l'ordinateur d'un document qui dévore la mémoire (tableau doublé quarante fois : 100 Go vus le 24.12.2026).
//! Un surveillant lit la mémoire de Typhiv pendant les compilations seulement :
//! 1. au-delà d'une part de la mémoire de l'ordinateur, la compilation s'arrête et devient une erreur claire
//!    (`typst_eval::STOP`, ajouté à notre copie de typst-eval, voir vendor/typst-eval/TYPHIV.md) ;
//! 2. si cela ne suffit pas (une seule opération démesurée), Typhiv note le projet et se relance ; le document n'est
//!    recompilé qu'après une modification, sinon il recommencerait aussitôt ;
//! 3. une seule demande plus grande que ce qui reste (`"a" * 100000000000`) est refusée avant d'être faite (`Careful`).

use std::alloc::{GlobalAlloc, Layout, System};
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::{Condvar, Mutex, MutexGuard, OnceLock};
use std::time::Duration;

/// Messages du moteur, traduits par `typst-errors.ts`.
pub const TOO_MUCH: &str = "document stopped: it was using too much memory (a table, a text or a function that keeps growing)";
pub const PAUSED: &str = "document not compiled: last time, it filled the memory and Typhiv had to restart. Change the passage at fault to try again";

const GB: u64 = 1024 * 1024 * 1024;
const EVERY: Duration = Duration::from_millis(40);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stage {
    /// La compilation est en train d'être arrêtée : c'est le moment d'enregistrer les textes, par prudence.
    Stopping,
    /// Rien n'y fait : le programme doit se relancer.
    Restart,
}

/// Mémoire en octets : celle de Typhiv, celle de l'ordinateur, celle qui reste libre.
#[derive(Debug, Clone, Copy)]
pub struct Memory {
    pub ours: u64,
    pub total: u64,
    pub free: u64,
}

/// Ce qu'il faut faire. `limit` : seuil imposé (tests), sinon 30 % de la mémoire de l'ordinateur, entre 2,5 et 8 Go.
pub fn decide(m: Memory, limit: Option<u64>) -> Option<Stage> {
    let soft = limit.unwrap_or_else(|| (m.total / 10 * 3).clamp(5 * GB / 2, 8 * GB));
    let hard = limit.map_or(m.total / 10 * 7, |l| l * 2).max(soft);
    if m.ours > hard || (m.ours > soft && m.free < m.total / 25) {
        Some(Stage::Restart)
    } else if m.ours > soft {
        Some(Stage::Stopping)
    } else {
        None
    }
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

type Hook = Box<dyn Fn(Stage) + Send + Sync>;
static HOOK: OnceLock<Hook> = OnceLock::new();
static MARK: OnceLock<PathBuf> = OnceLock::new();
/// Projets en cours de compilation (vide : le surveillant dort).
static ACTIVE: Mutex<Vec<String>> = Mutex::new(Vec::new());
static WAKE: Condvar = Condvar::new();
/// Projet arrêté au lancement précédent, et l'état de ses fichiers à sa première demande.
static ASLEEP: Mutex<Option<(String, Option<u64>)>> = Mutex::new(None);

/// Au démarrage : dossier des réglages, et ce qu'il faut faire à chaque étape (enregistrer, se relancer).
/// Renvoie le projet à rouvrir si Typhiv vient de se relancer à cause de lui.
pub fn init(dir: &Path, hook: impl Fn(Stage) + Send + Sync + 'static) -> Option<String> {
    let file = dir.join("document-arrete.txt");
    let root = std::fs::read_to_string(&file).ok();
    if let Some(r) = &root {
        *lock(&ASLEEP) = Some((r.clone(), None));
    }
    let just_now = std::fs::metadata(&file).and_then(|m| m.modified()).is_ok_and(|t| t.elapsed().is_ok_and(|d| d < Duration::from_secs(60)));
    let _ = MARK.set(file);
    let _ = HOOK.set(Box::new(hook));
    root.filter(|_| just_now)
}

/// Une seule demande qui dépasserait à elle seule la part de Typhiv.
pub fn refuses(size: u64, m: Memory) -> bool {
    m.ours.saturating_add(size) > (m.total / 10 * 7).max(5 * GB / 2)
}

/// Mémoire du programme. Les demandes ordinaires passent sans rien changer ; une demande énorme pendant une compilation, que
/// l'ordinateur ne peut pas satisfaire, ferait disparaître Typhiv d'un coup : elle est mise en attente, le temps de se relancer.
pub struct Careful;

const HUGE: usize = 256 * 1024 * 1024;

fn too_big(size: usize) -> bool {
    let Some(hook) = HOOK.get() else { return false };
    if !memory().is_some_and(|m| refuses(size as u64, m)) {
        return false;
    }
    let Some(root) = lock(&ACTIVE).last().cloned() else { return false };
    if let Some(f) = MARK.get() {
        let _ = std::fs::write(f, root);
    }
    crate::journal::log("INFO", "une seule opération demandait trop de mémoire : Typhiv se relance");
    hook(Stage::Restart);
    loop {
        std::thread::sleep(Duration::from_secs(1));
    }
}

// SAFETY : tout est confié à l'allocateur du système, avec les mêmes paramètres.
unsafe impl GlobalAlloc for Careful {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        if l.size() >= HUGE {
            too_big(l.size());
        }
        System.alloc(l)
    }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        System.dealloc(p, l)
    }
    unsafe fn alloc_zeroed(&self, l: Layout) -> *mut u8 {
        if l.size() >= HUGE {
            too_big(l.size());
        }
        System.alloc_zeroed(l)
    }
    unsafe fn realloc(&self, p: *mut u8, l: Layout, size: usize) -> *mut u8 {
        if size >= HUGE {
            too_big(size);
        }
        System.realloc(p, l, size)
    }
}

/// Tant que cette valeur existe, une compilation est surveillée.
pub struct Watch(String);

pub fn watch(root: &Path) -> Watch {
    static THREAD: OnceLock<()> = OnceLock::new();
    THREAD.get_or_init(|| {
        let _ = std::thread::Builder::new().name("memoire".into()).spawn(patrol);
    });
    let name = root.to_string_lossy().into_owned();
    let mut a = lock(&ACTIVE);
    if a.is_empty() {
        typst_eval::STOP.store(false, Ordering::Relaxed);
    }
    a.push(name.clone());
    WAKE.notify_all();
    Watch(name)
}

impl Watch {
    pub fn stopped(&self) -> bool {
        typst_eval::STOP.load(Ordering::Relaxed)
    }
}

impl Drop for Watch {
    fn drop(&mut self) {
        let mut a = lock(&ACTIVE);
        if let Some(i) = a.iter().position(|r| *r == self.0) {
            a.remove(i);
        }
        if a.is_empty() {
            typst_eval::STOP.store(false, Ordering::Relaxed);
        }
    }
}

fn patrol() {
    let limit = std::env::var("TYPHIVE_MEMOIRE_MO").ok().and_then(|s| s.parse::<u64>().ok()).map(|mb| mb * 1024 * 1024);
    loop {
        {
            let mut a = lock(&ACTIVE);
            while a.is_empty() {
                a = WAKE.wait(a).unwrap_or_else(|e| e.into_inner());
            }
        }
        std::thread::sleep(EVERY);
        let Some(stage) = memory().and_then(|m| decide(m, limit)) else { continue };
        // Vérifié sous le verrou : la compilation a pu se terminer à l'instant.
        let first = {
            let a = lock(&ACTIVE);
            let Some(root) = a.last() else { continue };
            if stage == Stage::Restart {
                if let Some(f) = MARK.get() {
                    let _ = std::fs::write(f, root);
                }
            }
            !typst_eval::STOP.swap(true, Ordering::Relaxed)
        };
        if first {
            crate::journal::log("INFO", "compilation arrêtée : elle utilisait trop de mémoire");
            tell(Stage::Stopping);
        }
        if stage == Stage::Restart {
            if let Some(h) = HOOK.get() {
                crate::journal::log("INFO", "la mémoire monte encore : Typhiv se relance");
                h(Stage::Restart);
                return;
            }
        }
    }
}

fn tell(s: Stage) {
    if let Some(h) = HOOK.get() {
        h(s);
    }
}

/// Le document de ce projet a fait relancer Typhiv et rien n'a changé depuis : ne pas le recompiler.
pub fn asleep(root: &str, overlay: &HashMap<String, String>) -> bool {
    let mut z = lock(&ASLEEP);
    let Some((who, seen)) = z.as_mut() else { return false };
    if who != root {
        return false;
    }
    let now = fingerprint(Path::new(root), overlay);
    if *seen.get_or_insert(now) == now {
        return true;
    }
    *z = None;
    if let Some(f) = MARK.get() {
        let _ = std::fs::remove_file(f);
    }
    false
}

/// « Réessayer » : l'utilisateur redemande lui-même la compilation (il a pu corriger un fichier de données).
pub fn retry(root: &str) {
    let mut z = lock(&ASLEEP);
    if z.as_ref().is_some_and(|(who, _)| who == root) {
        *z = None;
        if let Some(f) = MARK.get() {
            let _ = std::fs::remove_file(f);
        }
    }
}

fn fingerprint(root: &Path, overlay: &HashMap<String, String>) -> u64 {
    let mut h = std::collections::hash_map::DefaultHasher::new();
    // Un onglet ouvert mais pas modifié n'est pas un changement.
    let same = |f: &str, text: &str| std::fs::read_to_string(root.join(f)).is_ok_and(|d| d.replace("\r\n", "\n") == text.replace("\r\n", "\n"));
    let mut open: Vec<_> = overlay.iter().filter(|(f, text)| !same(f, text)).collect();
    open.sort();
    open.hash(&mut h);
    let mut files: Vec<_> = walkdir::WalkDir::new(root)
        .into_iter()
        .filter_entry(|e| e.depth() == 0 || !e.file_name().to_string_lossy().starts_with('.'))
        .flatten()
        .filter(|e| e.path().extension().is_some_and(|x| x == "typ"))
        .filter_map(|e| e.metadata().ok().map(|m| (e.path().to_path_buf(), m.len(), m.modified().ok())))
        .collect();
    files.sort();
    files.hash(&mut h);
    h.finish()
}

#[cfg(windows)]
pub fn memory() -> Option<Memory> {
    use std::ffi::c_void;
    #[repr(C)]
    #[derive(Default)]
    struct Counters {
        cb: u32,
        faults: u32,
        /// Pics, mémoire présente, quotas, fichier d'échange, puis mémoire privée (le dernier).
        sizes: [usize; 9],
    }
    #[repr(C)]
    #[derive(Default)]
    struct Status {
        length: u32,
        load: u32,
        total: u64,
        free: u64,
        rest: [u64; 5],
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> *mut c_void;
        fn K32GetProcessMemoryInfo(process: *mut c_void, counters: *mut Counters, size: u32) -> i32;
        fn GlobalMemoryStatusEx(status: *mut Status) -> i32;
    }
    let mut c = Counters { cb: std::mem::size_of::<Counters>() as u32, ..Default::default() };
    let mut s = Status { length: std::mem::size_of::<Status>() as u32, ..Default::default() };
    // SAFETY : les deux structures ont la forme demandée par Windows (PROCESS_MEMORY_COUNTERS_EX, MEMORYSTATUSEX) et leur taille est donnée.
    let ok = unsafe { K32GetProcessMemoryInfo(GetCurrentProcess(), &mut c, c.cb) != 0 && GlobalMemoryStatusEx(&mut s) != 0 };
    ok.then(|| Memory { ours: c.sizes[8] as u64, total: s.total, free: s.free })
}

#[cfg(any(target_os = "linux", target_os = "android"))]
pub fn memory() -> Option<Memory> {
    let read = |file: &str, names: &[&str]| -> Option<u64> {
        let text = std::fs::read_to_string(file).ok()?;
        let kb = text.lines().filter_map(|l| l.split_once(':')).filter(|(k, _)| names.contains(k));
        Some(kb.filter_map(|(_, v)| v.split_whitespace().next()?.parse::<u64>().ok()).sum::<u64>() * 1024)
    };
    Some(Memory { ours: read("/proc/self/status", &["VmRSS", "VmSwap"])?, total: read("/proc/meminfo", &["MemTotal"])?, free: read("/proc/meminfo", &["MemAvailable"])? })
}

/// Mac : la mémoire libre n'y a pas de sens simple (tout est mis en cache) ; seule compte la part prise par Typhiv.
#[cfg(target_os = "macos")]
pub fn memory() -> Option<Memory> {
    use std::ffi::{c_char, c_int, c_void};
    extern "C" {
        fn proc_pidinfo(pid: c_int, flavor: c_int, arg: u64, buffer: *mut c_void, size: c_int) -> c_int;
        fn sysctlbyname(name: *const c_char, old: *mut c_void, len: *mut usize, new: *mut c_void, newlen: usize) -> c_int;
    }
    const PROC_PIDTASKINFO: c_int = 4;
    let mut task = [0u64; 12]; // struct proc_taskinfo : 96 octets, mémoire présente en deuxième
    let mut total = 0u64;
    let mut len = std::mem::size_of::<u64>();
    // SAFETY : tampons à nous, avec leur vraie taille ; le nom se termine par un zéro.
    let ok = unsafe {
        proc_pidinfo(std::process::id() as c_int, PROC_PIDTASKINFO, 0, task.as_mut_ptr().cast(), 96) == 96
            && sysctlbyname(b"hw.memsize\0".as_ptr().cast(), (&mut total as *mut u64).cast(), &mut len, std::ptr::null_mut(), 0) == 0
    };
    ok.then_some(Memory { ours: task[1], total, free: total })
}

#[cfg(not(any(windows, target_os = "linux", target_os = "android", target_os = "macos")))]
pub fn memory() -> Option<Memory> {
    None
}
