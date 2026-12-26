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
  [#bouton[＋ Hinzufügen]: Fügen Sie einen *DOI* oder einen *BibTeX*-Eintrag ein, oder füllen Sie die Felder aus (Autor, Titel, Jahr…). Typhiv erstellt oder ergänzt die Datei `refs.bib`.],
  [Schreiben Sie ein einziges Mal, am Ende des Dokuments: `#bibliography("refs.bib")`.],
  [Tippen Sie im Text `@` und wählen Sie den Eintrag: `@mueller2024`.],
)

Typst formatiert die Bibliografie im gewählten Stil (`style: "apa"`, `"ieee"`, `"chicago-author-date"`…).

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
