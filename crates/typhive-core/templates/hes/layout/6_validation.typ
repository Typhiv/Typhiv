// Error messages follow the language chosen in settings/name.typ (config.language)
#import "../settings/name.typ": config

// ---------------------------------------------------------------------------
// 1. TRANSLATION TOOLS
// ---------------------------------------------------------------------------

// Returns the text in the language of the document (English if the language is unknown)
#let translate(fr, en, de) = {
  let l = config.at("language", default: "en")
  if l == "fr" { fr } else if l == "de" { de } else { en }
}

// Quotation marks of the language:  « x »   "x"   „x“
#let quoted(x) = translate("« " + x + " »", "\"" + x + "\"", "„" + x + "“")

// Colon (with a space before it in French)
#let colon-sep = translate(" : ", ": ", ": ")

// "❌ place: message" + optional "💡 ..." line
#let error-message(origin, message, hint: none) = (
  "❌ " + origin + colon-sep + message + (if hint != none { "\n💡 " + hint } else { "" })
)

// "Example: ..."
#let for-example(code) = translate("Exemple", "Example", "Beispiel") + colon-sep + code

// Expected values used in several places
#let expected-bool = translate("true ou false", "true or false", "true oder false")
#let expected-image = translate("none ou une image", "none or an image", "none oder ein Bild")
#let expected-appendices = translate("un bloc [ ... ] contenant des #pdf(...)", "a block [ ... ] containing #pdf(...)", "ein Block [ ... ] mit #pdf(...)")
#let expected-nonempty = translate("du texte non vide \"...\"", "non-empty text \"...\"", "ein nicht leerer Text \"...\"")
#let expected-label = translate(
  "une étiquette entre chevrons (sans elle, l'annexe ne peut jamais être citée donc jamais affichée)",
  "a label between angle brackets (without it, the appendix can never be cited, so never displayed)",
  "ein Label in spitzen Klammern (ohne Label kann der Anhang nie zitiert und daher nie angezeigt werden)",
)
#let label-example(name) = (
  "label: <" + name + ">   " + translate("puis", "then", "dann") + "   @" + name + "   " + translate("dans le texte", "in the text", "im Text")
)
#let nth-argument(name, n) = name + translate(
  " (" + (if n == 1 { "1er" } else { str(n) + "e" }) + " argument)",
  " (argument " + str(n) + ")",
  " (" + str(n) + ". Argument)",
)

// Words used in the examples
#let word-title = translate("Mon titre", "My title", "Mein Titel")
#let word-text = translate("Mon texte", "My text", "Mein Text")
#let word-content = translate("contenu", "content", "Inhalt")
#let word-or = translate("   ou   ", "   or   ", "   oder   ")

// Describes a value (for the "but you provided ..." message)
#let describe(value) = {
  let t = type(value)
  if value == none { translate("rien (none)", "nothing (none)", "nichts (none)") }
  else if t == str { translate("du texte", "text", "Text") + " (" + repr(value) + ")" }
  else if t == int { translate("un nombre entier", "an integer", "eine ganze Zahl") + " (" + str(value) + ")" }
  else if t == float { translate("un nombre décimal", "a decimal number", "eine Dezimalzahl") + " (" + str(value) + ")" }
  else if t == bool { translate("un booléen", "a boolean", "ein Wahrheitswert") + " (" + repr(value) + ")" }
  else if t == content { translate("du contenu [...]", "content [...]", "Inhalt [...]") }
  else if t == array { translate("une liste (...)", "a list (...)", "eine Liste (...)") }
  else if t == dictionary { translate("un dictionnaire (...)", "a dictionary (...)", "ein Dictionary (...)") }
  else if t == color { translate("une couleur", "a color", "eine Farbe") }
  else if t == length { translate("une longueur", "a length", "eine Länge") }
  else if t == ratio { translate("un pourcentage", "a percentage", "ein Prozentwert") }
  else if t == label { translate("une étiquette", "a label", "ein Label") }
  else if t == function { translate("une fonction", "a function", "eine Funktion") }
  else { translate("une valeur de type ", "a value of type ", "ein Wert vom Typ ") + str(t) }
}

// Builds the standard error message
#let type-error(origin, argument, expected, value, example) = error-message(
  origin,
  quoted(argument) + translate(
    " doit être " + expected + ", mais vous avez fourni " + describe(value) + ".",
    " must be " + expected + ", but you provided " + describe(value) + ".",
    " muss " + expected + " sein, angegeben wurde aber " + describe(value) + ".",
  ),
  hint: if example != none { for-example(example) },
)

// ---------------------------------------------------------------------------
// 2. GENERAL CHECKS
// ---------------------------------------------------------------------------

