// Videos in a presentation (file added by Typhiv, to keep in the project).
// A PDF contains no video: the document shows an image (or a neutral frame) with a play button, and Typhiv
// puts a real player exactly there during the presentation (F5). Works with any Typst editor.
//
//   #video("videos/survol.mp4", apercu: "videos/survol.jpg")      ← in the project (paths from its root)
//   #video("bureau:PDGS/survol.mp4")                              ← on the Desktop, whatever the computer
//   #video("onedrive:Scouts/survol.mp4", width: 70%)              ← also: documents:  videos:  telechargements:
//   #video("C:/Users/me/Desktop/survol.mp4")                      ← elsewhere on the computer (/ and not \)
//
// apercu       project image shown in the document (path from the project root), or Typst content
// width/height size; without `height`, that of the preview image, otherwise 16:9
// automatique  true: starts when reaching the slide (otherwise, you start it)
// boucle       true: starts again at the end          muet   true: starts without sound
// debut, fin   start and end in seconds, to show only a passage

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
  // Page without a fixed width or height (`auto`): a reasonable size.
  let place-l = if zone.width == float.inf * 1pt { 16cm } else { zone.width }
  let place-h = if zone.height == float.inf * 1pt { 100cm } else { zone.height }
  let l = absolue(width, place-l)
  let image-apercu(..taille) = if type(apercu) == str { image(apercu, ..taille) } else { apercu }
  let h = if height != auto { absolue(height, place-h) } else if type(apercu) == str {
    measure(image(apercu, width: l)).height
  } else { l * 9 / 16 }
  // Too tall for the page: shrunk, keeping its proportions.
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
    // In a step not shown yet (`apparait`): no mark, hence no player.
    if state("typhiv-cache", 0).get() == 0 {
      // The two corners: the exact place of the player, even if the frame is enlarged or shrunk by `scale`.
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
