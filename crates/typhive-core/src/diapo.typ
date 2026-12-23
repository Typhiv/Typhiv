// Diapositives : notes du présentateur et apparition pas à pas (fichier ajouté par Typhiv, à garder dans le projet).
// Fonctionne sans internet et avec n'importe quel éditeur Typst ; Typhiv montre les notes sur l'écran du présentateur.
//
//   #notes[Penser à parler du budget]      ← visible seulement par vous, jamais dans le PDF
//
//   #pas-a-pas[                            ← une diapositive dont le contenu apparaît petit à petit
//     = Mon titre
//     - premier point
//     #apparait(2)[- deuxième point]       ← montré à la 2e étape
//     #apparait(3)[- troisième point]      ← montré à la 3e étape
//   ]
//
// Chaque étape devient une page du PDF (c'est ainsi que font tous les outils Typst) ; Typhiv les regroupe :
// « diapositive 3 / 12 » et « suivante » montre l'étape suivante.

#let _typhiv-etape = state("typhiv-etape", none)
#let _typhiv-etapes = state("typhiv-etapes", (:))
#let _typhiv-diapo = counter("typhiv-diapo")

/// Note du présentateur : invisible dans le document, montrée sous la diapositive dans l'écran du présentateur.
#let notes(corps) = [#metadata(corps) <typhiv-notes>]

/// Contenu montré à partir de l'étape `k` (1 = tout de suite). Hors de `pas-a-pas`, toujours montré.
/// Avant son étape, il garde sa place (rien ne bouge quand il apparaît).
#let apparait(k, corps) = context {
  let e = _typhiv-etape.get()
  if e == none { corps } else {
    _typhiv-etapes.update(m => {
      let cle = str(e.diapo)
      m.insert(cle, calc.max(m.at(cle, default: 1), k))
      m
    })
    if e.montre >= k { corps } else { hide({ state("typhiv-cache", 0).update(n => n + 1); corps; state("typhiv-cache", 0).update(n => n - 1) }) }
  }
}

/// Une diapositive en plusieurs étapes : le nombre d'étapes est le plus grand `apparait(…)` qu'elle contient.
#let pas-a-pas(corps) = {
  _typhiv-diapo.step()
  context {
    let id = _typhiv-diapo.get().first()
    let n = _typhiv-etapes.final().at(str(id), default: 1)
    for k in range(1, n + 1) {
      _typhiv-etape.update((diapo: id, montre: k))
      corps
      [#metadata((diapo: id, etape: k, etapes: n)) <typhiv-etape>]
      if k < n { pagebreak() }
    }
    _typhiv-etape.update(none)
  }
}

// Mêmes fonctions, noms anglais.
#let speaker-notes = notes
#let appear = apparait
#let step-by-step = pas-a-pas
