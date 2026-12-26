// Ready-made Typhiv diagrams (like SmartArt graphics): lists, steps, cycle, organisation chart, relations,
// matrix, pyramid, timeline. File added to the project by the "Diagram" window ("/" menu); you may edit it.
// Each function receives the items in parentheses: #schema-blocs(([One], [Two], [Three]))
// Common settings: couleurs: "couleurs" | "bleu" | "vert" | "gris" | "chaud" (or a list of colours).

#let _sch-palettes = (
  couleurs: (rgb("#e46c0a"), rgb("#7f7f7f"), rgb("#d4a000"), rgb("#3d6fc4"), rgb("#4f8f34"), rgb("#8e44ad")),
  bleu: (rgb("#1f4e79"), rgb("#2e75b6"), rgb("#4a8ad0"), rgb("#2f5f8f")),
  vert: (rgb("#2f5a1f"), rgb("#4f8a2e"), rgb("#62a33c"), rgb("#3c7027")),
  gris: (rgb("#3a3a3a"), rgb("#5a5a5a"), rgb("#767676"), rgb("#4a4a4a")),
  chaud: (rgb("#b31b1b"), rgb("#d9560b"), rgb("#c98a00"), rgb("#9c3d10")),
)
#let _sch-trait = luma(150)

/// Colour number `i` of the palette (starting again after the last one).
#let _sch-couleur(couleurs, i) = {
  let p = if type(couleurs) == array { couleurs } else { _sch-palettes.at(couleurs, default: _sch-palettes.couleurs) }
  p.at(calc.rem(i, p.len()))
}

#let _sch-ecrit(corps, taille: 1em) = text(fill: white, weight: "bold", size: taille, corps)

/// Height of a box: the requested one, or more if the text does not fit (seen on 22 Dec 2026: "Équipe A" overflowed at 24 pt).
#let _sch-haut(corps, largeur, hauteur, taille: 1em) = calc.max(hauteur.to-absolute(), measure(block(width: largeur - 1em, _sch-ecrit(corps, taille: taille))).height + 1em.to-absolute())

#let _sch-boite(fond, corps, largeur: 5.67em, hauteur: 3.15em, taille: 1em) = context box(
  width: largeur, height: _sch-haut(corps, largeur, hauteur, taille: taille), fill: fond, radius: 5pt, inset: 0.5em,
  align(center + horizon, _sch-ecrit(corps, taille: taille)),
)

// ───────────── Lists

/// Coloured blocks arranged in rows (the last row is centred).
#let _sch-blocs(elements, colonnes: auto, couleurs: "couleurs", largeur: 6.3em, hauteur: 3.46em, ecart: 0.55em) = {
  let n = elements.len()
  let c = if colonnes == auto { if n <= 3 { calc.max(n, 1) } else if n == 4 { 2 } else { 3 } } else { colonnes }
  let lignes = elements.enumerate().chunks(c)
  align(center, stack(spacing: ecart, ..lignes.map(l => align(center, stack(
    dir: ltr, spacing: ecart,
    ..l.map(((i, e)) => _sch-boite(_sch-couleur(couleurs, i), e, largeur: largeur, hauteur: hauteur)),
  )))))
}

/// Vertical list: a coloured bar to the left of each item.
#let _sch-liste(elements, couleurs: "couleurs", largeur: 25.2em) = align(center, stack(
  spacing: 0.39em,
  ..elements.enumerate().map(((i, e)) => {
    let c = _sch-couleur(couleurs, i)
    block(width: largeur, fill: c.lighten(85%), radius: (right: 5pt), stroke: (left: 0.55em + c), inset: (left: 1.1em, rest: 0.6em), e)
  }),
))

// ───────────── Processes

#let _sch-fleche(c, longueur: 1.42em, epais: 1.1em) = {
  let t = epais * 0.32
  polygon(fill: c, (0pt, epais / 2 - t / 2), (longueur * 0.55, epais / 2 - t / 2), (longueur * 0.55, 0pt), (longueur, epais / 2),
    (longueur * 0.55, epais), (longueur * 0.55, epais / 2 + t / 2), (0pt, epais / 2 + t / 2))
}

/// Steps from left to right, linked by arrows.
#let _sch-processus(elements, couleurs: "couleurs", largeur: 5.35em, hauteur: 3.46em) = {
  let n = elements.len()
  let cellules = ()
  for (i, e) in elements.enumerate() {
    if i > 0 { cellules.push(_sch-fleche(_sch-trait)) }
    cellules.push(_sch-boite(_sch-couleur(couleurs, i), e, largeur: largeur, hauteur: hauteur))
  }
  align(center, grid(columns: calc.max(2 * n - 1, 1), column-gutter: 0.24em, align: horizon, ..cellules))
}

