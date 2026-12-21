
// ───── Calque : dessine les annotations de annotations.json par-dessus chaque page ─────
// Dans le document : #import "annotations.typ": annotations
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
    let (x1, y1) = (a.de.at(0), a.de.at(1))
    let (x2, y2) = (a.a.at(0), a.a.at(1))
    let e = a.at("epaisseur", default: 3)
    let l = 4 * e + 8
    let ang = calc.atan2(x2 - x1, y2 - y1)
    let pointe(d) = (x2 - l * calc.cos(ang + d), y2 - l * calc.sin(ang + d))
    place(top + left, curve(stroke: _trait(a), curve.move(_pt((x1, y1))), curve.line(_pt((x2, y2)))))
    place(top + left, polygon(fill: _couleur(a, "#e11d48"), stroke: none, _pt((x2, y2)), _pt(pointe(25deg)), _pt(pointe(-25deg))))
  } else if t == "cadre" {
    place(top + left, dx: a.x * 1pt, dy: a.y * 1pt, rect(width: a.l * 1pt, height: a.h * 1pt, radius: 3pt, stroke: _trait(a)))
  } else if t == "texte" {
    place(top + left, dx: a.x * 1pt, dy: a.y * 1pt, box(fill: _couleur(a, "#e11d48"), inset: (x: 6pt, y: 4pt), radius: 3pt,
      text(fill: white, weight: "bold", size: a.at("taille", default: 14) * 1pt, a.texte)))
  } else if t == "typst" {
    let l = a.at("l", default: none)
    place(top + left, dx: a.x * 1pt, dy: a.y * 1pt, block(width: if l == none { auto } else { l * 1pt },
      eval(a.code, mode: "markup", scope: typhiv-encadres)))
  }
}

#let annotations = context {
  let page = str(here().page())
  for a in _typhiv-calque.at("pages", default: (:)).at(page, default: ()) { _typhiv-dessin(a) }
}
