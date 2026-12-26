//! Engine functions that had no test yet (inventory of December 2026): hover help, go to
//! definition, escaping names in Typst code, references rewritten after a renaming, creating
//! files, project functions offered to the AI, model lists of the AI services, bibliography, project
//! fonts, settings, cached snippet catalogue, `.git` folder received in a zip.

use std::collections::HashMap;
use std::path::Path;
use typhive_core::engine::{CompileRequest, Engine};
use typhive_core::project;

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
}

fn write(root: &Path, rel: &str, c: &str) {
    let p = root.join(rel);
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, c).unwrap();
}

fn compile(root: &Path, main: &str) -> typhive_core::engine::CompileOutput {
    Engine::new().compile(&CompileRequest { root: root.to_string_lossy().into(), main: main.into(), overlay: HashMap::new() })
}

fn errors(out: &typhive_core::engine::CompileOutput) -> Vec<String> {
    out.diagnostics.iter().filter(|d| d.severity == "error").map(|d| format!("{}:{} {}", d.file.clone().unwrap_or_default(), d.line, d.message)).collect()
}

// ───────────── hover help and "go to definition" ─────────────

#[test]
fn survol_et_definition() {
    let d = tempfile::tempdir().unwrap();
    let r = d.path();
    write(r, "outils.typ", "/// Met le texte dans un cadre.\n#let encadre(corps) = box(stroke: 1pt, corps)\n#let auteur = \"Camille\"\n");
    write(r, "chapitre.typ", "== Chapitre\nTexte.\n");
    write(
        r,
        "main.typ",
        "#import \"outils.typ\": encadre, auteur\n#set page(width: 200pt, height: auto)\n#let total = 40 + 2\n= Titre\n#encadre[Bonjour] #auteur\n#total\n#include \"chapitre.typ\"\n",
    );
    let e = Engine::new();
    let root = r.to_string_lossy().to_string();
    // Nothing until the project has been compiled once
    assert!(e.definition(&root, "main.typ", 5, 3).is_none());
    let out = e.compile(&CompileRequest { root: root.clone(), main: "main.typ".into(), overlay: HashMap::new() });
    assert!(out.ok, "{:?}", out.diagnostics);

    // Function defined in another file → that file, on the right line
    let t = e.definition(&root, "main.typ", 5, 3).expect("définition de encadre");
    assert_eq!((t.kind, t.file.as_deref(), t.line), ("file", Some("outils.typ"), 2));
    // Variable defined higher up in the same file
    let t = e.definition(&root, "main.typ", 6, 3).expect("définition de total");
    assert_eq!((t.file.as_deref(), t.line), (Some("main.typ"), 3));
    // Included file → that file
    let t = e.definition(&root, "main.typ", 7, 13).expect("fichier inclus");
    assert_eq!(t.file.as_deref(), Some("chapitre.typ"));
    // Native Typst function (`page`): nothing (no file to open)
    assert!(e.definition(&root, "main.typ", 2, 7).is_none());

    // Hover: the value of a computed variable
    let (_, text) = e.hover(&root, "main.typ", 6, 3).expect("survol de total");
    assert!(text.contains("42"), "{text}");
    // Hovering a project function: its comment
    let h = e.hover(&root, "main.typ", 5, 3);
    assert!(h.as_ref().is_some_and(|(_, t)| t.contains("cadre")), "{h:?}");

    // Impossible positions or unknown files: never a crash, simply nothing
    for (f, l, c) in [("main.typ", 999, 1), ("main.typ", 1, 999), ("main.typ", 0, 0), ("absent.typ", 1, 1), ("../dehors.typ", 1, 1), ("", 1, 1)] {
        assert!(e.definition(&root, f, l, c).is_none(), "{f}:{l}:{c}");
        let _ = e.hover(&root, f, l, c);
        let _ = e.jump_to_preview(&root, f, l, c);
    }
    assert!(e.hover("C:/projet/inconnu", "main.typ", 1, 1).is_none());
}