/// Interlocking chevrons (consecutive steps).
#let _sch-chevrons(elements, couleurs: "couleurs", largeur: 6.61em, hauteur: 2.83em) = {
  let p = hauteur * 0.4
  let chevron(c, corps, premier) = box(width: largeur, height: hauteur, {
    let pts = ((0pt, 0pt), (largeur - p, 0pt), (largeur, hauteur / 2), (largeur - p, hauteur), (0pt, hauteur))
    if not premier { pts.push((p, hauteur / 2)) }
    place(polygon(fill: c, ..pts))
    place(center + horizon, dx: if premier { -p / 2 } else { 0pt }, box(width: largeur - 2 * p, align(center, _sch-ecrit(corps, taille: 0.9em))))
  })
  align(center, stack(dir: ltr, spacing: -p + 0.24em, ..elements.enumerate().map(((i, e)) => chevron(_sch-couleur(couleurs, i), e, i == 0))))
}

/// Staircase: each step a little higher than the previous one.
#let _sch-escalier(elements, couleurs: "couleurs", largeur: 5.35em, hauteur: 2.52em, marche: 1.42em) = {
  let n = elements.len()
  align(center, grid(columns: calc.max(n, 1), column-gutter: 0.31em, align: top,
    ..elements.enumerate().map(((i, e)) => stack(v((n - 1 - i) * marche), _sch-boite(_sch-couleur(couleurs, i), e, largeur: largeur, hauteur: hauteur)))))
}

// ───────────── Cycle

/// Cycle: the items in a circle, arrows between them.
#let _sch-cycle(elements, couleurs: "couleurs", rayon: 5.04em, taille: 3.78em) = {
  let n = calc.max(elements.len(), 1)
  let cote = 2 * rayon + taille
  align(center, box(width: cote, height: cote, {
    place(center + horizon, circle(radius: rayon, stroke: 3pt + _sch-trait.lighten(30%)))
    for k in range(n) {
      let a = -90deg + (k + 0.5) * 360deg / n
      place(center + horizon, dx: rayon * calc.cos(a), dy: rayon * calc.sin(a),
        rotate(a + 90deg, polygon(fill: _sch-trait, (-5pt, -7pt), (7pt, 0pt), (-5pt, 7pt))))
    }
    for (i, e) in elements.enumerate() {
      let a = -90deg + i * 360deg / n
      place(center + horizon, dx: rayon * calc.cos(a), dy: rayon * calc.sin(a),
        circle(radius: taille / 2, fill: _sch-couleur(couleurs, i), inset: 0.3em, align(center + horizon, _sch-ecrit(e, taille: 0.85em))))
    }
  }))
}

// ───────────── Hierarchy

/// Number of boxes at the very bottom under a node (to give each branch the room it needs).
#let _sch-feuilles(n) = if n.len() <= 1 { 1 } else { n.slice(1).map(_sch-feuilles).sum() }

#let _sch-noeud(n, niveau, couleurs, l, h) = {
  let w = _sch-feuilles(n) * l
  let enfants = n.slice(1)
  let tete = align(center, context box(width: l - 0.47em, height: _sch-haut(n.first(), l - 0.47em, h, taille: 0.85em), fill: _sch-couleur(couleurs, niveau), radius: 5pt, inset: 0.4em,
    align(center + horizon, _sch-ecrit(n.first(), taille: 0.85em))))
  let trait = align(center, line(length: 0.71em, angle: 90deg, stroke: 1.2pt + _sch-trait))
  if enfants.len() == 0 { return block(width: w, tete) }
  let k = enfants.len()
  let cols = enfants.map(e => _sch-feuilles(e) * l)
  block(width: w, stack(
    tete, trait,
    // align: top: otherwise an "align(horizon)" around the diagram shifts short branches (seen on 22 Dec 2026).
    grid(columns: cols, align: center + top, ..enfants.enumerate().map(((i, e)) => stack(
      grid(columns: (1fr, 1fr), align: top,
        if i > 0 { line(length: 100%, stroke: 1.2pt + _sch-trait) } else { [] },
        if i < k - 1 { line(length: 100%, stroke: 1.2pt + _sch-trait) } else { [] }),
      trait,
      _sch-noeud(e, niveau + 1, couleurs, l, h),
    ))),
  ))
}

/// Organisation chart. A node = ([Text], child, child…); a box without children = ([Text],).
#let _sch-organigramme(racine, couleurs: "couleurs", largeur: 5.67em, hauteur: 2.2em) = align(center, _sch-noeud(racine, 0, couleurs, largeur, hauteur))

// ───────────── Relationships

