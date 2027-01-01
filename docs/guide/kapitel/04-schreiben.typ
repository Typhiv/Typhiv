#import "../outils.typ": *
#import "../schemas.typ": *

= Schreiben

== Der Editor

Der Editor in der Mitte enthält den Typst-Code. Jede geöffnete Datei hat oben ihren Tab; #touche[Strg] + #touche[W] schließt den Tab, und #bouton[Alle schließen] rechts neben den Tabs schließt alle, nachdem sie gespeichert wurden.
Dateien werden *automatisch gespeichert* (abschaltbar); #touche[Strg] + #touche[S] speichert alles und kompiliert sofort neu.
Ein *roter Punkt* an einem Tab (und im Bereich „Dateien“) zeigt eine noch nicht gespeicherte Datei.

#tableau(titres: ([Was der Editor macht], [So nutzen Sie es]),
  ([Farben im Code], [Überschriften, Funktionen, Texte und Formeln haben jeweils ihre eigene Farbe: Sie finden sich schneller zurecht.]),
  ([Vorschläge beim Tippen], [Ab den ersten Buchstaben schlägt der Editor die Befehle von Typst *und Ihre eigenen Funktionen* (`#let …`) mit ihren Parametern vor. #touche[Tab] oder #touche[Eingabe] übernimmt.]),
  ([Parameter-Hinweis], [Beim Schreiben einer Funktion zeigt eine Sprechblase alle möglichen Parameter und hebt den hervor, den Sie gerade ausfüllen.]),
  ([Hilfe beim Überfahren], [Fahren Sie über eine Typst-Funktion: Ihre Dokumentation erscheint (abschaltbar).]),
  ([#touche[F12] oder #touche[Strg] + Klick], [Zum Ursprung gehen: dorthin, wo ein Label, eine Funktion oder eine Datei definiert ist.]),
  ([#touche[Alt] + #touche[F12]], [Diesen Code *direkt unter der Zeile* anzeigen, ohne sie zu verlassen; #touche[Esc] schließt ihn.]),
  ([#touche[F2]], [Überall umbenennen: Ein Label oder eine Funktion wird im *ganzen Projekt* auf einmal umbenannt.]),
  ([#touche[Strg] + #touche[B] / #touche[I]], [Fett / kursiv für die Auswahl; nochmals drücken entfernt es.]),
  ([#touche[Strg] + #touche[Alt] + #touche[L]], [Code aufräumen (Einrückungen, Leerzeichen).]),
  ([Verweise mit `@`], [Tippen Sie `@`: Der Editor schlägt Ihre Labels (`<fig:vulkan>`) und die Einträge der Bibliografie vor.]),
  ([Zoom], [#touche[Strg] + Mausrad vergrößert den Code; #touche[Strg] + #touche[0] stellt die normale Größe wieder her.]),
)

== Das Menü „/“: alles einfügen, ohne Typst zu kennen

Tippen Sie *`/`* am Zeilenanfang (oder nach einem Leerzeichen): Ein Menü zeigt, was Sie einfügen können. Tippen Sie weiter, um zu filtern
(`/tab` → Tabelle), dann #touche[Eingabe].

#ecran("images-de/menu-slash.jpg", [Das Menü „/“ im Editor.], largeur: 85%)

#table(columns: (auto, 1fr), inset: 5pt, fill: (x, y) => if y == 0 { accent.lighten(85%) },
  table.header([*Befehl*], [*Was er einfügt*]),
  [Titel, Unterüberschrift, Kleine Überschrift], [`= Titel`, `== Unterüberschrift`, `=== Kleine Überschrift`],
  [Aufzählung, Nummerierte Liste], [`- Element`, `+ Element`],
  [Tabelle], [Das Tabellenfenster (siehe unten)],
  [Bild mit Beschriftung], [`#figure(image(…), caption: […])`],
  [Visuelle Formel], [Das Formelfenster (siehe unten)],
  [Formel im Text / Zentrierte Formel], [`$x$` im Satz oder `$ x $` auf eigener Zeile],
  [Fußnote], [`#footnote[…]`],
  [Zitat], [`#quote[…]`],
  [Codeblock], [Drei Gravis-Zeichen, gefolgt vom Namen der Sprache],
  [Link], [`#link("Adresse")[Text]`],
  [Verweis auf eine Abbildung], [`@fig:…`],
  [Kasten], [`#rect[…]`],
  [Zwei Spalten], [`#columns(2)[…]`],
  [Seitenumbruch], [`#pagebreak()`],
  [Diagramm], [Das Diagrammfenster, wie SmartArt (nächstes Kapitel)],
  [Datendiagramm], [Linien, Balken, Punkte oder Torte aus Excel (siehe unten)],
  [Notiz für den Vortragenden], [`#notes[…]`: beim Präsentieren nur für Sie sichtbar],
  [Schrittweise einblenden], [`#pas-a-pas` und `#apparait(2)[…]`],
  [Inhaltsverzeichnis], [`#outline()`],
)

In einer leeren Zeile erinnert ein grauer Text an dieses Menü; er steht nie im Dokument. Dieselben Elemente gibt es als Schaltflächen im Bereich #bouton[Format].

#savoir[Das Menü „/“ und sein grauer Hinweis lassen sich in den Einstellungen abschalten, wenn Sie Ihre Schrägstriche lieber in Ruhe tippen.]

== Die Fortsetzung Ihrer Änderungen

Machen Sie dieselbe Änderung in zwei Zeilen: ein „/“ am Ende, Fettdruck, ein Strich am Anfang, ein ersetztes Wort… Typhiv schlägt die nächsten vor, in Grün.
- #bouton[Tab] nimmt den Vorschlag an und zeigt den nächsten. Ist er weit weg, bringt Sie das erste #bouton[Tab] dorthin.
- #bouton[Alt] + #bouton[Eingabe] nimmt alle an; ein einziges #bouton[Strg] + #bouton[Z] macht sie rückgängig.
- #bouton[Esc] lehnt ab. Auch Weiterschreiben lässt ihn verschwinden.

Alles geschieht auf Ihrem Computer, ohne KI. Die KI kann auch weniger offensichtliche Änderungen vorschlagen: in ihren Einstellungen einschalten, denn sie erhält dann von selbst die Stelle, die Sie ändern.

== Tabellen ohne Mühe

#ecran("images-de/tableau.jpg", [Das Fenster „Tabelle“.], largeur: 92%)

- Füllen Sie die Felder aus. #bouton[+ Zeile] und #bouton[+ Spalte] vergrößern die Tabelle; die ✕ entfernen eine Zeile oder Spalte.
- *Fügen Sie direkt* eine aus *Excel*, LibreOffice oder Google Sheets kopierte Tabelle in ein Feld ein: Alles füllt sich auf einmal.
  Sie können eine Excel-Tabelle auch direkt in den Editor einfügen.
- #touche[Eingabe] springt in das Feld darunter; #touche[Umschalt] + #touche[Eingabe] beginnt eine neue Zeile im Feld.
- Aktivieren Sie bei Bedarf *Erste Zeile als Kopfzeile*, *Text zentrieren* oder *Jede zweite Zeile grau*.
- *Rahmen*: alle Zellen, waagerechte Linien, Kopfzeile und Rand (wie in Büchern), nur Umriss oder keine.
- *Einfärben*: Klicken Sie in ein Feld, wählen Sie „die gewählte Zelle“, „ihre Zeile“ oder „ihre Spalte“ und dann eine Farbe.
  Auf einer dunklen Farbe wird der Text von selbst weiß.
- Mit einer *Beschriftung* und einem *Label* (zum Beispiel `tab:messungen`) können Sie danach „siehe `@tab:messungen`“ schreiben.
- Die *Vorschau* zeigt das echte Ergebnis, während Sie tippen; dann #bouton[Tabelle einfügen].

== Datendiagramme aus Excel

Menü „/“ → *Datendiagramm* oder dieselbe Schaltfläche im Bereich #bouton[Format].

#ecran("images-de/graphique.jpg", [Das Fenster „Datendiagramm“.], largeur: 92%)

#etapes(
  [Wählen Sie eine *Excel*- oder *CSV*-Datei oder fügen Sie eine kopierte Tabelle ein.],
  [Klicken Sie auf eine Zeichnung: Balken, liegende oder gestapelte Balken, Linien, Punkte oder Torte. Die Vorschau zeigt das echte Ergebnis.],
  [Kreuzen Sie die Spalten an, fügen Sie bei Bedarf eine Beschriftung hinzu, dann #bouton[Diagramm einfügen].],
)

Die Daten werden in den Ordner `donnees/` des Projekts kopiert; Ihre Excel-Datei wird nicht verändert.

*Den Bereich wählen*: Eine kleine Vorschau zeigt das Blatt mit seinen Buchstaben und Zahlen. Ziehen Sie mit der Maus über die gewünschten Zellen oder tippen Sie Zeilen und Spalten ein (5 bis 40, A bis C). Die Reiter darüber wechseln das Blatt. Beginnt der Bereich unter den Spaltennamen, übernimmt Typhiv sie von selbst. #bouton[⤢ Vergrößern] zeigt das Blatt groß, um leichter auszuwählen.

*KI-Vorschlag*: Ist der KI-Assistent eingeschaltet, sendet diese Schaltfläche die Spaltennamen und die ersten 30 Zeilen an Ihren Dienst und zeigt bis zu drei fertige Datendiagramme. Klicken Sie auf das passende und ändern Sie dann, was Sie möchten.

*Das Datendiagramm folgt Ihrer Datei*: Ändern Sie eine Zahl in Excel (oder in der CSV-Datei), speichern Sie, und die Zeichnung ändert sich in wenigen Sekunden. Das gilt auf dem Computer, auf dem Sie die Datei gewählt haben, solange sie am selben Ort bleibt. Zum Beenden das Häkchen bei *Folgen* im Fenster des Datendiagramms entfernen.

*Fehlerbalken*: Eine Spalte namens „Standardabweichung“ (oder „SD“, „Unsicherheit“…) wird von selbst erkannt. Typhiv kann auch
*Mittelwert und Standardabweichung* wiederholter Messungen berechnen, eine Spalte pro Messung, oder überall *denselben Fehler* setzen (0,5 oder 5 %).
Mit Zahlen auf der unteren Achse kommt die *Trendlinie* mit ihrer Gleichung dazu.

*Ein vorhandenes Diagramm ändern*: Setzen Sie den Cursor hinein und klicken Sie auf #bouton[Datendiagramm]. Sie finden seine Einstellungen wieder.
#bouton[↻ Excel neu lesen] übernimmt die neuen Zahlen. *Code des Diagramms* zeigt den Code, den Sie ändern können: Die Vorschau folgt.
#bouton[＋ Diagramm daneben] setzt zwei oder drei in dieselbe Abbildung, mit denselben oder anderen Daten.
Die Projektdatei `graphiques.typ` zeichnet alle Diagramme; ihre Farben stehen ganz oben.

#savoir[Zu eng stehende Zahlen werden nicht in die Zeichnung geschrieben, und ab mehr als 10 Teilen fasst ein Tortendiagramm die kleinsten zusammen.]

== Eine mit Excel verknüpfte Tabelle

Menü „/“ → *Mit Excel verknüpfte Tabelle* oder dieselbe Schaltfläche im Bereich #bouton[Format]. Wählen Sie die Datei, den Bereich und die anzuzeigenden Spalten, einen Titel und eine Farbe, dann #bouton[Tabelle einfügen].
Wenn Sie die Excel- oder CSV-Datei speichern, ändert sich die Tabelle im Dokument in wenigen Sekunden. Der Code enthält eine Einstellung pro Zeile: Farben, Linien und Ausrichtung lassen sich von Hand ändern.

== Formeln per Klick

#ecran("images-de/formule.jpg", [Das Fenster „Formel“.], largeur: 92%)

Klicken Sie auf die Schaltflächen, um die Formel aufzubauen: Brüche, Wurzeln, Potenzen, Indizes, Betrag, Gleichungssysteme,
abschnittsweise Funktionen; Summen, Produkte, Integrale, Grenzwerte, Ableitungen; Symbole (±, ≤, ∞, →, ∈, ∀…) und griechische Buchstaben.
Eine *Matrix* entsteht, indem Sie Größe und Klammern wählen. Ändern Sie danach die Beispielbuchstaben (a, b, x…) im unteren Feld,
wählen Sie *Zentriert auf eigener Zeile* oder *Im Text*, dann #bouton[Formel einfügen].
Die Formel wird *live gezeichnet*, während Sie sie aufbauen; fehlt etwas, erscheint der Fehler darunter.

#savoir[Alles, was diese Fenster einfügen, wird durch Tests geprüft: Der erzeugte Code kompiliert immer.]

== Der Bereich „Formatierung“ (Format)

#ecran("images-de/panneau-format.jpg", [Der Bereich „Formatierung“.], largeur: 36%)

Wählen Sie Text aus und klicken Sie: *fett, kursiv, unterstrichen, durchgestrichen, markiert, hochgestellt, tiefgestellt, Farbe, Code*;
*Überschrift 1 bis 4*; *Aufzählung, nummerierte Liste, Zitat, zentrieren, Fußnote, Trennlinie, Seitenumbruch*;

*Einfügen* enthält alles, was das Menü „/“ anbietet: Link, Tabelle, Bild, Video, Formeln, Codeblock, Verweis, Rahmen, zwei Spalten,
Diagramm, Inhaltsverzeichnis. *Präsentation* fügt eine Folie, eine Referentennotiz oder ein schrittweises Erscheinen hinzu.
Lassen Sie die Maus auf einer Schaltfläche: Ein Hinweis sagt, wozu sie dient und wie es mit der Tastatur geht.

#bouton[Textfeld] öffnet ein schon ausgefülltes Fenster: Textgröße, Position, Breite, Höhe, Hintergrund, Rahmen. Die Vorschau ist Ihre echte Seite:
*Ziehen Sie darauf*, um das Feld zu verschieben. Im Code hat jede Einstellung ihre eigene Zeile und einen klaren Namen; ändern Sie die Zahlen, wann Sie möchten.

Ohne Auswahl wird ein Beispiel eingefügt: Ersetzen Sie es einfach. Ganz unten: #bouton[Code aufräumen].

== Symbole

Der Bereich *Symbole* fügt mit einem Klick ein: fertige Formeln (Bruch, Wurzel, Summe, Integral, Grenzwert, Matrix, Klammer, Vektor),
griechische Buchstaben, Operatoren, Relationen, Mengen und Logik (ℕ, ℝ, ∀, ∃…), Pfeile, Physik und Einheiten (°, ℏ, Å, Ω…),
Satzzeichen (« », —, …, §, €, ✓). Im normalen Text wird das Symbol von selbst in `$…$` gesetzt.

== Snippets: Ihre fertigen Code-Stücke

Ein *Snippet* ist ein Stück Code, das Sie oft wiederverwenden (eine Abbildung mit Beschriftung, zwei Spalten, eine A4-Seite…).

#ecran("images-de/panneau-snippets.jpg", [Der Bereich „Snippets“, nach Kategorien geordnet.], largeur: 42%)

- *Einfügen*: Schaltfläche #bouton[Einfügen], oder tippen Sie das *Präfix* und dann #touche[Tab] (`fig` + #touche[Tab] → Abbildung mit Beschriftung).
- *Tastenkürzel*: Jedes Snippet kann seine eigene Tastenkombination haben (#touche[Strg] + #touche[Alt] + #touche[1]…).
- *Felder zum Ausfüllen*: `$1`, `${2:Text}`; #touche[Tab] springt zum nächsten Feld (gleiches Format wie VS Code).
- #bouton[+ Neues Snippet] legt eines an; ✎ bearbeitet es; ⇄ verschiebt es zwischen „Anwendung“ (alle Ihre Projekte) und dem Projekt.
- *Snippet-Katalog (GitHub)*: geteilte Snippets zum Importieren.

== Bilder und Dateien

- *Ein Bild einfügen* (#touche[Strg] + #touche[V], zum Beispiel ein Bildschirmfoto): Typhiv schlägt einen Namen und einen Ordner vor,
  speichert das Bild im Projekt und fügt den Code der Abbildung ein, mit einem Label, damit Sie `@fig:name` schreiben können.
  Der eingefügte Code lässt sich ändern und kann Ihr Standardcode werden.
- *Dateien ziehen*, vom Desktop in den Bereich „Dateien“: Bilder und PDFs kommen nach `assets/`, `.typ`-Dateien in den Hauptordner.
- ⤴ neben einer Datei im Bereich „Dateien“ *fügt in den Code* den passenden Aufruf ein (`image(…)`, `include …`).

== Zusammenarbeit im Text

Schreiben Sie `// @Marie: umformulieren` oder `// TODO: prüfen`: Das ist ein *Kommentar*, im PDF unsichtbar, der im
Bereich „Kommentare“ erscheint (Kapitel „Kommentare und Korrekturlesen“).
