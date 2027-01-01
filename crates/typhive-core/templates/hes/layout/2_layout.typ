// END LISTS AND APPENDICES
#import "@preview/glossarium:0.5.10": print-glossary, there-are-refs
#import "../settings/name.typ": *
// The names in references/ are the ones used by the Typhiv app: do not rename them
#import "../references/acronymes.typ": mes-acronymes as my-acronyms
#import "../references/abreviations.typ": mes-abreviations as my-abbreviations
#import "../references/termes.typ": mes-termes as my-terms
#import "6_validation.typ": *

// --- References cited in the text ------------------------
#let cited-refs = state("cited-refs", ())

// --- Appendices ------------------------------------------

// An appendix is displayed if:
//   - show-appendices = true (settings/name.typ): always
//   - otherwise: only if it is cited in the text (@ann:...)
// Must be called inside a `context` block.
#let appendix-visible(label) = {
  if config.show-appendices { true } else { str(label) in cited-refs.final() }
}

// Attaches the label (if there is one) to the element
#let attach-label(element, label) = if label == none { element } else { [#element #label] }

#let pdf(filename, title, start: 1, end: 1, label: none, flipped: false) = {
  // Arguments are checked even if the appendix is not cited (and so not displayed)
  let example = "#pdf(\"example.pdf\", \"" + word-title + "\", start: 1, end: 2, label: <ann:schema>)"
  check-type(
    filename, (str,), "pdf()", nth-argument("filename", 1),
    translate("le nom d'un fichier du dossier assets/appendices", "the name of a file in the assets/appendices folder", "der Name einer Datei im Ordner assets/appendices"),
    example: example,
  )
  let origin = "pdf(\"" + filename + "\")"
  check-content(title, "pdf()", nth-argument("title", 2), example: example)
  check-int(start, origin, "start", min: 1, example: example)
  check-int(end, origin, "end", min: 1, example: example)
  assert(
    start <= end,
    message: error-message(origin, translate(
      "« start » (" + str(start) + ") ne peut pas être plus grand que « end » (" + str(end) + ").",
      "\"start\" (" + str(start) + ") cannot be greater than \"end\" (" + str(end) + ").",
      "„start“ (" + str(start) + ") darf nicht grösser als „end“ (" + str(end) + ") sein.",
    )),
  )
  check-type(
    label, (std.label,), origin, "label", expected-label,
    example: label-example("ann:schema"),
    optional: config.show-appendices,
  )
  check-bool(flipped, origin, "flipped", example: "flipped: true")

  context {
    if appendix-visible(label) {
      let path = "/assets/appendices/" + filename
      let fig = figure(
        image(path, page: start, width: 100%, height: 100%, fit: "contain"),
        caption: title,
        kind: "appendix",
        supplement: [#words.appendix],
        numbering: "A",
        outlined: true,
      )

      page(margin: 0cm, header: none, footer: none, flipped: flipped)[
        #show figure.where(kind: "appendix"): it => it.body
        #attach-label(fig, label)
      ]

      for p in range(start + 1, end + 1) {
        page(margin: 0cm, header: none, footer: none, flipped: flipped)[
          #image(path, page: p, width: 100%, height: 100%, fit: "contain")
        ]
      }
    }
  }
}

