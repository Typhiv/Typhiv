// Template: https://github.com/amaurywailliez2005/hes-typst-report_Wailliez-Amaury
// ENTRY POINT OF THE TEMPLATE: the only line to put at the top of your files is
//   #import "layout/0_lib.typ": *
#import "@preview/glossarium:0.5.10": make-glossary, print-glossary, register-glossary
#import "@preview/lilaq:0.5.0" as lq
#import "../settings/name.typ": *
// The names in references/ are the ones used by the Typhiv app: do not rename them
#import "../references/acronymes.typ": mes-acronymes as my-acronyms
#import "../references/abreviations.typ": mes-abreviations as my-abbreviations
#import "../references/termes.typ": mes-termes as my-terms
#import "6_validation.typ": *
#import "1_layout.typ": *
#import "2_layout.typ": *
#import "3_box_layout.typ": *
#import "4_cover_page_layout.typ": cover-page

// Checks what you filled in: clear message if something is missing
#check-config(config, authors, professors)
#check-entries(my-acronyms, "references/acronymes.typ")
#check-entries(my-abbreviations, "references/abreviations.typ")
#check-entries(my-terms, "references/termes.typ")
#check-unique-keys(
  ("references/acronymes.typ", my-acronyms),
  ("references/abreviations.typ", my-abbreviations),
  ("references/termes.typ", my-terms),
)

#let all-entries = my-acronyms + my-abbreviations + my-terms

// Enables the glossary + records the cited references (see cited-refs)
#let base-setup(doc) = {
  show: make-glossary
  register-glossary(all-entries)

  show ref: it => {
    cited-refs.update(a => a + (str(it.target),))
    it
  }

  doc
}

// Table of contents: chapters in bold, slightly spaced out
#let table-of-contents() = {
  heading(level: 1, numbering: none, outlined: false)[#words.table-of-contents]

  show outline.entry.where(level: 1): set text(weight: "bold")
  show outline.entry.where(level: 1): set block(above: 1.1em)
  outline(title: none, indent: auto)
  pagebreak(weak: true)
}

// Automatic end sections: signature, lists, bibliography
#let document-end() = {
  include "5_signature.typ"
  hidden-glossary()
  pagebreak(weak: true)
  final-lists()
}

// REPORT

// Full report:  #report[ ... ]
#let report(doc) = {
  set document(
    title: config.title,
    author: authors.filter(a => a.active).map(a => a.first-name + " " + a.last-name).join(", "),
    keywords: config.course + ", " + config.subtitle,
    date: auto,
  )
  set text(size: 11pt, lang: config.language)
  show: base-setup

  // Cover page, followed by the table of contents (if enabled)
  if config.cover-page {
    cover-page()
    counter(page).update(1)
  }

  show: page-layout
  set math.equation(numbering: if config.numbering { "(1)" } else { none })

  if config.cover-page { table-of-contents() }

  doc
  document-end()
}

// Draft (without cover page):  #show: draft-report()
// appendices-content: (optional) block of appendices
//   e.g. [ #pdf("example.pdf", "Title", label: <ann:a1>) ]
#let draft-report(appendices-content: none) = {
  check-type(
    appendices-content, (content,), "draft-report()", "appendices-content",
    expected-appendices,
    example: "#show: draft-report(appendices-content: [ #pdf(\"example.pdf\", \"" + word-title + "\", label: <ann:a1>) ])",
    optional: true,
  )

  doc => {
    set text(size: 11pt, lang: config.language)
    counter(page).update(1)

    show: base-setup
    show: page-layout
    set math.equation(numbering: if config.numbering { "(1)" } else { none })

    doc
    document-end()

    if appendices-content != none {
      appendices(appendices-content)
    }
  }
}

// Other name of #pdf
#let pdf-appendix = pdf
