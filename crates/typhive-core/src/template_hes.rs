//! "HES-SO report" bundled template, published by its author on GitHub (asked by the user on 1 Jan 2027).
//! Left out on purpose: the author's signature, name and address, and the HES-SO logo (a trademark: `logo.svg` is a neutral one to replace).
//! Its two packages are in the program (`hes-paquets.zip`), put in Typst's own folder when missing: a bundled template works offline.

use std::io::{Cursor, Read};
use std::path::{Component, Path};

use typst_kit::packages::FsPackages;

use crate::error::{Error, Result};
use crate::templates::Files;

macro_rules! files {
    ($($f:literal),* $(,)?) => { [$(($f, include_bytes!(concat!("../templates/hes/", $f)).as_slice())),*] };
}
/// Sample words: French, English, German. The comments are in English everywhere, and `starter/` holds the three languages.
const WORDS: &[(&str, &str, &str)] = &[
    ("language: \"fr\", //", "language: \"en\", //", "language: \"de\", //"),
    ("\"nom_du_cours\"", "\"course_name\"", "\"kursname\""),
    ("\"sous-titre\"", "\"subtitle\"", "\"untertitel\""),
    ("\"titre\"", "\"title\"", "\"titel\""),
    ("\"Systèmes industriels\"", "\"Industrial Systems\"", "\"Industrielle Systeme\""),
    ("\"Prénom\"", "\"First\"", "\"Vorname\""),
    ("\"Nom\"", "\"Last\"", "\"Name\""),
    ("\"P. Nom\"", "\"F. Last\"", "\"V. Name\""),
    ("prenom.nom@exemple.ch", "first.last@example.ch", "vorname.name@beispiel.ch"),
    ("\"Deuxième\"", "\"Second\"", "\"Zweiter\""),
    ("\"Auteur\",\n    abbreviation", "\"Author\",\n    abbreviation", "\"Autor\",\n    abbreviation"),
    ("\"D.A\"", "\"S.A\"", "\"Z.A\""),
    ("\"exemple \"", "\"Example 1\"", "\"Beispiel 1\""),
    ("\"exemple 2 \"", "\"Example 2\"", "\"Beispiel 2\""),
    ("\"Exemple 1\"", "\"Example 1\"", "\"Beispiel 1\""),
    ("\"Exemple 2\"", "\"Example 2\"", "\"Beispiel 2\""),
    ("\"Tableaux de mesures\"", "\"Measurement tables\"", "\"Messtabellen\""),
    ("= Introduction", "= Introduction", "= Einleitung"),
    ("[*Fréquence*], [*Intensité (mA)*], [*Réactance (Ω)*], [*Inductance (mH)*]", "[*Frequency*], [*Current (mA)*], [*Reactance (Ω)*], [*Inductance (mH)*]", "[*Frequenz*], [*Strom (mA)*], [*Reaktanz (Ω)*], [*Induktivität (mH)*]"),
    ("Technique qui règle la puissance moyenne envoyée à une charge en faisant varier la largeur des impulsions d'un signal périodique.", "Technique that sets the average power sent to a load by varying the width of the pulses of a periodic signal.", "Verfahren, das die mittlere Leistung einer Last über die Breite der Impulse eines periodischen Signals einstellt."),
];
/// Files whose sample words are translated.
const SPOKEN: [&str; 6] = ["main.typ", "TEMPLATE_STARTER.typ", "0_introduction.typ", "settings/name.typ", "references/acronymes.typ", "assets/appendices/example_tables.typ"];

pub fn files(lang: &str) -> Files {
    let all = files![
        "0_introduction.typ",
        "TEMPLATE_STARTER.typ",
        "assets/appendices/example.pdf",
        "assets/appendices/example_tables.typ",
        "assets/code/example.py",
        "assets/picture/picture_template/example.png",
        "assets/picture/picture_template/logo.svg",
        "assets/picture/picture_template/logo_photo.png",
        "assets/picture/picture_template/signature.png",
        "conclusion.typ",
        "layout/0_lib.typ",
        "layout/1_layout.typ",
        "layout/2_layout.typ",
        "layout/3_box_layout.typ",
        "layout/4_cover_page_layout.typ",
        "layout/5_signature.typ",
        "layout/6_validation.typ",
        "layout/7_languages.typ",
        "main.typ",
        "references/abreviations.typ",
        "references/acronymes.typ",
        "references/refs.bib",
        "references/termes.typ",
        "settings/name.typ",
        "starter/de.typ",
        "starter/en.typ",
        "starter/fr.typ",
    ];
    all.into_iter().map(|(name, bytes)| {
        let mut bytes = bytes.to_vec();
        if SPOKEN.contains(&name) && matches!(lang, "en" | "de") {
            // Windows may have turned the line endings of the sources.
            let mut text = String::from_utf8_lossy(&bytes).replace("\r\n", "\n");
            for (fr, en, de) in WORDS { text = text.replace(fr, if lang == "en" { en } else { de }); }
            bytes = text.into_bytes();
        }
        (name.to_string(), bytes)
    }).collect()
}

/// `name/version/…`: glossarium, lilaq and what lilaq needs, as published on Typst Universe (licences included).
pub const PACKAGES: &[u8] = include_bytes!("../templates/hes-paquets.zip");

/// Called when the template is used. In case of trouble, Typst downloads the packages as usual.
pub fn install() {
    if let Some(cache) = FsPackages::system_cache() {
        let _ = unpack(PACKAGES, &cache.path().join("preview"));
    }
}

/// A package already there is never touched; a new one appears whole or not at all.
pub fn unpack(zip: &[u8], to: &Path) -> Result<()> {
    let mut zip = zip::ZipArchive::new(Cursor::new(zip)).map_err(|e| Error::msg(e.to_string()))?;
    let mut roots: Vec<String> = zip.file_names().filter_map(|n| { let mut p = n.splitn(3, '/'); let r = (p.next()?, p.next()?); p.next().filter(|f| !f.is_empty())?; Some(format!("{}/{}", r.0, r.1)) }).collect();
    roots.sort();
    roots.dedup();
    roots.retain(|r| !to.join(r).is_dir());
    for root in roots {
        let dest = to.join(&root);
        let parent = dest.parent().unwrap();
        std::fs::create_dir_all(parent)?;
        let tmp = parent.join(format!(".typhiv-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        for i in 0..zip.len() {
            let mut f = zip.by_index(i).map_err(|e| Error::msg(e.to_string()))?;
            let Some(rel) = f.name().strip_prefix(&format!("{root}/")).map(str::to_string) else { continue };
            if f.is_dir() || Path::new(&rel).components().any(|c| !matches!(c, Component::Normal(_))) { continue }
            let out = tmp.join(&rel);
            std::fs::create_dir_all(out.parent().unwrap())?;
            let mut bytes = vec![];
            f.read_to_end(&mut bytes)?;
            std::fs::write(out, bytes)?;
        }
        // Another Typhiv may have been quicker.
        if let Err(e) = std::fs::rename(&tmp, &dest) {
            let _ = std::fs::remove_dir_all(&tmp);
            if !dest.is_dir() { return Err(e.into()) }
        }
    }
    Ok(())
}