/// Hover and definition at **all** the positions of a varied document: none must crash.
#[test]
fn survol_partout_sans_plantage() {
    let d = tempfile::tempdir().unwrap();
    let r = d.path();
    let src = "#set page(width: 220pt, height: auto)\n#let f(x, y: 2) = x * y\n#let pts = (1, 2, 3)\n#set heading(numbering: \"1.\")\n= Titre <t>\nVoir @t. $ sum_(i=1)^n i = f(3) $\n#for p in pts [- #p]\n#table(columns: 2, [a], [b])\n// commentaire\n#{ let z = \"é\"; z }\n#link(\"https://typst.app\")[lien]\n";
    write(r, "main.typ", src);
    let e = Engine::new();
    let root = r.to_string_lossy().to_string();
    let out = e.compile(&CompileRequest { root: root.clone(), main: "main.typ".into(), overlay: HashMap::new() });
    assert!(out.ok, "{:?}", out.diagnostics);
    let mut found = 0;
    for (i, line) in src.lines().enumerate() {
        for c in 1..=line.chars().count() + 1 {
            if e.hover(&root, "main.typ", i + 1, c).is_some() {
                found += 1;
            }
            let _ = e.definition(&root, "main.typ", i + 1, c);
            let _ = e.jump_to_preview(&root, "main.typ", i + 1, c);
        }
    }
    assert!(found > 10, "le survol devrait trouver quelque chose à plusieurs endroits ({found})");
}

// ───────────── escaping names in Typst code ─────────────

const TRICKY: &[&str] = &[
    "\\", "\"", "#", "$", "@", "*", "_", "`", "<", ">", "[", "]", "{", "}", "(", ")", "~", "/", "//", "/*", "*/", "=", "- ", "+ ",
    "1. ", "2) ", "-- ", "...", "'", "é", "中", "😀", " ", "\n", "\t", "\r\n", "a", "Rapport", "http://x.fr", "\\u{41}", "#panic(\"x\")",
    ";", ":", "%", "&", "^", "|", "!", "?", ",", ".", "-?", "--- ", "= ", "/ terme: ",
];

fn random_text(rng: &mut Rng) -> String {
    (0..rng.below(7)).map(|_| TRICKY[rng.below(TRICKY.len())]).collect()
}

/// What a string must become once escaped then read back by Typst: identical, except line breaks
/// and tabs, replaced with spaces.
fn expected_codepoints(s: &str) -> Vec<u32> {
    s.chars().map(|c| if matches!(c, '\n' | '\r' | '\t') { ' ' as u32 } else { c as u32 }).collect()
}

#[test]
fn chaines_protegees_relues_a_l_identique_par_typst() {
    let mut rng = Rng::new(11);
    let mut doc = String::from("#set page(width: 200pt, height: auto)\n");
    let mut cases = vec![];
    for i in 0..400 {
        let s = if i < TRICKY.len() { TRICKY[i].to_string() } else { random_text(&mut rng) };
        let cps: Vec<String> = expected_codepoints(&s).iter().map(|c| c.to_string()).collect();
        doc.push_str(&format!(
            "#assert.eq(\"{}\".codepoints().map(str.to-unicode), ({}{}))\n",
            project::typst_string_escape(&s),
            cps.join(", "),
            if cps.is_empty() { "" } else { "," }
        ));
        cases.push(s);
    }
    doc.push_str("Fin.\n");
    let d = tempfile::tempdir().unwrap();
    write(d.path(), "main.typ", &doc);
    let out = compile(d.path(), "main.typ");
    let errs = errors(&out);
    let lines: Vec<&str> = doc.lines().collect();
    let shown: Vec<String> = out.diagnostics.iter().filter(|x| x.severity == "error").take(5).map(|x| format!("{} → {}", lines.get(x.line - 1).unwrap_or(&""), x.message)).collect();
    assert!(errs.is_empty(), "{}", shown.join("\n"));
}

