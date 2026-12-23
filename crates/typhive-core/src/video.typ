// Vidéos dans une présentation (fichier ajouté par Typhiv, à garder dans le projet).
// Un PDF ne contient pas de vidéo : le document montre une image (ou un cadre neutre) avec un bouton lecture, et Typhiv
// pose un vrai lecteur exactement à cette place pendant la présentation (F5). Marche avec n'importe quel éditeur Typst.
//
//   #video("videos/survol.mp4", apercu: "videos/survol.jpg")      ← dans le projet (chemins depuis sa racine)
//   #video("bureau:PDGS/survol.mp4")                              ← sur le Bureau, quel que soit l'ordinateur
//   #video("onedrive:Scouts/survol.mp4", width: 70%)              ← aussi : documents:  videos:  telechargements:
//   #video("C:/Users/moi/Desktop/survol.mp4")                     ← ailleurs sur l'ordinateur (barres / et non \)
//
// apercu       image du projet montrée dans le document (chemin depuis la racine du projet), ou contenu Typst
// width/height taille ; sans `height`, celle de l'image d'aperçu, sinon 16:9
// automatique  true : démarre en arrivant sur la diapositive (sinon, vous la lancez)
// boucle       true : recommence à la fin             muet   true : démarre sans le son
// debut, fin   en secondes, pour ne montrer qu'un passage

#let video(
  source,
  apercu: none,
  width: 100%,
  height: auto,
  automatique: false,
  boucle: false,
  muet: false,
  debut: 0,
  fin: none,
) = layout(zone => {
  let absolue(v, total) = {
    if type(v) == ratio { v * total } else if type(v) == relative { v.ratio * total + v.length.to-absolute() } else {
      v.to-absolute()
    }
  }
  // Page sans largeur ou sans hauteur fixe (`auto`) : une taille raisonnable.
  let place-l = if zone.width == float.inf * 1pt { 16cm } else { zone.width }
  let place-h = if zone.height == float.inf * 1pt { 100cm } else { zone.height }
  let l = absolue(width, place-l)
  let image-apercu(..taille) = if type(apercu) == str { image(apercu, ..taille) } else { apercu }
  let h = if height != auto { absolue(height, place-h) } else if type(apercu) == str {
    measure(image(apercu, width: l)).height
  } else { l * 9 / 16 }
  // Trop haute pour la page : réduite en gardant ses proportions.
  if height == auto and h > place-h {
    l = l * (place-h / h)
    h = place-h
  }
  let rayon = calc.min(l, h) * 0.13
  let nom = source.replace("\\", "/").split("/").last().split(":").last()
  let web = source.starts-with("https://") or source.starts-with("http://")
  let cadre = block(width: l, height: h, breakable: false, clip: true, fill: rgb("#1c2430"), {
    if apercu != none {
      place(center + horizon, image-apercu(width: 100%, height: 100%, fit: "contain"))
    } else {
      place(bottom + center, dy: -h * 0.06, text(size: calc.max(h * 0.05, 5pt), fill: rgb("#c9d1dc"), if web { source } else { nom }))
    }
    place(center + horizon, circle(radius: rayon, fill: rgb("#000000a0"), stroke: rayon * 0.08 + white, inset: 0pt, {
      place(center + horizon, dx: rayon * 0.1, polygon(
        fill: white,
        (0pt, 0pt),
        (rayon * 0.8, rayon * 0.5),
        (0pt, rayon),
      ))
    }))
    // Dans une étape pas encore montrée (`apparait`) : aucune marque, donc pas de lecteur.
    if state("typhiv-cache", 0).get() == 0 {
      // Les deux coins : la place exacte du lecteur, même si le cadre est agrandi ou réduit par `scale`.
      place(top + left, [#metadata((
          source: source,
          automatique: automatique,
          boucle: boucle,
          muet: muet,
          debut: debut,
          fin: fin,
        )) <typhiv-video>])
      place(bottom + right, [#metadata(none) <typhiv-video-fin>])
    }
  })
  if web { link(source, cadre) } else { cadre }
})
