#import "../outils.typ": *
#import "../schemas.typ": *

= Suchen und sich zurechtfinden

== Die Suche im Projekt

Der Bereich *Suche* (#touche[Strg] + #touche[Umschalt] + #touche[F]) sucht ein Wort im *ganzen Projekt* oder nur in der geöffneten Datei.

- *Alle* / *Projekt* / *Geöffnete Datei*: wo gesucht wird.
- *Aa*: Groß- und Kleinschreibung beachten.
- Jeder Treffer zeigt die Zeile; ein Klick führt dorthin. Die Treffer werden im Editor hervorgehoben.
- Sie können ein Wort auch durch ein anderes *ersetzen*, überall oder einen Treffer nach dem anderen.

== Die Gliederung des Dokuments

#grid(columns: (40%, 1fr), gutter: 1.2em,
  ecran("images-de/panneau-plan.jpg", [Der Bereich „Gliederung“.]),
  [
    Der Bereich *Gliederung* (#touche[Strg] + #touche[Umschalt] + #touche[P]) listet alle *Überschriften* des Dokuments auf, Datei für Datei,
    mit der Zahl der Wörter. Ein Klick öffnet die richtige Datei an der richtigen Zeile.

    Die Schaltfläche oben wechselt zwischen dem *ganzen Dokument* (mit eingebundenen Dateien) und *nur dieser Datei*.
  ],
)

== Schnell ans Ziel

#tableau(titres: ([Tastenkürzel], [Wirkung]),
  ([#touche[Strg] + #touche[P]], [*Schnelles Öffnen*: Tippen Sie den Anfang eines Dateinamens, einer Überschrift oder eines Labels.]),
  ([#touche[Strg] + #touche[K]], [*Palette*: alle Befehle, nach Namen.]),
  ([#touche[F12]], [Dorthin gehen, wo ein Label, eine Funktion oder eine Datei definiert ist.]),
  ([#touche[F2]], [Ein Label oder eine Funktion im ganzen Projekt umbenennen.]),
  ([#touche[Strg] + #touche[J]], [Die Stelle des Cursors in der Vorschau zeigen.]),
)

#ecran("images-de/ctrl-p.jpg", [Das schnelle Öffnen (#touche[Strg] + #touche[P]).], largeur: 70%)