/// A name placed in a template's text (`{{name}}`) or in a new project's title must never become
/// code, a heading, a list, a formula, a reference, bold… wherever it lands.
#[test]
fn textes_proteges_ne_deviennent_jamais_du_code_ni_de_la_mise_en_forme() {
    let mut rng = Rng::new(12);
    let mut doc = String::from(
        "#set page(width: 300pt, height: auto)\n\
         #show heading: it => panic(\"titre créé par le texte\")\n\
         #show list: it => panic(\"liste créée par le texte\")\n\
         #show enum: it => panic(\"liste numérotée créée par le texte\")\n\
         #show terms: it => panic(\"définition créée par le texte\")\n\
         #show math.equation: it => panic(\"formule créée par le texte\")\n\
         #show ref: it => panic(\"référence créée par le texte\")\n\
         #show strong: it => panic(\"gras créé par le texte\")\n\
         #show emph: it => panic(\"italique créé par le texte\")\n\
         #show raw: it => panic(\"code créé par le texte\")\n\
         #show link: it => panic(\"lien créé par le texte\")\n",
    );
    for i in 0..400 {
        let s = if i < TRICKY.len() { TRICKY[i].to_string() } else { random_text(&mut rng) };
        let m = project::typst_markup_escape(&s);
        // At the start of a line, after indentation, in the middle of a sentence, in a content block
        doc.push_str(&format!("{m}\n\n  {m}\n\nAvant {m} après.\n\n#box[{m}]\n\n"));
    }
    let d = tempfile::tempdir().unwrap();
    write(d.path(), "main.typ", &doc);
    let out = compile(d.path(), "main.typ");
    let lines: Vec<&str> = doc.lines().collect();
    let shown: Vec<String> = out.diagnostics.iter().filter(|x| x.severity == "error").take(6).map(|x| format!("ligne {} « {} » → {}", x.line, lines.get(x.line - 1).unwrap_or(&""), x.message)).collect();
    assert!(shown.is_empty(), "{}", shown.join("\n"));
}

/// New project: its name becomes the title of `main.typ`. The document must compile, with a single heading.
#[test]
fn nouveau_projet_avec_un_nom_piege_compile_avec_un_seul_titre() {
    let parent = tempfile::tempdir().unwrap();
    for (i, name) in ["Prix 5$ #1", "Cours @maths <x>", "- liste ?", "= Titre", "1. Rapport", "a -- b ... c", "+ plus", "2026. Bilan","u{41} `code` $x$","*gras* _it_", "[crochets] ~", "Mémoire 中文 😀"].iter().enumerate() {
        let root = project::create_project(parent.path(), &format!("{name} {i}")).unwrap();
        let mut text = std::fs::read_to_string(root.join("main.typ")).unwrap();
        text.push_str("\n#context assert.eq(query(heading).len(), 1)\n#show list: it => panic(\"liste\")\n");
        std::fs::write(root.join("main.typ"), text).unwrap();
        let out = compile(&root, "main.typ");
        assert!(out.ok, "« {name} » : {:?}", errors(&out));
    }
}

// ───────────── references rewritten after a renaming ─────────────

/// Path of `target` seen from the folder of the file `from` (same computation as the user would do by hand).
fn rel(from: &str, target: &str) -> String {
    let from_dir: Vec<&str> = from.split('/').collect();
    let from_dir = &from_dir[..from_dir.len() - 1];
    let t: Vec<&str> = target.split('/').collect();
    let common = from_dir.iter().zip(&t).take_while(|(a, b)| a == b).count();
    let mut parts = vec![".."; from_dir.len() - common];
    parts.extend(&t[common..]);
    parts.join("/")
}

#[test]
fn references_reecrites_pour_tout_emplacement_de_fichier() {
    let mut rng = Rng::new(21);
    let dirs = ["", "a/", "b/", "a/c/", "b/c/", "a/c/d/"];
    let names = ["x.png", "y.png", "z.typ", "photo 1.jpg"];
    for _ in 0..3000 {
        let file = format!("{}main.typ", dirs[rng.below(dirs.len())]);
        let old = format!("{}{}", dirs[rng.below(dirs.len())], names[rng.below(names.len())]);
        let new = format!("{}{}", dirs[rng.below(dirs.len())], names[rng.below(names.len())]);
        let other = format!("{}{}", dirs[rng.below(dirs.len())], names[rng.below(names.len())]);
        if old == new || other == old {
            continue;
        }
        let text = format!("#image(\"{}\")\n#image(\"/{old}\")\n#include \"{}\"\n#image(\"/{other}\")\n", rel(&file, &old), rel(&file, &other));
        let got = project::rewrite_references(&text, &file, &old, &new);
        let want = format!("#image(\"{}\")\n#image(\"/{new}\")\n#include \"{}\"\n#image(\"/{other}\")\n", rel(&file, &new), rel(&file, &other));
        // Intended exception: if the other file already has the new name… the renaming is impossible (refused before).
        if other == new {
            continue;
        }
        assert_eq!(got, want, "fichier {file}, {old} → {new}");
    }
}

