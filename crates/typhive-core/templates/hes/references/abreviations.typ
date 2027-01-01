// ABBREVIATIONS  (e.g. ca. = circa)
// ---------------------------------------------------------------------------
// Use in the text:  @ca
//   -> 1st use: "circa (ca.)", then: "ca."
//   -> @ca:pl for the plural
// The list of abbreviations only appears at the end of the document if at least
// one abbreviation from THIS file is cited in the text.
//
// Fields of an entry: see acronymes.typ (same fields).
//
// Warning: a key must not also exist in acronymes.typ or termes.typ.
// ---------------------------------------------------------------------------

#let mes-abreviations = (
  (
    key: "ca",
    short: "ca.",
    long: "circa",
  ),
  (
    key: "cf",
    short: "cf.",
    long: "confer",
  ),
  (
    key: "ie",
    short: "i.e.",
    long: "id est",
  ),
)
