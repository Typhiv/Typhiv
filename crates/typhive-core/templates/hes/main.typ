// REPORT
//   settings/name.typ : title, authors, professors, language...
//   references/       : acronyms, abbreviations, glossary and sources
//   assets/           : images, code and appendices
#import "layout/0_lib.typ": *

#report[
  #include "0_introduction.typ"
  // add your other chapters here: #include "1_chapter.typ"

  #pagebreak()
  #include "conclusion.typ"
]

// Appendices: declare them below
//   PDF:  #pdf("example.pdf", "Title", start: 2, end: 3, label: <ann:reference1>)
//   .typ: #appendix-typ("example_tables.typ", "Title", label: <ann:reference3>)
//         (the file must be in the assets/appendices/ folder; option flipped: true = landscape page)
// Display: see "show-appendices" in settings/name.typ
//   false -> an appendix only appears if it is cited in the text (@ann:reference1)
//   true  -> all the appendices below always appear

#appendices[
  #pdf("example.pdf", "exemple ", start: 2, end: 3, label: <ann:reference1>)
  #pdf("example.pdf", "exemple 2 ", start: 1, end: 1, label: <ann:reference2>, flipped: true)
  #appendix-typ("example_tables.typ", "Tableaux de mesures", label: <ann:reference3>)
]
