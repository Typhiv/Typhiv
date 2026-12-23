#set page(paper: "a4", margin: 2.5cm, numbering: "1")
#set text(font: "Libertinus Serif", size: 11pt, lang: "de")
#set heading(numbering: "1.1")
#set par(justify: true)

#align(center + horizon)[
  #text(size: 28pt, weight: "bold")[{{name}}]

  #v(1em)
  Vorname Nachname

  #datetime.today().display("[day].[month].[year]")
]
#pagebreak()

#outline(title: "Inhaltsverzeichnis")
#pagebreak()

= Einleitung

Stellen Sie hier den Hintergrund und das Ziel vor.

= Hauptteil

== Erster Teil

Text mit einem Zitat @beispiel.

= Fazit

#bibliography("references.bib", title: "Literaturverzeichnis")
