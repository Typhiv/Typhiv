// ACRONYMS  (e.g. HEI = Haute École d'Ingénierie)
// ---------------------------------------------------------------------------
// Use in the text:  @hei
//   -> 1st use: "Haute École d'Ingénierie (HEI)", then: "HEI"
//   -> @hei:pl for the plural
// The list of acronyms only appears at the end of the document if at least one
// acronym from THIS file is cited in the text.
//
// Fields of an entry:
//   key         (required)  unique identifier, without spaces  -> @key
//   short       (required)  short form
//   long        (optional)  long form
//   plural      (optional)  plural of the short form
//   description (optional)  text displayed in the list
//
// Warning: a key must not also exist in abreviations.typ or termes.typ.
// ---------------------------------------------------------------------------

#let mes-acronymes = (
  (
    key: "hei",
    short: "HEI",
    long: "Haute École d'Ingénierie",
  ),
  (
    key: "hesso",
    short: "HES-SO",
    long: "Haute école spécialisée de Suisse occidentale",
  ),
  (
    key: "pwm",
    short: "PWM",
    long: "Pulse Width Modulation",
    description: "Technique qui règle la puissance moyenne envoyée à une charge en faisant varier la largeur des impulsions d'un signal périodique.",
  ),
)
