#import "../outils.typ": *
#import "../schemas.typ": *

= Präsentieren

Typhiv zeigt Ihr Dokument *im Vollbild, Seite für Seite*, wie eine Diashow. Mit einem Dokument im Präsentationsformat
haben Sie alles, was Sie brauchen: Notizen, schrittweises Einblenden, Referentenansicht, Stift, Laser.

== Die Folien vorbereiten

Alles steht links im Bereich *Format*. Der Abschnitt *Präsentation* enthält #bouton[Folie], #bouton[Notiz für den Vortragenden]
und #bouton[Schrittweise einblenden]; der Abschnitt *Einfügen* enthält #bouton[Diagramm], #bouton[Video], #bouton[Visuelle Formel] und #bouton[Tabelle].
Was Sie einfügen, landet an der Stelle des Cursors.

Eine Präsentation hat *breite Seiten*, eine pro Folie. In einem gewöhnlichen Dokument erklären #bouton[Design] und #bouton[Folien sortieren],
wie man eine macht.

Am einfachsten beginnen Sie mit der Vorlage *Demo-Präsentation* (neues Projekt). Jede Folie zeigt dort eine Funktion; behalten Sie,
was Sie brauchen.

== Ein Design wählen

Bereich *Format*, Abschnitt *Präsentation*, Schaltfläche #bouton[Design]: Wählen Sie ein Design, die Vorschau zeigt *Ihre* Präsentation mit seinen Farben, seiner Schriftart und seinen Überschriften.
Ändern Sie, was Sie möchten (eine Farbe, die Schriftart, die Fußzeile), dann #bouton[Dieses Design verwenden].

#ecran("images-de/theme.jpg", [Das Design wird an Ihren eigenen Folien ausprobiert, bevor es übernommen wird.])

Die Einstellungen stehen in der kleinen Datei `theme.typ` des Projekts, eine pro Zeile: Die ganze Präsentation folgt. #bouton[Design entfernen] im selben Fenster bringt das alte Aussehen zurück.
Eine von Hand in eine Folie geschriebene Farbe ändert sich nicht.

== Folien sortieren, kopieren und ausblenden

#bouton[Folien sortieren] an derselben Stelle zeigt alle Folien als Miniaturen. *Ziehen Sie eine mit der Maus*, um sie zu verschieben;
#bouton[Kopieren] fügt eine Kopie hinzu, #bouton[Ausblenden] nimmt sie aus der Präsentation, ohne sie zu löschen: Sie bleibt grau in Ihrem Text. Vor #bouton[Speichern] ändert sich nichts.

#ecran("images-de/trier.jpg", [Folien sortieren. Das kleine Zeichen dazwischen: Ein Übergang ist gewählt.])

Eine Folie mit einer Einstellung für die folgenden (⚙) bleibt an ihrem Platz. Ihre behaltenen Anmerkungen folgen der Seitennummer, nicht der Folie.

*Zu volle Folie*: Wenn ein Text auf eine zweite Seite überläuft oder für die hinteren Reihen zu klein ist, erscheint unten im Fenster *⚠ Folie prüfen*.
Klicken Sie darauf, dann auf #bouton[In zwei teilen]. Der Hinweis lässt sich in den Einstellungen abschalten.

*Übergänge*: Wählen Sie im Abschnitt *Präsentation* einen Effekt #bouton[Zwischen den Folien] und einen für #bouton[Erscheinende Punkte]: *Überblenden*, *Hereingleiten*, *Aufdecken* oder *leichter Zoom*.
Bei einem Punkt, der erscheint, bewegt sich nur dieser Punkt. Ein kleines Zeichen zwischen den Folien in der Vorschau erinnert daran, dass ein Übergang gewählt ist. Das PDF hat keine; die Web-Präsentation schon (Punkte werden dort übergeblendet oder aufgedeckt).

*Eine einzelne Folie einstellen*: Klicken Sie unter #bouton[Folien sortieren] auf das Zeichen zwischen zwei Folien, um ihren Übergang zu wählen, oder auf eine Folie, um ihre Einstellungen zu öffnen.
Jeder Punkt steht dort mit dem Moment, in dem er erscheint (*von Anfang an*, *Klick 1*, *Klick 2*…): Ändern Sie ihn oder wählen Sie #bouton[Einzeln]. Die Pfeile unter dem kleinen Bild zeigen die Folie Klick für Klick.
Der Übergang steht über der Folie in einer Zeile, die Sie von Hand ändern können: `// Übergang: überblenden, Punkte: wischen`.

== Die Präsentation starten

#bouton[▶ Präsentieren] oben oder #touche[F5]. #touche[Esc] beendet sie.

#ecran("images-de/presentation.jpg", [Die Präsentation im Vollbild, mit den Schaltflächen oben.])

