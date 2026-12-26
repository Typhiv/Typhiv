//! Charts drawn from a CSV file (`graphiques.typ`): each kind compiles, stays in the page, with difficult data.
use std::collections::HashMap;
use typhive_core::engine::{CompileRequest, Engine, CHART_DATA};
use typhive_core::slides::CHARTS_TYP;

const TYPES: [&str; 6] = ["courbes", "barres", "barres-couchees", "empilees", "points", "secteurs"];

fn data() -> Vec<(&'static str, String)> {
    let long = |n: usize| std::iter::once("Mois,A,B".to_string()).chain((0..n).map(|i| format!("Nom numéro {i},{},{}", (i * 7) % 23, i as f64 * 1.3))).collect::<Vec<_>>().join("\n");
    vec![
        ("simple", "Ville,2024,2025,Été\nParis,12.5,14,3\nLyon,8,9.5,4\nGenève,6.2,7,5\nBruxelles,10,8,2".into()),
        ("nombres", "Heure,Température,Humidité\n0,12.1,80\n3,11.0,\n6,13.5,75\n12,21.4,50\n18,19.9,55\n24,14,70".into()),
        ("négatifs", "Mois,Solde,Autre\nJanvier,-120,30\nFévrier,80,-45\nMars,45,10".into()),
        ("écrits à la française", "Produit;Prix\n".replace(';', ",") + "Pain,\"1 234,5\"\nLait,\"25 %\"\nBeurre,−3"),
        ("une seule ligne", "A,B\nx,5".into()),
        ("tout à zéro", "A,B,C\nx,0,0\ny,0,0".into()),
        ("sans nombre", "A,B\nx,oui\ny,non".into()),
        ("cases vides", "A,B,C\nx,1,\ny,,\nz,3,4".into()),
        ("minuscules", "A,B\nx,0.00012\ny,0.0003".into()),
        ("énormes", "A,B\nx,1200000000\ny,3400000000".into()),
        ("signes", "#A,$B$,*C*\n\"[x] _y_ #z\",3,4\n@ref <l>,5,6".into()),
        ("quarante", long(40)),
        ("cent", long(100)),
        ("noms longs", "Nom,V\nUn nom vraiment très long qui ne tient pas,3\nAnticonstitutionnellement-vôtre,5\nC,1".into()),
    ]
}

#[test]
fn chaque_graphique_compile_et_reste_dans_la_page() {
    let e = Engine::new();
    // One image per sheet: fifty trials in a single compilation, otherwise the test would take minutes.
    for (paper, size) in [("a4", 11), ("presentation-16-9", 24)] {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("graphiques.typ"), CHARTS_TYP).unwrap();
        let mut src = format!("#import \"graphiques.typ\": *\n#set page(paper: \"{paper}\", margin: 1.5cm, fill: white)\n#set text(size: {size}pt, lang: \"fr\")\n#set par(first-line-indent: 1em, justify: true)\n");
        let mut names = vec![];
        for (i, (name, csv)) in data().iter().enumerate() {
            std::fs::write(d.path().join(format!("d{i}.csv")), csv).unwrap();
            let wide = csv.lines().next().unwrap().split(',').count();
            let y = if wide > 2 { "(2, 3)" } else { "(2,)" };
            for t in TYPES {
                src.push_str(&format!("#page(graphique(csv(\"d{i}.csv\"), type: \"{t}\", y: {y}, valeurs: true, titre-x: \"Titre de l'axe\", titre-y: \"Unité\"))\n"));
                names.push(format!("{name} / {t}"));
            }
        }
        std::fs::write(d.path().join("main.typ"), src).unwrap();
        let req = CompileRequest { root: d.path().to_string_lossy().into(), main: "main.typ".into(), overlay: HashMap::new() };
        let out = e.compile(&req);
        assert!(out.ok, "{:?}", out.diagnostics);
        assert_eq!(out.pages.len(), names.len(), "un graphique par page ({paper})");
        let files = e.export(&req, &d.path().join("p.png"), "png", 30).unwrap();
        for (f, name) in files.iter().zip(&names) {
            let img = image::open(f).unwrap().to_rgb8();
            let (w, h) = img.dimensions();
            let m = (1.1 / 2.54 * 30.0) as u32;
            let ink = img.enumerate_pixels().filter(|(x, y, p)| (*x < m || *x >= w - m || *y < m || *y >= h - m) && p.0.iter().any(|v| *v < 225)).count();
            assert_eq!(ink, 0, "{name} ({paper}) déborde dans la marge");
            assert!(img.pixels().any(|p| p.0.iter().any(|v| *v < 200)), "{name} ({paper}) : page vide");
        }
        if let Ok(to) = std::env::var("VOIR") {
            for (f, name) in e.export(&req, &d.path().join("g.png"), "png", 70).unwrap().iter().zip(&names) {
                std::fs::copy(f, std::path::Path::new(&to).join(format!("{paper} {}.png", name.replace(" / ", " - ")))).unwrap();
            }
        }
    }
}

#[test]
fn l_apercu_n_ecrit_rien_et_le_fichier_n_est_jamais_ecrase() {
    let d = tempfile::tempdir().unwrap();
    std::fs::write(d.path().join("main.typ"), "a").unwrap();
    let e = Engine::new();
    let root = d.path().to_string_lossy().to_string();
    let code = format!("#graphique(csv(\"{CHART_DATA}\"), type: \"barres\", x: 1, y: (2,))");
    let (svg, w, h) = e.chart_svg(&root, &code, "A,B\nx,1\ny,2").unwrap();
    assert!(svg.starts_with("<svg") && w > 100.0 && h > 50.0);
    assert_eq!(std::fs::read_dir(d.path()).unwrap().count(), 1);
    // An error is returned as is.
    assert!(e.chart_svg(&root, "#graphique(", "A,B").is_err());
    assert!(typhive_core::slides::ensure_charts(d.path()).unwrap());
    std::fs::write(d.path().join("graphiques.typ"), "// à moi").unwrap();
    assert!(!typhive_core::slides::ensure_charts(d.path()).unwrap());
    assert_eq!(std::fs::read_to_string(d.path().join("graphiques.typ")).unwrap(), "// à moi");
}

#[test]
fn le_code_de_la_fenetre_compile_et_donne_un_pdf_accessible() {
    let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../src/lib/charts.cases.json");
    let data: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(p).unwrap()).unwrap();
    let cases = data["cases"].as_array().unwrap();
    assert_eq!(cases.len(), 12);
    let e = Engine::new();
    for c in cases {
        let d = tempfile::tempdir().unwrap();
        std::fs::create_dir(d.path().join("donnees")).unwrap();
        std::fs::write(d.path().join("graphiques.typ"), CHARTS_TYP).unwrap();
        std::fs::write(d.path().join("donnees/x.csv"), c["csv"].as_str().unwrap()).unwrap();
        std::fs::write(d.path().join("main.typ"), format!("#import \"graphiques.typ\": *\n#set document(title: \"T\")\n= T\nVoir @fig:x.\n\n{}\n", c["typst"].as_str().unwrap())).unwrap();
        let r = e.access_check(&CompileRequest { root: d.path().to_string_lossy().into(), main: "main.typ".into(), overlay: HashMap::new() }).unwrap_or_else(|x| panic!("{} : {x}", c["name"]));
        assert!(r.ok, "{} : {:?}", c["name"], r.issues);
    }
}
