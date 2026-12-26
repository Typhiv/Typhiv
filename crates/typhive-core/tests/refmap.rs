//! Reference map.
use std::collections::HashMap;
use typhive_core::refmap::build;

#[test]
fn qui_parle_de_quoi() {
    let d = tempfile::tempdir().unwrap();
    std::fs::create_dir(d.path().join("ch")).unwrap();
    std::fs::write(d.path().join("main.typ"), "Voir @carte.\n#let modele(x) = figure(x, caption: [modèle])\n= Intro <intro>\n#include \"ch/un.typ\"\n= Fin\n@carte, @carte[la carte] et #ref(<eq>), @dupont2020, @intro. #link(<bas>)[bas]\n#figure(table([a]), caption: [Un *beau* tableau]) <tab>\nTexte <bas> autre <jamais>\n// @tab\n").unwrap();
    std::fs::write(d.path().join("ch/un.typ"), "== Détail\n#figure(\n  image(\"/a.png\"),\n  caption: [La carte],\n) <carte>\n$ x = 1 $ <eq>\n#figure(image(\"b.png\"))\n#include \"un.typ\"\n").unwrap();
    let m = build(d.path(), "main.typ", &HashMap::new());
    assert_eq!(m.parts.iter().map(|p| (p.level, p.title.as_str())).collect::<Vec<_>>(), [(0, ""), (1, "Intro"), (2, "Détail"), (1, "Fin")]);
    let t: Vec<_> = m.targets.iter().map(|t| (t.label.as_deref().unwrap_or("-"), t.kind, t.title.as_str(), t.file.as_str(), t.line, t.part)).collect();
    assert_eq!(t, [
        ("intro", "heading", "Intro", "main.typ", 3, 1),
        ("carte", "image", "La carte", "ch/un.typ", 2, 2),
        ("eq", "equation", "x = 1", "ch/un.typ", 6, 2),
        ("-", "image", "", "ch/un.typ", 7, 2),
        ("tab", "table", "Un beau tableau", "main.typ", 7, 3),
        ("bas", "other", "Texte", "main.typ", 8, 3),
    ]);
    let l: Vec<_> = m.links.iter().map(|l| (l.part, m.targets[l.target].label.as_deref().unwrap(), l.count, l.line)).collect();
    assert_eq!(l, [(0, "carte", 1, 1), (3, "carte", 2, 6), (3, "eq", 1, 6), (3, "intro", 1, 6), (3, "bas", 1, 6)]);
    // Text not saved yet.
    let m = build(d.path(), "main.typ", &HashMap::from([("main.typ".to_string(), "#figure(graphique(csv(\"a\"))) <g>\n@g".to_string())]));
    assert_eq!((m.targets[0].kind, m.links.len()), ("chart", 1));
    assert!(build(d.path(), "absent.typ", &HashMap::new()).targets.is_empty());
}