/// The first item in the centre, the others around it.
#let _sch-radial(elements, couleurs: "couleurs", rayon: 5.67em, taille: 3.62em) = {
  let centre = elements.at(0, default: [])
  let autour = elements.slice(calc.min(1, elements.len()))
  let n = calc.max(autour.len(), 1)
  let cote = 2 * rayon + taille
  align(center, box(width: cote, height: cote, {
    for i in range(autour.len()) {
      let a = -90deg + i * 360deg / n
      place(center + horizon, dx: rayon / 2 * calc.cos(a), dy: rayon / 2 * calc.sin(a), rotate(a, line(length: rayon, stroke: 2pt + _sch-trait), origin: center))
    }
    place(center + horizon, circle(radius: taille * 0.62, fill: _sch-couleur(couleurs, 0), inset: 0.3em, align(center + horizon, _sch-ecrit(centre))))
    for (i, e) in autour.enumerate() {
      let a = -90deg + i * 360deg / n
      place(center + horizon, dx: rayon * calc.cos(a), dy: rayon * calc.sin(a),
        circle(radius: taille / 2, fill: _sch-couleur(couleurs, i + 1), inset: 0.3em, align(center + horizon, _sch-ecrit(e, taille: 0.85em))))
    }
  }))
}

/// Overlapping circles (what several ideas have in common).
#let _sch-venn(elements, couleurs: "couleurs", rayon: 4.09em) = {
  let n = calc.max(elements.len(), 1)
  let d = if n == 1 { 0em } else { rayon * 0.62 }
  let cote = 2 * (d + rayon) + 0.31em
  let etiquette(e) = box(width: rayon * 1.1, align(center, text(weight: "bold", e)))
  // A long text overflows the circle: the diagram height grows with it (found by the margin test).
  context {
  let r = (d + rayon * 0.42).to-absolute()
  let haut = calc.max(cote.to-absolute(), 2 * (r + elements.map(e => measure(etiquette(e)).height).fold(0pt, calc.max) / 2))
  align(center, box(width: cote, height: haut, {
    for i in range(elements.len()) {
      let a = if n == 2 { 180deg * i } else { -90deg + i * 360deg / n }
      place(center + horizon, dx: d * calc.cos(a), dy: d * calc.sin(a),
        circle(radius: rayon, fill: _sch-couleur(couleurs, i).transparentize(45%), stroke: 1pt + _sch-couleur(couleurs, i)))
    }
    for (i, e) in elements.enumerate() {
      let a = if n == 2 { 180deg * i } else { -90deg + i * 360deg / n }
      place(center + horizon, dx: r * calc.cos(a), dy: r * calc.sin(a), etiquette(e))
    }
  }))
  }
}

/// Target: rings, from the most general (outside) to the most specific (centre).
#let _sch-cible(elements, couleurs: "couleurs", rayon: 5.35em) = {
  let n = calc.max(elements.len(), 1)
  let pas = rayon / n
  align(center, box(width: 2 * rayon, height: 2 * rayon, {
    for i in range(elements.len()) {
      place(center + horizon, circle(radius: rayon - i * pas, fill: _sch-couleur(couleurs, i), stroke: 1.5pt + white))
    }
    for (i, e) in elements.enumerate() {
      let y = if i == n - 1 { 0pt } else { -(rayon - (i + 0.5) * pas) }
      place(center + horizon, dy: y, _sch-ecrit(e, taille: 0.8em))
    }
  }))
}

// ───────────── Matrix

/// Matrix: squares two by two (four ideas, or more).
#let _sch-matrice(elements, couleurs: "couleurs", taille: 5.98em, colonnes: 2) = align(center, grid(
  columns: colonnes, gutter: 0.31em,
  ..elements.enumerate().map(((i, e)) => _sch-boite(_sch-couleur(couleurs, i), e, largeur: taille, hauteur: taille * 0.7)),
))

// ───────────── Pyramid

#let _sch-tranches(elements, couleurs, largeur, hauteur, pointe-en-haut) = {
  let n = calc.max(elements.len(), 1)
  align(center, stack(..elements.enumerate().map(((i, e)) => {
    let k = if pointe-en-haut { i } else { n - 1 - i }
    // Cut tip: the narrowest slice keeps room for a word ("Sommet" overflowed at 24 pt).
    let haut = largeur * (k + 0.35) / (n + 0.35)
    let bas = largeur * (k + 1.35) / (n + 0.35)
    let (h1, h2) = if pointe-en-haut { (haut, bas) } else { (bas, haut) }
    box(width: largeur, height: hauteur, {
      place(polygon(fill: _sch-couleur(couleurs, i), stroke: 1.5pt + white,
        ((largeur - h1) / 2, 0pt), ((largeur + h1) / 2, 0pt), ((largeur + h2) / 2, hauteur), ((largeur - h2) / 2, hauteur)))
      place(center + horizon, box(width: (h1 + h2) / 2 * 0.92, align(center, _sch-ecrit(e, taille: 0.85em))))
    })
  })))
}

