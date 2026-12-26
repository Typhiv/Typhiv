// Typhiv charts (lines, bars, points, pie), drawn from a CSV data file.
// File added to the project by the "Chart" window ("/" menu); you may edit it. No package, so it works offline.
//
//   #graphique(csv("/donnees/mesures.csv"), type: "courbes", x: 1, y: (2, 3), titre-x: "Heure", titre-y: "°C")
//
// type: "courbes" (lines), "barres" (bars), "barres-couchees" (horizontal bars), "empilees" (stacked), "points" or "secteurs"
// (pie) x, y: column numbers (the first one is 1); the first row gives the names
// couleurs: "couleurs", "bleu", "vert", "gris", "chaud" (or a list of colours)
// valeurs: true to write each number; hauteur: 12em
// erreurs: error bars. (3,) = columns of the table holding them, one per column of values (none: no bar);
//   0.5 or 5% = the same margin everywhere
// moyenne: true = the columns of values are repeated measurements: their mean, with the standard deviation (n - 1)
// titre: written above the drawing (several charts side by side)
// tendance: true = straight trend line (lines and points, with numbers on the horizontal axis) and its equation

#let _gra-palettes = (
  couleurs: (rgb("#e46c0a"), rgb("#3d6fc4"), rgb("#4f8f34"), rgb("#8e44ad"), rgb("#d4a000"), rgb("#7f7f7f")),
  bleu: (rgb("#1f4e79"), rgb("#4a8ad0"), rgb("#8db8e8"), rgb("#2f5f8f")),
  vert: (rgb("#2f5a1f"), rgb("#62a33c"), rgb("#a5d18a"), rgb("#3c7027")),
  gris: (rgb("#3a3a3a"), rgb("#7a7a7a"), rgb("#b0b0b0"), rgb("#5a5a5a")),
  chaud: (rgb("#b31b1b"), rgb("#e0701a"), rgb("#f0b429"), rgb("#9c3d10")),
)
#let _gra-trait = luma(120)
#let _gra-grille = luma(222)

#let _gra-couleur(couleurs, i) = {
  let p = if type(couleurs) == array { couleurs } else { _gra-palettes.at(couleurs, default: _gra-palettes.couleurs) }
  let c = p.at(calc.rem(i, p.len()))
  // After the last colour, start again in lighter shades.
  if i >= p.len() { c.lighten(35%) } else { c }
}

/// Number written in a cell ("12,5", "1 200", "25 %"), or `none`.
#let _gra-nombre(v) = {
  if type(v) in (int, float) { return float(v) }
  if type(v) != str { return none }
  let s = v.replace(regex("[\\s\u{a0}\u{202f}'’%€$£]"), "").replace(",", ".").replace("−", "-")
  if s.match(regex("^[-+]?(\\d+\\.?\\d*|\\.\\d+)([eE][-+]?\\d+)?$")) == none { return none }
  float(s)
}

/// Round ticks: 0, 5, 10… (step of 1, 2, 2.5 or 5 times a power of ten).
#let _gra-graduations(bas, haut, n) = {
  if haut <= bas { haut = bas + calc.max(calc.abs(bas) * 0.1, 1.0) }
  let brut = (haut - bas) / n
  let dix = calc.pow(10.0, calc.floor(calc.log(brut)))
  let pas = (1.0, 2.0, 2.5, 5.0, 10.0).map(k => k * dix).find(p => p >= brut * 0.999)
  let a = calc.floor(bas / pas + 0.000001)
  let b = calc.max(calc.ceil(haut / pas - 0.000001), a + 1)
  let decimales = calc.max(0, -calc.floor(calc.log(pas) + 0.000001))
  if calc.abs(calc.round(pas, digits: decimales) - pas) > pas * 0.01 { decimales += 1 }
  (bas: a * pas, haut: b * pas, decimales: decimales, liste: range(a, b + 1).map(i => i * pas))
}

