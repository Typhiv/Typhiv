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
      ([Barrierefreies PDF (PDF/UA)…], [Ein PDF, das ein Screenreader vorlesen kann (siehe unten).]),
      ([Ein PDF pro Person…], [Serienbrief: Zeugnisse, Einladungen, Bescheinigungen (siehe unten).]),
      ([PNG- / SVG-Bilder], [Ein Bild pro Seite.]),
      ([PowerPoint, Word oder Excel…], [Das Dokument in einem Office-Format (siehe unten).]),
      ([Handouts], [Für Präsentationen (voriges Kapitel).]),
    )
  ],
)

#astuce[#touche[Strg] + #touche[Umschalt] + #touche[E] wiederholt den *letzten Export* (gleiches Format, gleicher Ort), ohne jede Rückfrage.]

== Ein PDF pro Person (Serienbrief)

Ein Dokument und eine Excel-Tabelle ergeben ein PDF pro Zeile der Tabelle: Zeugnisse, Einladungen, Bescheinigungen…

#etapes(
  [#bouton[⬇ Exportieren] → *Ein PDF pro Person (Serienbrief)…*, dann die Tabelle wählen (Excel oder CSV). Ihre erste Zeile enthält die Spaltennamen.],
  [Klicken Sie im Bereich „Format“ auf eine Spalte: Sie wird in den Text gesetzt, zum Beispiel `«Vorname»`.],
  [Die Pfeile ◀ ▶ zeigen das Dokument jeder Person in der Vorschau.],
  [#bouton[PDFs erstellen…]: alle Zeilen oder nur einige, und der Name jeder Datei. Typhiv weist vorher auf leere Zellen hin.],
)

Die PDFs kommen in einen neuen Ordner; nichts wird ersetzt, nichts ins Internet gesendet. Die Tabelle wird nicht ins Projekt kopiert.

== Ein barrierefreies PDF (PDF/UA)

Eine blinde Person kann sich dieses PDF mit einem Screenreader vorlesen lassen; manche Schulen und Behörden verlangen es.
#bouton[⬇ Exportieren] → *Barrierefreies PDF (PDF/UA)…*: Typhiv zeigt jedes Bild ohne Beschreibung. Schreiben Sie einen Satz daneben, dann #bouton[Zum Dokument hinzufügen].
Wenn alles da ist, speichern Sie das PDF.

#attention[Eine Formel wird durch ihre Schreibweise im Code („x^2“) beschrieben, nur im PDF. Eine wichtige Formel erklären Sie besser auch im Text.]

== Nach PowerPoint, Word oder Excel

#bouton[⬇ Exportieren] → *PowerPoint, Word oder Excel…*

#tableau(titres: ([Format], [Was Sie erhalten]),
  ([PowerPoint, bearbeitbare Texte], [Eine Folie pro Seite. Texte, Fotos, Tabellen und einfache Formen sind echte PowerPoint-Objekte; Formeln und aufwendige Zeichnungen bleiben Bilder.]),
  ([PowerPoint, genau wie im PDF], [Jede Folie ist ein Bild: Nichts verschiebt sich, aber nichts ist bearbeitbar.]),
  ([Word], [Titel, Listen, Tabellen, Fußnoten, Links und Formeln bearbeitbar. Schrift, Ränder, Kopfzeilen, Seitenzahlen, Rahmen und Hintergrundfarben folgen Ihrem Dokument; Seitenumbrüche können sich leicht verschieben. *Wie meine Word-Vorlage*: Wählen Sie eine Word-Datei Ihrer Schule oder Firma, und der Export übernimmt ihre Schriften, Farben, Titel, Ränder, das Logo und die Kopfzeilen. Ihr Text wird nicht übernommen.]),
  ([Excel], [Jede Tabelle des Dokuments auf einem eigenen Blatt, mit echten Zahlen.]),
)

Notizen für Vortragende und MP4-Videos kommen ebenfalls in die PowerPoint-Datei. Einen Export nach LaTeX gibt es nicht.

== Ein Dokument importieren

Auf der Startseite *ziehen Sie die Datei ins Fenster*. Oder, auf der Startseite und im Menü #bouton[Ordner], *Dokument importieren…*: Typhiv nimmt Word (`.docx`), PowerPoint (`.pptx`), Excel (`.xlsx`), PDF und LaTeX (`.tex`) an.

#etapes(
  [Wählen Sie die Datei, dann das Aussehen: *Wie das Original* oder *Sauberes Layout* (einfach und gepflegt).],
  [Typhiv legt ein *neues Projekt* an: den Text in `main.typ`, das Layout in `style.typ`. Ihre Datei wird nie verändert.],
  [Eine *Übersicht* sagt, was zu prüfen ist: eine fehlende Schrift, ein neu zu erstellendes Diagramm, ein unbekannter LaTeX-Befehl…],
)

#astuce[In einer importierten Word-Datei bleiben Querverweise („siehe Abbildung 2“, „Seite 5“) und das Inhaltsverzeichnis lebendig: Sie folgen dem Text. Kommentare, Zeichnungen und Office-Diagramme werden nicht übernommen; die Übersicht sagt es.]

#attention[Ein PDF sagt nicht, was ein Titel oder eine Tabelle ist: Typhiv errät es. Wenn Sie die ursprüngliche Word-, PowerPoint- oder LaTeX-Datei haben, gehen Sie lieber von ihr aus.]

Alles geschieht auf Ihrem Computer, ohne Internet.

== Bereit zur Abgabe?

Bevor Sie eine Arbeit abgeben oder einen Bericht senden, geht diese Prüfung das Dokument durch:

#ecran("images-de/pret.jpg", [Das Fenster „Bereit zur Abgabe?“.], largeur: 80%)

- *Kompilierfehler*;
- *Nicht gefundene Verweise* (`@fig:…`, das nirgendwohin führt);
- *Zu ergänzende Quellen*: fehlender Autor, Titel oder Jahr, Website ohne Abrufdatum, doppelte oder nie zitierte Quelle;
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
