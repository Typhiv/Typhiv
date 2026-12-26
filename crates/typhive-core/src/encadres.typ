// Ready-to-use annotation boxes (taken from Typage, by the same author): #important-box[…], #warning-box[…]…
// With a title and a pale background if wanted: #warning-box(title: "Attention", filled: true)[…]

#let typhiv-callout(body, title: none, accent: black, fill: white) = block(
  fill: fill,
  stroke: (left: 3pt + accent, rest: 0.6pt + accent.lighten(40%)),
  radius: 3pt,
  inset: (x: 8pt, y: 6pt),
  breakable: false,
)[
  #if title != none [
    #text(fill: accent, weight: "bold")[#title]
    #v(2pt, weak: true)
  ]
  #body
]

#let _typhiv-box(accent, pale) = (body, title: none, filled: false) => typhiv-callout(body, title: title, accent: accent, fill: if filled { pale } else { white })
#let warning-box = _typhiv-box(rgb("#c77700"), rgb("#fff6e5"))
#let danger-box = _typhiv-box(rgb("#c0262d"), rgb("#fdecec"))
#let info-box = _typhiv-box(rgb("#1f6fb2"), rgb("#eaf3fb"))
#let note-box = _typhiv-box(rgb("#4b5563"), rgb("#f3f4f6"))
#let tip-box = _typhiv-box(rgb("#13795b"), rgb("#e8f6f0"))
#let success-box = _typhiv-box(rgb("#2e7d32"), rgb("#ebf5ec"))
#let important-box = _typhiv-box(rgb("#7b2cbf"), rgb("#f4ecfb"))
#let example-box = _typhiv-box(rgb("#0e7490"), rgb("#e7f5f8"))
#let definition-box = _typhiv-box(rgb("#0e4f5c"), rgb("#e8f0f2"))
#let theorem-box = _typhiv-box(rgb("#1e3a8a"), rgb("#eef2fb"))
#let typhiv-encadres = (
  warning-box: warning-box, danger-box: danger-box, info-box: info-box, note-box: note-box, tip-box: tip-box,
  success-box: success-box, important-box: important-box, example-box: example-box, definition-box: definition-box,
  theorem-box: theorem-box, typhiv-callout: typhiv-callout,
)