/// Comma or point depending on the document language. To be called in a context.
#let _gra-ecrit(v, decimales) = {
  let s = str(calc.round(float(v), digits: decimales))
  let virgule = text.lang in ("fr", "de", "it", "es", "pt", "nl")
  let morceaux = s.split(".")
  let entier = morceaux.first()
  // Thousands separated from 10,000 on: "12 500" in French, "12.500" in German, "12,500" in English.
  if entier.match(regex("^\\D?\\d{5,}$")) != none {
    let signe = if text.lang == "fr" { "\u{202f}" } else if virgule { "." } else { "," }
    entier = entier.rev().replace(regex("\\d{3}"), m => m.text + "|").rev().replace(regex("^(\\D?)\\|"), m => m.captures.first()).replace("|", signe)
  }
  entier + if morceaux.len() > 1 { (if virgule { "," } else { "." }) + morceaux.last() }
}
/// Useful decimals of a value: two at most, more if the number is very small (0.00012).
#let _gra-decimales(v) = {
  let max = if v == 0 or calc.abs(v) >= 0.1 { 2 } else { 1 - calc.floor(calc.log(calc.abs(v))) }
  let d = 0
  while d < max and calc.abs(calc.round(v, digits: d) - v) > calc.abs(v) * 0.000001 { d += 1 }
  d
}

/// Three significant digits, for an equation: 0.00123, 1.23, 123.
#let _gra-court(v) = _gra-ecrit(v, if v == 0 { 0 } else { calc.max(0, 2 - calc.floor(calc.log(calc.abs(v)))) })

/// Mean and standard deviation (n - 1) of repeated measurements; no deviation for a single one.
#let _gra-moyenne(valeurs) = {
  let l = valeurs.filter(v => v != none)
  if l.len() == 0 { return (none, none) }
  let m = l.sum() / l.len()
  (m, if l.len() > 1 { calc.sqrt(l.map(v => calc.pow(v - m, 2)).sum() / (l.len() - 1)) })
}

/// Straight line closest to the points (least squares): slope, value at zero, R², ends; `none` if there is none.
#let _gra-tendance(xs, vals) = {
  let l = xs.zip(vals).filter(((x, v)) => v != none)
  if l.len() < 2 { return none }
  let (mx, my) = (l.map(p => p.at(0)).sum() / l.len(), l.map(p => p.at(1)).sum() / l.len())
  let sxx = l.map(((x, v)) => (x - mx) * (x - mx)).sum()
  if sxx == 0 { return none }
  let syy = l.map(((x, v)) => (v - my) * (v - my)).sum()
  let sxy = l.map(((x, v)) => (x - mx) * (v - my)).sum()
  let a = sxy / sxx
  (a: a, b: my - a * mx, r2: if syy == 0 { 1.0 } else { sxy * sxy / (sxx * syy) }, de: calc.min(..l.map(p => p.at(0))), vers: calc.max(..l.map(p => p.at(0))))
}

/// "y = 2.1 x + 0.3 (R² = 0.98)", one per series, in its colour.
#let _gra-equations(droites, couleurs) = align(center, block(spacing: 0.6em, {
  set par(justify: false, leading: 0.5em, first-line-indent: 0pt)
  droites.enumerate().filter(((i, d)) => d != none).map(((i, d)) => box(text(size: 0.85em, fill: _gra-couleur(couleurs, i).darken(15%), {
    [y = #_gra-court(d.a).replace("-", "−")\u{a0}x #if d.b < 0 [−] else [+] #_gra-court(calc.abs(d.b)) (R² = #_gra-ecrit(d.r2, 3))]
  }))).join(h(1.2em, weak: true) + sym.zws)
}))

