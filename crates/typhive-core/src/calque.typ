
// ───── Calque : dessine les annotations de annotations.json par-dessus chaque page ─────
// Dans le document : #import "annotations/annotations.typ": annotations
//                    #set page(foreground: annotations)
// Enlever ces deux lignes cache le calque ; le document lui-même n'a jamais été modifié.
// Positions en points depuis le coin en haut à gauche de la page.

#let _typhiv-calque = json("annotations.json")
#let _pt(p) = (p.at(0) * 1pt, p.at(1) * 1pt)
#let _couleur(a, defaut) = rgb(a.at("couleur", default: defaut)).transparentize(100% - a.at("opacite", default: 1) * 100%)
#let _trait(a) = (paint: _couleur(a, "#e11d48"), thickness: a.at("epaisseur", default: 3) * 1pt, cap: "round", join: "round")

#let _typhiv-dessin(a) = {
  let t = a.at("type", default: "")
  if t == "trait" and a.points.len() > 0 {
    let p = a.points
    let suite = if p.len() == 1 { (curve.line(_pt((p.at(0).at(0) + 0.01, p.at(0).at(1)))),) } else { p.slice(1).map(q => curve.line(_pt(q))) }
    place(top + left, curve(stroke: _trait(a), curve.move(_pt(p.at(0))), ..suite))
  } else if t == "fleche" {
    // Pointe en « flèche de navire » (mêmes calculs que arrowGeom dans src/lib/annotations.ts).
    let (x1, y1) = (a.de.at(0), a.de.at(1))
    let (x2, y2) = (a.a.at(0), a.a.at(1))
    let e = a.at("epaisseur", default: 3)
    let len = calc.sqrt(calc.pow(x2 - x1, 2) + calc.pow(y2 - y1, 2))
    if len == 0 { len = 1 }
    let (ux, uy) = ((x2 - x1) / len, (y2 - y1) / len)
    let lg = calc.min(3.5 * e + 10, len * 0.45)
    let w = lg * 0.42
    let tete(tx, ty, dx, dy) = {
      let (bx, by) = (tx - dx * lg, ty - dy * lg)
      ((tx, ty), (bx - dy * w, by + dx * w), (tx - dx * lg * 0.7, ty - dy * lg * 0.7), (bx + dy * w, by - dx * w))
    }
    let p = a.at("pointe", default: "simple")
    let debut = (x1, y1)
    let fin = (x2, y2)
    let tetes = ()
    if p != "aucune" { let h = tete(x2, y2, ux, uy); fin = h.at(2); tetes.push(h) }
    if p == "double" { let h = tete(x1, y1, -ux, -uy); debut = h.at(2); tetes.push(h) }
    place(top + left, curve(stroke: _trait(a), curve.move(_pt(debut)), curve.line(_pt(fin))))
    for h in tetes { place(top + left, polygon(fill: _couleur(a, "#e11d48"), stroke: none, ..h.map(_pt))) }
  } else if t == "forme" {
    // Formes toutes faites, dans le rectangle (x, y, l, h) : mêmes points que src/lib/annotations.ts.
    let (x, y, l, h) = (a.x, a.y, a.l, a.h)
    let c = _couleur(a, "#e11d48")
    let at(q) = _pt((x + l * q.at(0), y + h * q.at(1)))
    let epais = (paint: c, thickness: calc.max(a.at("epaisseur", default: 3), calc.min(l, h) * 0.14) * 1pt, cap: "round", join: "round")
    let f = a.at("forme", default: "")
    if f == "etoile" {
      place(top + left, polygon(fill: c, stroke: none, ..range(10).map(k => {
        let r = if calc.rem(k, 2) == 1 { 0.2 } else { 0.5 }
        let ang = -90deg + k * 36deg
        at((0.5 + r * calc.cos(ang), 0.53 + r * calc.sin(ang)))
      })))
    } else if f == "coche" {
      place(top + left, curve(stroke: epais, curve.move(at((0.08, 0.55))), curve.line(at((0.38, 0.85))), curve.line(at((0.92, 0.15)))))
    } else if f == "croix" {
      for seg in (((0.15, 0.15), (0.85, 0.85)), ((0.85, 0.15), (0.15, 0.85))) {
        place(top + left, curve(stroke: epais, curve.move(at(seg.at(0))), curve.line(at(seg.at(1)))))
      }
    } else if f == "cercle" {
      place(top + left, dx: x * 1pt, dy: y * 1pt, ellipse(width: l * 1pt, height: h * 1pt, stroke: _trait(a)))
    } else if f == "coeur" {
      place(top + left, curve(fill: c, stroke: none, curve.move(at((0.5, 0.92))),
        curve.cubic(at((0.1, 0.65)), at((0, 0.4)), at((0.12, 0.2))),
        curve.cubic(at((0.25, 0.02)), at((0.45, 0.08)), at((0.5, 0.25))),
        curve.cubic(at((0.55, 0.08)), at((0.75, 0.02)), at((0.88, 0.2))),
        curve.cubic(at((1, 0.4)), at((0.9, 0.65)), at((0.5, 0.92))),
        curve.close()))
    }
  } else if t == "cadre" {
    place(top + left, dx: a.x * 1pt, dy: a.y * 1pt, rect(width: a.l * 1pt, height: a.h * 1pt, radius: 3pt, stroke: _trait(a)))
  } else if t == "texte" {
    place(top + left, dx: a.x * 1pt, dy: a.y * 1pt, box(fill: _couleur(a, "#e11d48"), inset: (x: 6pt, y: 4pt), radius: 3pt,
      text(fill: white, weight: "bold", size: a.at("taille", default: 14) * 1pt, a.texte)))
  } else if t == "typst" {
    let l = a.at("l", default: none)
    place(top + left, dx: a.x * 1pt, dy: a.y * 1pt, block(width: if l == none { auto } else { l * 1pt }, {
      set text(size: a.at("taille", default: 14) * 1pt) // même taille que l'aperçu de Typhiv
      eval(a.code, mode: "markup", scope: typhiv-encadres)
    }))
  }
}

#let annotations = context {
  let page = str(here().page())
  for a in _typhiv-calque.at("pages", default: (:)).at(page, default: ()) { _typhiv-dessin(a) }
}
