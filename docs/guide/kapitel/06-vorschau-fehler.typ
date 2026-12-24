#import "../outils.typ": *
#import "../schemas.typ": *

= Vorschau und Fehler

== Die Live-Vorschau

Rechts zeigt die Vorschau das PDF genau so, wie es exportiert wird. Sie aktualisiert sich beim Tippen, bei einem kurzen Dokument
fast bei jedem Buchstaben. Typhiv liest nur neu ein, was sich geändert hat: Auch ein großes Dokument mit Bildern bleibt schnell.

#tableau(titres: ([Geste], [Wirkung]),
  ([Klick auf die Vorschau], [Der Editor geht dorthin, wo *Sie* diesen Text *geschrieben* oder dieses Bild eingefügt haben, auch wenn eine Funktion dazwischen liegt. Bei mehreren möglichen Stellen fragt Typhiv nach.]),
  ([#touche[Alt] + Klick auf die Vorschau], [Geht in die Funktion, die diesen Text gestaltet, um sie anzupassen. Ein Häkchen in den *Einstellungen* tauscht die beiden Klicks.]),
  ([#touche[Strg] + #touche[J]], [Umgekehrt: Die Vorschau zeigt die Stelle Ihres Cursors.]),
  ([#bouton[⇢ Vorschau] an], [Die Vorschau *folgt Ihrem Cursor* von selbst. Aus: Sie können eine andere Seite ansehen, während Sie woanders schreiben.]),
  ([Langes Drücken auf eine Seite], [Eine *Lupe* vergrößert die Stelle unter der Maus.]),
  ([#touche[Strg] + Mausrad oder zwei Finger auf dem Touchpad], [Zoomt die Vorschau; #bouton[−] #bouton[100 %] #bouton[+] machen dasselbe.]),
  ([Leiste zwischen Code und Vorschau], [Ziehen Sie sie, um die Größen zu ändern; Doppelklick stellt die übliche Aufteilung wieder her.]),
  ([#bouton[✏️ Ebene]], [Zeigt oder verbirgt die Ebene mit den behaltenen Anmerkungen einer Präsentation (siehe „Präsentieren“). Ändert nie den Export.]),
)

Beim Öffnen eines Projekts erscheinen die ersten schon gesehenen Seiten *sofort*, während Typhiv den Rest vorbereitet.

== Wenn ein Fehler auftritt

Enthält der Code einen Fehler, behält die Vorschau das *letzte gültige Ergebnis* (ausgegraut), und ein rotes Band weist darauf hin. Der Fehler wird:

- im Code *rot unterstrichen*, mit einem roten Punkt am Rand;
- *am Ende der* betroffenen *Zeile* angezeigt;
- *in Ihrer Sprache erklärt*, wenn Sie über die Unterstreichung fahren;
- in der Statusleiste gezählt: Ein Klick führt zum ersten.

#ecran("images-de/erreur-bulle.jpg", [Ein erklärter Fehler, mit der Ein-Klick-Korrektur und der Schaltfläche des KI-Assistenten.])

== Korrekturen mit einem Klick, ohne Internet

Für die häufigsten Fehler bietet die Sprechblase eine Schaltfläche, die von selbst korrigiert: hier #bouton[Durch image ersetzen] für
einen falsch geschriebenen Funktionsnamen. Typhiv kann unter anderem reparieren:

#grid(columns: 2, gutter: 0.6em,
  [- eine vergessene Klammer;
   - einen falsch geschriebenen Funktionsnamen (`imagee` → `image`);
   - ein falsch abgeschriebenes Label;],
  [- ein nicht gefundenes Bild (der richtige Pfad wird vorgeschlagen);
   - Reste von *LaTeX* (`\frac`, `\alpha`…), in Typst übersetzt;
   - nicht geschlossene Anführungszeichen oder Zeichen.],
)

#savoir[Eine Korrektur wird nur gezeigt, wenn *das ganze Dokument* damit *kompiliert*: Typhiv probiert sie zuerst im Speicher aus.]

== Und wenn das nicht reicht?

- #bouton[✨ Mit KI beheben] (wenn der KI-Assistent eingeschaltet ist) bittet die KI um eine Korrektur, die ebenfalls geprüft wird, bevor Sie sie sehen.
- Neben jedem Fehler im Bereich des Assistenten bittet eine Schaltfläche um eine einfache Erklärung.
- Der Modus 🐞 des Assistenten ist auf Kompilierfehler spezialisiert.

#schema-processus(([1. Korrektur per Klick], [2. Schnelle KI-Antwort], [3. Suche in Schritten]), couleurs: "vert", largeur: 4.9cm)

Typhiv geht immer in dieser Reihenfolge vor: zuerst die eigenen Korrekturen (sofort, offline), dann die KI, falls Sie sie eingeschaltet haben.

#attention[Typhiv fragt nach, bevor eine Version gespeichert oder gesendet wird, deren Dokument nicht kompiliert.]

== Ein Dokument, das zu viel Speicher verlangt

Eine endlos wachsende Berechnung (zum Beispiel eine Tabelle, die sich bei jedem Durchlauf verdoppelt) könnte den Speicher füllen und den Computer blockieren. Typhiv passt auf: Es *hält* das Dokument *an* und zeigt die betreffende Zeile. Das kann eine Minute dauern. Reicht das nicht, speichert Typhiv Ihre Texte, startet neu und öffnet das Projekt wieder; das Dokument wird erst nach einer Änderung neu kompiliert oder mit der Schaltfläche #bouton[Erneut versuchen] über der Vorschau.
