#import "../outils.typ": *
#import "../schemas.typ": *

= Die Dateien des Projekts

Ein Typhiv-Projekt ist ein *gewöhnlicher Ordner* auf Ihrem Computer: Sie können ihn auch im Explorer öffnen, auf einen USB-Stick kopieren oder als Zip per E-Mail senden.

#grid(columns: (42%, 1fr), gutter: 1.2em,
  ecran("images-de/panneau-fichiers.jpg", [Der Bereich „Dateien“.]),
  [
    == Der Bereich „Dateien“

    - Ordner sind gelb, jede Datei hat ein Symbol für ihren Typ (Text, Bild, PDF, Daten…).
    - Das Feld *Filtern…* zeigt nur noch passende Namen.
    - Ein Schild markiert die *Hauptdatei*: die, die Typst kompiliert. Die anderen werden mit `#include` (Kapitel) oder `#import` (Bibliotheken) daran angebunden.
    - Die Schaltflächen oben: neue Datei, neuer Ordner, Dateien importieren, ↻ Ordner neu einlesen.
    - Ein *roter Punkt* zeigt eine noch nicht gespeicherte Datei, auch in einem geschlossenen Ordner.
  ],
)

== Aktionen beim Überfahren einer Datei

#tableau(titres: ([Symbol], [Aktion]),
  ([★], [Zur *Hauptdatei* machen.]),
  ([⤴], [Den passenden Aufruf *in den Code einfügen*: `#include "kapitel.typ"`, `image("assets/foto.jpg")`…]),
  ([✎], [*Umbenennen*. Die `#include`, die sie nennen, werden angepasst.]),
  ([📌], [*Anheften* (sie erscheint auf der Startseite).]),
  ([✋], [„*Ich arbeite daran*“: informiert Ihre Kollegen auf GitHub (Kapitel „Teilen“).]),
  ([abc], [*Ohne Rechtschreibprüfung*: Diese Datei wird nicht geprüft (Code-Anhänge, fremdsprachige Zitate).]),
  ([✕], [*Löschen*: Die Datei kommt in den Papierkorb des Computers.]),
)

- *Eine Datei in einen anderen Ordner ziehen* verschiebt sie, und Typhiv passt die betroffenen `#include` an.
- *Vom Desktop ziehen*: Bilder und PDFs werden nach `assets/` kopiert, `.typ`-Dateien in den Hauptordner.
- Eine *außerhalb* von Typhiv erstellte Datei (zum Beispiel ein Bild aus einem anderen Programm) erscheint von selbst.
- Eine *außerhalb geänderte* Datei (KI-Assistent, anderer Editor, Synchronisierung) wird nach wenigen Sekunden von selbst neu gelesen. Haben Sie sie auch hier geändert, überschreibt Typhiv nichts: Es fragt, welche Fassung bleiben soll, oder behält *beide*.
- Der Ordner `build/` (für exportierte PDFs) ist hier sichtbar, wird aber überall sonst ignoriert.

== Etwas anderes als Typst öffnen

Ein Klick auf ein *Bild* oder ein *PDF* zeigt es an. #bouton[Ersetzen…] setzt eine andere Datei an seine Stelle, *unter demselben Namen*:
Ihr Dokument funktioniert weiter. *Markdown*-, *BibTeX*-, *JSON*-, *CSV*-Dateien… öffnen sich im Editor.

Ein Klick auf ein *Word*-, *Excel*- oder *PowerPoint*-Dokument bietet an, es in seinem Programm zu öffnen, um es zu lesen und zu bearbeiten: Speichern Sie dort, und die Datei des Projekts ist aktuell. Neuere Dokumente lassen sich auch in Typst umwandeln.

== Der Papierkorb

Das Löschen einer Datei oder eines Ordners schickt sie in den *Papierkorb des Computers*. In der linken Leiste des Projekts erscheint dann
eine Schaltfläche #bouton[Papierkorb]: Sie zeigt, was *in diesem Projekt* gelöscht wurde, und legt es mit einem Klick zurück.
Die Seite *Papierkorb* der Startseite zeigt dasselbe für alle letzten und angehefteten Projekte und darüber die *vollständig gelöschten Projekte*:
#bouton[↩ Zurücklegen] bringt den ganzen Ordner an seinen Platz und auf die Startseite zurück.

#attention[Auf dem Mac kann Typhiv den Papierkorb nicht lesen: Öffnen Sie den Papierkorb des Computers, um eine Datei oder ein Projekt zurückzuholen.]

#savoir[Wenn der Papierkorb des Computers eine Datei ablehnt (Netzlaufwerk, USB-Stick…), fragt Typhiv nach, bevor sie endgültig gelöscht wird.]

== Sehr große Dateien

GitHub lehnt Dateien über 100 MB ab. Typhiv lässt sie *außerhalb der Versionen* (sie bleiben auf Ihrem Computer) und sagt es Ihnen,
statt das Senden zu blockieren. Ist ein Senden schon blockiert, löst #bouton[Senden reparieren] das Problem, ohne den alten Verlauf anzutasten.

#astuce[#bouton[Werkzeuge] → *Große Bilder verkleinern* legt verkleinerte Kopien (höchstens 1600 Pixel) in `images-reduites/` an.
  Ihre Originale werden nie verändert; verweisen Sie auf die Kopien, um ein leichteres PDF zu erhalten.]
