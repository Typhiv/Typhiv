#set page(paper: "a4", margin: 2.5cm, numbering: "1")
#set text(font: "Libertinus Serif", size: 11pt, lang: "fr")
#set heading(numbering: "1.1")
#set par(justify: true)

#align(center + horizon)[
  #text(size: 28pt, weight: "bold")[{{name}}]

  #v(1em)
  Prénom Nom

  #datetime.today().display("[day]/[month]/[year]")
]
#pagebreak()

#outline(title: "Table des matières")
#pagebreak()

= Introduction

Présentez ici le contexte et l'objectif.

= Développement

== Première partie

Texte avec une citation @exemple.

= Conclusion

#bibliography("references.bib", title: "Bibliographie")
