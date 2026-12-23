#import "../outils.typ": *
#import "../schemas.typ": *

= Das Projektfenster

Wenn ein Projekt offen ist, teilt sich das Fenster in vier Bereiche.

#ecran("images-de/projet.jpg", [Die vier Bereiche eines geöffneten Projekts.])

#schema-processus(([Linke Leiste], [Bereich], [Editor], [Vorschau]), couleurs: "bleu")

#tableau(titres: ([Teil], [Wozu er dient]),
  ([Linke Leiste], [Ein Symbol pro Bereich: Dateien, Suche, Versionen, Snippets, Symbole, Literatur, Kommentare, Rechtschreibung, Gliederung, Format, Teilen, Assistent. Ein Klick öffnet den Bereich, ein zweiter schließt ihn.]),
  ([Bereich], [Der Inhalt des gewählten Symbols. Ziehen Sie am rechten Rand, um ihn zu verbreitern; #touche[Strg] + #touche[Alt] + #touche[B] blendet ihn aus oder ein.]),
  ([Editor], [Der Typst-Code, mit einem Tab pro geöffneter Datei.]),
  ([Vorschau], [Das PDF, das sich beim Tippen aktualisiert.]),
)

== Die obere Leiste

#ecran("images-de/projet-barre.jpg", [Die obere Leiste, von links nach rechts.])

#tableau(titres: ([Element], [Aufgabe]),
  ([📁 Projektname], [Erinnert daran, welches Projekt offen ist.]),
  ([#bouton[Hauptdatei] / #bouton[Geöffnete Datei]], [Was die Vorschau zeigt: das ganze Dokument (ab der Hauptdatei) oder nur die Datei, die Sie bearbeiten.]),
  ([→ main.typ], [Die aktuelle Hauptdatei.]),
  ([#bouton[Beide] / #bouton[Code] / #bouton[Vorschau]], [Editor und Vorschau nebeneinander zeigen oder eines der beiden groß.]),
  ([#bouton[▶ Präsentieren]], [Präsentation im Vollbild (#touche[F5]), siehe Kapitel „Präsentieren“.]),
  ([#bouton[⇢ Vorschau]], [An: Die Vorschau folgt Ihrem Cursor. Aus: Sie können im PDF woanders hinsehen, während Sie schreiben.]),
  ([#bouton[⧉]], [Die Vorschau in einem *eigenen Fenster*, zum Beispiel auf einem zweiten Bildschirm.]),
  ([#bouton[⬇ Exportieren]], [PDF, PDF/A, Bilder, Handout und „Bereit zur Abgabe?“.]),
  ([#bouton[Werkzeuge]], [Zip-Archiv, Vorlage, Offline-Pakete, Sicherungen, Dateiprüfung, kleinere Bilder, Schriften.]),
  ([#bouton[Ordner ▾]], [Anderen Ordner öffnen, neues Projekt, klonen, umbenennen, verschieben, duplizieren, schließen.]),
)

== Die Statusleiste, ganz unten

Sie fasst den Zustand des Dokuments auf einen Blick zusammen:

- *✔ Keine Fehler* oder die Zahl der Fehler: Ein Klick auf die Fehler führt zum ersten;
- die *Kompilierzeit*: wie lange Typst für das neue PDF gebraucht hat;
- die Zahl der *Wörter* und *Seiten*;
- *✓ Gespeichert* (oder ein roter Punkt an Dateien, die noch nicht gespeichert sind);
- *GitHub*: angemeldet oder nicht, und die verwendete Typst-Version (0.15.1).

#savoir[„Kompiliere…“ erscheint nur, wenn die Aktualisierung länger als eine halbe Sekunde dauert: Es blinkt nicht mehr bei jedem Buchstaben.]

== Das Menü „Ordner“

#ecran("images-de/menu-dossier.jpg", [Das Menü „Ordner“.], largeur: 45%)

#tableau(titres: ([Befehl], [Was er macht]),
  ([Anderen Ordner öffnen…], [Schließt dieses Projekt und öffnet ein anderes.]),
  ([Neues Projekt …], [Das Fenster zum Anlegen, wie auf der Startseite.]),
  ([Von GitHub klonen…], [Holt ein Projekt von GitHub.]),
  ([Projekt umbenennen…], [Benennt den Ordner um (und bietet an, das Repository umzubenennen, wenn es auf GitHub liegt).]),
  ([Ordner verschieben…], [Legt das Projekt woanders auf dem Computer ab, ohne etwas kaputt zu machen.]),
  ([Ordnerspeicherort öffnen], [Zeigt den Ordner im Explorer.]),
  ([Git und GitHub verwalten…], [Den Verlauf bereinigen oder trennen.]),
  ([Dieses Projekt duplizieren…], [Eine vollständige Kopie unter einem anderen Namen.]),
  ([Dieses Projekt ist eine Vorlage…], [Behält es als Ausgangspunkt für andere Projekte.]),
  ([Diesen Ordner schließen], [Zurück zur Startseite.]),
)

== Die Befehlspalette

#touche[Strg] + #touche[K] öffnet die *Palette*: Tippen Sie, was Sie tun möchten („exportieren“, „Design“, „Einstellungen“…), und wählen Sie.
Alle Befehle von Typhiv sind dort, mit ihrem Tastenkürzel, falls es eines gibt.

#ecran("images-de/palette.jpg", [Die Befehlspalette (#touche[Strg] + #touche[K]).], largeur: 70%)

#astuce[#touche[Strg] + #touche[P] öffnet das schnelle Öffnen: Tippen Sie den Anfang eines Dateinamens, einer Überschrift oder eines Labels, um dorthin zu springen.]

== Zweites Fenster und zweiter Bildschirm

Die Schaltfläche #bouton[⧉] öffnet *nur die Vorschau* in einem anderen Fenster, das Sie auf einen zweiten Bildschirm legen können.
Nur das Hauptfenster kompiliert: Das zweite erhält die fertigen Seiten. Wird das Hauptfenster (oder das Projekt) geschlossen, schließt sich auch das zweite.

#pasteste[Das Arbeiten mit zwei echten Bildschirmen wurde noch nicht überall ausprobiert.]
