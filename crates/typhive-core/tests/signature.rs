//! Bulle des paramètres (« #figure( ») : tous les paramètres, leurs types, celui en cours d'écriture.
use typhive_core::signature::{first_paragraph, signature_at};

fn at(text: &str) -> Option<typhive_core::signature::Signature> {
    let byte = text.find('|').expect("curseur");
    let t = text.replacen('|', "", 1);
    signature_at(&t, byte, &|_| None)
}
fn active(text: &str) -> Option<String> {
    let s = at(text)?;
    s.active.map(|i| s.params[i].name.clone())
}

#[test]
fn figure_shows_every_parameter_with_types() {
    let s = at("= Titre\n#figure(|").expect("signature de figure");
    assert_eq!(s.name, "figure");
    let names: Vec<_> = s.params.iter().map(|p| p.name.as_str()).collect();
    for n in ["body", "caption", "placement", "kind", "supplement", "numbering", "gap", "outlined"] {
        assert!(names.contains(&n), "{n} absent de {names:?}");
    }
    let caption = s.params.iter().find(|p| p.name == "caption").unwrap();
    assert!(caption.types.contains(&"content".to_string()) && caption.types.contains(&"none".to_string()), "{:?}", caption.types);
    assert!(caption.named && !caption.positional);
    let body = s.params.iter().find(|p| p.name == "body").unwrap();
    assert!(body.required && body.positional);
    assert!(!body.docs.is_empty() && !body.docs.contains("]("), "{}", body.docs);
    assert_eq!(s.returns, ["content"]);
    assert_eq!(s.params[s.active.unwrap()].name, "body");
}

#[test]
fn the_parameter_being_written_is_found() {
    assert_eq!(active("#figure(image(\"a.png\"), caption: [Une |").as_deref(), Some("caption"));
    assert_eq!(active("#figure(image(\"a.png\"), placement: auto, gap: 1|em)").as_deref(), Some("gap"));
    assert_eq!(active("#figure(|image(\"a.png\"))").as_deref(), Some("body"));
    // Dans l'appel intérieur, c'est image() qui compte.
    assert_eq!(at("#figure(image(\"a|.png\"))").unwrap().name, "image");
    assert_eq!(active("#image(\"a.png\", width: 50|%)").as_deref(), Some("width"));
    // Second argument positionnel
    assert_eq!(active("#calc.pow(2, |)").as_deref(), Some("exponent"));
    // Règle « set »
    assert_eq!(at("#set text(|)").unwrap().name, "text");
}

#[test]
fn outside_a_call_there_is_nothing() {
    for t in ["#figure|", "#figure(image(\"a.png\"))|", "Texte |simple", "|", "#let f(x) = x\n#f|", "$ fra|c $"] {
        assert!(at(t).is_none(), "{t:?} → {:?}", at(t).map(|s| s.name));
    }
    // Fonction inconnue (définie ailleurs, pas encore compilée) : rien, sans planter.
    assert!(at("#inconnue(|").is_none());
}

#[test]
fn math_and_types_too() {
    assert_eq!(at("$ frac(1, |) $").unwrap().name, "frac");
    assert_eq!(active("$ frac(1, |) $").as_deref(), Some("denom"));
    assert!(at("#str(|").is_some());
}

#[test]
fn never_crashes_anywhere_in_a_varied_document() {
    let doc = "#set page(paper: \"a4\", margin: (x: 2cm))\n= Titre\n#figure(image(\"a.png\", width: 80%), caption: [Une *carte*])\n$ sum_(i=1)^n frac(i, 2) $\n#table(columns: 2, [a], [b])\n#let f(x, y: 2) = x + y\n#f(1, y: 3)\n#text(fill: red)[é ü 😀]\n";
    for b in 0..=doc.len() {
        if doc.is_char_boundary(b) {
            let _ = signature_at(doc, b, &|_| None);
        }
    }
}

#[test]
fn docs_become_plain_text() {
    assert_eq!(first_paragraph("The [figure]($figure) body.\n\nMore."), "The figure body.");
    assert_eq!(first_paragraph("A [b c] d"), "A [b c] d");
    assert_eq!(first_paragraph(""), "");
}

