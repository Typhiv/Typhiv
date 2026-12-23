// Laborbericht — {{name}}
#set document(title: "{{name}}")
#set page(paper: "a4", margin: 2.5cm, numbering: "1", number-align: center)
#set text(font: "Libertinus Serif", size: 11pt, lang: "de")
#set par(justify: true)
#set heading(numbering: "1.1")
#set math.equation(numbering: "(1)")
#show heading.where(level: 1): set text(size: 15pt)
#show heading: set block(above: 1.4em, below: 0.8em)
#show figure.caption: set text(size: 9.5pt)
#show figure: set block(above: 1.4em, below: 1.4em)

// ── Titelseite ───────────────────────────────────────────
#align(center)[
  #v(1fr)
  #text(size: 12pt, tracking: 0.1em)[LABORBERICHT]
  #v(0.8em)
  #text(size: 24pt, weight: "bold")[{{name}}]
  #v(1.5em)
  #grid(
    columns: (auto, auto),
    column-gutter: 1.2em,
    row-gutter: 0.7em,
    align: (right, left),
    [*Kurs*], [Name des Kurses],
    [*Verfasser*], [Vorname Nachname, Vorname Nachname],
    [*Gruppe*], [Gruppe 1],
    [*Betreuung*], [Vorname Nachname],
    [*Versuchstag*], [01.01.2026],
    [*Abgabedatum*], [#datetime.today().display("[day].[month].[year]")],
  )
  #v(2fr)
]
#pagebreak()

= Ziel

Beschreiben Sie in zwei oder drei Sätzen, was der Versuch messen oder überprüfen soll.

= Theoretische Grundlagen

Nennen Sie die verwendeten Gesetze. Gleichungen sind nummeriert und können zitiert werden: @gl-geschwindigkeit verbindet die Geschwindigkeit $v$ mit der Strecke $d$ und der Zeit $t$.

$ v = d / t $ <gl-geschwindigkeit>

= Material und Methode

== Material

- Messgerät (Typ, Genauigkeit)
- Probe oder Versuchsaufbau
- Stoppuhr, Lineal, Waage …

== Durchführung

+ Den Aufbau vorbereiten und den Nullpunkt der Geräte prüfen.
+ Jede Messung mindestens dreimal durchführen.
+ Die Werte und ihre Unsicherheit in die Tabelle eintragen.

= Ergebnisse

Die Messwerte stehen in @tab-messwerte; der Verlauf ist in @abb-kurve dargestellt.

#figure(
  table(
    columns: (1fr, 1fr, 1fr),
    align: center,
    stroke: 0.5pt + luma(150),
    fill: (_, y) => if y == 0 { luma(235) },
    table.header[*Versuch*][*Strecke $d$ (m)*][*Zeit $t$ (s)*],
    [1], [1,00], [0,52],
    [2], [1,00], [0,49],
    [3], [1,00], [0,51],
  ),
  caption: [Während des Versuchs aufgenommene Messwerte.],
) <tab-messwerte>

#figure(
  kind: image,
  supplement: [Abbildung],
  rect(width: 70%, height: 5cm, stroke: 0.5pt + luma(150), fill: luma(248))[
    #align(center + horizon)[Fügen Sie hier Ihr Diagramm ein: `#image("abbildung.png")`]
  ],
  caption: [Verlauf der gemessenen Größe.],
) <abb-kurve>

= Diskussion

Vergleichen Sie Ihre Ergebnisse mit der Theorie. Nennen Sie die Fehlerquellen (Genauigkeit der Geräte, Messbedingungen) und schätzen Sie die Gesamtunsicherheit ab. Eine Quelle kann zitiert werden: @beispiel.

= Fazit

Beantworten Sie die Zielfrage: Bestätigt die Messung die Theorie? Mit welcher Genauigkeit?

#bibliography("references.bib", title: "Literatur")
