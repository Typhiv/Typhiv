#set page(paper: "a4", margin: 2.5cm, numbering: "1")
#set text(font: "Libertinus Serif", size: 11pt, lang: "en")
#set heading(numbering: "1.1")
#set par(justify: true)

#align(center + horizon)[
  #text(size: 28pt, weight: "bold")[{{name}}]

  #v(1em)
  First Last

  #datetime.today().display("[month repr:long] [day padding:none], [year]")
]
#pagebreak()

#outline(title: "Contents")
#pagebreak()

= Introduction

Present the context and the goal here.

= Main part

== First part

Text with a citation @example.

= Conclusion

#bibliography("references.bib", title: "Bibliography")