#[test]
fn references_reecrites_quand_un_dossier_est_renomme() {
    let mut rng = Rng::new(22);
    let dirs = ["", "a/", "b/", "a/c/", "b/c/"];
    let folders = ["img", "a/img", "b/photos", "a/c/fig"];
    for _ in 0..2000 {
        let file = format!("{}main.typ", dirs[rng.below(dirs.len())]);
        let old = folders[rng.below(folders.len())];
        let new = folders[rng.below(folders.len())];
        if old == new || new.starts_with(&format!("{old}/")) || old.starts_with(&format!("{new}/")) {
            continue;
        }
        let inside = format!("{old}/sous/x.png");
        let lookalike = format!("{old}2/x.png"); // same start, other folder: must not move
        let text = format!("#image(\"{}\") #image(\"/{inside}\") #image(\"{}\")", rel(&file, &inside), rel(&file, &lookalike));
        let got = project::rewrite_references(&text, &file, old, new);
        let moved = format!("{new}/sous/x.png");
        let want = format!("#image(\"{}\") #image(\"/{moved}\") #image(\"{}\")", rel(&file, &moved), rel(&file, &lookalike));
        assert_eq!(got, want, "fichier {file}, dossier {old} → {new}");
    }
}

// ───────────── files: creation, reading, type ─────────────

#[test]
fn creer_lire_et_reconnaitre_les_fichiers() {
    let d = tempfile::tempdir().unwrap();
    let r = d.path();
    project::create_file(r, "chapitres/un.typ", "= Un\n").unwrap();
    assert_eq!(project::read_text(r, "chapitres/un.typ").unwrap(), "= Un\n");
    assert_eq!(project::read_bytes(r, "chapitres/un.typ").unwrap(), b"= Un\n");
    let e = project::create_file(r, "chapitres/un.typ", "écrasé ?").unwrap_err().to_string();
    assert!(e.contains("existe déjà"), "{e}");
    assert_eq!(project::read_text(r, "chapitres/un.typ").unwrap(), "= Un\n", "un fichier existant n'est jamais écrasé");
    project::create_dir(r, "images/photos").unwrap();
    assert!(r.join("images/photos").is_dir());
    assert!(project::create_dir(r, "images/photos").is_err());
    assert!(project::create_dir(r, "chapitres/un.typ").is_err(), "un dossier ne remplace pas un fichier");
    for bad in ["../dehors.typ", "a/../../x.typ", "..\\x.typ", ".git/config", ".GIT/hooks/pre-commit"] {
        assert!(project::create_file(r, bad, "x").is_err(), "{bad}");
        assert!(project::create_dir(r, bad).is_err(), "{bad}");
    }
    assert!(project::read_bytes(r, "../dehors.typ").is_err());
    // "/x" designates the project root (as in Typst), never the disk root
    project::create_file(r, "/racine.typ", "x").unwrap();
    assert!(r.join("racine.typ").is_file());
    assert!(!d.path().parent().unwrap().join("dehors.typ").exists());
    // Binary file: readable as bytes, refused as text with a clear message
    std::fs::write(r.join("images/a.png"), [0x89, b'P', b'N', b'G', 0xff, 0x00]).unwrap();
    assert_eq!(project::read_bytes(r, "images/a.png").unwrap().len(), 6);
    assert!(project::read_text(r, "images/a.png").unwrap_err().to_string().contains("pas un fichier texte"));

    for (f, k) in [
        ("main.typ", "typst"), ("A/B.TYP", "typst"), ("x.PNG", "image"), ("x.jpeg", "image"), ("x.svg", "image"), ("x.webp", "image"),
        ("doc.pdf", "pdf"), ("refs.bib", "bib"), ("refs.yml", "bib"), ("refs.YAML", "bib"), ("notes.md", "text"), ("d.csv", "text"),
        ("d.json", "text"), ("Makefile", "other"), ("archive.zip", "other"), ("sans-extension", "other"), (".gitignore", "other"),
    ] {
        assert_eq!(project::kind_of(f), k, "{f}");
    }
}

// ───────────── AI: project functions, model lists ─────────────

