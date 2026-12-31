#import "../outils.typ": *
#import "../schemas.typ": *

= Bibliografie und Verweise

== Verweise im Dokument

Geben Sie einer Überschrift, einer Abbildung, einer Tabelle oder einer Gleichung ein *Label* und verweisen Sie darauf mit `@`:

```typ
= Methode <methode>
#figure(image("assets/vulkan.jpg"), caption: [Der Ätna.]) <fig:aetna>

Wie @fig:aetna zeigt (siehe @methode)…
```

Typst schreibt „Abbildung 1“, „Abschnitt 2“… von selbst und hält die Nummern aktuell. Tippen Sie im Editor `@`: Die Liste Ihrer Labels erscheint.
#touche[F2] benennt ein Label überall um; #touche[F12] führt dorthin, wo es gesetzt ist.

== Der Bereich „Literatur“

Der Bereich *Bibliografie und Verweise* (#touche[Strg] + #touche[Umschalt] + #touche[B]) zeigt die *Labels* des Dokuments und die
*Einträge* Ihrer Bibliografie.

#etapes(
  [#bouton[＋ Hinzufügen]: Fügen Sie einen *DOI* oder einen *BibTeX*-Eintrag ein, oder füllen Sie die Felder aus (Autor, Titel, Jahr…). Typhiv ergänzt die Quellendatei des Projekts oder legt eine an.],
  [Klicken Sie auf #bouton[Zitierstil…] und wählen Sie Ihren: Das Literaturverzeichnis wird von selbst am Ende des Dokuments eingefügt.],
  [Tippen Sie im Text `@` und wählen Sie den Eintrag: `@mueller2024`.],
)

== Ihre Quellen

Bereich „Literatur“ → #bouton[Quellen…]. Es ist dasselbe Fenster wie beim Glossar, im Tab *Quellen*. Hier stehen alle Quellen Ihrer `.bib`-Dateien, mit ihrem `@Schlüssel` und der Anzahl Zitate im Text.

- #bouton[＋ Quelle hinzufügen]: Wählen Sie die Art (Buch, Artikel, Website…) und füllen Sie die Felder aus, *ein Autor pro Zeile* („Curie, Marie“). Bei einem Artikel fügen Sie die *DOI-Nummer* ein und klicken auf #bouton[Ausfüllen]: Typhiv findet den Rest im Internet.
- #bouton[Einsetzen] setzt das Zitat an die Cursorposition. Fehlt das Literaturverzeichnis im Dokument, wird es von selbst hinzugefügt.
- Das Wort nach `@` lässt sich mit #bouton[Bearbeiten] ändern (oder #bouton[F2] auf dem Zitat): Alle Zitate im Text ändern sich mit.
- #bouton[Bearbeiten] ändert nur, was Sie ändern: Der Rest der Datei bleibt, wie er ist. Eine noch zitierte Quelle wird nicht gelöscht.

== Der Zitierstil

#bouton[Zitierstil…] zeigt alle Stile (APA, IEEE, Chicago, ISO 690…), die am häufigsten verlangten zuerst. Rechts die Vorschau mit *Ihren* Quellen.
#bouton[Diesen Stil verwenden] ändert ihn im ganzen Dokument. Hat Ihre Schule einen eigenen Stil? Legen Sie die `.csl`-Datei ins Projekt: Er erscheint in der Liste.

Wenn Sie nichts wählen, gilt *IEEE*: Nummern in eckigen Klammern, `[1]`, in der Reihenfolge des Textes. So ist auch die offizielle Bachelorarbeit-Vorlage der Ingenieurschule in Sitten (HES-SO Wallis) eingestellt. Ihre Lehrperson hat immer das letzte Wort.

== Akronyme, Abkürzungen und Glossar

Bereich „Literatur“ → #bouton[Quellen…], dann der Tab *Akronyme*, *Abkürzungen* oder *Glossar*. Oder im Text #touche[/] und dann „Akronym“.

#etapes(
  [#bouton[＋ Wort hinzufügen]: die Kurzform (HEI), die Langform (Haute École d'Ingénierie) und auf Wunsch eine Erklärung.],
  [Tippen Sie im Text `@hei`. Beim ersten Mal sieht man „Haute École d'Ingénierie (HEI)“, danach „HEI“.],
  [Oder klicken Sie auf #bouton[Einsetzen]: Das Wort kommt an die Cursorposition, und der `#import` oben im Dokument wird hinzugefügt, falls er fehlt.],
  [Die Listen werden von selbst am Ende eingefügt, nur mit den verwendeten Wörtern.],
)

`@hei:pl` schreibt die Mehrzahl, `@hei:long` immer die Langform. Noch nichts im Projekt? Typhiv legt einen einzigen Ordner `references/` an, mit Ihren Quellen (`refs.bib`), Akronymen, Abkürzungen und Ihrem Glossar, leicht von Hand zu ändern.
Zuerst wird das ganze Projekt durchsucht: Was es schon gibt, bleibt an seinem Platz und wird dort ergänzt.
Noch kein Dokument? Typhiv legt `main.typ` an. Mehrere Dateien und keine `main.typ`? Dann fragt es einmal, welche Ihr Hauptdokument ist.

== Mit Zotero

#etapes(
  [Installieren Sie in Zotero die Erweiterung *Better BibTeX*.],
  [Rechtsklick auf Ihre Sammlung → *Sammlung exportieren…* → Format *Better BibTeX*, und aktivieren Sie, dass die Datei aktuell gehalten wird.],
  [Speichern Sie die Datei unter dem Namen `refs.bib` im Ordner Ihres Projekts.],
)

Bei jeder neuen Quelle in Zotero aktualisiert sich die Datei; Typhiv liest sie neu ein, sobald Sie in sein Fenster zurückkehren.
Der Bereich „Literatur“ zeigt dann alle Ihre Schlüssel (`@schlüssel`).

== Die Verweiskarte

Bereich „Literatur“ → #bouton[Verweiskarte…]. Links die Teile des Textes, rechts Abbildungen, Tabellen und Formeln; eine Linie verbindet, was sich aufeinander bezieht.
Oben die Punkte zum Prüfen: eine Abbildung, die der Text nie erwähnt, eine Abbildung ohne Label, ein Verweis, den es nicht gibt. Ein Klick führt an die Stelle.

#savoir[Abbildungen aus eigenen Funktionen oder aus einem Paket erscheinen nicht in der Karte.]

#astuce[*Bereit zur Abgabe?* (Menü #bouton[⬇ Exportieren]) meldet auch fehlerhafte Verweise und Abbildungen ohne Beschriftung.]