// Checks that `value` is of one of the given types (e.g. (str, content))
#let check-type(value, types, origin, argument, expected, example: none, optional: false) = {
  // The message is only built when there is an error (faster)
  if not ((optional and value == none) or types.contains(type(value))) {
    assert(false, message: type-error(origin, argument, expected, value, example))
  }
}

// true or false
#let check-bool(value, origin, argument, example: none) = check-type(
  value, (bool,), origin, argument, expected-bool, example: example,
)

// Text "..." or content [...]
#let check-content(value, origin, argument, example: none, optional: false) = check-type(
  value, (str, content), origin, argument,
  translate("du texte \"...\" ou du contenu [...]", "text \"...\" or content [...]", "Text \"...\" oder Inhalt [...]"),
  example: example, optional: optional,
)

// Text "..." only (values used in the PDF metadata, links and paths)
#let check-text(value, origin, argument, example: none) = check-type(
  value, (str,), origin, argument,
  translate(
    "du texte entre guillemets \"...\" (pas de crochets [...])",
    "text between quotation marks \"...\" (no brackets [...])",
    "Text in Anführungszeichen \"...\" (keine eckigen Klammern [...])",
  ),
  example: example,
)

// Integer, with an optional minimum
#let check-int(value, origin, argument, min: none, example: none, optional: false) = {
  check-type(
    value, (int,), origin, argument, translate("un nombre entier", "an integer", "eine ganze Zahl"),
    example: example, optional: optional,
  )
  if value != none and min != none {
    assert(
      value >= min,
      message: error-message(origin, quoted(argument) + translate(
        " doit être supérieur ou égal à " + str(min) + " (valeur fournie : " + str(value) + ").",
        " must be greater than or equal to " + str(min) + " (value provided: " + str(value) + ").",
        " muss grösser oder gleich " + str(min) + " sein (angegebener Wert: " + str(value) + ").",
      )),
    )
  }
}

// Checks that a field exists in a dictionary of settings/name.typ
#let check-field(dict, field, origin) = assert(
  field in dict,
  message: error-message(origin, translate(
    "le champ " + quoted(field) + " est manquant.",
    "the field " + quoted(field) + " is missing.",
    "das Feld " + quoted(field) + " fehlt.",
  )),
)

// List of authors or professors. With a single person, the trailing comma is
// required: without it, Typst does not create a list.
#let check-list(value, origin) = assert(
  type(value) == array and value.all(e => type(e) == dictionary),
  message: error-message(
    origin,
    translate("doit être une liste de personnes.", "must be a list of people.", "muss eine Liste von Personen sein."),
    hint: translate(
      "Avec une seule personne, n'oubliez pas la virgule après la parenthèse",
      "With a single person, do not forget the comma after the parenthesis",
      "Bei nur einer Person das Komma nach der Klammer nicht vergessen",
    ) + colon-sep + "( (active: true, ...), )",
  ),
)

// ---------------------------------------------------------------------------
// 3. CHECKS OF THE SETTINGS FILES
// ---------------------------------------------------------------------------

// Checks a list of entries (references/*.typ)
#let check-entries(entries, file) = {
  let example = for-example("(key: \"hei\", short: \"HEI\", long: \"Haute École d'Ingénierie\"),")
  assert(
    type(entries) == array,
    message: error-message(file, translate(
      "la variable doit être une liste d'entrées",
      "the variable must be a list of entries",
      "die Variable muss eine Liste von Einträgen sein",
    ) + colon-sep + "( (key: \"hei\", short: \"HEI\", long: \"...\"), )."),
  )
  for (i, entry) in entries.enumerate() {
    let origin = file + " > " + translate("entrée n°", "entry no. ", "Eintrag Nr. ") + str(i + 1)
    assert(
      type(entry) == dictionary,
      message: error-message(origin, translate(
        "une entrée doit être un dictionnaire.",
        "an entry must be a dictionary.",
        "ein Eintrag muss ein Dictionary sein.",
      ), hint: example),
    )
    for field in ("key", "short") {
      assert(
        field in entry,
        message: error-message(origin, translate(
          "le champ " + quoted(field) + " est obligatoire.",
          "the field " + quoted(field) + " is required.",
          "das Feld " + quoted(field) + " ist obligatorisch.",
        ), hint: example),
      )
      check-type(entry.at(field), (str,), origin, field, expected-nonempty)
      assert(
        entry.at(field) != "",
        message: error-message(origin, translate(
          "le champ " + quoted(field) + " ne peut pas être vide.",
          "the field " + quoted(field) + " cannot be empty.",
          "das Feld " + quoted(field) + " darf nicht leer sein.",
        )),
      )
    }
    // "long" is optional, but must not be empty if present
    if "long" in entry {
      check-type(entry.long, (str,), origin, "long", expected-nonempty)
      assert(
        entry.long != "",
        message: error-message(origin, translate(
          "le champ " + quoted("long") + " est vide. Complétez-le ou supprimez la ligne.",
          "the field " + quoted("long") + " is empty. Fill it in or delete the line.",
          "das Feld " + quoted("long") + " ist leer. Füllen Sie es aus oder löschen Sie die Zeile.",
        )),
      )
    }
    assert(
      not entry.key.contains(regex("[\s:@<>]")),
      message: error-message(origin, translate(
        "la clé " + repr(entry.key) + " ne doit contenir ni espace ni « : @ < > ». Utilisez par exemple \"hes-so\" ou \"hesso\".",
        "the key " + repr(entry.key) + " must not contain spaces or any of : @ < >. Use for example \"hes-so\" or \"hesso\".",
        "der Schlüssel " + repr(entry.key) + " darf weder Leerzeichen noch : @ < > enthalten. Verwenden Sie zum Beispiel \"hes-so\" oder \"hesso\".",
      )),
    )
    for field in ("plural", "longplural", "description") {
      if field in entry {
        check-content(entry.at(field), origin, field)
      }
    }
  }
  let keys = entries.map(e => e.key)
  for key in keys {
    assert(
      keys.filter(c => c == key).len() == 1,
      message: error-message(file, translate(
        "la clé " + repr(key) + " est utilisée plusieurs fois. Chaque clé doit être unique.",
        "the key " + repr(key) + " is used several times. Each key must be unique.",
        "der Schlüssel " + repr(key) + " wird mehrfach verwendet. Jeder Schlüssel muss eindeutig sein.",
      )),
    )
  }
}

