// Central configuration of the report
// Only edit the 3 structures below to configure everything ⬇️
// (acronyms, abbreviations, glossary and sources: references/ folder)

// 1️⃣ MAIN CONFIGURATION
#let config = (
  course: "nom_du_cours",
  title: "{{name}}",
  subtitle: "sous-titre",
  degree-program: "Systèmes industriels",
  version: "1.1",
  date: datetime.today().display("[day].[month].[year]"), // today's date, automatic; for a fixed date: date: "06.12.2026",
  logo: "logo.svg", // put the logo of your school in assets/picture/picture_template/ and write its name here
  cover-image: none, // to use an image: image("../assets/picture/my_image.png", height: 140pt, fit: "contain")
  image-caption: "titre",
  numbering: false,
  cover-page: true, // false: no cover page and no table of contents

  language: "fr", // "fr", "en" or "de"

  show-appendices: false, // true: always display all the appendices (see below)
)

// APPENDICES: display
//   false: an appendix is only displayed if it is cited in the text (@ann:...).
//          No appendix cited = no "Appendices" page and no list of appendices.
//   true:  all the appendices declared in main.typ are ALWAYS displayed,
//          whether they are cited or not.


// 2️⃣ AUTHORS (active: true/false to add/remove)
#let authors = (
  (
    active: true,
    first-name: "Prénom",
    last-name: "Nom",
    abbreviation: "P. Nom",
    email: "prenom.nom@exemple.ch",
    signature: none, // to use a signature: image("../assets/picture/my_signature.png", width: 3.5cm)
  ),
  (
    active: false,
    first-name: "Deuxième",
    last-name: "Auteur",
    abbreviation: "D.A",
    email: "",
    signature: none, // to use a signature: image("../assets/picture/my_signature.png", width: 3.5cm)
  ),
  // more authors can be added here
)

// 3️⃣ PROFESSORS (active: true/false to add/remove)
#let professors = (
  (
    active: true,
    first-name: "Prénom",
    last-name: "Nom",
    email: "prenom.nom@exemple.ch",
  ),
  // more professors can be added here
)

// Automatic texts ("Author", "Table of Contents"...) in the language chosen above:
// they can be changed in layout/7_languages.typ (unknown language -> English)
#import "../layout/7_languages.typ": texts
#let words = texts.at(config.language, default: texts.en)
