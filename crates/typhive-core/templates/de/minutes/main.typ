// Besprechungsprotokoll — {{name}}
#let accent = rgb("#2b6a4f")

#set document(title: "{{name}}")
#set page(paper: "a4", margin: (x: 2.2cm, y: 2.2cm), numbering: "1 / 1", number-align: right)
#set text(font: "Libertinus Serif", size: 11pt, lang: "de")
#set par(justify: true)
#set heading(numbering: none)
#show heading.where(level: 1): it => block(above: 1.6em, below: 0.7em)[
  #text(fill: accent, size: 13pt, it.body)
  #v(-0.5em)
  #line(length: 100%, stroke: 0.6pt + accent)
]

#text(size: 22pt, weight: "bold")[Besprechungsprotokoll]\
#text(size: 13pt, fill: luma(90))[{{name}}]

#v(0.8em)
#grid(
  columns: (3.2cm, 1fr),
  row-gutter: 0.6em,
  [*Datum*], [01.01.2026, 14:00 – 15:30 Uhr],
  [*Ort*], [Raum oder Link zur Videokonferenz],
  [*Protokoll*], [Vorname Nachname],
  [*Anwesend*], [Vorname Nachname, Vorname Nachname, Vorname Nachname],
  [*Entschuldigt*], [Vorname Nachname],
)

= Tagesordnung

+ Stand der Arbeiten
+ Zu entscheidendes Thema
+ Verschiedenes

= Besprochene Punkte

== Stand der Arbeiten
Zusammenfassung der Diskussion in wenigen Sätzen: was gesagt wurde, von wem, und was wichtig ist.

== Zu entscheidendes Thema
Die erwogenen Möglichkeiten und die Argumente.

= Beschlüsse

- *Beschluss 1.* Was beschlossen wurde, in einem Satz.
- *Beschluss 2.* Ein weiterer Beschluss aus der Besprechung.

= Aufgaben

#table(
  columns: (2.2fr, 1.1fr, 1fr),
  stroke: 0.5pt + luma(170),
  inset: 7pt,
  fill: (_, y) => if y == 0 { accent.lighten(80%) },
  table.header[*Aufgabe*][*Zuständig*][*Bis*],
  [Ersten Entwurf des Dokuments schreiben], [Name], [15.01.2026],
  [Einladung an das Team schicken], [Name], [08.01.2026],
  [Budget freigeben], [Name], [22.01.2026],
)

= Nächste Besprechung

01.02.2026, 14:00 Uhr, gleicher Ort. Geplante Themen: Durchsicht der Aufgaben, Stand des Zeitplans.
