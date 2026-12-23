#import "../outils.typ": *
#import "../schemas.typ": *

= Exportieren und Werkzeuge

== Das Menü „Exportieren“

#grid(columns: (42%, 1fr), gutter: 1.2em, align: top,
  ecran("images-de/menu-exporter.jpg", [Das Menü „Exportieren“.]),
  [
    #tableau(titres: ([Auswahl], [Ergebnis]),
      ([Bereit zur Abgabe?], [Prüft das Dokument vor dem Export (siehe unten).]),
      ([PDF — speichern unter…], [Das PDF, wo Sie möchten.]),
      ([PDF — build/-Ordner], [Das PDF im Ordner `build/` des Projekts, ohne Rückfrage.]),
      ([PDF/A], [Ein PDF zur Archivierung (von manchen Schulen und Behörden verlangt).]),
      ([PNG- / SVG-Bilder], [Ein Bild pro Seite.]),
      ([Handouts], [Für Präsentationen (voriges Kapitel).]),
    )
  ],
)

#astuce[#touche[Strg] + #touche[Umschalt] + #touche[E] wiederholt den *letzten Export* (gleiches Format, gleicher Ort), ohne jede Rückfrage.]

== Bereit zur Abgabe?

Bevor Sie eine Arbeit abgeben oder einen Bericht senden, geht diese Prüfung das Dokument durch:

#ecran("images-de/pret.jpg", [Das Fenster „Bereit zur Abgabe?“.], largeur: 80%)

- *Kompilierfehler*;
- *Nicht gefundene Verweise* (`@fig:…`, das nirgendwohin führt);
- *Noch zu erledigen*: vergessene `TODO`;
- *Markierte Stellen*, die im Text geblieben sind;
- *Abbildungen ohne Beschriftung*;
- *Leere Sprachversionen* (ein mehrsprachiges Dokument, dem ein Teil fehlt).

Ein Klick auf eine Zeile führt zur betreffenden Stelle.

== Das Menü „Werkzeuge“

#ecran("images-de/menu-outils.jpg", [Das Fenster „Werkzeuge“.], largeur: 85%)

#tableau(titres: ([Werkzeug], [Wozu es dient]),
  ([Zip-Archiv], [Das ganze Projekt in einer `.zip`-Datei (mit oder ohne Git-Verlauf), um es per E-Mail zu senden. Und umgekehrt: ein Zip importieren.]),
  ([Projektvorlage], [*Als Vorlage speichern…*, um von diesem Projekt auszugehen; *Meine Vorlagen verwalten …*]),
  ([Typst-Pakete offline], [Die vom Projekt benutzten Pakete im Voraus herunterladen (vor einer Reise). Ist schon alles da, sagt Typhiv es.]),
  ([Sicherungen], [Die letzten 20 automatischen Kopien des Projekts; #bouton[Jetzt sichern]; eine Kopie wiederherstellen.]),
  ([Dateien prüfen], [Nicht gefundene Dateien, „wahrscheinlich verwendete“ Dateien, von nichts benutzte Dateien; Vorschau von jeder, Löschen einer Auswahl.]),
  ([Große Bilder verkleinern], [Verkleinerte Kopien (höchstens 1600 Pixel) in `images-reduites/`, ohne die Originale anzutasten.]),
  ([Verfügbare Schriften], [Die Liste der benutzbaren Schriften. Legen Sie `.ttf` / `.otf` in den Ordner `fonts/` des Projekts, um weitere hinzuzufügen.]),
)
