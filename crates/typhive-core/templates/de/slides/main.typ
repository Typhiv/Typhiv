// Präsentation — {{name}}
// Jede Überschrift der Ebene 1 (= …) beginnt eine neue Folie. „==“ sind Zwischenüberschriften.
// #notes[…]: Ihre Notizen, nur auf dem Referentenbildschirm sichtbar. #pas-a-pas + #apparait(2)[…]: Inhalt, der Schritt für Schritt erscheint.
#import "diapo.typ": *
#let accent = rgb("#1f5f8b")
#let hintergrund = rgb("#f4f7fa")

#set document(title: "{{name}}")
#set page(
  paper: "presentation-16-9",
  margin: (x: 2.2cm, top: 1.8cm, bottom: 1.9cm),
  fill: hintergrund,
  footer: context {
    set text(size: 11pt, fill: luma(110))
    [{{name}} #h(1fr) #counter(page).display("1 / 1", both: true)]
  },
)
#set text(font: "Libertinus Serif", size: 22pt, lang: "de")
#set par(leading: 0.7em)
#set list(spacing: 0.7em)
#show heading.where(level: 1): it => {
  pagebreak(weak: true)
  block(below: 0.6em, text(size: 36pt, weight: "bold", fill: accent, it.body))
}
#show heading.where(level: 2): it => block(above: 0.4em, below: 0.5em, text(size: 24pt, weight: "bold", fill: luma(60), it.body))

// ── Titelfolie ────────────────────────────────────────────
#page(margin: 2.5cm, fill: accent, footer: none)[
  #set text(fill: white)
  #align(left + horizon)[
    #text(size: 44pt, weight: "bold")[{{name}}]
    #v(0.5em)
    #text(size: 22pt)[Untertitel der Präsentation]
    #v(2em)
    #text(size: 16pt)[Vorname Nachname · #datetime.today().display("[day].[month].[year]")]
  ]
]

= Übersicht

+ Hintergrund
+ Methode
+ Ergebnisse
+ Fazit

#notes[Ihre Notizen erscheinen hier, unter den Folien, auf dem Referentenbildschirm (Taste P während der Präsentation).]

#pas-a-pas[
  = Hintergrund

  - Ein Gedanke pro Zeile, keine langen Sätze
  #apparait(2)[- Höchstens drei oder vier Punkte]
  #apparait(3)[- Lieber zeigen als schreiben]

  #notes[Die Punkte erscheinen einzeln: Pfeiltaste rechts für den nächsten.]
]

= Methode

#grid(
  columns: (1fr, 1fr),
  gutter: 1.5cm,
  [
    == Schritt 1
    Beschreiben Sie kurz den ersten Schritt.
  ],
  [
    == Schritt 2
    Dann den zweiten, daneben.
  ],
)

= Ergebnisse

#align(center)[
  #rect(width: 80%, height: 6.5cm, stroke: 1pt + luma(170), fill: white)[
    #align(center + horizon)[
      #text(size: 16pt, fill: luma(110))[Fügen Sie ein Bild ein: `#image("bild.png", height: 6cm)`]
    ]
  ]
]

= Fazit

- Das Wichtigste
- Nächste Schritte
- Vielen Dank für Ihre Aufmerksamkeit: Fragen?
