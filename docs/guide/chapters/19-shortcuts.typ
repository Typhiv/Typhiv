#import "../outils.typ": *
#import "../schemas.typ": *

= Keyboard shortcuts

Here are the initial shortcuts. They can all be changed in *Settings → Shortcuts*. On Mac, #touche[Ctrl] becomes #touche[⌘].

#let k(..ks) = box(ks.pos().map(touche).join(" + "))
#let bloc(titre, ..lignes) = [
  == #titre
  #table(columns: (1fr, auto), inset: 4.5pt, stroke: none,
    fill: (x, y) => if calc.odd(y) { luma(245) },
    ..lignes.pos().flatten())
]

#columns(2, gutter: 1.4em)[
  #bloc([General],
    ([Command palette], k("Ctrl", "K")),
    ([Quick open], k("Ctrl", "P")),
    ([Save and compile], k("Ctrl", "S")),
    ([Compile], k("Ctrl", "Enter")),
    ([Settings], k("Ctrl", ",")),
    ([Help], k("F1")),
    ([Light / dark theme], k("Ctrl", "Alt", "T")),
  )
  #bloc([Project],
    ([Open a folder], k("Ctrl", "O")),
    ([Clone from GitHub], k("Ctrl", "Shift", "O")),
    ([New file], k("Ctrl", "Alt", "N")),
    ([Close the tab], k("Ctrl", "W")),
    ([Export same as last time], k("Ctrl", "Shift", "E")),
  )
  #bloc([Editor],
    ([Show in the preview], k("Ctrl", "J")),
    ([Bold], k("Ctrl", "B")),
    ([Italic], k("Ctrl", "I")),
    ([Go to definition], k("F12")),
    ([See the definition in place], k("Alt", "F12")),
    ([Rename everywhere], k("F2")),
    ([Tidy up the code], k("Ctrl", "Alt", "L")),
    ([Insertion menu], k("/")),
  )
  #colbreak()
  #bloc([Display (panels)],
    ([Show / hide the panel], k("Ctrl", "Alt", "B")),
    ([Search], k("Ctrl", "Shift", "F")),
    ([Files], k("Ctrl", "Shift", "X")),
    ([Versions (Git)], k("Ctrl", "Shift", "G")),
    ([Snippets], k("Ctrl", "Shift", "S")),
    ([Symbols], k("Ctrl", "Shift", "Y")),
    ([References], k("Ctrl", "Shift", "B")),
    ([Comments], k("Ctrl", "Shift", "C")),
    ([Spelling], k("Ctrl", "Shift", "L")),
    ([Outline], k("Ctrl", "Shift", "P")),
    ([Formatting], k("Ctrl", "Shift", "M")),
    ([Present], k("F5")),
  )
  #bloc([While presenting],
    ([Next / previous], [#k("→") #k("←")]),
    ([Grid], k("G")),
    ([Black / white screen], [#k("B") #k("W")]),
    ([Laser], k("L")),
    ([Pen], k("D")),
    ([Video: play / sound], [#k("K") #k("M")]),
    ([Presenter view], k("P")),
    ([Quit], k("Esc")),
  )
]
