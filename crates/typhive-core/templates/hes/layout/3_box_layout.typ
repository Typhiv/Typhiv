#import "../settings/name.typ": *
#import "6_validation.typ": *


// Shared block: numbered code inside a figure.
// The number is attached to each line of code (raw.line), so it always stays
// aligned with its line, whatever the text size.
//   first: number displayed for the 1st line (e.g. 7 for an excerpt starting at line 7)
//   title = none: no "Figure ..." caption, no number, not in the list of figures
#let code-figure(title, first, code-body) = {
  let last = first + code-body.text.split("\n").len() - 1
  // Width of the number column = width of the largest number
  let digits = str(last).len()
  figure(
    caption: title,
    supplement: words.figure,
    kind: image, // to appear in the list of figures
    ..if title == none { (numbering: none, outlined: false) },
    block(
      fill: rgb("#f4f4f4"),
      stroke: 0.5pt + luma(180),
      radius: 4pt,
      inset: 10pt,
      width: 100%,
      {
        show raw.line: it => {
          box(width: digits * 0.6em, align(right, text(fill: luma(150))[#(it.number + first - 1)]))
          h(10pt)
          it
        }
        align(left, code-body)
      },
    ),
  )
}

// Code typed by hand:  #code([Title], ```python ... ```)
// Without caption or number:  #code(none, ```python ... ```)   (also works with code-file)
#let code(title, body) = {
  check-content(title, "code()", "title", example: "#code([" + word-title + "], ```python ... ```)", optional: true)
  assert(
    type(body) == content and body.func() == raw,
    message: type-error(
      "code()", nth-argument("body", 2),
      translate(
        "un bloc de code entre trois accents graves",
        "a code block between triple backticks",
        "ein Codeblock zwischen drei Backticks",
      ),
      body, "#code([" + word-title + "], ```python\nprint(\"hello\")\n```)",
    ),
  )
  code-figure(title, 1, body)
}

// Excerpt from a file:
//   #code-file(read("/assets/code/example.py"), [Title], start: 7, end: 11, lang: "python")
// 1st argument = the TEXT of the file (read(...)), not its path.
#let code-file(
  raw-text,
  title,
  start: 1,
  end: none,
  lang: "python",
) = {
  let example = "#code-file(read(\"/assets/code/example.py\"), [" + word-title + "], start: 7, end: 11)"

  check-type(
    raw-text, (str,), "code-file()", nth-argument("raw-text", 1),
    translate(
      "le contenu du fichier, obtenu avec read(...)",
      "the content of the file, obtained with read(...)",
      "der Inhalt der Datei, gelesen mit read(...)",
    ),
    example: example,
  )
  assert(
    not (raw-text.starts-with("/") and not raw-text.contains("\n")),
    message: error-message("code-file()", translate(
      "vous avez fourni un chemin (" + repr(raw-text) + ") au lieu du contenu du fichier.",
      "you provided a path (" + repr(raw-text) + ") instead of the content of the file.",
      "angegeben wurde ein Pfad (" + repr(raw-text) + ") statt des Dateiinhalts.",
    ), hint: translate("Entourez-le de read(...)", "Wrap it in read(...)", "Setzen Sie ihn in read(...)") + colon-sep + example),
  )
  check-content(title, "code-file()", nth-argument("title", 2), example: example, optional: true)
  check-int(start, "code-file()", "start", min: 1, example: example)
  check-int(end, "code-file()", "end", min: 1, example: example, optional: true)
  check-type(lang, (str,), "code-file()", "lang", translate("un nom de langage entre guillemets", "a language name between quotation marks", "ein Sprachname in Anführungszeichen"), example: "lang: \"python\"")

  // Windows files (\r\n) and a trailing empty line are handled
  let lines = raw-text.split(regex("\r?\n"))
  if lines.len() > 1 and lines.last() == "" { let _ = lines.pop() }
  let total = lines.len()

  assert(
    start <= total,
    message: error-message("code-file()", translate(
      "la ligne de début (" + str(start) + ") dépasse le nombre de lignes du fichier (" + str(total) + ").",
      "the start line (" + str(start) + ") exceeds the number of lines in the file (" + str(total) + ").",
      "die Startzeile (" + str(start) + ") überschreitet die Zeilenanzahl der Datei (" + str(total) + ").",
    )),
  )
  if end != none {
    assert(
      start <= end,
      message: error-message("code-file()", translate(
        "la ligne de début (" + str(start) + ") ne peut pas être plus grande que la ligne de fin (" + str(end) + ").",
        "the start line (" + str(start) + ") cannot be greater than the end line (" + str(end) + ").",
        "die Startzeile (" + str(start) + ") darf nicht grösser als die Endzeile (" + str(end) + ") sein.",
      )),
    )
  }

  let end-index = if end == none { total } else { calc.min(end, total) }
  let excerpt = lines.slice(start - 1, end-index)

  code-figure(
    title,
    start,
    raw(excerpt.join("\n"), lang: lang, block: true),
  )
}

