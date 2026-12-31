//! Theme of a presentation: a small `theme.typ` file, settings first, that the user can edit. The document only gets two
//! lines, after its own settings: removing them brings the old look back.
use std::path::Path;

use serde::Deserialize;

use crate::deck::Rewrite;
use crate::engine::CompileRequest;
use crate::error::{Error, Result};

pub const FILE: &str = "theme.typ";
/// The project already has a `theme.typ` that is not Typhiv's.
const OTHER: &str = "theme-presentation.typ";
const LAYOUT: &str = include_str!("theme.typ");

#[derive(Debug, Clone, Deserialize)]
pub struct Choice {
    pub accent: String,
    pub background: String,
    pub ink: String,
    /// `None`: the font of the document.
    pub font: Option<String>,
    /// Size of the text and of the headings, in points. `None`: the size of the document.
    pub size: Option<f64>,
    pub title_size: f64,
    /// `simple`, `trait`, `bandeau`, `centre`.
    pub titles: String,
    /// `document`, `titre-numero`, `numero`, `aucun`.
    pub footer: String,
}

/// Page number of the themes up to 0.6.4: it also counted the steps of a slide.
const NUMBER_OLD: &str = "    counter(page).display(\"1 / 1\", both: true)";

/// The lines that replace it, taken from today's layout.
fn number_now() -> String {
    let all = LAYOUT.replace("\r\n", "\n");
    let from = all.find("    // A slide in several steps").unwrap_or(0);
    all[from..].lines().take(4).map(|l| format!("{l}\n")).collect()
}

/// A `theme.typ` of 0.6.4 with the right slide number, the rest untouched. `None`: nothing to change.
pub(crate) fn renewed(text: &str) -> Option<String> {
    let old = |l: &str| l.trim_end_matches(['\n', '\r']) == NUMBER_OLD;
    (ours(text) && text.split_inclusive('\n').any(old)).then(|| text.split_inclusive('\n').map(|l| if old(l) { number_now() } else { l.to_string() }).collect())
}

/// Comments of the file: title, then one per setting, then the title of the second part.
const WORDS: [[&str; 12]; 3] = [
    [
        "Thème de la présentation. Ce fichier est à vous : changez les réglages ci-dessous, toute la présentation suit.",
        "couleur des titres", "couleur du fond", "couleur du texte", "police (none : celle du document)", "taille du texte (none : celle du document)", "taille des titres",
        "titres : \"simple\", \"trait\", \"bandeau\" ou \"centre\"", "bas de page : \"titre-numero\", \"numero\", \"aucun\" ou \"document\" (le vôtre)", "chaque titre « = » ouvre une diapositive",
        "La mise en page. À changer seulement si vous connaissez Typst.", "Thème de la présentation : couleurs, police et titres se changent dans",
    ],
    [
        "Theme of the presentation. This file is yours: change the settings below, the whole presentation follows.",
        "colour of the headings", "background colour", "text colour", "font (none: the document's)", "text size (none: the document's)", "heading size",
        "headings: \"simple\", \"trait\" (line), \"bandeau\" (band) or \"centre\"", "footer: \"titre-numero\" (title and number), \"numero\", \"aucun\" (none) or \"document\" (yours)", "each “=” heading starts a slide",
        "The layout. Change it only if you know Typst.", "Theme of the presentation: colours, font and headings are set in",
    ],
    [
        "Design der Präsentation. Diese Datei gehört Ihnen: Ändern Sie die Einstellungen unten, die ganze Präsentation folgt.",
        "Farbe der Überschriften", "Hintergrundfarbe", "Textfarbe", "Schriftart (none: die des Dokuments)", "Textgröße (none: die des Dokuments)", "Größe der Überschriften",
        "Überschriften: \"simple\", \"trait\" (Linie), \"bandeau\" (Balken) oder \"centre\" (zentriert)", "Fußzeile: \"titre-numero\" (Titel und Nummer), \"numero\", \"aucun\" (keine) oder \"document\" (Ihre)", "jede „=“-Überschrift beginnt eine Folie",
        "Das Layout. Nur ändern, wenn Sie Typst kennen.", "Design der Präsentation: Farben, Schriftart und Überschriften ändern Sie in",
    ],
];

const NAMES: [&str; 9] = ["accent", "fond", "encre", "police", "taille", "taille-titres", "style-titres", "bas-de-page", "titre-ouvre"];

fn settings(c: &Choice, heads: bool) -> Result<[String; 9]> {
    let color = |s: &str| {
        let ok = s.len() == 7 && s.starts_with('#') && s[1..].chars().all(|c| c.is_ascii_hexdigit());
        ok.then(|| format!("rgb(\"{s}\")")).ok_or_else(|| Error::msg(format!("Couleur inconnue : {s}")))
    };
    let pt = |n: f64| format!("{}pt", (n.clamp(6.0, 120.0) * 10.0).round() / 10.0);
    let one_of = |s: &str, all: &[&str]| all.contains(&s).then(|| format!("\"{s}\"")).ok_or_else(|| Error::msg(format!("Réglage inconnu : {s}")));
    let font = c.font.as_deref().map(|f| f.replace(['"', '\\'], "")).filter(|f| !f.trim().is_empty());
    Ok([
        color(&c.accent)?,
        color(&c.background)?,
        color(&c.ink)?,
        // The second one is inside Typhiv: a computer without the first still shows the presentation.
        font.map_or("none".into(), |f| if f == "Libertinus Serif" { format!("\"{f}\"") } else { format!("(\"{f}\", \"Libertinus Serif\")") }),
        c.size.map_or("none".into(), pt),
        pt(c.title_size),
        one_of(&c.titles, &["simple", "trait", "bandeau", "centre"])?,
        one_of(&c.footer, &["document", "titre-numero", "numero", "aucun"])?,
        heads.to_string(),
    ])
}

