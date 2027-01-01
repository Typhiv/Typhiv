#import "../settings/name.typ": *
// Adds the authors' signatures

#show link: set text(fill: black)

#v(2cm)
#align(right)[
  #words.date-text #config.date]

#v(0.5em)

// Number of active authors
#let author-count = authors.filter(a => a.active).len()

// Maximum number of signatures per row (beyond that: new row)
#let max-signatures-per-row = 4

// Alignment depends on the number of authors
#let align-sig = if author-count == 1 { right + bottom } else { center + bottom }

// Signature block of each active author
#let signatures = authors.filter(a => a.active).map(author => [
  #box(height: 3cm, align(bottom + center,
    if author.signature == none {
    image("../assets/picture/picture_template/signature.png", width: 3.4cm)
    } else {
      author.signature
    },
  ))

  #v(1em)
  #author.first-name #author.last-name \
  #text(fill: black, link("mailto:" + author.email, author.email))
])

// Split into balanced rows of at most 4 signatures:
//   1 to 4 authors -> 1 row         5 -> 3 + 2     6 -> 3 + 3
//   7 -> 4 + 3      8 -> 4 + 4      9 -> 3 + 3 + 3 (3 rows beyond 8)
#let rows = if signatures.len() == 0 {
  ()
} else {
  let row-count = calc.ceil(signatures.len() / max-signatures-per-row)
  let per-row = calc.ceil(signatures.len() / row-count)
  range(0, row-count)
    .map(i => signatures.slice(calc.min(i * per-row, signatures.len()), calc.min((i + 1) * per-row, signatures.len())))
    .filter(row => row.len() > 0)
}

// Each row is a centered grid; the block is never split across 2 pages
#block(breakable: false)[
  #for (i, row) in rows.enumerate() {
    if i > 0 { v(1em) }
    grid(
      columns: range(0, row.len()).map(_ => 1fr),
      gutter: 1em,
      align: align-sig,
      ..row,
    )
  }
]
