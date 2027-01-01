// PAGE LAYOUT: margins, header, footer, headings, lists, links
#import "../settings/name.typ": *

// Replaces line breaks and blank lines in a title with spaces,
// and removes those at the beginning and at the end
#let strip-breaks(body) = {
  if type(body) != content or not body.has("children") { return body }
  let blanks = ([ ].func(), linebreak, parbreak)
  let pieces = body.children
  while pieces.len() > 0 and pieces.last().func() in blanks { pieces = pieces.slice(0, -1) }
  while pieces.len() > 0 and pieces.first().func() in blanks { pieces = pieces.slice(1) }
  pieces.map(m => if m.func() in (linebreak, parbreak) { [ ] } else { m }).join()
}

#let page-layout(doc) = {
  // PAGE SETUP
  set page(
    margin: (top: 3cm, bottom: 2cm, left: 2.5cm, right: 2.5cm),
    header: [
      #v(0.8cm)
      #grid(
        columns: (auto, 1fr),
        align: (horizon + left, horizon + right),
        gutter: 1em,
        image("../assets/picture/picture_template/" + config.logo, height: 1.2cm),
        text(size: 12pt)[#config.course],
      )
      #v(0cm)
      #line(length: 100%)
    ],
    footer: [
      #show link: set text(fill: black)
      #line(length: 100%, stroke: 0.5pt)
      #text(10pt)[
        #grid(
          columns: (1fr, 1fr, 1fr),
          align: (left, center, right),
          text(fill: black, authors.filter(a => a.active).map(a => link("mailto:" + a.email, a.abbreviation)).join(" & ")),

          config.date,
          context {
            let current = counter(page).display("1")
            let markers = query(<report-end>)
            // LOGICAL number of the last page (accounts for the reset to 1 after the cover page)
            let total = if markers.len() > 0 {
              counter(page).at(markers.last().location()).first()
            } else {
              counter(page).final().at(0)
            }
            [#words.page #current / #total]
          },
        )
      ]
    ],
  )
  set text(size: 11pt)
  set par(justify: true, leading: 0.65em, spacing: 1.2em)
  show figure.where(kind: image): set figure(supplement: words.figure)
  // @eq:... only displays "(1)": write "equation @eq:x" -> "equation (1)"
  set math.equation(supplement: none)

  // NUMBERING AND HEADINGS
  set heading(numbering: "1.1.1")

  let styled-heading(it, size, above, below, dx-move) = {
    set text(size: size)
    block(above: above, below: below)[
      #move(dx: dx-move)[
        #if it.numbering != none {
          stack(
            dir: ltr,
            spacing: 0.5em,
            text(weight: "bold")[#counter(heading).display(it.numbering)],
            if it.level == 1 { text(fill: gray)[|] },
            it.body,
          )
        } else {
          it.body
        }
      ]
    ]
  }

  show heading.where(level: 1): it => styled-heading(it, 25pt, 1.5cm, 0.7cm, -1cm)
  show heading.where(level: 2): it => styled-heading(it, 18pt, 0.8cm, 0.5cm, -0.6cm)
  show heading.where(level: 3): it => styled-heading(it, 14pt, 0.7cm, 0.4cm, -0.3cm)
  show heading.where(level: 4): it => styled-heading(it, 13pt, 0.5cm, 0.4cm, -0.3cm)

  // LISTS (contents, figures, tables, appendices)
  // A line break or blank line in a title/caption would split the entry
  // in two: it is removed, only in these lists.
  show outline.entry: it => {
    let body = it.body()
    let clean = strip-breaks(body)
    if clean == body { return it }
    link(
      it.element.location(),
      text(fill: black, it.indented(
        it.prefix(),
        [#clean #box(width: 1fr, it.fill) #it.page()],
      )),
    )
  }

  // LINKS AND REFERENCES
  show link: set text(fill: rgb("#318aa1"))
  show cite: set text(fill: rgb("#318aa1"))
  show ref: set text(fill: rgb("#318aa1"))

  // REGEX: removes spaces before periods and commas (French)
  show regex("\s+[.,]"): it => it.text.trim()

  doc
}