fn setting_line<'a>(text: &'a str, name: &str) -> Option<&'a str> {
    text.lines().find(|l| l.strip_prefix("#let ").and_then(|r| r.strip_prefix(name)).is_some_and(|r| r.trim_start().starts_with('=')))
}

/// Written by Typhiv (perhaps edited since): all its settings are there.
fn ours(text: &str) -> bool {
    text.contains("#let theme(") && NAMES.iter().all(|n| setting_line(text, n).is_some())
}

fn read(req: &CompileRequest, rel: &str) -> Option<String> {
    req.overlay.get(rel).cloned().or_else(|| std::fs::read_to_string(Path::new(&req.root).join(rel)).ok())
}

/// Lines added to the document.
fn is_added(line: &str, file: &str) -> bool {
    let l = line.trim();
    l == "#show: theme" || (l.starts_with("#import") && l.contains(&format!("{file}\": theme"))) || (l.starts_with("//") && l.ends_with(file) && WORDS.iter().any(|w| l.contains(w[11])))
}

/// What to write to give this theme to the presentation (`None`: take the theme away). Nothing is written here.
pub fn plan(req: &CompileRequest, choice: Option<&Choice>, lang: &str) -> Result<Vec<Rewrite>> {
    let words = &WORDS[match lang { "en" => 1, "de" => 2, _ => 0 }];
    let main = read(req, &req.main).ok_or_else(|| Error::msg("Fichier introuvable."))?;
    let file = if read(req, FILE).is_none_or(|t| ours(&t)) { FILE } else { OTHER };
    let (mut bare, mut themed) = (String::new(), false);
    let mut skip_blank = false;
    for l in main.split_inclusive('\n') {
        if is_added(l, file) {
            themed = true;
            skip_blank = true;
        } else if !std::mem::take(&mut skip_blank) || !l.trim().is_empty() {
            bare += l;
        }
    }
    let Some(c) = choice else {
        return Ok(if themed { vec![Rewrite { file: req.main.clone(), before: main, after: bare }] } else { vec![] });
    };
    if ["@preview/touying", "@preview/polylux", "@preview/diatypst"].iter().any(|p| main.contains(p)) {
        return Err(Error::msg("Cette présentation utilise déjà les thèmes d'un paquet (touying, polylux…) : changez-les dans son code."));
    }
    let head = crate::deck::head(&bare, &crate::deck::makers(&bare, &req.main, &|p| read(req, p))).ok_or_else(|| Error::msg("Ce document n'a pas encore de diapositive."))?;
    let values = settings(c, head.heads)?;
    let mut out = vec![];
    let old = read(req, file).filter(|t| ours(t));
    let text = match &old {
        // Already there: only the settings change, the rest may have been edited.
        Some(t) => t
            .split_inclusive('\n')
            .map(|l| match NAMES.iter().position(|n| setting_line(t, n) == Some(l.trim_end_matches(['\n', '\r']))) {
                Some(k) => format!("#let {} = {} // {}\n", NAMES[k], values[k], words[k + 1]),
                None if l.trim_end_matches(['\n', '\r']) == NUMBER_OLD => number_now(),
                None => l.to_string(),
            })
            .collect(),
        None => {
            let lines: String = NAMES.iter().zip(&values).zip(&words[1..]).map(|((n, v), w)| format!("#let {n} = {v} // {w}\n")).collect();
            format!("// {}\n{lines}{}", words[0], LAYOUT.replace("\r\n", "\n").replace("{{layout}}", words[10]))
        }
    };
    if old.as_ref() != Some(&text) {
        out.push(Rewrite { file: file.into(), before: old.unwrap_or_default(), after: text });
    }
    // The document's own colour names now give the theme's colours (title slide of the included templates).
    let mut names = vec!["theme".to_string()];
    for (n, theirs) in [("accent", vec!["accent"]), ("fond", vec!["fond", "backdrop", "hintergrund", "background"])] {
        for t in theirs.into_iter().filter(|t| head.colours.iter().any(|c| c == t)) {
            names.push(if t == n { n.into() } else { format!("{n} as {t}") });
        }
    }
    let path = if req.main.contains('/') { format!("/{file}") } else { file.to_string() };
    let before = &bare[..head.end];
    let gap = if before.is_empty() || before.ends_with("\n\n") { "" } else if before.ends_with('\n') { "\n" } else { "\n\n" };
    let after = format!("{before}{gap}// {} {file}\n#import \"{path}\": {}\n#show: theme\n\n{}", words[11], names.join(", "), &bare[head.end..]);
    if after != main {
        out.push(Rewrite { file: req.main.clone(), before: main, after });
    }
    Ok(out)
}
