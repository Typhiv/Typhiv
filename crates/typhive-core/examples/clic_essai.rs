use std::{collections::HashMap, time::Instant};
use typhive_core::engine::{CompileRequest, Engine};
fn main() {
    let root = std::env::args().nth(1).unwrap();
    let e = Engine::new();
    let t = Instant::now();
    let out = e.compile(&CompileRequest { root: root.clone(), main: "main.typ".into(), overlay: HashMap::new() });
    println!("compilé {} pages={} en {:?}", out.ok, out.pages.len(), t.elapsed());
    // Chaque ligne de paroles d'un fichier de chant : le clic revient-il à ce fichier, à cette ligne ?
    let (mut good, mut line_off, mut file_off, mut asked, mut not_shown, mut worst, mut total) = (0, 0, 0, 0, 0, 0u128, 0u128);
    let mut bad = vec![];
    let mut files: Vec<_> = walk(&std::path::Path::new(&root).join("chants"));
    files.sort();
    for f in files {
        let rel = f.strip_prefix(&root).unwrap().to_string_lossy().replace('\\', "/");
        let text = std::fs::read_to_string(&f).unwrap();
        for (i, l) in text.lines().enumerate().filter(|(i, _)| i % 4 == 1) {
            let l = l.trim();
            if l.len() < 12 || l.contains(['@', '{', '#', '/', '`', '"', '(']) { continue; }
            let hits = e.search_preview(&root, l, true);
            if hits.is_empty() { not_shown += 1; continue; }
            let mut res = "fichier";
            let mut first = String::new();
            for h in &hits {
                let t = Instant::now();
                let j = e.jump_to_written(&root, h.page, h.x + h.w / 2.0, h.y + h.h / 2.0);
                let d = t.elapsed().as_micros(); worst = worst.max(d); total += d;
                let Some(j) = j else { continue };
                if first.is_empty() { first = format!("{}:{}", j.file.clone().unwrap_or_default(), j.line); }
                if !j.choices.is_empty() { if j.choices.iter().any(|c| c.file == rel && c.line == i + 1) { res = "liste"; } continue; }
                if j.file.as_deref() == Some(&rel) { if j.line == i + 1 { res = "bon"; break; } res = "ligne"; }
            }
            match res { "bon" => good += 1, "liste" => asked += 1, "ligne" => line_off += 1, _ => file_off += 1 }
            if res != "bon" && bad.len() < 25 { bad.push(format!("{res} {rel}:{} « {l} » → {first} ({} affichés)", i + 1, hits.len())); }
        }
    }
    let n = (good + line_off + file_off + asked).max(1);
    println!("bon {good} · liste {asked} · autre ligne {line_off} · autre fichier {file_off} · pas affiché tel quel {not_shown}");
    println!("clic : moyenne {} ms, pire {} ms", total / 1000 / n as u128, worst / 1000);
    for b in bad { println!("{b}"); }
    // Tout ce qui est sur quelques pages : aucun clic ne doit planter ; où tombe-t-on ?
    let mut by: HashMap<String, usize> = HashMap::new();
    for p in (1..=out.pages.len()).step_by(9) { for y in (10..410).step_by(25) { for x in (10..590).step_by(45) {
        let k = match e.jump_to_written(&root, p, x as f64, y as f64) { None => "rien".into(), Some(j) if !j.choices.is_empty() => "liste".into(), Some(j) => match j.file { None => j.kind.to_string(), Some(f) if f.starts_with("chants/") => "chants/…".into(), Some(f) => format!("{f}:{}", j.line) } };
        *by.entry(k).or_default() += 1;
    } } }
    let mut by: Vec<_> = by.into_iter().collect(); by.sort_by_key(|b| std::cmp::Reverse(b.1));
    println!("{by:?}");
}
fn walk(d: &std::path::Path) -> Vec<std::path::PathBuf> {
    std::fs::read_dir(d).unwrap().flatten().flat_map(|e| if e.path().is_dir() { walk(&e.path()) } else if e.path().extension().is_some_and(|x| x == "typ") { vec![e.path()] } else { vec![] }).collect()
}
