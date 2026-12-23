// Petits outils de mise en page du guide : captures d'écran recadrées, encadrés, touches du clavier.

#let accent = rgb("#0f8f8f")
#let encre = rgb("#1d2b36")

/// Capture d'écran encadrée. Les images sont déjà recadrées, et les noms de personnes déjà effacés dans l'image elle-même.
#let ecran(src, legende, largeur: 100%) = figure(
  box(width: largeur, clip: true, stroke: 0.6pt + luma(170), radius: 4pt, image(src, width: 100%)),
  caption: legende,
)

/// Le même texte en français, en anglais ou en allemand, selon la langue du guide (`#set text(lang: …)`).
#let selon(fr, en, de) = context if text.lang == "en" { en } else if text.lang == "de" { de } else { fr }

/// Encadré coloré : astuce, attention, à savoir.
#let encadre(titre, couleur, corps) = block(
  width: 100%, inset: (x: 12pt, y: 10pt), radius: 5pt, breakable: true,
  fill: couleur.lighten(88%), stroke: (left: 3pt + couleur),
  [#text(weight: "bold", fill: couleur.darken(20%), titre) \ #corps],
)
#let astuce(corps) = encadre(selon[Astuce][Tip][Tipp], rgb("#1f8a4c"), corps)
#let attention(corps) = encadre(selon[Attention][Warning][Achtung], rgb("#c0392b"), corps)
#let savoir(corps) = encadre(selon[Bon à savoir][Good to know][Gut zu wissen], rgb("#2e6fb5"), corps)
#let pasteste(corps) = encadre(selon[Pas encore essayé partout][Not tried everywhere yet][Noch nicht überall ausprobiert], rgb("#b07a00"), corps)

/// Une touche du clavier : #touche[Ctrl] + #touche[S]
#let touche(k) = box(
  inset: (x: 4pt, y: 1.5pt), outset: (y: 1.5pt), radius: 3pt,
  fill: luma(245), stroke: 0.6pt + luma(160),
  text(font: "DejaVu Sans Mono", size: 0.82em, k),
)

/// Un bouton ou un menu de Typhiv, écrit comme à l'écran : #bouton[Nouveau projet]
#let bouton(k) = box(
  inset: (x: 4pt, y: 1.5pt), outset: (y: 1.5pt), radius: 3pt,
  fill: accent.lighten(85%), stroke: 0.5pt + accent.lighten(40%),
  text(size: 0.9em, fill: accent.darken(35%), weight: "medium", k),
)

/// Étapes numérotées dans une colonne colorée.
#let etapes(..xs) = {
  let items = xs.pos()
  grid(columns: (auto, 1fr), column-gutter: 8pt, row-gutter: 7pt,
    ..items.enumerate().map(((i, x)) => (
      box(width: 1.5em, height: 1.5em, radius: 50%, fill: accent, align(center + horizon, text(fill: white, weight: "bold", size: 0.85em, str(i + 1)))),
      align(horizon, x),
    )).flatten())
}

/// Tableau à deux colonnes « quoi / comment », avec une ligne de titre.
#let tableau(..lignes, titres: (selon[Quoi][What][Was], selon[Comment][How][Wie])) = table(
  columns: (auto, 1fr), inset: 6pt, align: (left + horizon, left + horizon),
  stroke: (x, y) => (bottom: 0.4pt + luma(200)),
  fill: (x, y) => if y == 0 { accent.lighten(85%) },
  table.header(..titres.map(t => text(weight: "bold", t))),
  ..lignes.pos().flatten(),
)
