// Semesterarbeit — {{name}}
#let accent = rgb("#7a1f2b")

#set document(title: "{{name}}")
#set text(font: "Libertinus Serif", size: 11pt, lang: "de")
#set par(justify: true, leading: 0.7em, first-line-indent: 0pt)
#set heading(numbering: "1.1")
#set math.equation(numbering: "(1)")
#show heading.where(level: 1): it => {
  pagebreak(weak: true)
  v(1.5cm)
  block[
    #text(size: 11pt, fill: luma(110))[#if it.numbering != none [#if it.numbering == "A.1" [Anhang] else [Kapitel] #counter(heading).display()]]\
    #v(0.2em)
    #text(size: 22pt, weight: "bold", fill: accent, it.body)
  ]
  v(0.8cm)
}
#show heading.where(level: 2): set text(size: 14pt)
#show heading.where(level: 3): set text(size: 12pt, style: "italic")
#show figure.caption: set text(size: 9.5pt)
#show link: set text(fill: accent)

// ── Titelblatt ───────────────────────────────────────────
#page(paper: "a4", margin: 3cm, numbering: none, header: none)[
  #align(center)[
    #text(size: 12pt, tracking: 0.12em, fill: luma(90))[NAME DER HOCHSCHULE · STUDIENGANG]
    #v(1fr)
    #text(size: 11pt, tracking: 0.1em)[SEMESTERARBEIT]
    #v(0.8em)
    #text(size: 28pt, weight: "bold", fill: accent)[{{name}}]
    #v(0.6em)
    #text(size: 14pt, fill: luma(80))[Untertitel oder Forschungsfrage]
    #v(2fr)
    #grid(
      columns: (auto, auto),
      column-gutter: 1.2em,
      row-gutter: 0.7em,
      align: (right, left),
      [*Verfasst von*], [Vorname Nachname],
      [*Betreut von*], [Vorname Nachname],
      [*Semester*], [Herbst 2026],
      [*Datum*], [#datetime.today().display("[day].[month].[year]")],
    )
  ]
]

// ── Vorspann (römische Seitenzahlen) ──────────────────────
#set page(paper: "a4", margin: (x: 2.6cm, y: 2.8cm), numbering: "i", number-align: center)
#counter(page).update(1)

#heading(numbering: none, outlined: false)[Zusammenfassung]
Fassen Sie in etwa zehn Zeilen die Fragestellung, die Methode, die wichtigsten Ergebnisse und das Fazit zusammen. Dieser Text muss ohne den Rest der Arbeit verständlich sein.

#v(1em)
*Stichwörter:* Wort eins, Wort zwei, Wort drei

#pagebreak()
#outline(title: [Inhaltsverzeichnis], depth: 3, indent: auto)

// ── Hauptteil (arabische Seitenzahlen, Kopfzeile) ─────────
#set page(
  numbering: "1",
  // Kopfzeile: Titel des aktuellen Kapitels, außer auf der Seite, auf der ein Kapitel beginnt.
  header: context {
    let kapitel = query(selector(heading.where(level: 1, outlined: true)))
    let hier = here().page()
    let vorher = kapitel.filter(h => h.location().page() < hier)
    if vorher.len() > 0 and not kapitel.any(h => h.location().page() == hier) {
      set text(size: 9pt, fill: luma(100))
      [#vorher.last().body #h(1fr) {{name}}]
      v(-0.6em)
      line(length: 100%, stroke: 0.4pt + luma(190))
    }
  },
)
#counter(page).update(1)

= Einleitung

Stellen Sie den Hintergrund, die Fragestellung und das Ziel der Arbeit vor und kündigen Sie dann den Aufbau an.

= Stand der Forschung

== Erstes Thema

Fassen Sie zusammen, was es schon gibt, und zitieren Sie Ihre Quellen @beispiel.

== Zweites Thema

Eine nummerierte Gleichung: @energie.

$ E = m c^2 $ <energie>

= Methode

Beschreiben Sie Ihr Vorgehen so genau, dass eine andere Person es wiederholen kann.

#figure(
  kind: image,
  supplement: [Abbildung],
  rect(width: 75%, height: 4.5cm, stroke: 0.5pt + luma(150), fill: luma(248))[
    #align(center + horizon)[Schema der Methode: `#image("schema.png")`]
  ],
  caption: [Überblick über die Methode.],
) <abb-methode>

@abb-methode fasst die Schritte zusammen.

= Ergebnisse und Diskussion

#figure(
  table(
    columns: (1fr, 1fr, 1fr),
    align: center,
    stroke: 0.5pt + luma(150),
    fill: (_, y) => if y == 0 { luma(235) },
    table.header[*Fall*][*Wert*][*Abweichung*],
    [A], [12,4], [+0,3],
    [B], [11,9], [−0,2],
  ),
  caption: [Wichtigste Ergebnisse.],
) <tab-ergebnisse>

Deuten Sie @tab-ergebnisse: Was zeigen diese Zahlen, und wo liegen die Grenzen Ihres Ansatzes?

= Fazit

Wiederholen Sie die Antwort auf die Ausgangsfrage und schlagen Sie dann weitere Schritte vor.

#bibliography("references.bib", title: "Literaturverzeichnis")

// ── Anhang ─────────────────────────────────────────────────
#set heading(numbering: "A.1")
#counter(heading).update(0)

= Ergänzende Daten

Fügen Sie hier ausführliche Tabellen, Code oder Fragebögen hinzu.
