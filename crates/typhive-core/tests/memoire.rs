//! Document that eats up the memory: stopped with a clear message, and Typhiv keeps working.
use std::collections::HashMap;
use typhive_core::engine::{CompileRequest, Engine};
use typhive_core::guard::{self, decide, Memory, Stage};

const MB: u64 = 1024 * 1024;
const GB: u64 = 1024 * MB;

#[test]
fn a_greedy_document_is_stopped_and_the_next_one_compiles() {
    // Low threshold so as not to fill the computer; read only once, before the first compilation of this test program.
    std::env::set_var("TYPHIVE_MEMOIRE_MO", "900");
    let d = tempfile::tempdir().unwrap();
    let root = d.path().to_string_lossy().into_owned();
    std::fs::write(d.path().join("main.typ"), "= Bonjour\n").unwrap();
    let engine = Engine::new();
    let run = |text: &str| engine.compile(&CompileRequest { root: root.clone(), main: "main.typ".into(), overlay: HashMap::from([("main.typ".to_string(), text.to_string())]) });
    assert!(run("= Bonjour").ok);
    let greedy = "= Titre\n\n#let a = (1,)\n#for i in range(40) { a = a + a }\n#a.len()";
    for round in 0..2 {
        let out = run(greedy);
        assert!(!out.ok);
        assert_eq!(out.diagnostics[0].message, guard::TOO_MUCH, "tour {round} : {:?}", out.diagnostics);
        assert_eq!((out.diagnostics[0].file.as_deref(), out.diagnostics[0].line), (Some("main.typ"), 4), "l'endroit est montré");
        assert_eq!(engine.check(&CompileRequest { root: root.clone(), main: "main.typ".into(), overlay: HashMap::from([("main.typ".into(), greedy.into())]) }).diagnostics[0].message, guard::TOO_MUCH);
        // Nothing remains of it: neither in memory, nor in the computations kept by Typst.
        let ours = guard::memory().unwrap().ours;
        assert!(ours < 700 * MB, "mémoire rendue : {} Mo", ours / MB);
        let fine = run("= Titre\n\n#let a = (1,)\n#for i in range(10) { a = a + a }\n#a.len()");
        assert!(fine.ok, "{:?}", fine.diagnostics);
    }
    // Also when the memory goes into functions calling each other.
    assert_eq!(run("#let g(n, x) = if n == 0 { x } else { g(n - 1, x + x) }\n#g(40, \"abcdefgh\").len()").diagnostics[0].message, guard::TOO_MUCH);
}

#[test]
fn an_ordinary_document_is_never_near_the_limit() {
    let m = |ours, total, free| Memory { ours, total, free };
    assert_eq!(decide(m(GB, 32 * GB, 20 * GB), None), None);
    assert_eq!(decide(m(2 * GB, 4 * GB, GB), None), None); // small computer
    assert_eq!(decide(m(GB, 32 * GB, 0), None), None); // the memory is taken by another program: not our fault
    assert_eq!(decide(m(10 * GB, 32 * GB, 12 * GB), None), Some(Stage::Stopping));
    assert_eq!(decide(m(10 * GB, 128 * GB, 90 * GB), None), Some(Stage::Stopping)); // never more than 8 GB, otherwise the stop comes too late
    assert_eq!(decide(m(23 * GB, 32 * GB, 6 * GB), None), Some(Stage::Restart));
    assert_eq!(decide(m(10 * GB, 32 * GB, GB / 2), None), Some(Stage::Restart)); // nothing free left
    // A single oversized request is refused before being made.
    assert!(guard::refuses(100 * GB, m(GB, 32 * GB, 20 * GB)) && !guard::refuses(2 * GB, m(GB, 32 * GB, 20 * GB)));
    let now = guard::memory().unwrap();
    assert!(now.ours > MB && now.total > GB && now.free <= now.total && now.ours < now.total, "{now:?}");
}

#[test]
fn after_a_restart_the_document_waits_for_a_change() {
    let (conf, d) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let root = d.path().to_string_lossy().into_owned();
    std::fs::write(d.path().join("main.typ"), "= Bonjour\n").unwrap();
    let mark = conf.path().join("document-arrete.txt");
    std::fs::write(&mark, &root).unwrap();
    assert_eq!(guard::init(conf.path(), |_| {}).as_deref(), Some(root.as_str()), "projet à rouvrir");
    let engine = Engine::new();
    let run = |overlay: HashMap<String, String>| engine.compile(&CompileRequest { root: root.clone(), main: "main.typ".into(), overlay });
    // The same text in an open tab (Windows line endings included) is not a change.
    for tab in [None, Some("= Bonjour\n"), Some("= Bonjour\r\n")] {
        let out = run(tab.map(|t| ("main.typ".to_string(), t.to_string())).into_iter().collect());
        assert!(!out.ok);
        assert_eq!(out.diagnostics[0].message, guard::PAUSED);
    }
    assert!(mark.exists());
    // Another project does not wait.
    let other = tempfile::tempdir().unwrap();
    std::fs::write(other.path().join("main.typ"), "= Autre\n").unwrap();
    assert!(engine.compile(&CompileRequest { root: other.path().to_string_lossy().into_owned(), main: "main.typ".into(), overlay: HashMap::new() }).ok);
    // "Try again" in another project does not wake this one.
    guard::retry(&other.path().to_string_lossy());
    assert!(!run(HashMap::new()).ok);
    // It is fixed: it starts again, and the mark is removed.
    assert!(run(HashMap::from([("main.typ".into(), "= Corrigé\n".into())])).ok);
    assert!(!mark.exists());
    assert!(run(HashMap::new()).ok);
    // Restarted again, then "Try again" without changing anything.
    std::fs::write(&mark, &root).unwrap();
    guard::init(conf.path(), |_| {});
    assert!(!run(HashMap::new()).ok);
    guard::retry(&root);
    assert!(run(HashMap::new()).ok && !mark.exists());
}