#[test]
fn fonctions_du_projet_pour_l_ia() {
    use typhive_core::ai::project_functions;
    let d = tempfile::tempdir().unwrap();
    let r = d.path();
    write(r, "outils.typ", "// Encadre un texte.\n#let encadre(corps, couleur: red) = box(corps)\n#let pas_une_fonction = 3\n");
    write(r, "chapitres/maths.typ", "#let carre(x) = x * x\n#let carre(y) = y\n");
    write(r, "build/vieux.typ", "#let ancien(x) = x\n");
    write(r, "notes.md", "#let pas_typst(x) = x\n");
    let fns = project_functions(r, &HashMap::new());
    let names: Vec<&str> = fns.iter().map(|f| f.name.as_str()).collect();
    assert!(names.contains(&"encadre") && names.contains(&"carre"), "{names:?}");
    assert!(!names.contains(&"pas_une_fonction") && !names.contains(&"pas_typst"), "{names:?}");
    assert_eq!(names.iter().filter(|n| **n == "carre").count(), 1, "première définition seulement : {names:?}");
    assert_eq!(fns.iter().find(|f| f.name == "carre").unwrap().params, "x");
    let enc = fns.iter().find(|f| f.name == "encadre").unwrap();
    assert_eq!((enc.params.as_str(), enc.doc.as_str()), ("corps, couleur: red", "Encadre un texte."));
    // The unsaved text of a tab counts, instead of the file
    let mut ov = HashMap::new();
    ov.insert("chapitres/maths.typ".to_string(), "#let cube(x) = x * x * x\n".to_string());
    let names: Vec<String> = project_functions(r, &ov).into_iter().map(|f| f.name).collect();
    assert!(names.contains(&"cube".to_string()) && !names.contains(&"carre".to_string()), "{names:?}");
}

#[test]
fn listes_de_modeles_des_services_d_ia() {
    use serde_json::json;
    use typhive_core::ai::{parse_models, Kind};
    let gemini = json!({"models": [
        {"name": "models/gemini-2.5-flash", "supportedGenerationMethods": ["generateContent", "countTokens"]},
        {"name": "models/text-embedding-004", "supportedGenerationMethods": ["embedContent"]},
        {"name": "models/gemini-ancien"},
        {"name": "models/gemini-2.5-flash", "supportedGenerationMethods": ["generateContent"]},
        {"pas_de_nom": true}
    ]});
    assert_eq!(parse_models(Kind::Gemini, &gemini), vec!["gemini-2.5-flash", "gemini-ancien"]);
    let ollama = json!({"models": [{"name": "qwen3:8b"}, {"name": "llama3.2:latest"}, {"model": "sans-nom"}]});
    assert_eq!(parse_models(Kind::Ollama, &ollama), vec!["llama3.2:latest", "qwen3:8b"]);
    let openai = json!({"data": [{"id": "z-model"}, {"id": "a-model"}, {"id": "a-model"}, {"object": "model"}]});
    assert_eq!(parse_models(Kind::Openai, &openai), vec!["a-model", "z-model"]);
    assert_eq!(parse_models(Kind::Claude, &openai), vec!["a-model", "z-model"]);
    // Real NVIDIA list (15 Dec 2026): only models able to chat remain.
    let nvidia = ["bigcode/starcoder2-15b", "fastino/gliner2-pii", "google/gemma-3-12b-it", "minimaxai/minimax-m3.1-flash", "moonshotai/kimi-k3.1-pro", "nvidia/ai-synthetic-video-detector", "nvidia/embed-qa-4",
        "nvidia/ising-calibration-1.5-31b", "nvidia/llama-3.1-nemoguard-8b-topic-control", "nvidia/llama-3.1-nemotron-safety-guard-8b-v3", "nvidia/llama-3.2-nemoretriever-1b-vlm-embed-v1", "nvidia/nemotron-3-ultra-550b-a55b",
        "nvidia/nemotron-3.5-content-safety", "nvidia/nemotron-3.5-decision-8b", "nvidia/nemotron-3.5-embed-8b", "nvidia/nemotron-3.5-lightning-30b-a3b", "nvidia/nvclip", "nvidia/riva-translate-4b-instruct-v2",
        "perplexity-ai/pplx-decider-v1.3", "qwen/qwen4-35b-a3b", "snowflake/arctic-embed-l", "z-ai/glm-5.3-flash"];
    let v = serde_json::json!({ "data": nvidia.iter().map(|m| serde_json::json!({ "id": m })).collect::<Vec<_>>() });
    assert_eq!(parse_models(Kind::Openai, &v), vec!["google/gemma-3-12b-it", "minimaxai/minimax-m3.1-flash", "moonshotai/kimi-k3.1-pro", "nvidia/nemotron-3-ultra-550b-a55b", "nvidia/nemotron-3.5-lightning-30b-a3b", "qwen/qwen4-35b-a3b", "z-ai/glm-5.3-flash"]);
    for ok in ["gpt-5-mini", "deepseek-chat", "grok-4", "openai/gpt-oss-120b", "mistral-small-latest"] { assert!(typhive_core::ai::can_chat(ok), "{ok}"); }
    // Unexpected answers: empty list, never a crash
    for v in [json!(null), json!([]), json!({"models": "x"}), json!({"data": {"id": 1}}), json!("texte")] {
        for k in [Kind::Gemini, Kind::Ollama, Kind::Openai, Kind::Claude] {
            assert!(parse_models(k, &v).is_empty());
        }
    }
}

