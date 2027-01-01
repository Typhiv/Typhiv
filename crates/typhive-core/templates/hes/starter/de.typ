#import "../layout/0_lib.typ": *

= Einleitung

Dieses Modell demonstriert die wichtigsten Funktionen, die für die Erstellung eines professionellen Laborberichts mit HES-SO zur Verfügung stehen.

Die Dateien, mit denen sich die Vorlage vollständig anpassen lässt, liegen in *settings* und *references*:
- *settings/name.typ*: Autoren, Professoren, Titel, Sprache, Titelseite;
- *references/acronymes.typ* und *abreviations.typ*: die Akronyme und die Abkürzungen;
- *references/termes.typ*: die zu erklärenden Wörter (Glossar);
- *references/refs.bib*: die Literaturquellen (z. B. aus Zotero exportiert).

== Ziel

Das Ziel ist es, das Verhalten elektrischer Bauteile bei Wechselstrom zu untersuchen und die Ergebnisse mit etablierten Theorien zu validieren.

== Methodik

Wir haben einen experimentellen Ansatz, durchgeführt an der @hei im Rahmen der @hesso, mit einer Simulation zur theoretischen Validierung kombiniert.

// 2. UTILITY BOXES

#pagebreak()
= Technischer Inhalt

// Numbering forced for this example (@eq:... references require a numbered equation)
#set math.equation(numbering: "(1)")
== Nummerierte Gleichungen
Die Nummerierung der Gleichungen wird mit „numbering" in settings/name.typ aktiviert (hier für das Beispiel erzwungen).

Die induktive Reaktanz ist gegeben durch:
$ X_L = 2 pi f L $ <eq:reactance>

Man kann die Gesamtimpedanz auch ausdrücken als:
$ Z = sqrt(R^2 + X_L^2) $ <eq:impedance>

Nach Gleichung @eq:reactance stellen wir fest, dass die Reaktanz linear mit der Frequenz variiert. Mit Gleichung @eq:impedance kann die Gesamtimpedanz des Schaltkreises berechnet werden.

*Ausrichtung der Gleichungen*
$ s = S_d $

$
  f(x) &= (x + 1)^2 \
       &= x^2 + 2x + 1 \
       &= "Endergebnis"
$

$
  & f(x) = x + 2 \
  & g(x) = x^2 + 5x + 6 \
  & "Ergebnis" = 42
$

== Tabellen und Abbildungen

#figure(
  table(
    columns: (auto, 20%, 1fr, 25%),
    inset: 8pt,
    align: horizon,
    stroke: 0.5pt + luma(150),
    fill: (x, y) => {
      if y == 0 { green.lighten(80%) } else if x == 0 { blue.lighten(80%) } else { none }
    },
    [*Frequenz*], [*Stromstärke (mA)*], [*Reaktanz (Ω)*], [*Induktivität (mH)*],
    [1 kHz], [267.33], [13.96], [2.2],
    [1.5 kHz], [178.02], [21.46], [2.2],
    [2 kHz], [133.65], [28.92], [2.2],
  ),
  caption: [Messungen der Spuleninduktivität in Abhängigkeit von der Frequenz],
)

Die Grenzfrequenz beträgt @ca 1 kHz.

#pagebreak()
== Diagramme

Diagramme ermöglichen die Visualisierung der Entwicklung experimenteller Daten.

#info-box[Die Diagramme werden mit der Bibliothek *lilaq* erstellt, die maximale Flexibilität zur Erstellung wissenschaftlicher Kurven und Diagramme bietet.]

Hier ist ein Beispiel für ein Diagramm, das die Entwicklung der induktiven Reaktanz in Abhängigkeit von der Frequenz zeigt:

#show lq.selector(lq.diagram): set text(.9em)
#show: lq.set-tick(outset: 3pt, inset: 0pt)
#show: lq.set-diagram(
  xaxis: (mirror: (ticks: false)),
  yaxis: (mirror: (ticks: false)),
)

#figure(
  lq.diagram(
    lq.plot(
      (1, 1.5, 2),
      (13.96, 21.46, 28.92),
      yerr: 0,
      mark: "o",
      stroke: (dash: "dashed"),
      label: [Reaktanz],
    ),
    height: 4cm,
    xlabel: [Frequenz (kHz)],
    xlim: (0.5, 2.5),
    ylabel: [Reaktanz [Ω]],
    ylim: (13, 30),
  ),
  caption: [Induktive Reaktanz in Abhängigkeit von der Frequenz],
) <fig:reactance>

Wie in @fig:reactance gezeigt, ist die Entwicklung der induktiven Reaktanz linear und proportional zur Frequenz, in Übereinstimmung mit Gleichung @eq:reactance.

#pagebreak()
== Foto mit Legende

#danger-box[Achten Sie auf die Bildqualität. Wenn die Dateien zu groß sind, führt die Konvertierung des Typst-Codes in eine PDF-Datei zu einer extrem großen PDF-Datei. Es ist möglich, danach #link("https://www.ilovepdf.com/fr/compresser_pdf", "I-love PDF") zu verwenden, um die Dateigröße zu reduzieren.]

#figure(
  image("/assets/picture/picture_template/logo_photo.png", width: 20%),
  caption: [Bildname],
) <fig:cursor_schema1>

#figure(
  grid(
    columns: (1fr, 1fr),
    gutter: 10pt,

    // Left image
    image("/assets/picture/picture_template/logo_photo.png", width: 30%),

    // Right image
    image("/assets/picture/picture_template/logo_photo.png", width: 30%),
  ),
  caption: [Wie man 2 Bilder integriert],
) <fig:double_image1>

