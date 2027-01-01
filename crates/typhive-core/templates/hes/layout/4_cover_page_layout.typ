// COVER PAGE
#import "../settings/name.typ": *

#let cover-page() = {

  page(
    margin: (top: 3cm, bottom: 2cm, x: 2.5cm),
    header: none,
    footer: none,
    numbering: none,
  )[
    // --- PAGE CONTENT ---
    #set par(justify: false)

    // LOGO
    #place(top + left, dy: -1.5cm)[
      #image("../assets/picture/picture_template/" + config.logo, width: 35%)
    ]

    // TITLES + CENTRAL IMAGE
    #align(center + horizon)[
      #v(-2cm) 

      #text(size: 32pt, weight: "bold", fill: teal.darken(20%))[
        #config.title
      ]

      #v(1em)

      #text(size: 18pt, weight: "medium")[
        #config.subtitle
      ]

      #v(2cm)

      // Image chosen in settings/name.typ, otherwise the photo logo
      #figure(
        if config.cover-image != none { config.cover-image } else {
          image("../assets/picture/picture_template/logo_photo.png", height: 140pt, fit: "contain")
        },
        caption: config.image-caption,
        supplement: none,
        numbering: none,
        kind: "ignore",
        outlined: false,
      )
    ]

    // INFO BLOCK AT THE BOTTOM OF THE PAGE
    #place(bottom + center)[
      #block(
        stroke: 2pt + black,
        inset: 20pt,
        radius: 15pt,
        fill: white,
      )[
        #set text(size: 12pt, weight: "regular", fill: black)

        #grid(
          columns: (auto, auto),
          column-gutter: 1.5em,
          // Space between label and value
          row-gutter: 1em,
          // Space between rows (professor, course, etc.)
          align: (right + top, left + top),

          // --- AUTHORS ---
          ..{
            let names = authors.filter(a => a.active).map(a => a.first-name + " " + a.last-name)
            let label = if names.len() > 1 [*#words.authors :*] else [*#words.author :*]
            let name-list = stack(dir: ttb, spacing: 0.5em, ..names)

            (label, name-list)
          },

          // --- PROFESSORS ---
          ..{
            let profs = professors.filter(p => p.active)
            if profs.len() > 0 {
              let prof-label = if profs.len() > 1 [*#words.professors :*] else [*#words.professor :*]
              let prof-names = stack(dir: ttb, spacing: 0.5em, ..profs.map(p => p.first-name + " " + p.last-name))
              (prof-label, prof-names)
            } else {
              ()
            }
          },

          // --- OTHER ROWS ---
          [*#words.course :*], config.course,
          [*#words.degree-program :*], config.degree-program,
          [*#words.version :*], config.version,
          [*#words.date :*], config.date,
        )
      ]
    ]

  ]

  // End of the page() block -> automatic page break here
}