/// Pyramid: the base at the bottom (the most important or widest at the bottom).
#let _sch-pyramide(elements, couleurs: "couleurs", largeur: 18.9em, hauteur: 2.36em) = _sch-tranches(elements, couleurs, largeur, hauteur, true)

/// Funnel: from the widest (at the top) to the narrowest.
#let _sch-entonnoir(elements, couleurs: "couleurs", largeur: 18.9em, hauteur: 2.36em) = _sch-tranches(elements, couleurs, largeur, hauteur, false)

// ───────────── Timeline

/// Timeline: dates on a line, texts above and below in turn.
#let _sch-frise(elements, couleurs: "couleurs", pas: 5.98em) = {
  let n = calc.max(elements.len(), 1)
  // Three rows: texts above, the line and its dots, texts below (previously, freely placed texts
  // overflowed the page when long: found by the margin test).
  let etiquette(i, e, dessus) = {
    let c = _sch-couleur(couleurs, i)
    block(width: 100%, fill: c.lighten(85%), inset: 0.4em,
      stroke: if dessus { (bottom: 2pt + c) } else { (top: 2pt + c) },
      align(center, text(size: 0.85em, e)))
  }
  let dessus = elements.enumerate().map(((i, e)) => if calc.rem(i, 2) == 0 { etiquette(i, e, true) } else { [] })
  let dessous = elements.enumerate().map(((i, e)) => if calc.rem(i, 2) == 1 { etiquette(i, e, false) } else { [] })
  let points = elements.enumerate().map(((i, e)) => box(width: 100%, height: 1em, {
    place(horizon, line(length: 100%, stroke: 3pt + _sch-trait))
    place(center + horizon, circle(radius: 0.39em, fill: _sch-couleur(couleurs, i), stroke: 2pt + white))
  }))
  grid(columns: (pas,) * n, row-gutter: 0.5em, inset: (x: 0.12em),
    align: (x, y) => if y == 0 { center + bottom } else { center + top },
    ..dessus, ..points.map(p => grid.cell(inset: 0pt, p)), ..dessous)
}

// ───────────── Functions to use in the document
// Each calls the function of the same name above (_sch-…); a diagram wider or taller than the page is shrunk to fit.

#let _sch-ajuste(corps) = layout(zone => {
  let m = measure(corps)
  // Available space (infinite in a cell without a width: nothing is shrunk). In height, 70 % of the page at most:
  // there is room left for a heading (otherwise the diagram moved to the next page, seen on 22 Dec 2026).
  let k = calc.min(1.0, if m.width > 0pt { zone.width / m.width } else { 1.0 }, if m.height > 0pt { zone.height * 0.7 / m.height } else { 1.0 })
  if k < 1.0 { align(center, scale(k * 100%, reflow: true, corps)) } else { align(center, corps) }
})

/// Coloured blocks arranged in rows (the last row is centred).
#let schema-blocs(..reglages) = _sch-ajuste(_sch-blocs(..reglages))
/// Vertical list: a coloured bar to the left of each item.
#let schema-liste(..reglages) = _sch-ajuste(_sch-liste(..reglages))
/// Steps from left to right, linked by arrows.
#let schema-processus(..reglages) = _sch-ajuste(_sch-processus(..reglages))
/// Interlocking chevrons (consecutive steps).
#let schema-chevrons(..reglages) = _sch-ajuste(_sch-chevrons(..reglages))
/// Staircase: each step a little higher than the previous one.
#let schema-escalier(..reglages) = _sch-ajuste(_sch-escalier(..reglages))
/// Cycle: the items in a circle, arrows between them.
#let schema-cycle(..reglages) = _sch-ajuste(_sch-cycle(..reglages))
/// Organisation chart. A node = ([Text], child, child…); a box without children = ([Text],).
#let schema-organigramme(..reglages) = _sch-ajuste(_sch-organigramme(..reglages))
/// The first item in the centre, the others around it.
#let schema-radial(..reglages) = _sch-ajuste(_sch-radial(..reglages))
/// Overlapping circles (what several ideas have in common).
#let schema-venn(..reglages) = _sch-ajuste(_sch-venn(..reglages))
/// Target: rings, from the most general (outside) to the most specific (centre).
#let schema-cible(..reglages) = _sch-ajuste(_sch-cible(..reglages))
/// Matrix: squares two by two (four ideas, or more).
#let schema-matrice(..reglages) = _sch-ajuste(_sch-matrice(..reglages))
/// Pyramid: the base at the bottom (the most important or widest at the bottom).
#let schema-pyramide(..reglages) = _sch-ajuste(_sch-pyramide(..reglages))
/// Funnel: from the widest (at the top) to the narrowest.
#let schema-entonnoir(..reglages) = _sch-ajuste(_sch-entonnoir(..reglages))
/// Timeline: dates on a line, texts above and below in turn.
#let schema-frise(..reglages) = _sch-ajuste(_sch-frise(..reglages))
