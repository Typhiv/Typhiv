// Acronyms, abbreviations and glossary (file added by Typhiv, to keep in the project). No package, so it works offline.
//
//   @hei         first time: "Haute École d'Ingénierie (HEI)", then: "HEI"
//   @hei:pl      plural        @hei:long   always the long form        @hei:court   always the short form
//
// The words are in acronymes.typ, abreviations.typ and termes.typ, beside this file: that is where to add yours.
// In the main file: "#show: avec-glossaire" at the top, and "#tables-glossaire()" where the lists must appear.
// Only the words really used are listed, and a list without any word does not appear.
// #tables-glossaire(toutes: true) lists them all.

#import "acronymes.typ": mes-acronymes
#import "abreviations.typ": mes-abreviations
#import "termes.typ": mes-termes

// Titles of the lists, in the language of the document: change them here.
#let _glo-listes = (
  (mots: mes-acronymes, fr: "Table des acronymes", en: "List of Acronyms", de: "Akronymverzeichnis"),
  (mots: mes-abreviations, fr: "Table des abréviations", en: "List of Abbreviations", de: "Abkürzungsverzeichnis"),
  (mots: mes-termes, fr: "Glossaire", en: "Glossary", de: "Glossar"),
)

#let _glo-mots = _glo-listes.map(l => l.mots).join().map(m => (m.key, m)).to-dict()
/// Words used so far: key → was its long form already given?
#let _glo-vus = state("typhiv-glossaire", (:))
/// In a table of contents or in the lists, a word is written short and does not count as used.
#let _glo-muet = state("typhiv-glossaire-muet", false)

/// "hei:pl" → ("hei", "pl"); a reference that is not one of our words → (none, none).
#let _glo-lit(cible) = {
  if cible in _glo-mots { return (cible, none) }
  for (fin, forme) in ((":pl", "pl"), (":long", "long"), (":court", "court"), (":short", "court")) {
    if cible.ends-with(fin) and cible.slice(0, -fin.len()) in _glo-mots { return (cible.slice(0, -fin.len()), forme) }
  }
  (none, none)
}

/// Plural written in the list ("plural", "longplural"); otherwise an "s" in English only: too risky elsewhere.
#let _glo-pluriel(mot, champ, pluriel) = {
  if pluriel in mot { mot.at(pluriel) } else { mot.at(champ) + if text.lang == "en" { "s" } }
}

#let _glo-ecrit(cle, forme) = context {
  let mot = _glo-mots.at(cle)
  let muet = _glo-muet.get()
  let a-long = mot.at("long", default: none) not in (none, "", [])
  let court = if forme == "pl" { _glo-pluriel(mot, "short", "plural") } else { mot.short }
  let long = if not a-long { court } else if forme == "pl" { _glo-pluriel(mot, "long", "longplural") } else { mot.long }
  let entier = a-long and not muet and forme in (none, "pl") and not _glo-vus.get().at(cle, default: false)
  if not muet {
    _glo-vus.update(vus => { vus.insert(cle, vus.at(cle, default: false) or entier); vus })
  }
  let texte = if entier [#long (#court)] else if forme == "long" { long } else { court }
  let place = label("glossaire:" + cle)
  if query(place).len() == 1 { link(place, texte) } else { texte }
}

#let avec-glossaire(doc) = {
  show outline: it => { _glo-muet.update(true); it; _glo-muet.update(false) }
  show ref: it => {
    let (cle, forme) = _glo-lit(str(it.target))
    if cle == none { it } else { _glo-ecrit(cle, forme) }
  }
  doc
}

#let tables-glossaire(toutes: false, niveau: 1) = context {
  let vus = _glo-vus.final()
  for liste in _glo-listes {
    let mots = liste.mots.filter(m => toutes or m.key in vus)
    if mots.len() == 0 { continue }
    heading(level: niveau, numbering: none, liste.at(text.lang, default: liste.en))
    _glo-muet.update(true)
    grid(
      columns: (auto, 1fr), column-gutter: 1.5em, row-gutter: 0.9em,
      ..mots.sorted(key: m => lower(if type(m.short) == str { m.short } else { m.key })).map(m => {
        let long = m.at("long", default: none)
        let sens = m.at("description", default: none)
        (
          [#strong(m.short)#label("glossaire:" + m.key)],
          { long; if long not in (none, "", []) and sens not in (none, "", []) { linebreak() }; sens },
        )
      }).join()
    )
    _glo-muet.update(false)
  }
}
