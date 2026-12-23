// Mise en page commune aux trois guides (français : guide.typ, anglais : guide-en.typ, allemand : guide-de.typ).
#import "outils.typ": *

#let gabarit(langue: "fr", titre: "", surtitre: [], accroche: [], couverture: none, edition: [], corps) = [
#set document(title: titre, author: "Typhiv")
#set text(lang: langue, size: 10.5pt, font: "Libertinus Serif")
#set par(justify: true, leading: 0.62em, spacing: 0.95em)
#set heading(numbering: "1.1")
#show link: set text(fill: accent.darken(20%))
#show figure.caption: set text(size: 0.88em, fill: luma(80))
#show figure: set block(spacing: 1.3em)
#set table(stroke: 0.4pt + luma(200))
#set list(indent: 0.4em)
#set enum(indent: 0.4em)

// Titres de chapitre : nouvelle page, grand numéro coloré.
#show heading.where(level: 1): it => {
  pagebreak(weak: true)
  v(1.5cm)
  block(below: 1.2em, {
    if it.numbering != none {
      text(size: 46pt, weight: "bold", fill: accent.lighten(30%), counter(heading).display("1"))
      h(0.4em)
    }
    text(size: 26pt, weight: "bold", fill: encre, it.body)
  })
}
#show heading.where(level: 2): it => block(above: 1.6em, below: 0.8em, text(size: 15pt, weight: "bold", fill: accent.darken(15%), it))
#show heading.where(level: 3): it => block(above: 1.2em, below: 0.6em, text(size: 12pt, weight: "bold", fill: encre, it))

// ───────────── Couverture
#page(margin: 0pt, fill: encre, {
  place(top + left, rect(width: 100%, height: 38%, fill: accent))
  place(top + left, dx: 2.2cm, dy: 3.2cm, text(fill: white, size: 15pt, tracking: 2pt, surtitre))
  place(top + left, dx: 2.2cm, dy: 4.4cm, text(fill: white, size: 64pt, weight: "bold", [Typhiv]))
  place(top + left, dx: 2.2cm, dy: 7.6cm, block(width: 15cm, text(fill: white.transparentize(10%), size: 15pt,
    accroche)))
  place(top + left, dx: 2.2cm, dy: 12.8cm, block(width: 16.6cm, {
    set text(fill: white)
    couverture
  }))
  place(bottom + left, dx: 2.2cm, dy: -2.4cm, block(width: 16cm, text(fill: luma(200), size: 11pt, edition)))
})

// ───────────── Pages suivantes : en-tête et numéros
#set page(paper: "a4", margin: (x: 2.2cm, top: 2.4cm, bottom: 2.2cm),
  header: context {
    let n = here().page()
    if n > 2 {
      let ici = query(heading.where(level: 1)).filter(h => h.location().page() == n)
      let avant = if ici.len() > 0 { ici } else { query(heading.where(level: 1).before(here())) }
      set text(size: 8.5pt, fill: luma(120))
      grid(columns: (1fr, auto), titre, if avant.len() > 0 { avant.last().body })
      v(-4pt)
      line(length: 100%, stroke: 0.4pt + luma(200))
    }
  },
  footer: context align(center, text(size: 9pt, fill: luma(120), counter(page).display())),
)

#corps
]