#let _gra-legende(noms, couleurs, rond: false) = align(center, block(spacing: 0.6em, {
  set par(justify: false, leading: 0.5em, first-line-indent: 0pt)
  noms.enumerate().map(((i, n)) => box({
    box(width: 0.75em, height: 0.75em, radius: if rond { 50% } else { 1.5pt }, fill: _gra-couleur(couleurs, i), baseline: 0.05em)
    h(0.35em)
    n
  })).join(h(1.2em, weak: true) + sym.zws)
}))

#let _gra-secteurs(noms, vals, couleurs, valeurs, hauteur) = {
  let total = vals.sum(default: 0)
  if total <= 0 { return align(center)[—] }
  let r = hauteur / 2
  let debut = -90deg
  let decoupe = ()
  for (i, v) in vals.enumerate() {
    if v > 0 { decoupe.push((i, debut, v / total * 360deg)); debut += v / total * 360deg }
  }
  align(center, box(width: 2 * r, height: 2 * r, {
    for (i, a, angle) in decoupe {
      let pas = calc.max(2, calc.ceil(angle / 3deg))
      let bord = range(pas + 1).map(k => { let t = a + angle * k / pas; (r + r * calc.cos(t), r + r * calc.sin(t)) })
      if decoupe.len() == 1 { place(circle(radius: r, fill: _gra-couleur(couleurs, i))) } else {
        place(polygon(fill: _gra-couleur(couleurs, i), stroke: 0.8pt + white, (r, r), ..bord))
      }
    }
    // The percentage, in slices large enough to read it.
    if valeurs {
      for (i, a, angle) in decoupe {
        if angle >= 18deg {
          let t = a + angle / 2
          let c = text(fill: white, weight: "bold", size: 0.9em, _gra-ecrit(angle / 360deg * 100, 0) + "\u{a0}%")
          let m = measure(c)
          place(dx: r + r * 0.64 * calc.cos(t) - m.width / 2, dy: r + r * 0.64 * calc.sin(t) - m.height / 2, c)
        }
      }
    }
  }))
}