#[test]
fn project_functions_once_compiled() {
    use std::collections::HashMap;
    use typhive_core::engine::{CompileRequest, Engine};
    let d = tempfile::tempdir().unwrap();
    let text = "/// Encadre un texte.\n#let encadre(corps, couleur: blue, epaisseur: 1pt) = rect(stroke: epaisseur + couleur, corps)\n#encadre([Bonjour], couleur: red)\n";
    std::fs::write(d.path().join("main.typ"), text).unwrap();
    let root = d.path().to_string_lossy().to_string();
    let e = Engine::new();
    // Avant toute compilation : les fonctions de Typst marchent déjà, celles du projet pas encore (sans planter).
    assert!(e.signature(&root, "main.typ", text, text.find("[Bonjour]").unwrap()).is_none());
    assert_eq!(e.signature(&root, "main.typ", "#figure(", 8).unwrap().name, "figure");
    assert!(e.compile(&CompileRequest { root: root.clone(), main: "main.typ".into(), overlay: HashMap::new() }).ok);
    let at = text.find("red").unwrap();
    let s = e.signature(&root, "main.typ", text, at).expect("signature de encadre");
    let names: Vec<_> = s.params.iter().map(|p| p.name.as_str()).collect();
    assert_eq!(names, ["corps", "couleur", "epaisseur"]);
    assert_eq!(s.params[s.active.unwrap()].name, "couleur");
    assert_eq!(s.params[2].default.as_deref(), Some("1pt"));
}

#[test]
fn rename_a_project_function_everywhere_but_never_plain_text() {
    use typhive_core::project::rename_symbol;
    let d = tempfile::tempdir().unwrap();
    let p = d.path();
    std::fs::create_dir_all(p.join("layout")).unwrap();
    std::fs::write(p.join("layout/lib.typ"), "#let encadre(corps, couleur: blue) = rect(stroke: couleur, corps)\n").unwrap();
    let main = "#import \"layout/lib.typ\": encadre\n= encadre\nLe mot encadre reste du texte.\n#encadre[Bonjour]\n#encadre([x], couleur: red)\n#let y = encadre\n$ encadre(x) $\n#calc.encadre\n#f(encadre: 1)\n";
    std::fs::write(p.join("main.typ"), main).unwrap();
    std::fs::write(p.join("autre.typ"), "Rien ici.\n").unwrap();
    let files = rename_symbol(p, "encadre", "boite").unwrap();
    assert_eq!(files, ["layout/lib.typ", "main.typ"]);
    assert_eq!(std::fs::read_to_string(p.join("layout/lib.typ")).unwrap(), "#let boite(corps, couleur: blue) = rect(stroke: couleur, corps)\n");
    assert_eq!(
        std::fs::read_to_string(p.join("main.typ")).unwrap(),
        "#import \"layout/lib.typ\": boite\n= encadre\nLe mot encadre reste du texte.\n#boite[Bonjour]\n#boite([x], couleur: red)\n#let y = boite\n$ boite(x) $\n#calc.encadre\n#f(encadre: 1)\n"
    );
    assert_eq!(std::fs::read_to_string(p.join("autre.typ")).unwrap(), "Rien ici.\n");
    // Refus : nom de Typst (pas défini dans le projet), nom déjà pris, nom invalide. Rien n'est écrit.
    assert!(rename_symbol(p, "text", "texte").unwrap_err().to_string().contains("pas défini"));
    assert!(rename_symbol(p, "boite", "y").unwrap_err().to_string().contains("existe déjà"));
    for bad in ["", "1abc", "a b", "let", "x-"] {
        assert!(rename_symbol(p, "boite", bad).is_err(), "{bad:?}");
    }
    assert!(std::fs::read_to_string(p.join("main.typ")).unwrap().contains("#boite[Bonjour]"));
    assert_eq!(rename_symbol(p, "boite", "boite").unwrap(), Vec::<String>::new());
}
