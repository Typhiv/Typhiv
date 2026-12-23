// Lebenslauf — {{name}}
// Ersetzen Sie die Beispieltexte. Jedes „#eintrag(…)“ ist eine Zeile des Lebenslaufs: kopieren Sie sie, um weitere hinzuzufügen.
#let accent = rgb("#1f5f8b")
#let grau = luma(90)

#set document(title: "{{name}}")
#set page(paper: "a4", margin: (x: 1.9cm, y: 1.6cm))
#set text(font: "Libertinus Serif", size: 10.5pt, lang: "de")
#set par(justify: false, leading: 0.62em)
#set list(indent: 0.4em, body-indent: 0.5em, spacing: 0.5em)

#let abschnitt(titel) = {
  v(0.9em)
  text(size: 11.5pt, weight: "bold", fill: accent, tracking: 0.04em, upper(titel))
  v(-0.55em)
  line(length: 100%, stroke: 0.7pt + accent)
  v(0.2em)
}

#let eintrag(wann, titel, ort: none, inhalt) = grid(
  columns: (3.3cm, 1fr),
  gutter: 0.9em,
  text(fill: grau)[#wann],
  [*#titel*#if ort != none [ — #ort]\ #inhalt],
)
#v(0.15em)

// ── Kopf ───────────────────────────────────────────────────
#align(center)[
  #text(size: 26pt, weight: "bold", fill: accent)[Vorname Nachname]\
  #v(0.2em)
  #text(size: 12pt, fill: grau)[Angestrebte Stelle]\
  #v(0.35em)
  name\@beispiel.de #h(0.8em) · #h(0.8em) +49 170 0000000 #h(0.8em) · #h(0.8em) Stadt, Land
]

#abschnitt[Profil]
Zwei oder drei Sätze über Ihren Werdegang, Ihre Stärken und das, was Sie suchen.

#abschnitt[Berufserfahrung]
#eintrag("2023 – heute", "Aktuelle Stelle", ort: "Unternehmen, Stadt")[
  - Wichtigste Aufgabe oder Leistung, wenn möglich mit einem messbaren Ergebnis.
  - Weitere wichtige Verantwortung.
]
#v(0.5em)
#eintrag("2021 – 2023", "Frühere Stelle", ort: "Anderes Unternehmen, Stadt")[
  - Was Sie erreicht haben.
  - Die verwendeten Werkzeuge oder Methoden.
]

#abschnitt[Ausbildung]
#eintrag("2018 – 2021", "Erworbener Abschluss", ort: "Schule oder Universität")[Note, Schwerpunkt, wichtiges Projekt.]
#v(0.5em)
#eintrag("2018", "Abitur", ort: "Gymnasium")[Fächer, Note.]

#abschnitt[Kenntnisse]
#grid(
  columns: (3.3cm, 1fr),
  gutter: 0.9em,
  row-gutter: 0.6em,
  text(fill: grau)[Fachlich], [Typst, Python, Tabellenkalkulation, Projektmanagement],
  text(fill: grau)[Werkzeuge], [Git, Office-Programme, Präsentationssoftware],
  text(fill: grau)[Stärken], [Sorgfalt, Selbstständigkeit, Teamarbeit],
)

#abschnitt[Sprachen]
#grid(
  columns: (3.3cm, 1fr),
  gutter: 0.9em,
  row-gutter: 0.6em,
  text(fill: grau)[Deutsch], [Muttersprache],
  text(fill: grau)[Englisch], [Fließend (Niveau C1)],
  text(fill: grau)[Französisch], [Grundkenntnisse (Niveau A2)],
)

#abschnitt[Interessen]
Sport, Lesen, Ehrenamt: eine Zeile genügt.