// The same key can only exist in one file.
//   lists: (file name, entries), ...
#let check-unique-keys(..lists) = {
  let seen = (:)
  for (file, entries) in lists.pos() {
    for e in entries {
      let other = seen.at(e.key, default: "")
      assert(
        e.key not in seen,
        message: "❌ " + translate(
          "La clé " + repr(e.key) + " existe à la fois dans " + other + " et " + file + ". Renommez l'une des deux.",
          "The key " + repr(e.key) + " exists in both " + other + " and " + file + ". Rename one of them.",
          "Der Schlüssel " + repr(e.key) + " existiert sowohl in " + other + " als auch in " + file + ". Benennen Sie einen davon um.",
        ),
      )
      seen.insert(e.key, file)
    }
  }
}

// Checks settings/name.typ
#let check-config(config, authors, professors) = {
  let f = "settings/name.typ"
  let c = f + " > config"
  let number = translate("n°", "no. ", "Nr. ")

  for field in ("language", "cover-page", "numbering", "show-appendices", "cover-image") {
    check-field(config, field, c)
  }
  // The language is unknown here, so this message is in English
  assert(
    config.language in ("fr", "en", "de"),
    message: error-message(c, "\"language\" must be \"fr\", \"en\" or \"de\" (current value: " + repr(config.language) + ")."),
  )
  check-bool(config.cover-page, c, "cover-page")
  check-bool(config.numbering, c, "numbering")
  check-bool(config.show-appendices, c, "show-appendices", example: "show-appendices: true,")

  for field in ("course", "title", "subtitle", "degree-program", "version", "date", "logo", "image-caption") {
    check-field(config, field, c)
    check-content(config.at(field), c, field)
  }
  for field in ("course", "subtitle", "logo") {
    check-text(config.at(field), c, field)
  }
  check-type(
    config.cover-image, (content,), c, "cover-image", expected-image,
    example: "cover-image: image(\"../assets/picture/image.png\", height: 140pt, fit: \"contain\"),",
    optional: true,
  )

  check-list(authors, f + " > authors")
  for (i, a) in authors.enumerate() {
    let origin = f + " > authors > " + number + str(i + 1)
    for field in ("active", "first-name", "last-name", "abbreviation", "email", "signature") {
      check-field(a, field, origin)
    }
    check-bool(a.active, origin, "active")
    for field in ("first-name", "last-name", "email") {
      check-text(a.at(field), origin, field)
    }
    check-content(a.abbreviation, origin, "abbreviation")
    check-type(
      a.signature, (content,), origin, "signature", expected-image,
      example: "signature: image(\"../assets/picture/signature.png\", width: 3.5cm),",
      optional: true,
    )
  }

  check-list(professors, f + " > professors")
  for (i, p) in professors.enumerate() {
    let origin = f + " > professors > " + number + str(i + 1)
    for field in ("active", "first-name", "last-name", "email") {
      check-field(p, field, origin)
    }
    check-bool(p.active, origin, "active")
    for field in ("first-name", "last-name", "email") {
      check-content(p.at(field), origin, field)
    }
  }
}
