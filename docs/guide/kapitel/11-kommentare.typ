#import "../outils.typ": *
#import "../schemas.typ": *

= Kommentare und Korrekturlesen

== Kommentare im Text

Ein Kommentar beginnt mit `//`: Er ist *im PDF unsichtbar*. Typhiv macht daraus ein Werkzeug zum Korrekturlesen.

```typ
// TODO: dieses Datum prüfen
// @Marie: umformulieren, etwas zu lang
```

Der Bereich *Kommentare* (#touche[Strg] + #touche[Umschalt] + #touche[C]) sammelt sie und aktualisiert sich beim Tippen:

- *Zu erledigen*: die an Sie gerichteten; *TODO*: offene Aufgaben; *Andere*; *Alle*.
- Ein Klick auf einen Kommentar führt zu seiner Zeile.
- Tippen Sie `// @`, um eine Person zu wählen: Ihre Kontakte, die Mitglieder Ihrer Teams und die Autoren des Projekts.
  Wenn Marie Ihre Version erhält, *meldet es ihre Glocke 🔔*. Jedes andere „`@Wort`“ bleibt ein einfacher Kommentar.
- #bouton[Meine Spitznamen…]: die Namen, unter denen man Sie erwähnen kann.
- #bouton[🧹 Vor der Veröffentlichung bereinigen…]: entfernt die Kommentare, bevor Sie das Dokument abgeben.

== Einem Kollegen eine Korrektur vorschlagen

Sie möchten den Text eines Kollegen korrigieren, *ohne ihn anzutasten*? Wählen Sie die Stelle aus, dann
#bouton[✎ Korrektur vorschlagen…] (Bereich „Kommentare“ oder Rechtsklick, wenn der KI-Assistent eingeschaltet ist).

#schema-processus(([Sie schlagen vor], [Mit der Version gesendet], [Der Autor entscheidet]), couleurs: "vert", largeur: 4.2cm)

Der Autor sieht den alten Text *in Rot* und den neuen *in Grün* und entscheidet über jede Korrektur. Die Vorschläge reisen mit den Git-Versionen
(eine kleine Datei pro Korrektur im Ordner `.typhive/relecture/` des Projekts).

#savoir[Alle brauchen Typhiv 0.5.2 oder neuer, um die Vorschläge zu sehen.]

== Das Dokument von der KI prüfen lassen

#bouton[✨ Dokument von der KI prüfen lassen…] (KI-Assistent eingeschaltet): Die KI liest *das ganze Dokument*, Teil für Teil, und meldet:

- unverständliche Sätze;
- Stellen, die nicht in den Zusammenhang passen;
- logische Probleme;
- Widersprüche.

Jede Bemerkung erscheint, *sobald sie gefunden ist*: Sie können schon lesen, während die KI weiterarbeitet.

Sie kümmert sich *weder um Rechtschreibung noch um Stil*. Ihre Bemerkungen bleiben auf Ihrem Computer; Sie entscheiden über jede einzelne, und ohne *Annehmen* ändert sich nichts.