#tableau(titres: ([Taste / Geste], [Wirkung]),
  ([#touche[→] #touche[Leertaste] / #touche[←]], [Nächste / vorherige Folie (oder nächster / vorheriger Schritt).]),
  ([Mit dem Finger wischen], [Weiter / zurück auf einem Touchscreen.]),
  ([#touche[G]], [*Raster* aller Folien: Ein Klick führt dorthin.]),
  ([#touche[B] / #touche[W]], [*Schwarzer* / *weißer* Bildschirm (um die Aufmerksamkeit auf Sie zu lenken).]),
  ([#touche[L]], [*Laser*: Ein roter Punkt folgt der Maus.]),
  ([#touche[D]], [Mit dem Stift *zeichnen*.]),
  ([#touche[P]], [Die *Referentenansicht* öffnen.]),
  ([#touche[Strg] + Mausrad, Doppelklick], [Ein Detail vergrößern; Doppelklick zeigt wieder die ganze Seite.]),
)

#ecran("images-de/presentation-grille.jpg", [Das Raster (#touche[G]).], largeur: 70%)

== Die Folien vorbereiten

Das Menü „/“ bietet *Notiz für den Vortragenden* und *Schrittweise einblenden*. Es fügt die Datei `diapo.typ` zum Projekt hinzu:

```typ
#import "diapo.typ": *

#pas-a-pas[
  = Drei Arten von Ausbrüchen
  #notes[Mit dem Foto vom Ätna beginnen.]
  - Effusiv: Die Lava fließt
  #apparait(2)[- Explosiv: Asche und Bomben]
  #apparait(3)[- Gemischt: von beidem etwas]
]
```

- `#notes[…]`: *nur für Sie* sichtbar, in der Referentenansicht. Nichts davon im PDF.
- `#pas-a-pas[…]` („Schritt für Schritt“) umschließt *die ganze Folie*: Alles bleibt sichtbar, und jedes `#apparait` kommt hinzu. Text, der darum herum steht, kommt von selbst hinein.
  Die Schaltfläche #bouton[Schrittweise einblenden] macht das für Sie und fügt bei jedem Klick einen Punkt hinzu.
- `#apparait(2)[…]` („erscheint“): Dieses Stück erscheint erst beim *2. Schritt*. Vorschau und Exporte zeigen die Folie *nur einmal, vollständig*;
  die Punkte erscheinen beim Präsentieren nacheinander. Ein Titel über `#pas-a-pas` bleibt ebenfalls sichtbar.

#ecran("images-de/presentation-etape.jpg", [Eine Folie beim ersten Schritt.], largeur: 70%)

#savoir[Präsentationen mit den Paketen *touying* oder *polylux* werden ebenfalls unterstützt: Ihre Notizen werden gelesen.]

== Die Referentenansicht

Typhiv wird zu *Ihrem* Bildschirm: Sie sehen, was das Publikum nicht sieht. Die Folien öffnen sich in einem *eigenen Fenster*, ohne Schaltflächen: Ziehen Sie es auf den Bildschirm des Publikums und doppelklicken Sie darauf für das Vollbild (oder #bouton[⛶ Vollbild]). Wenn Sie beenden (#bouton[✕ Beenden]), schließt sich dieses Fenster: Das Publikum sieht den Desktop, nie Ihren Code. Versehentlich geschlossen? Die Präsentation läuft weiter, und #bouton[Wieder öffnen] holt es zurück.

#ecran("images-de/presentateur.jpg", [Die Referentenansicht.])

- *Stoppuhr* und *Uhrzeit*; *Geplante Dauer*: Die verbleibende Zeit wird angezeigt und wird orange, dann rot; Schaltflächen zum Anhalten und Zurücksetzen.
- *Aktuelle* und *nächste Folie* und Ihre Position in klaren Worten (Folie 1 von 3 und wie viele Klicks noch bleiben).
- Ihre *Notizen* in groß: #bouton[A−] #bouton[A+] ändern die Größe, #bouton[✎ Bearbeiten] korrigiert sie an Ort und Stelle (der Code wird angepasst). Noch keine Notiz? Klicken Sie auf #bouton[＋ Notiz hinzufügen]: Typhiv legt sie an der richtigen Stelle im Dokument ab, ohne die Folie zu verändern. Was nicht gespeichert ist, wird Ihnen angeboten, *wenn Sie die Präsentation beenden*.
- Schaltflächen für *alle Folien*, *schwarzen* und *weißen Bildschirm*, #bouton[←] #bouton[→].
- Ein *Video* der Folie läuft auch hier, ohne Ton. Wiedergabe, Lautstärke, Geschwindigkeit und Position wirken auf das Video, das das Publikum sieht; der Ton kommt aus dem Computer, über den in Windows oder macOS gewählten Ausgang.
- Die Bereiche lassen sich durch Ziehen an ihren Rändern *vergrößern und verkleinern*; Typhiv merkt sich Ihre Anordnung.

== Während der Präsentation Anmerkungen machen

Die Schaltfläche für Anmerkungen (oder #touche[D]) öffnet die Werkzeugleiste.

#ecran("images-de/presentation-annoter.jpg", [Die Leiste für Anmerkungen, unten am Bildschirm.])

#tableau(titres: ([Werkzeug], [Verwendung]),
  ([Laser, Stift, Textmarker], [Zeigen, schreiben, von Hand unterstreichen.]),
  ([Pfeil, Rahmen, Formen ★], [Pfeile (mit oder ohne Spitze), Rahmen, Stern, Häkchen, Kreuz, Kreis, Herz.]),
  ([Beschriftung], [Ein Wort, zentriert auf der angeklickten Stelle.]),
  ([Typst-Kasten (T)], [Echtes Typst: Formeln, Listen… Schriftgröße und Breite einstellbar; 🔒 behält die Textgröße, wenn Sie den Kasten vergrößern.]),
  ([Verschieben ✥], [Eine Anmerkung auswählen, verschieben, an den Griffen vergrößern, ihre Farbe ändern.]),
  ([Radierer, Seite leeren], [Eine Anmerkung entfernen oder alle auf der Seite.]),
  ([Behalten (n)], [Beim Schließen des Projekts bietet Typhiv an, die Anmerkungen zu behalten.]),
)

Behaltene Anmerkungen werden zu einer *Ebene* im Ordner `annotations` des Projekts, die zum PDF hinzukommt. Bei einem Problem warnt eine orange Meldung, und das Dokument wird ohne sie erstellt. #bouton[✏️ Ebene] in der Vorschau zeigt oder verbirgt sie.

== Ein Video in eine Folie einfügen

Tippen Sie #touche[/] und dann *Video*. Wählen Sie eine Datei oder fügen Sie ihren Pfad oder einen Link ein. Typhiv schreibt den Code und fügt dem Projekt die Datei `video.typ` hinzu:

```typ
#import "video.typ": video

#video("videos/flug.mp4", apercu: "videos/flug.jpg", width: 80%)
```

- *Datei auf dem Computer*: MP4 (H.264-Codierung, am sichersten) oder WebM. Außerhalb des Projekts gibt es zwei Möglichkeiten: *Verknüpfen* (die Datei bleibt, wo sie ist) oder *Ins Projekt kopieren*.
- *YouTube und Vimeo*: Fügen Sie den Link ein. Internet ist nötig, und Typhiv fragt einmal pro Projekt.
- *Andere Website oder OneDrive-Link*: Eine Schaltfläche öffnet den Browser.

Dokument und PDF zeigen ein Bild. Beim Präsentieren (#touche[F5]) startet das Video, *wann Sie es wollen*:

#tableau(titres: ([Taste / Schaltfläche], [Wirkung]),
  ([#touche[K] oder ein Klick auf das Bild], [Video starten oder anhalten.]),
  ([#touche[M]], [Ton aus- oder einschalten.]),
  ([#bouton[⛶]], [Video auf den ganzen Bildschirm vergrößern und wieder zurücksetzen.]),
  ([Referentenansicht], [Dieselben Befehle, mit vergangener und verbleibender Zeit.]),
)

Das Video hält an, wenn Sie die Folie wechseln. Von einem Schritt eines `#pas-a-pas` zum nächsten läuft es weiter.

Der Pfad kann auch mit `bureau:` (Desktop), `documents:`, `videos:`, `telechargements:` (Downloads) oder `onedrive:` beginnen, zum Beispiel `#video("bureau:Kurs/flug.mp4")`: Jeder Computer findet seinen eigenen Ordner. Weitere Optionen: `automatique: true` (startet von selbst), `boucle: true` (Wiederholung), `muet: true` (ohne Ton), `debut: 10`, `fin: 25` (Anfang und Ende, in Sekunden).

#savoir[Vor der ersten Folie listet Typhiv die Videos auf, die noch zu klären sind: zu erlauben, nicht gefunden oder in OneDrive „nur online“. Auch *✓ Bereit zur Abgabe?* zeigt, welche Ihre Kollegen nicht haben.]

== Eine Präsentation exportieren

Menü *Exportieren*: *Folien-Handout* (der letzte Schritt jeder Folie, mehrere pro Seite) und *Handout mit Notizen*.
Neben das PDF schreibt Typhiv auch eine `.pdfpc`-Datei für Programme, die PDFs vorführen (pdfpc, Impressive…).

*Webpräsentation* erstellt einen Ordner mit den Folien und einer Kopie der Videos. Doppelklicken Sie auf `presentation.html`: Er öffnet sich im Browser, ohne Internet und ohne Typhiv, auch von einem USB-Stick. Dieselben Tasten wie hier, dazu #touche[F] für Vollbild. Die Größe wird vorher angezeigt; Ihre Notizen sind nicht dabei. Ein YouTube-Video wird durch sein Bild und eine Schaltfläche zur Website ersetzt.

#pasteste[Nie mit zwei echten Bildschirmen, einem Touchscreen oder einem Eingabestift ausprobiert. Die `.pdfpc`-Datei wurde nicht mit dem echten Programm pdfpc getestet.]
