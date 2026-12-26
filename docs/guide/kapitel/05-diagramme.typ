#import "../outils.typ": *
#import "../schemas.typ": *

= Diagramme (wie SmartArt)

Typhiv zeichnet fertige Diagramme, wie die *SmartArt*-Grafiken von PowerPoint: Listen, Schritte, Zyklen,
Organigramme, Pyramiden, Zeitachsen… Sie schreiben nur den Text, eine Zeile pro Element.

== Das Diagrammfenster öffnen

Tippen Sie im Editor *`/diagramm`* (oder `/schema`, `/smartart`), dann #touche[Eingabe].

#ecran("images-de/schema.jpg", [Das Fenster „Diagramm auswählen“: links die Kategorien, in der Mitte die Diagramme, rechts Vorschau und Text.])

#etapes(
  [Wählen Sie links eine *Kategorie*: Liste, Prozess, Zyklus, Hierarchie, Beziehung, Matrix, Pyramide, Zeitachse (oder alle).],
  [Klicken Sie in der Mitte auf ein *Diagramm*: Rechts erscheinen die große Vorschau und die Beschreibung.],
  [Schreiben Sie Ihren *Text* in das Feld: eine Zeile pro Element. Die Vorschau folgt dem, was Sie tippen.],
  [Wählen Sie eine *Farbreihe*: kräftige Farben, Blau, Grün, Grau oder warme Farben.],
  [#bouton[Diagramm einfügen] (oder Doppelklick auf das Diagramm).],
)

Typhiv fügt den Code am Cursor ein und einen Ordner `schema` ins Projekt. Die Sonderzeichen von Typst (`#`, `$`, `*`…) in Ihrem Text werden automatisch geschützt.

== Farben oder ein Detail ändern

Der Ordner `schema` enthält eine Datei pro verwendeter Diagrammart: `cycle.typ`, `pyramide.typ`… Öffnen Sie sie: Die *Farben* stehen ganz oben,
die *Zeichnung* und ihre Größen direkt darunter. Alle Diagramme dieser Art im Dokument folgen. `commun.typ` enthält, was sie gemeinsam haben
(Kästen, Text, andere Farbreihen). Diese Dateien gehören Ihnen: Typhiv überschreibt sie nie. Für das Original löschen Sie die Datei und fügen das Diagramm erneut ein.

== Die 14 Diagramme

Hier ist jedes von ihnen, in diesem Handbuch von Typhiv selbst gezeichnet.

=== Liste

#grid(columns: 2, gutter: 1em,
  [*Farbblöcke* — Ideen ohne besondere Reihenfolge.
   #schema-blocs(([Idee], [Idee], [Idee], [Idee], [Idee]), largeur: 2.4cm, hauteur: 1.2cm)],
  [*Liste mit Balken* — gut für etwas längere Sätze.
   #schema-liste(([Erster Punkt], [Zweiter Punkt], [Dritter Punkt]), largeur: 7cm)],
)

=== Prozess

*Schritte mit Pfeilen* — Schritte, die von links nach rechts aufeinander folgen.
#schema-processus(([Schritt 1], [Schritt 2], [Schritt 3]))

*Chevrons* — ineinandergreifende Schritte: ideal für einen Plan oder Ablauf.
#schema-chevrons(([Vorher], [Während], [Nachher]))

*Treppe* — ein Fortschritt, ein steigendes Niveau.
#schema-escalier(([Anfänger], [Mittel], [Weit], [Experte]))

=== Zyklus

#grid(columns: (1fr, 1fr), gutter: 1em, align: horizon,
  [*Zyklus* — Schritte, die sich im Uhrzeigersinn wiederholen.],
  schema-cycle(([Planen], [Tun], [Prüfen], [Handeln]), rayon: 2.1cm, taille: 2cm),
)

=== Hierarchie: das Organigramm

Schreiben Sie die Spitze in die erste Zeile und *rücken* Sie die Zeilen ein (mit Leerzeichen oder #touche[Tab] im Fenster), um ein Feld unter ein anderes zu setzen:

#block(breakable: false, grid(columns: (auto, 1fr), gutter: 1.2em, align: horizon,
  raw("Leitung\n  Team A\n    Person 1\n    Person 2\n  Team B", block: true),
  schema-organigramme(([Leitung], ([Team A], ([Person 1],), ([Person 2],)), ([Team B],))),
))

=== Beziehung

#grid(columns: 3, gutter: 0.8em, align: bottom,
  [*Um eine Mitte* — die erste Zeile in der Mitte.
   #schema-radial(([Thema], [A], [B], [C], [D]), rayon: 1.9cm, taille: 1.6cm)],
  [*Überlappende Kreise* — Gemeinsamkeiten (Venn).
   #schema-venn(([A], [B], [C]), rayon: 1.5cm)],
  [*Zielscheibe* — vom Allgemeinen (außen) zum Genauen (Mitte).
   #schema-cible(([Allgemein], [Genau], [Kern]), rayon: 2cm)],
)

=== Matrix und Pyramide

#grid(columns: 3, gutter: 0.8em, align: bottom,
  [*2 × 2-Matrix*
   #schema-matrice(([Stärken], [Schwächen], [Chancen], [Risiken]), taille: 2.5cm)],
  [*Pyramide* — die Basis trägt den Rest.
   #schema-pyramide(([Spitze], [Mitte], [Basis]), largeur: 5cm, hauteur: 1cm)],
  [*Trichter* — sortieren, auswählen.
   #schema-entonnoir(([Alle], [Interessierte], [Wahl]), largeur: 5cm, hauteur: 1cm)],
)

=== Zeitachse

*Zeitachse* — Daten oder Zeitpunkte auf einer Linie, der Reihe nach.
#schema-frise(([1789: Revolution], [1848: Wahlrecht], [1870: Dritte Republik], [1914: Erster Weltkrieg]))

== Gut zu wissen

- Diagramme *folgen der Textgröße* Ihres Dokuments: Bei 24 pt (Präsentation) sind sie größer als bei 11 pt.
- Die Felder *wachsen*, wenn Ihr Text lang ist.
- Ein zu breites oder zu hohes Diagramm *schrumpft*, damit es auf die Seite passt, und lässt Platz für einen Titel.
- Die Einstellungen lassen sich im Code ändern: `couleurs: "vert"` (grün), `largeur: 3cm` (Breite), `colonnes: 2` (Spalten)… Ihre Namen sind französisch.

#astuce[Der eingefügte Code ist leicht zu lesen und zu ändern:
```typ
#schema-processus((
  [Schritt 1],
  [Schritt 2],
), couleurs: "bleu")
```]