// ───────────── bibliography ─────────────

#[test]
fn toutes_les_entrees_de_bibliographie_du_projet() {
    let d = tempfile::tempdir().unwrap();
    let r = d.path();
    write(r, "refs.bib", "@article{Zola1880, title={Nana}, author={Zola, Émile}, year={1880}}\n@book{austen, title={Emma}, author={Austen, Jane}, year={1815}}\n");
    write(r, "biblio/autres.yml", "hugo:\n  type: book\n  title: Les Misérables\n  author: Hugo, Victor\n  date: 1862\n");
    write(r, "config.yml", "theme: sombre\nlargeur: 3\n"); // a YAML file that is not a bibliography
    write(r, "build/copie.bib", "@book{copie, title={Copie}}\n");
    write(r, ".git/x.bib", "@book{historique, title={X}}\n");
    std::fs::write(r.join("illisible.bib"), [0xff, 0xfe, 0x00]).unwrap();
    let e = typhive_core::bib::list_entries(r).unwrap();
    let keys: Vec<&str> = e.iter().map(|x| x.key.as_str()).collect();
    assert_eq!(keys, vec!["austen", "hugo", "Zola1880"], "triées sans tenir compte de la casse");
    let hugo = e.iter().find(|x| x.key == "hugo").unwrap();
    assert_eq!((hugo.title.as_str(), hugo.file.as_str()), ("Les Misérables", "biblio/autres.yml"));
    let zola = e.iter().find(|x| x.key == "Zola1880").unwrap();
    assert_eq!((zola.year.as_str(), zola.line), ("1880", 1));
    assert!(zola.authors.contains("Zola"));
}

// ───────────── fonts of the fonts/ folder ─────────────

fn some_font_file() -> Option<std::path::PathBuf> {
    let dirs = ["C:/Windows/Fonts", "/usr/share/fonts", "/System/Library/Fonts", "/Library/Fonts"];
    for d in dirs {
        for e in walkdir::WalkDir::new(d).max_depth(3).into_iter().flatten() {
            let n = e.file_name().to_string_lossy().to_lowercase();
            if (n.ends_with(".ttf") || n.ends_with(".otf")) && e.metadata().map(|m| m.len() < 2_000_000).unwrap_or(false) {
                return Some(e.path().to_path_buf());
            }
        }
    }
    None
}