// Appendix built from a .typ file (tables, text, images...)
//   #appendix-typ("measurements.typ", "Measurement table", label: <ann:mesures>)
//       -> displays the file assets/appendices/measurements.typ
//   #appendix-typ([ #table(...) ], "Title", label: <ann:x>)
//       -> content written directly between brackets
// Option: flipped: true (landscape page, useful for a large table)
#let appendix-typ(source, title, label: none, flipped: false) = {
  let origin = "appendix-typ()"
  let example = "#appendix-typ(\"measurements.typ\", \"" + word-title + "\", label: <ann:mesures>)"
  check-type(
    source, (str, content), origin, nth-argument("source", 1),
    translate(
      "le nom d'un fichier du dossier assets/appendices ou un bloc [ ... ]",
      "the name of a file in the assets/appendices folder or a block [ ... ]",
      "der Name einer Datei im Ordner assets/appendices oder ein Block [ ... ]",
    ),
    example: example,
  )
  check-content(title, origin, nth-argument("title", 2), example: example)
  check-type(
    label, (std.label,), origin, "label", expected-label,
    example: label-example("ann:mesures"),
    optional: config.show-appendices,
  )
  check-bool(flipped, origin, "flipped", example: "flipped: true")

  // The file is always loaded (errors show up immediately), but only displayed if the appendix is visible
  let body = if type(source) == str { include ("/assets/appendices/" + source) } else { source }

  context {
    if appendix-visible(label) {
      let fig = figure(
        // The figures, tables and headings of an appendix do not appear in the
        // report's lists (only the appendix itself is listed, in the list of appendices)
        {
          set figure(outlined: false)
          show figure.where(kind: image): set figure(supplement: words.figure)
          set heading(outlined: false)
          body
        },
        caption: title,
        kind: "appendix",
        supplement: [#words.appendix],
        numbering: "A",
        outlined: true,
      )

      page(margin: 2cm, header: none, footer: none, flipped: flipped)[
        #set text(size: 11pt, lang: config.language)
        // Each appendix has its own numbering, which restarts at 1
        #for type-figure in (image, table, raw) {
          counter(figure.where(kind: type-figure)).update(0)
        }
        #counter(math.equation).update(0)
        #counter(heading).update(0)
        #set math.equation(numbering: if config.numbering { "(1)" } else { none }, supplement: none)
        #show figure.where(kind: "appendix"): it => {
          let number = context it.counter.display(it.numbering)
          block(width: 100%, below: 1em, breakable: false)[
            #text(size: 16pt, weight: "bold")[#it.supplement #number: #it.caption.body]
            #v(-0.2em)
            #line(length: 100%)
          ]
          it.body
        }
        #attach-label(fig, label)
      ]
    }
  }
}

// Block to place after #report[...] in main.typ.
#let appendices(body) = {
  check-type(body, (content,), "appendices()", word-content, expected-appendices, example: "#appendices[\n  #pdf(\"example.pdf\", \"" + word-title + "\", label: <ann:schema>)\n]")

  context {
    let n = query(figure.where(kind: "appendix")).len()

    // Page break + "Appendices" title page, only if there are displayed appendices
    if n > 0 {

      page(header: none, footer: none, margin: 2mm)[
        #align(center + horizon)[
          #text(size: 40pt, weight: "bold")[
            #if n > 1 [#words.appendices] else [#words.appendix]
          ]
        ]
      ]
    }
  }

  set page(header: none, footer: none)
  body
}

// --- Acronyms, abbreviations, glossary -------------------

// List displayed only if at least one of its entries is cited
#let entries-table(title, entries) = context {
  if there-are-refs(entry-list: entries) {
    heading(level: 1, numbering: none)[#title]
    set figure(outlined: false)
    print-glossary(entries)
  }
}

// Lists without any cited entry stay invisible, but glossarium must know them
#let hidden-glossary() = context {
  for entries in (my-acronyms, my-abbreviations, my-terms) {
    if entries.len() > 0 and not there-are-refs(entry-list: entries) {
      place(hide(print-glossary(entries)))
    }
  }
}

// --- End lists -------------------------------------------

// List of the figures of one kind, only if there are any.
// outlined: true -> ignores figures and tables placed in the appendices
#let figures-list(title, type-figure) = context {
  if query(figure.where(kind: type-figure, outlined: true)).len() > 0 {
    heading(level: 1, numbering: none)[#title]
    outline(title: none, target: figure.where(kind: type-figure), indent: auto)
  }
}

#let final-lists() = {
  // Titles smaller than chapter headings, aligned with the text and
  // never separated from their content at the bottom of a page
  show heading.where(level: 1): it => block(above: 1.1cm, below: 0.5cm, sticky: true)[
    #text(size: 16pt, weight: "bold")[#it.body]
  ]

  figures-list(words.list-figures, image)
  figures-list(words.list-tables, table)

  // Always loaded (@key citations need it), but only displayed
  // if there is at least one citation
  {
    show bibliography: it => if query(cite).len() > 0 { it }
    bibliography("../references/refs.bib", title: [#words.bibliography], style: "ieee")
  }

  entries-table(words.list-acronyms, my-acronyms)
  entries-table(words.list-abbreviations, my-abbreviations)
  entries-table(words.glossary, my-terms)
  figures-list(words.list-appendices, "appendix")

  // Marker used by the footer to compute the total number of pages
  // (placed after all the lists: the appendices are not counted)
  [#metadata(none)<report-end>]
}