#let _gra-axes(genre, noms, series, ecarts, droites, titres, xs, couleurs, valeurs, titre-x, titre-y, largeur, hauteur, plafond) = {
  let couche = genre == "barres-couchees"
  let empile = genre == "empilees"
  let barres = couche or empile or genre == "barres"
  let n = noms.len()
  let em = 1em.to-absolute()
  let tous = if empile {
    range(n).map(k => series.map(s => calc.max(0, s.at(k, default: 0) + 0)).sum(default: 0)) + (0,)
  } else { series.flatten().filter(v => v != none) }
  if tous.len() == 0 { return align(center)[—] }
  // Error bars and trend lines stay inside the axes too.
  let ecart(s, k) = if ecarts == none or empile { none } else { ecarts.at(s).at(k, default: none) }
  for (s, vals) in series.enumerate() {
    for (k, v) in vals.enumerate() {
      let e = ecart(s, k)
      if v != none and e != none { tous += (v - e, v + e) }
    }
  }
  for d in droites { if d != none { tous += (d.a * d.de + d.b, d.a * d.vers + d.b) } }
  let bas = calc.min(..tous)
  let haut = calc.max(..tous)
  // Bars always start from zero: otherwise they lie.
  if barres or (bas > 0 and bas < (haut - bas) * 0.6) { bas = calc.min(bas, 0) }
  if barres { haut = calc.max(haut, 0) }
  let g = _gra-graduations(bas, haut, if couche { 6 } else { 5 })
  let graduation(v) = text(size: 0.85em, _gra-ecrit(v, g.decimales))
  let part(v) = (v - g.bas) / (g.haut - g.bas)

  // Space taken by the texts at the edges.
  let gauche = if couche {
    calc.min(calc.max(0pt, ..noms.map(t => measure(text(size: 0.85em, t)).width)), largeur * 0.35)
  } else { calc.max(..g.liste.map(v => measure(graduation(v)).width)) } + 0.45 * em
  let cote = if titre-y != none { 1.5 * em } else { 0pt }
  let droite = if couche { 1.6 * em } else { 0.9 * em }
  let w = largeur - gauche - cote - droite
  let hpied = 1.5 * em

  // Horizontal axis: numbers (lines, points) or names.
  let gx = if xs != none { _gra-graduations(calc.min(..xs), calc.max(..xs), calc.max(2, calc.min(8, calc.floor(w / (5 * em))))) } else { none }
  let px(k) = if gx != none { w * (xs.at(k) - gx.bas) / (gx.haut - gx.bas) } else { w * (k + 0.5) / calc.max(n, 1) }
  let case = w / calc.max(n, 1)
  let etiquette(t, l) = box(width: l, align(center, { set par(justify: false, leading: 0.35em, first-line-indent: 0pt); text(size: 0.85em, hyphenate: false, t) }))
  let large = calc.max(0pt, ..noms.map(t => measure(text(size: 0.85em, t)).width))
  let mot = calc.max(0pt, ..noms.map(t => calc.max(0pt, ..t.split(regex("[\\s-]+")).map(m => measure(text(size: 0.85em, m)).width))))
  // Names too wide even when broken at spaces: one in two, one in three…
  let saut = if gx != none or couche or mot + 0.3 * em <= case { 1 } else { calc.ceil((large + 0.8 * em) / case) }
  if not couche and gx == none and saut == 1 {
    hpied = calc.max(hpied, ..noms.map(t => measure(etiquette(t, case - 0.2 * em)).height + 0.6 * em))
  }
  // Horizontal bars: the height follows the number of rows, never exceeding the page; if too tight, one name in two.
  let h = calc.min(plafond, if couche { calc.max(hauteur, n * series.len() * 0.62 * em + n * 0.75 * em) } else { hauteur })
  if couche { saut = calc.max(1, calc.ceil(1.05 * em / (h / calc.max(n, 1)))) }

  let valeur(v, ..a) = text(size: 0.75em, ..a, _gra-ecrit(v, _gra-decimales(v)))
  // Too close together, the values overlap and hide the drawing: they are not written.
  let valeurs = valeurs and if couche { h / calc.max(n * series.len(), 1) > 0.7 * em } else if empile { true } else {
    let place-libre = if genre == "barres" { case * 0.95 / series.len() } else { w / calc.max(n, 1) }
    calc.max(0pt, ..series.flatten().filter(v => v != none).map(v => measure(valeur(v)).width)) < place-libre
  }

  set par(first-line-indent: 0pt, justify: false)
  align(center, box(width: largeur, {
    box(width: largeur, height: h + 0.8 * em + hpied, inset: 0pt, {
      let x0 = cote + gauche
      let y0 = 0.8 * em
      // Grid and ticks
      for v in g.liste {
        let zero = calc.abs(v) < 0.0000000001
        let trait = if zero { 0.8pt + _gra-trait } else { 0.5pt + _gra-grille }
        let t = graduation(v)
        let m = measure(t)
        if couche {
          let x = x0 + w * part(v)
          place(dx: x, dy: y0, line(angle: 90deg, length: h, stroke: trait))
          place(dx: x - m.width / 2, dy: y0 + h + 0.45 * em, t)
        } else {
          let y = y0 + h * (1 - part(v))
          place(dx: x0, dy: y, line(length: w, stroke: trait))
          place(dx: x0 - m.width - 0.45 * em, dy: y - m.height / 2, t)
        }
      }
      // Names
      if couche {
        for (k, t) in noms.enumerate() {
          if calc.rem(k, saut) != 0 { continue }
          let c = box(width: gauche - 0.45 * em, align(right, { set par(leading: 0.35em); text(size: 0.85em, t) }))
          place(dx: cote, dy: y0 + h * (k + 0.5) / n - measure(c).height / 2, c)
        }
      } else if gx != none {
        for v in gx.liste {
          let t = text(size: 0.85em, _gra-ecrit(v, gx.decimales))
          let x = x0 + w * (v - gx.bas) / (gx.haut - gx.bas)
          place(dx: x, dy: y0 + h, line(angle: 90deg, length: 0.25 * em, stroke: 0.6pt + _gra-trait))
          place(dx: x - measure(t).width / 2, dy: y0 + h + 0.45 * em, t)
        }
      } else {
        for (k, t) in noms.enumerate() {
          if calc.rem(k, saut) == 0 {
            let l = if saut == 1 { case - 0.2 * em } else { calc.min(large + 0.1 * em, w) }
            let x = calc.max(-gauche, calc.min(px(k) - l / 2, w + droite - l))
            place(dx: x0 + x, dy: y0 + h + 0.45 * em, etiquette(t, l))
          }
        }
      }
      let nombre(v, x, y, dessous: false) = {
        let t = valeur(v)
        let m = measure(t)
        place(dx: x - m.width / 2, dy: if dessous { y + 0.25 * em } else { y - m.height - 0.25 * em }, t)
      }
      // Error bar around a point: a line and its two ends, `demi` wide on each side.
      let barre-erreur(x, v, e, demi, couleur, y: none) = {
        let trait = (paint: couleur, thickness: 0.9pt)
        if y != none { // horizontal bars
          let (p, q) = (x0 + w * part(v - e), x0 + w * part(v + e))
          place(line(start: (p, y), end: (q, y), stroke: trait))
          for t in (p, q) { place(line(start: (t, y - demi), end: (t, y + demi), stroke: trait)) }
        } else {
          let (p, q) = (y0 + h * (1 - part(v - e)), y0 + h * (1 - part(v + e)))
          place(line(start: (x, p), end: (x, q), stroke: trait))
          for t in (p, q) { place(line(start: (x - demi, t), end: (x + demi, t), stroke: trait)) }
        }
      }
      if barres {
        let ns = if empile { 1 } else { series.len() }
        let pas = (if couche { h } else { w }) / calc.max(n, 1)
        let epais = pas * 0.76 / ns
        for k in range(n) {
          let pile = 0.0
          for (s, vals) in series.enumerate() {
            let v = vals.at(k, default: none)
            if v == none or (empile and v <= 0) { continue }
            let c = _gra-couleur(couleurs, s)
            let (a, b) = if empile { (pile, pile + v) } else { (calc.min(v, 0), calc.max(v, 0)) }
            pile += if empile { v } else { 0 }
            let long = (part(b) - part(a))
            let e = ecart(s, k)
            // The number is written after the error bar, never on it.
            let bout = if e == none { 0 } else { e }
            let le-long = pas * k + pas * 0.12 + if empile { 0pt } else { epais * s }
            if couche {
              place(dx: x0 + w * part(a), dy: y0 + le-long, rect(width: w * long, height: epais * 0.94, fill: c, stroke: none))
              if e != none { barre-erreur(none, v, e, calc.min(epais * 0.25, 0.3 * em), luma(50), y: y0 + le-long + epais * 0.47) }
              if valeurs {
                let t = valeur(v)
                let m = measure(t)
                place(dx: if v < 0 { x0 + w * part(a - bout) - m.width - 0.25 * em } else { x0 + w * part(b + bout) + 0.25 * em }, dy: y0 + le-long + epais * 0.47 - m.height / 2, t)
              }
            } else {
              place(dx: x0 + le-long, dy: y0 + h * (1 - part(b)), rect(width: epais * 0.94, height: h * long, fill: c, stroke: none))
              if e != none { barre-erreur(x0 + le-long + epais * 0.47, v, e, calc.min(epais * 0.25, 0.3 * em), luma(50)) }
              if valeurs {
                if empile {
                  let t = valeur(v, fill: white)
                  let m = measure(t)
                  if h * long > m.height * 1.4 and epais > m.width { place(dx: x0 + le-long + epais * 0.47 - m.width / 2, dy: y0 + h * (1 - (part(a) + part(b)) / 2) - m.height / 2, t) }
                } else { nombre(v, x0 + le-long + epais * 0.47, y0 + h * (1 - part(if v < 0 { a - bout } else { b + bout })), dessous: v < 0) }
              }
            }
          }
        }
      } else {
        let ecrites = ()
        // With error bars, a number is never written on the bar of another series.
        let gene(s, k, y) = ecarts != none and range(series.len()).any(o => {
          let v = series.at(o).at(k)
          if o == s or v == none { return false }
          let e = ecart(o, k)
          let e = if e == none { 0 } else { e }
          y + 0.45 * em > y0 + h * (1 - part(v + e)) and y - 0.45 * em < y0 + h * (1 - part(v - e))
        })
        for (s, vals) in series.enumerate() {
          let c = _gra-couleur(couleurs, s)
          let points = vals.enumerate().map(((k, v)) => if v == none { none } else { (x0 + px(k), y0 + h * (1 - part(v))) })
          if genre == "courbes" {
            // An empty cell breaks the line: we do not invent the missing value.
            for (p, q) in points.slice(0, -1).zip(points.slice(1)) {
              if p != none and q != none { place(line(start: p, end: q, stroke: (paint: c, thickness: 1.6pt, cap: "round"))) }
            }
          }
          let d = droites.at(s, default: none)
          if d != none {
            let bord(x) = (x0 + w * (x - gx.bas) / (gx.haut - gx.bas), y0 + h * (1 - part(d.a * x + d.b)))
            place(line(start: bord(d.de), end: bord(d.vers), stroke: (paint: c.darken(15%), thickness: 1.1pt, dash: "dashed")))
          }
          let r = if genre == "points" { 2.6pt } else if n <= 40 { 2.2pt } else { 0pt }
          for (k, p) in points.enumerate() {
            if p == none { continue }
            let e = ecart(s, k)
            let bout = if e == none { 0pt } else { h * (part(vals.at(k) + e) - part(vals.at(k))) }
            if e != none { barre-erreur(p.at(0), vals.at(k), e, calc.min(0.3 * em, w / calc.max(n, 1) * 0.35), c) }
            if r > 0pt { place(dx: p.at(0) - r, dy: p.at(1) - r, circle(radius: r, fill: c, stroke: none)) }
            if valeurs {
              // Above the point; below it if another number is already there; otherwise it is not written.
              let libre(y) = not gene(s, k, y) and ecrites.all(e => e.at(0) != k or calc.abs((e.at(1) - y) / 1pt) > 0.8 * em / 1pt)
              let ecarte = calc.max(r, bout)
              let (dessus, sous) = (p.at(1) - ecarte - 0.5 * em, p.at(1) + ecarte + 0.5 * em)
              if libre(dessus) { nombre(vals.at(k), p.at(0), p.at(1) - ecarte); ecrites.push((k, dessus)) }
              else if libre(sous) and sous + 0.5 * em < y0 + h { nombre(vals.at(k), p.at(0), p.at(1) + ecarte, dessous: true); ecrites.push((k, sous)) }
            }
          }
        }
      }
      if titre-y != none {
        let t = rotate(-90deg, reflow: true, text(size: 0.9em, titre-y))
        place(dx: 0pt, dy: y0 + h / 2 - measure(t).height / 2, t)
      }
    })
    if titre-x != none { v(0.25em, weak: true); pad(left: cote + gauche, right: droite, align(center, text(size: 0.9em, titre-x))) }
  }))
}