Die Funktion \photo ermöglicht es, vorübergehend ein anderes Bild zu integrieren
#photo(width: 50pt, name: "der Name ")

#pagebreak()
== Quellcode

Dieser Abschnitt erklärt, wie man Code direkt importiert, indem man Folgendes tut:

*Strg + C Strg + V* oder indem nur Codezeilen importiert werden
#code([Beispiel in Python], ```python
def verifier_moteur():
    vitesse = 100
    if vitesse > 50:
      print("Attention")
      return True
```
)<code:code_c_>

Um einen Codeblock *ohne Legende und Abbildungsnummer* anzuzeigen, ersetzt man den Titel einfach durch `none`:

#code(none, ```python
vitesse = 100
print(vitesse)
```
)

#code-file(read("/assets/code/example.py"), [Dateiauszug], start: 7, end: 11, lang: "python")<fig:mon_code>

#code-file(read("/assets/code/example.py"), [Dateiauszug], start: 1, end: 11, lang: "python")<fig:mon_code1>


#pagebreak()
= Beispiele für Hilfsboxen & Textmarker

Dieser Text enthält Elemente #marker(color: yellow)[gelb hervorgehoben], #marker(color: rgb("FF6B6B"), opacity: 70%)[in rot] und #marker(color: green, opacity: 50%)[in grün].

Hilfsboxen ermöglichen es Ihnen, wichtige Informationen hervorzuheben.

== Informationsbox
#info-box[Dies ist eine Informationsbox. Sie enthält wichtige Details und praktische Ratschläge.]

== Achtung-Box
#danger-box[Achtung! Dieser Bereich enthält ein identifiziertes Risiko. Befolgen Sie die Sicherheitsanweisungen.]

== Bestätigungsbox
#valid-box[Die Validierung der Ergebnisse war mit einer Genauigkeit von 98% erfolgreich.]

== Fehlerbox
#fire-box[Kritischer Fehler im Schaltkreis um 14:30 Uhr erkannt. Instrumente kalibrieren.]

== Ideenbox
#idea-box[Vorschlag: Verwenden Sie eine bessere Signalquelle, um die Messgenauigkeit zu verbessern.]

== TODO-Box
#todo-box[
  - Endgültige Daten sammeln
  - Berechnungen überprüfen
  - Fazit schreiben
]

== Klare Fehlermeldungen

Die Boxen (`info-box`, `danger-box`...), `code`, `code-file`, `marker`, `photo`, `pdf` sowie die Dateien in *settings* und *references* prüfen ihre Argumente. Bei einem Fehler stoppt die Kompilierung mit einer Meldung, die erklärt, was zu korrigieren ist, samt Beispiel. Zum Beispiel `#info-box(42)` (eine Zahl statt Text) oder `#code-file("/assets/code/example.py", [Titel])` (ein Pfad statt `read(...)`).

// 4. ACRONYMS, ABBREVIATIONS AND APPENDICES

#pagebreak()
= Akronyme und Abkürzungen

Akronyme werden in *references/acronymes.typ* und Abkürzungen in *references/abreviations.typ* deklariert. Anschließend genügt es, den Schlüssel im Text zu schreiben, zum Beispiel @pwm: Beim ersten Vorkommen wird die Langform mit der Kurzform in Klammern angezeigt, danach erscheint nur noch die Kurzform (z. B. @hei).

Jedes Verzeichnis wird am Ende des Dokuments automatisch erstellt, aber *nur wenn mindestens einer seiner Einträge zitiert wird*. Ohne zitiertes Akronym gibt es kein Akronymverzeichnis, ohne zitierte Abkürzung kein Abkürzungsverzeichnis. Weitere Details: @cf Abschnitt „Literaturverzeichnis“ unten.

= Anhänge

Anhänge werden mit `#pdf(...)` deklariert (siehe Anfang dieser Datei) und erhalten ein Etikett. *Ein Anhang wird nur angezeigt, wenn er im Text zitiert wird*, wie ein Akronym: Der Anhang @ann:reference1 wird hier zitiert und erscheint daher nach dem Literaturverzeichnis. Der Anhang `ann:reference2` wird nirgends zitiert und daher ignoriert. Um ihn anzuzeigen, genügt es, seine Referenz im Text zu schreiben.

Wird kein Anhang zitiert, werden weder die Seite „Anhänge“ noch das „Anhangsverzeichnis“ erstellt. Die Buchstaben (A, B, C...) werden nur an angezeigte Anhänge vergeben.

= Literaturverzeichnis

Das Literaturverzeichnis ermöglicht es, eine Referenz @Aut1 auf einen bestimmten Autor oder sogar auf ein Buch einzufügen. Sie sollten sich *references/refs.bib* ansehen.
Der Autor wird dann am Ende des Dokuments mit den enthaltenen Beschreibungen angezeigt.

// 5. CONCLUSION

#pagebreak()
= Fazit

Dieser Bericht hat die vollständige Verwendung der HES-SO-Vorlage für Typst demonstriert, einschließlich:

✅ Professionelles und automatisiertes Layout \
✅ Farbige und anpassbare Hilfsboxen \
✅ Tabellen und Abbildungen mit Legenden \
✅ Nummerierter Quellcode \
✅ Nummerierte Gleichungen mit Referenzen \
✅ Akronym- und Abkürzungsverzeichnis (nur angezeigt, wenn verwendet) \
✅ Anhänge nur angezeigt, wenn zitiert \
✅ Vollständige Verwaltung von Autoren und Professoren \
✅ Automatische Unterschriftenseiten

Die Vorlage ist vollständig über die Datei `settings/name.typ` anpassbar.