// ---------------------------------------------------------------------------
// 2. COLORED BOXES
// ---------------------------------------------------------------------------

#let callout(color, icon, body) = block(
  fill: color.lighten(90%),
  stroke: (left: 4pt + color),
  radius: 2pt,
  inset: 12pt,
  width: 100%,

  grid(
    columns: (auto, 1fr),
    gutter: 15pt,
    align: horizon,
    text(size: 16pt, icon), body,
  ),
)

// Creates a colored box that checks its content
#let make-box(name, color, icon) = body => {
  check-content(body, name + "()", word-content, example: "#" + name + "[" + word-text + "]")
  callout(color, icon, body)
}

// --- SHORTCUTS TO USE IN YOUR DOCUMENTS ---
#let info-box = make-box("info-box", rgb("#0074D9"), "ℹ️") // Blue: information
#let danger-box = make-box("danger-box", rgb("#FF851B"), "⚠️") // Orange: warning / danger
#let valid-box = make-box("valid-box", rgb("#2ECC40"), "✅") // Green: validation / success
#let fire-box = make-box("fire-box", rgb("#FF4136"), "🔥") // Red: critical error
#let idea-box = make-box("idea-box", rgb("#B10DC9"), "💡") // Purple: idea / tip

// TODO box (floating label)
#let todo-box(body) = {
  check-content(body, "todo-box()", word-content, example: "#todo-box[" + word-text + "]")
  let color = rgb("#FF5C5C")

  block(width: 100%, above: 1.8em, below: 1em)[
    #block(
      width: 100%,
      fill: color.lighten(90%),
      stroke: 1pt + color,
      radius: 4pt,
      inset: (top: 14pt, bottom: 12pt, left: 12pt, right: 12pt),
    )[
      // The floating "TODO" label
      #place(top + left, dy: -23pt, dx: 8pt)[
        #block(
          fill: white,
          stroke: 1pt + color,
          radius: 10pt,
          inset: (x: 8pt, y: 3pt),
        )[
          #text(fill: color, weight: "bold")[TODO]
        ]
      ]

      #body
    ]
  ]
}

// ---------------------------------------------------------------------------
// 3. HIGHLIGHTER AND PHOTO
// ---------------------------------------------------------------------------

// Highlighting:  #marker(color: yellow, opacity: 65%)[text]
#let marker(body, color: yellow, opacity: 65%) = {
  check-content(body, "marker()", word-content, example: "#marker[" + word-text + "]")
  check-type(color, (std.color,), "marker()", "color", translate("une couleur", "a color", "eine Farbe"), example: "color: yellow" + word-or + "color: rgb(\"#FF6B6B\")")
  check-type(opacity, (ratio,), "marker()", "opacity", translate("un pourcentage entre 0% et 100%", "a percentage between 0% and 100%", "ein Prozentwert zwischen 0% und 100%"), example: "opacity: 65%")
  assert(
    opacity >= 0% and opacity <= 100%,
    message: error-message("marker()", translate(
      "« opacity » doit être comprise entre 0% et 100% (valeur fournie : " + repr(opacity) + ").",
      "\"opacity\" must be between 0% and 100% (value provided: " + repr(opacity) + ").",
      "„opacity“ muss zwischen 0% und 100% liegen (angegebener Wert: " + repr(opacity) + ").",
    )),
  )
  let transparent-color = color.transparentize(100% - opacity)
  highlight(fill: transparent-color)[#body]
}

// Profile picture:  #photo(width: 50pt, name: "First Last")
#let photo(width: 15%, name: none) = {
  check-type(width, (length, ratio, relative, type(auto)), "photo()", "width", translate("une longueur, un pourcentage ou auto", "a length, a percentage or auto", "eine Länge, ein Prozentwert oder auto"), example: "width: 50pt" + word-or + "width: 15%")
  check-content(name, "photo()", "name", optional: true, example: "name: \"" + translate("Prénom Nom", "First Last", "Vorname Name") + "\"")
  align(center)[
    #image("../assets/picture/picture_template/logo_photo.png", width: width)

    #if name != none {
      v(-5pt)
      text(fill: luma(0), size: 1em)[#name]
    }
  ]
}
