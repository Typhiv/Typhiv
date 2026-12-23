// Das vollständige Typhiv-Handbuch, auf Deutsch. Französisch: guide.typ, Englisch: guide-en.typ.
#import "outils.typ": *
#import "gabarit.typ": gabarit

#show: gabarit.with(
  langue: "de",
  titre: "Typhiv — das vollständige Handbuch",
  surtitre: [VOLLSTÄNDIGES HANDBUCH],
  accroche: [Der kostenlose Typst-Editor, der auf Ihrem Computer läuft, auch ohne Internet.],
  couverture: image("images-de/projet.jpg", width: 100%),
  edition: [
    Alles, was die Anwendung kann, Bereich für Bereich, mit Bildern und Beispielen. \
    Dezember 2026
  ],
)

#page({
  v(1cm)
  text(size: 22pt, weight: "bold", fill: encre, [So lesen Sie dieses Handbuch])
  v(0.6em)
  [
    Dieses Handbuch beschreibt *alles*, was Typhiv kann. Sie müssen es nicht von vorne bis hinten lesen:
    Die Kapitel 1 bis 3 reichen für den Anfang; lesen Sie die anderen, wenn Sie sie brauchen.

    - *Schaltflächen* und *Menüs* sind wie auf dem Bildschirm geschrieben: #bouton[Neues Projekt], #bouton[⬇ Exportieren].
    - *Tasten* sind als Tasten gezeichnet: #touche[Strg] + #touche[S].
    - Grüne Kästen geben einen Tipp, rote eine Warnung, blaue ein nützliches Detail.
  ]
  v(0.4em)
  astuce[Dieses Handbuch ist selbst in Typst mit Typhiv geschrieben. Öffnen Sie den Ordner `docs/guide` in Typhiv,
    um zu sehen, wie es gemacht ist: ein gutes Beispiel für ein großes Dokument (Kapitel in mehreren Dateien,
    Bilder, Diagramme, Tabellen, eigene Kästen).]
  v(0.8em)
  outline(title: [Inhalt], depth: 2, indent: 1.2em)
})

#include "kapitel/01-willkommen.typ"
#include "kapitel/02-startseite.typ"
#include "kapitel/03-fenster.typ"
#include "kapitel/04-schreiben.typ"
#include "kapitel/05-diagramme.typ"
#include "kapitel/06-vorschau-fehler.typ"
#include "kapitel/07-dateien.typ"
#include "kapitel/08-suchen.typ"
#include "kapitel/09-rechtschreibung.typ"
#include "kapitel/10-literatur.typ"
#include "kapitel/11-kommentare.typ"
#include "kapitel/12-versionen.typ"
#include "kapitel/13-teilen-teams.typ"
#include "kapitel/14-ki.typ"
#include "kapitel/15-praesentieren.typ"
#include "kapitel/16-exportieren-werkzeuge.typ"
#include "kapitel/17-einstellungen.typ"
#include "kapitel/18-daten-hilfe.typ"
#include "kapitel/19-tastenkuerzel.typ"
#include "kapitel/20-typst.typ"
