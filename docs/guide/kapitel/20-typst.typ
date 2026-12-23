#import "../outils.typ": *
#import "../schemas.typ": *

= Kleiner Typst-Kurs

Dank des Menüs „/“ und der Bereiche erspart Ihnen Typhiv viel Code. Aber ein paar Grundlagen von Typst machen alles leichter.
Links: was Sie tippen. Rechts: was Typst anzeigt.

#let exemple(code) = grid(columns: (1fr, 1fr), gutter: 0.8em,
  block(fill: luma(244), inset: 8pt, radius: 3pt, width: 100%, raw(code, lang: "typ", block: true)),
  block(stroke: 0.6pt + luma(200), inset: 8pt, radius: 3pt, width: 100%, eval(code, mode: "markup")),
)

== Text

#exemple("Ein *fettes Wort*, ein _kursives Wort_.\n\nEine leere Zeile beginnt einen neuen Absatz.")

Überschriften beginnen mit `=`, ein Zeichen pro Ebene: `= Kapitel`, `== Abschnitt`, `=== Unterabschnitt`.
Mit `#set heading(numbering: "1.1")` nummeriert Typst sie von selbst, wie in diesem Handbuch.

== Listen

#exemple("- ein Punkt\n- noch einer\n  - weiter innen\n+ erstens\n+ zweitens")

== Einstellungen des Dokuments: `#set`

Das Zeichen `#` wechselt vom Text zum *Code*. `#set` legt das Aussehen des Dokuments ein für alle Mal fest, am Anfang der Datei:

```typ
#set page(paper: "a4", margin: 2cm, numbering: "1")
#set text(font: "Libertinus Serif", size: 11pt, lang: "de")
#set par(justify: true)
#set heading(numbering: "1.1")
```

== Formeln

Zwischen `$…$`: im Text, oder zentriert auf eigener Zeile, wenn Sie innen Leerzeichen setzen.

#exemple("Die Fläche ist $pi r^2$.\n\n$ x = (-b plus.minus sqrt(b^2 - 4 a c)) / (2 a) $")

#exemple("$ sum_(k=1)^n k = (n(n+1))/2 quad integral_0^1 x dif x = 1/2 $")

#savoir[Kein umgekehrter Schrägstrich wie in LaTeX: `alpha` statt `\alpha`, `a/b` statt `\frac{a}{b}`. Typhiv behebt LaTeX-Reste mit einem Klick.]

== Bilder, Abbildungen und Verweise

```typ
#figure(
  image("assets/aetna.jpg", width: 70%),
  caption: [Der Ätna bei einem Ausbruch.],
) <fig:aetna>

Wie @fig:aetna zeigt…
```

== Tabellen

#exemple("#table(\n  columns: 3,\n  [*Name*], [*Alter*], [*Stadt*],\n  [Lea], [21], [Köln],\n  [Tom], [23], [Bern],\n)")

== Mehrere Dateien

Ein langes Dokument wird in Kapitel aufgeteilt: Die Hauptdatei fügt sie zusammen.

```typ
#include "kapitel/einleitung.typ"
#include "kapitel/methode.typ"
```

`#import "werkzeuge.typ": *` übernimmt die Funktionen einer anderen Datei, ohne ihren Inhalt anzuzeigen.

== Ihre eigenen Funktionen

#exemple("#let wichtig(inhalt) = box(\n  fill: yellow, inset: 3pt, inhalt)\n\nDas ist #wichtig[zu merken].")

Der Editor von Typhiv schlägt danach beim Tippen Ihre Funktionen mit ihren Parametern vor.

== Pakete

Hunderte kostenlose Pakete fügen Funktionen hinzu (Zeichnungen, Chemie, Noten, Präsentationen…):

```typ
#import "@preview/cetz:0.4.2"
```

Typhiv lädt das Paket beim ersten Mal herunter, danach funktioniert es offline. #bouton[Werkzeuge] → *Typst-Pakete offline* bereitet sie im Voraus vor.

== Zum Weiterlesen

- Die offizielle Dokumentation von Typst (Schaltfläche in der Hilfe von Typhiv oder der KI-Assistent mit Internet);
- *Typst Universe*: der Katalog der Pakete und Vorlagen;
- das *Forum* von Typst, in dem die Gemeinschaft Fragen beantwortet.

#v(1fr)
#align(center, text(fill: accent, size: 14pt)[Viel Freude beim Schreiben mit Typhiv!])
