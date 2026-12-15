//! Mesure la compilation pendant la frappe : cargo run --release -p typhive-core --example vitesse -- <dossier> <fichier> [principal]
use std::{collections::HashMap, time::Instant};
use typhive_core::engine::{CompileRequest, Engine};

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let (root, file) = (a[1].clone(), a[2].clone());
    let main = a.get(3).cloned().unwrap_or_else(|| file.clone());
    let text = std::fs::read_to_string(std::path::Path::new(&root).join(&file)).unwrap();
    typhive_core::world::warm_up();
    let e = Engine::new();
    // On tape au tiers du fichier, à la fin d'une ligne de texte ordinaire.
    let third = text.len() / 3;
    let mut pos = 0;
    let at = text.lines().map(|l| { pos += l.len() + 1; (pos - 1, l) })
        .filter(|(p, l)| *p > third && l.len() > 20 && l.starts_with(|c: char| c.is_alphabetic()) && l.ends_with(|c: char| c.is_alphabetic() || c == '.'))
        .map(|x| x.0).next().unwrap_or(text.trim_end().len());
    let run = |typed: &str| {
        let mut t = text.clone();
        t.insert_str(at, typed);
        let t0 = Instant::now();
        let o = e.compile(&CompileRequest { root: root.clone(), main: main.clone(), overlay: HashMap::from([(file.clone(), t)]) });
        (t0.elapsed().as_secs_f64() * 1000.0, o)
    };
    let (first, o) = run("");
    assert!(o.ok, "{:?}", o.diagnostics);
    println!("{} pages ; première : {first:.0} ms", o.pages.len());
    let mut prev = o;
    let mut all = vec![];
    for n in 1..=12 {
        let typed = " mot nouveau"[..n].to_string();
        let (ms, o) = run(&typed);
        let redrawn: Vec<_> = o.pages.iter().zip(&prev.pages).filter(|(a, b)| a.hash != b.hash).map(|(a, _)| a.index).collect();
        let t = Instant::now();
        let mut kb = 0;
        for i in redrawn.iter().take(3) {
            let h = u64::from_str_radix(&o.pages[*i].hash, 16).unwrap();
            kb += e.render_page(&root, *i, h, 900).map(|r| r.bytes).unwrap_or(0) / 1024;
        }
        println!("frappe {n:2} : {ms:6.1} ms ; {} page(s) à redessiner ; dessin de 3 au plus : {:.1} ms, {kb} Ko", redrawn.len(), t.elapsed().as_secs_f64() * 1000.0);
        all.push(ms);
        prev = o;
    }
    all.sort_by(f64::total_cmp);
    println!("médiane : {:.1} ms", all[all.len() / 2]);
}