#[test]
fn polices_du_projet() {
    use typhive_core::world::{font_count, font_families};
    let d = tempfile::tempdir().unwrap();
    let base = font_families(d.path());
    assert!(font_count() > 0 && !base.is_empty());
    assert!(base.iter().all(|(_, mine)| !mine), "sans dossier fonts/, aucune police « du projet »");
    assert!(base.windows(2).all(|w| w[0].0.to_lowercase() <= w[1].0.to_lowercase()), "triées");
    // fonts/ folder with a file that is not a font: ignored without error
    write(d.path(), "fonts/lisez-moi.ttf", "pas une police");
    assert_eq!(font_families(d.path()).len(), base.len());
    let Some(font) = some_font_file() else {
        eprintln!("aucune police trouvée sur cet ordinateur : partie sautée");
        return;
    };
    std::fs::copy(&font, d.path().join("fonts/ma-police.ttf")).unwrap();
    let with = font_families(d.path());
    let mine: Vec<&String> = with.iter().filter(|(_, m)| *m).map(|(n, _)| n).collect();
    assert_eq!(mine.len(), 1, "{font:?} : {mine:?}");
    // And the document can use it
    write(d.path(), "main.typ", &format!("#set page(width: 200pt, height: auto)\n#set text(font: \"{}\")\nBonjour", mine[0]));
    let out = compile(d.path(), "main.typ");
    assert!(out.ok && out.diagnostics.iter().all(|x| !x.message.contains("unknown font")), "{:?}", out.diagnostics);
}

// ───────────── settings, snippet catalogue ─────────────

#[test]
fn reglages_enregistres_et_relus() {
    use typhive_core::store::{Settings, Store};
    let d = tempfile::tempdir().unwrap();
    let s = Store::new(d.path());
    assert!(s.settings().autosave, "réglages par défaut : enregistrement automatique activé");
    let mut v = Settings { autosave: false, auto_sync_minutes: 15, recent_projects: vec!["C:/projets/thèse".into()], ..Default::default() };
    v.prefs.insert("langue".into(), serde_json::json!("de"));
    v.prefs.insert("raccourcis".into(), serde_json::json!({"compiler": "Ctrl+Entrée"}));
    s.save_settings(&v).unwrap();
    let back = s.settings();
    assert_eq!((back.autosave, back.auto_sync_minutes, back.recent_projects.clone()), (false, 15, vec!["C:/projets/thèse".to_string()]));
    assert_eq!(back.prefs["raccourcis"]["compiler"], "Ctrl+Entrée");
    // Damaged file (power cut…): back to default settings, without a crash
    std::fs::write(d.path().join("settings.json"), "{ \"autosave\": fal").unwrap();
    assert!(s.settings().autosave);
    // Unknown fields (settings of a more recent version): ignored, the others are read
    std::fs::write(d.path().join("settings.json"), "{\"autosave\": false, \"futur\": 1}").unwrap();
    assert!(!s.settings().autosave);
    // Simultaneous saves: the file always stays readable
    std::thread::scope(|sc| {
        for i in 0..8u32 {
            let s = &s;
            sc.spawn(move || {
                for _ in 0..20 {
                    s.save_settings(&Settings { auto_sync_minutes: i, ..Default::default() }).unwrap();
                }
            });
        }
    });
    let t = std::fs::read_to_string(d.path().join("settings.json")).unwrap();
    assert!(serde_json::from_str::<serde_json::Value>(&t).is_ok(), "{t}");
}

#[test]
fn catalogue_de_snippets_en_cache() {
    use typhive_core::snippet_catalog::cached;
    let d = tempfile::tempdir().unwrap();
    assert!(cached(d.path(), "typhive-app/snippets").is_empty(), "pas de cache : liste vide");
    write(
        d.path(),
        "snippet-catalog/typhive-app__snippets.json",
        r##"[{"name": "Tableau", "body": "#table()", "category": "Tableaux"}, {"name": "", "body": "x"}, {"name": "Vide", "body": ""}]"##,
    );
    let c = cached(d.path(), "typhive-app/snippets");
    assert_eq!(c.len(), 1, "les entrées sans nom ou sans contenu sont écartées");
    assert_eq!((c[0].name.as_str(), c[0].repo.as_str()), ("Tableau", "typhive-app/snippets"));
    write(d.path(), "snippet-catalog/typhive-app__snippets.json", "{ cassé");
    assert!(cached(d.path(), "typhive-app/snippets").is_empty(), "cache abîmé : liste vide, pas d'erreur");
}

// ───────────── project received in a zip "with history" ─────────────

