//! Taille des consignes envoyées à l'IA, partie par partie : `cargo run --release -p typhive-core --example taille_ia -- <dossier> <fichier>`.
use std::collections::HashMap;
use typhive_core::ai;

fn main() {
    let mut a = std::env::args().skip(1);
    let (root, file) = (a.next().expect("dossier du projet"), a.next().expect("fichier ouvert"));
    let root = std::path::Path::new(&root);
    let none = HashMap::new();
    let show = |name: &str, s: String| println!("{name:<40} {:>7} lettres, environ {:>6} jetons", s.chars().count(), s.chars().count() / 4);
    for debug in [false, true] {
        let w = ai::Where { debug, active: Some(file.clone()), main: Some("main.typ".into()), mentioned: vec![file.clone()], ..Default::default() };
        show(&format!("demande courte, débogage {debug}"), ai::build_quick_system(Some(root), "fr", ai::Scope::File, &w, &none));
        show(&format!("une seule réponse, débogage {debug}"), ai::build_system(Some(root), "fr", ai::Scope::File, &w, &none));
        show(&format!("par étapes, débogage {debug}"), ai::build_agent_system(root, "fr", &w, &[file.clone()], &none));
    }
}
