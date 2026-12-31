
// ── {{layout}}
#let _dark = oklch(fond).components().first() < 55%
#let _soft = color.mix((encre, 65%), (fond, 35%))

#let theme(body) = {
  set page(fill: fond)
  set page(footer: context {
    set text(size: 11pt, fill: _soft)
    if bas-de-page == "titre-numero" [#document.title]
    h(1fr)
    // A slide in several steps counts once.
    let steps = query(<typhiv-etape>).filter(m => m.value.etape > 1)
    let before = steps.filter(m => m.location().page() <= here().page()).len()
    [#(counter(page).get().first() - before) / #(counter(page).final().first() - steps.len())]
  }) if bas-de-page in ("titre-numero", "numero")
  set page(footer: none) if bas-de-page == "aucun"
  set text(fill: encre)
  set text(font: police) if police != none
  set text(size: taille) if taille != none
  // Lines drawn in black by default would vanish on a dark background.
  set table(stroke: 0.8pt + _soft) if _dark
  set line(stroke: 0.8pt + _soft) if _dark

  show heading.where(level: 1): it => {
    if titre-ouvre { pagebreak(weak: true) }
    let words = text(size: taille-titres, weight: "bold", fill: if style-titres == "bandeau" { white } else { accent }, it.body)
    if style-titres == "bandeau" {
      block(width: 100%, below: 0.8em, fill: accent, radius: 5pt, inset: (x: 0.6em, y: 0.5em), words)
    } else if style-titres == "trait" {
      block(width: 100%, below: 0.8em, stroke: (bottom: 2pt + accent), inset: (bottom: 0.4em), words)
    } else if style-titres == "centre" {
      block(width: 100%, below: 0.8em, align(center, words))
    } else {
      block(below: 0.7em, words)
    }
  }
  show heading.where(level: 2): it => block(above: 0.6em, below: 0.6em, text(size: 0.66 * taille-titres, weight: "bold", fill: _soft, it.body))
  body
}