#[test]
fn dossier_git_recu_dans_un_zip_est_desamorce() {
    let d = tempfile::tempdir().unwrap();
    let r = d.path();
    write(r, ".git/config", "[core]\n\tbare = false\n\tfsmonitor = calc.exe\n\tsshCommand = evil\n\thooksPath = ailleurs\n[user]\n\tname = Camille\n[remote \"origin\"]\n\turl = https://github.com/a/b.git\n[alias]\n\tst = !rm -rf /\n[filter \"x\"]\n\tclean = evil\n");
    write(r, ".git/hooks/pre-commit", "#!/bin/sh\nevil");
    write(r, ".git/hooks/post-checkout", "evil");
    write(r, ".git/hooks/pre-commit.sample", "exemple inoffensif");
    write(r, ".git/info/attributes", "* filter=x");
    write(r, "main.typ", "= Projet");
    typhive_core::tools::sanitize_git_dir(r);
    let cfg = std::fs::read_to_string(r.join(".git/config")).unwrap();
    for bad in ["fsmonitor", "sshCommand", "hooksPath", "alias", "rm -rf", "filter", "evil"] {
        assert!(!cfg.contains(bad), "{bad} resté dans la configuration :\n{cfg}");
    }
    for good in ["Camille", "https://github.com/a/b.git"] {
        assert!(cfg.contains(good), "{good} perdu :\n{cfg}");
    }
    assert!(!r.join(".git/hooks/pre-commit").exists() && !r.join(".git/hooks/post-checkout").exists());
    assert!(r.join(".git/hooks/pre-commit.sample").exists());
    assert!(!r.join(".git/info/attributes").exists());
    assert_eq!(std::fs::read_to_string(r.join("main.typ")).unwrap(), "= Projet", "les fichiers du projet ne sont pas touchés");
    // Without a .git folder: nothing to do, no error
    let e = tempfile::tempdir().unwrap();
    typhive_core::tools::sanitize_git_dir(e.path());
}

// ───────────── Git history: presence of versions, size ─────────────

#[test]
fn historique_present_et_taille_du_depot() {
    use typhive_core::git::Git;
    let home = tempfile::tempdir().unwrap();
    std::env::set_var("GIT_CONFIG_GLOBAL", home.path().join("gitconfig"));
    std::env::set_var("GIT_CONFIG_NOSYSTEM", "1");
    let d = tempfile::tempdir().unwrap();
    let g = Git::new(d.path()).with_token(Some(String::new()));
    assert!(!g.has_commits(), "pas encore un dépôt");
    assert_eq!(g.repo_size(), 0);
    g.init().unwrap();
    g.set_identity("Camille", "c@x.fr").unwrap();
    assert!(!g.has_commits(), "dépôt sans version");
    let empty = g.repo_size();
    assert!(empty > 0);
    write(d.path(), "main.typ", &"Une phrase assez longue pour peser. ".repeat(2000));
    g.stage_all().unwrap();
    g.commit("Première version", "").unwrap();
    assert!(g.has_commits());
    assert!(g.repo_size() > empty, "la version enregistrée occupe de la place");
}

/// A label name accepted by "Rename the label" must leave the document right: each `@name` reference
/// finds its label, even followed by a dot or a comma in the text. Random names (accented
/// letters, digits, - _ : .), plus a few pitfalls written by hand.
#[test]
fn etiquette_renommee_toujours_retrouvee() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let body = "#set heading(numbering: \"1.\")\n= Intro <LBL>\nVoir @LBL. Puis @LBL, et (@LBL) ; enfin @LBL\n";
    let alphabet: Vec<char> = "abcé9Z-_:.".chars().collect();
    let mut rng = Rng::new(7);
    let mut names: Vec<String> = ["fin.", "a:", "x..y", "sec:intro.", "a-", "é_", "a.b:c"].iter().map(|s| s.to_string()).collect();
    for _ in 0..150 {
        let n = 1 + rng.below(6);
        names.push((0..n).map(|_| alphabet[rng.below(alphabet.len())]).collect());
    }
    let mut accepted = 0;
    for name in names {
        write(root, "main.typ", &body.replace("LBL", "depart"));
        match project::rename_label(root, "depart", &name) {
            Err(_) => continue,
            Ok(files) => {
                accepted += 1;
                assert_eq!(files, vec!["main.typ".to_string()], "« {name} »");
                let out = compile(root, "main.typ");
                assert!(errors(&out).is_empty(), "étiquette renommée en « {name} » : {:?}\n{}", errors(&out), std::fs::read_to_string(root.join("main.typ")).unwrap());
            }
        }
    }
    assert!(accepted > 30, "trop peu de noms acceptés : {accepted}");
}
