// Slides: speaker notes and step-by-step reveal (file added by Typhiv, to keep in the project).
// Works offline and with any Typst editor; Typhiv shows the notes on the presenter screen.
//
//   #notes[Remember to mention the budget]  ← visible only to you, never in the PDF
//
//   #pas-a-pas[                            ← a slide whose content appears bit by bit
//     = My title
//     - first point
//     #apparait(2)[- second point]         ← shown at step 2
//     #apparait(3)[- third point]          ← shown at step 3
//   ]
//
// A title written just above the block stays there at each step; any other text to keep goes inside the brackets.
// Each step becomes a page (as in all Typst tools); Typhiv groups them, and exports only the complete slide:
// "slide 3 / 12", and "next" shows the next step.

// Current step: slipped, invisible, into a style setting. Read at once, without an extra layout pass.
#let _typhiv-cle = "typhiv-etape-en-cours"
#let _typhiv-etape() = {
  let s = terms.separator
  let l = if s.has("children") { s.children } else { (s,) }
  let l = l.filter(c => c.func() == metadata and type(c.value) == dictionary and _typhiv-cle in c.value)
  if l.len() > 0 { l.last().value.at(_typhiv-cle) }
}
// Asked by Typhiv for Word and accessible PDF: only the complete slide (`typst compile --input typhiv-complet=1`).
#let _typhiv-complet = "typhiv-complet" in sys.inputs
#let _typhiv-etapes = state("typhiv-etapes", (:))
#let _typhiv-diapo = counter("typhiv-diapo")

/// Speaker note: invisible in the document, shown under the slide on the presenter screen.
#let notes(corps) = [#metadata(corps) <typhiv-notes>]

/// Puts a mark at the start of each hidden list item.
#let _typhiv-marque(corps) = {
  let point(c) = {
    let f = c.func()
    let marque = [#metadata(none) <typhiv-point-cache>]
    if f == list.item { list.item(marque + c.body) }
    else if f == enum.item { if c.has("number") { enum.item(c.number, marque + c.body) } else { enum.item(marque + c.body) } }
    else if c.has("children") and repr(f) == "sequence" { c.children.map(point).join() }
    else { c }
  }
  if type(corps) == content { point(corps) } else { corps }
}

/// Bullet or number: hidden if the item next to it is.
#let _typhiv-puce(p) = context {
  let ici = here().position()
  let cache = query(<typhiv-point-cache>).any(m => {
    let l = m.location().position()
    l.page == ici.page and calc.abs(l.y - ici.y) < 0.6em.to-absolute() and l.x >= ici.x and l.x - ici.x < 4em.to-absolute()
  })
  if cache { hide(p) } else { p }
}

/// Content shown from step `k` (1 = right away). Outside `pas-a-pas`, always shown.
/// Before its step, it keeps its place (nothing moves when it appears).
#let apparait(k, corps) = context {
  let e = _typhiv-etape()
  if e == none { corps } else {
    _typhiv-etapes.update(m => {
      let cle = str(e.diapo)
      m.insert(cle, calc.max(m.at(cle, default: 1), k))
      m
    })
    if e.montre >= k { corps } else {
      // The bullet belongs to the whole list, not to the hidden item: it checks whether its item carries this mark.
      hide({ state("typhiv-cache", 0).update(n => n + 1); _typhiv-marque(corps); state("typhiv-cache", 0).update(n => n - 1) })
    }
  }
}

/// The content makes its own page (`page(…)[…]`, or a function made from it).
#let _typhiv-page-a-part(corps) = {
  if type(corps) != content { return false }
  if corps.func() == pagebreak { return true }
  if corps.has("child") { return _typhiv-page-a-part(corps.child) }
  if not corps.has("children") { return false }
  let suite = corps.children.filter(c => c.func() != parbreak and repr(c.func()) != "space")
  suite.len() > 0 and _typhiv-page-a-part(suite.last())
}

/// Smallest level of the headings of a content (`none`: no heading).
#let _typhiv-niveau(corps) = {
  if type(corps) != content { return none }
  if corps.func() == heading {
    let n = corps.at("level", default: auto)
    return if n == auto { corps.at("offset", default: 0) + corps.at("depth", default: 1) } else { n }
  }
  let suite = if corps.has("children") { corps.children } else if corps.has("child") { (corps.child,) } else { () }
  let niveaux = suite.map(_typhiv-niveau).filter(n => n != none)
  if niveaux.len() > 0 { calc.min(..niveaux) }
}

/// The title written above the block, for the following steps: same look and same number, but only once in the outline.
#let _typhiv-titre(h, dernier) = {
  let suite = heading(level: h.level, numbering: h.numbering, supplement: h.supplement, outlined: false, bookmarked: dernier and h.outlined, h.body)
  if h.numbering != none {
    let n = counter(heading).at(h.location())
    counter(heading).update((..n.slice(0, -1), n.last() - 1))
  }
  suite
}

/// A slide in several steps: the number of steps is the largest `apparait(…)` it contains.
#let pas-a-pas(corps) = {
  _typhiv-diapo.step()
  context {
    let id = _typhiv-diapo.get().first()
    let n = _typhiv-etapes.final().at(str(id), default: 1)
    let a-part = _typhiv-page-a-part(corps)
    // Titles above the block, on the same page. A title inside the block takes the place of those of its level.
    let niveau = _typhiv-niveau(corps)
    let ici = here().page()
    let titres = if a-part { () } else {
      query(selector(heading).before(here())).filter(h => h.location().page() == ici and (niveau == none or h.level < niveau))
    }
    for k in range(if _typhiv-complet { n } else { 1 }, n + 1) {
      let marque = [#metadata((diapo: id, etape: if _typhiv-complet { 1 } else { k }, etapes: n)) <typhiv-etape>]
      // After such a page, the mark would be on the next one.
      if a-part { marque }
      if k > 1 and not _typhiv-complet { titres.map(h => _typhiv-titre(h, k == n)).join() }
      {
        set terms(separator: terms.separator + metadata(((_typhiv-cle): (diapo: id, montre: k))))
        let (puce, numero) = (list.marker, enum.numbering)
        set list(marker: if type(puce) == function { (..n) => _typhiv-puce(puce(..n)) } else { (if type(puce) == array { puce } else { (puce,) }).map(_typhiv-puce) })
        set enum(numbering: (..n) => _typhiv-puce(if type(numero) == function { numero(..n) } else { numbering(numero, ..n) }))
        corps
      }
      if not a-part { marque }
      if k < n { pagebreak(weak: a-part) }
    }
  }
}

/// Number of the slide and how many there are, for the footer. A slide in several steps counts once.
#let numero-diapo() = context {
  let suites = query(<typhiv-etape>).filter(m => m.value.etape > 1)
  let avant = suites.filter(m => m.location().page() <= here().page()).len()
  [#(counter(page).get().first() - avant) / #(counter(page).final().first() - suites.len())]
}

// Same functions, English names.
#let slide-number = numero-diapo
#let speaker-notes = notes
#let appear = apparait
#let step-by-step = pas-a-pas
