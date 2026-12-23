#import "../outils.typ": *
#import "../schemas.typ": *

= Tastenkürzel

Hier sind die anfänglichen Tastenkürzel. Alle lassen sich unter *Einstellungen → Tastenkürzel* ändern. Auf dem Mac wird #touche[Strg] zu #touche[⌘].
Manche Menüs zeigen die Tasten mit ihren französischen Namen: *Ctrl* ist Strg, *Maj* ist Umschalt.

#let k(..ks) = box(ks.pos().map(touche).join(" + "))
#let bloc(titre, ..lignes) = [
  == #titre
  #table(columns: (1fr, auto), inset: 4.5pt, stroke: none,
    fill: (x, y) => if calc.odd(y) { luma(245) },
    ..lignes.pos().flatten())
]

#columns(2, gutter: 1.4em)[
  #bloc([Allgemein],
    ([Befehlspalette], k("Strg", "K")),
    ([Schnelles Öffnen], k("Strg", "P")),
    ([Speichern und kompilieren], k("Strg", "S")),
    ([Kompilieren], k("Strg", "Eingabe")),
    ([Einstellungen], k("Strg", ",")),
    ([Hilfe], k("F1")),
    ([Helles / dunkles Design], k("Strg", "Alt", "T")),
  )
  #bloc([Projekt],
    ([Ordner öffnen], k("Strg", "O")),
    ([Von GitHub klonen], k("Strg", "Umschalt", "O")),
    ([Neue Datei], k("Strg", "Alt", "N")),
    ([Tab schließen], k("Strg", "W")),
    ([Wie zuletzt exportieren], k("Strg", "Umschalt", "E")),
  )
  #bloc([Editor],
    ([In der Vorschau zeigen], k("Strg", "J")),
    ([Fett], k("Strg", "B")),
    ([Kursiv], k("Strg", "I")),
    ([Zur Definition gehen], k("F12")),
    ([Definition vor Ort anzeigen], k("Alt", "F12")),
    ([Überall umbenennen], k("F2")),
    ([Code aufräumen], k("Strg", "Alt", "L")),
    ([Einfügemenü], k("/")),
  )
  #colbreak()
  #bloc([Ansicht (Bereiche)],
    ([Bereich ein- / ausblenden], k("Strg", "Alt", "B")),
    ([Suche], k("Strg", "Umschalt", "F")),
    ([Dateien], k("Strg", "Umschalt", "X")),
    ([Versionen (Git)], k("Strg", "Umschalt", "G")),
    ([Snippets], k("Strg", "Umschalt", "S")),
    ([Symbole], k("Strg", "Umschalt", "Y")),
    ([Literatur], k("Strg", "Umschalt", "B")),
    ([Kommentare], k("Strg", "Umschalt", "C")),
    ([Rechtschreibung], k("Strg", "Umschalt", "L")),
    ([Gliederung], k("Strg", "Umschalt", "P")),
    ([Formatierung], k("Strg", "Umschalt", "M")),
    ([Präsentieren], k("F5")),
  )
  #bloc([Beim Präsentieren],
    ([Weiter / zurück], [#k("→") #k("←")]),
    ([Raster], k("G")),
    ([Schwarz / weiß], [#k("B") #k("W")]),
    ([Laser], k("L")),
    ([Stift], k("D")),
    ([Video: Start / Ton], [#k("K") #k("M")]),
    ([Referentenansicht], k("P")),
    ([Beenden], k("Esc")),
  )
]