#let graphique(
  donnees, type: "courbes", x: 1, y: (2,), couleurs: "couleurs",
  titre-x: none, titre-y: none, legende: auto, valeurs: false, hauteur: 12em, largeur: 100%,
  erreurs: auto, moyenne: false, tendance: false, titre: none,
) = layout(cadre => {
  let genre = type
  let colonnes = if std.type(y) == array { y } else { (y,) }
  let tete = donnees.first()
  let lignes = donnees.slice(1).filter(l => l.any(c => str(c).trim() != ""))
  let titres = colonnes.map(c => tete.at(c - 1, default: ""))
  let noms = lignes.map(l => str(l.at(x - 1, default: "")).trim())
  let series = colonnes.map(c => lignes.map(l => _gra-nombre(l.at(c - 1, default: none))))
  // Error bars: a positive number (or `none`) for each value.
  let ecarts = if std.type(erreurs) == array {
    range(series.len()).map(s => {
      let c = erreurs.at(s, default: none)
      lignes.map(l => if c != none { let e = _gra-nombre(l.at(c - 1, default: none)); if e != none { calc.abs(e) } })
    })
  } else if std.type(erreurs) == ratio {
    series.map(vals => vals.map(v => if v != none { calc.abs(v) * (erreurs / 100%) }))
  } else if std.type(erreurs) in (int, float) {
    series.map(vals => vals.map(v => if v != none { calc.abs(erreurs) }))
  }
  if moyenne {
    let calcul = range(lignes.len()).map(k => _gra-moyenne(series.map(vals => vals.at(k))))
    series = (calcul.map(c => c.at(0)),)
    ecarts = if erreurs == auto { (calcul.map(c => c.at(1)),) } else if ecarts != none { (ecarts.first(default: ()),) }
    titres = (if text.lang == "fr" { "Moyenne" } else if text.lang == "de" { "Mittelwert" } else { "Mean" },)
  }
  let l = if std.type(largeur) == ratio { cadre.width * largeur } else { largeur.to-absolute() }
  let h = hauteur.to-absolute()
  // Room for the names, the axis title, the legend (and the figure caption) in the page.
  let plafond = if cadre.height == float.inf * 1pt { float.inf * 1pt } else { calc.max(cadre.height * 0.95 - 7em.to-absolute(), cadre.height * 0.3) }
  let entete = if titre != none { align(center, block(below: 0.6em, { set par(justify: false, first-line-indent: 0pt); strong(titre) })) }
  block(width: 100%, breakable: false, {
    entete
    // The legend takes space: the drawing is reduced accordingly.
    let reste(c) = calc.max(plafond - measure(block(width: l, entete + c)).height, 4em.to-absolute())
    if genre == "secteurs" {
      let vals = series.first(default: ()).map(v => if v == none { 0 } else { calc.max(v, 0) })
      // Beyond ten slices nothing can be read: the smallest ones become "Others".
      if vals.filter(v => v > 0).len() > 10 {
        let seuil = vals.sorted().rev().at(9)
        let grandes = vals.enumerate().filter(((i, v)) => v > seuil).map(((i, v)) => i)
        let autres = vals.sum() - grandes.map(i => vals.at(i)).sum(default: 0)
        noms = grandes.map(i => noms.at(i)) + (if text.lang == "fr" { "Autres" } else if text.lang == "de" { "Andere" } else { "Other" },)
        vals = grandes.map(i => vals.at(i)) + (autres,)
      }
      let leg = if legende != false { _gra-legende(noms, couleurs, rond: true) }
      leg
      _gra-secteurs(noms, vals, couleurs, valeurs, calc.min(h, l, reste(leg)))
    } else {
      let leg = if legende == true or (legende == auto and series.len() > 1) { _gra-legende(titres, couleurs) }
      leg
      let xs = noms.map(_gra-nombre)
      let continu = genre in ("courbes", "points") and noms.len() > 1 and xs.all(v => v != none) and xs.dedup().len() > 1
      let droites = if tendance and continu { series.map(vals => _gra-tendance(xs, vals)) } else { () }
      let eq = if droites.any(d => d != none) { _gra-equations(droites, couleurs) }
      eq
      let plafond = reste(leg + eq)
      _gra-axes(genre, noms, series, ecarts, droites, titres, if continu { xs } else { none }, couleurs, valeurs, titre-x, titre-y, l, h, plafond)
    }
  })
})
