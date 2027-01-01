#import "../outils.typ": *
#import "../schemas.typ": *

= Der KI-Assistent (freiwillig)

Typhiv kann eine künstliche Intelligenz um Hilfe bitten: Fehler korrigieren, umformulieren, übersetzen, einen Fehler erklären,
eine Tabelle schreiben, das ganze Dokument prüfen… Der Assistent ist *anfangs ausgeschaltet*: Nichts wird irgendwohin gesendet, solange Sie ihn nicht einschalten.

== Die drei Regeln des Assistenten

#schema-blocs(([Er liest nur die Textdateien des offenen Projekts], [Nichts ändert sich ohne „Annehmen“], [Jeder Vorschlag ist geprüft: Er kompiliert]),
  couleurs: "vert", colonnes: 3, largeur: 4.6cm, hauteur: 1.6cm)

== Einschalten

#etapes(
  [*Einstellungen → KI-Assistent* → *KI-Assistent einschalten* aktivieren.],
  [Wählen Sie einen *Dienst* in der Liste (siehe Tabelle). Die empfohlenen und Ihre eigenen stehen oben, die übrigen unter *Andere Dienste*. „Bereit“ erscheint, wenn der Dienst Ihren Schlüssel akzeptiert (Typhiv fragt ihn, ohne etwas aus Ihrem Projekt zu senden). „Einstellungen“: Es fehlt etwas; ein Klick öffnet die Einstellungen dieses Dienstes.],
  [Fügen Sie Ihren *Schlüssel* ein (bei den meisten Diensten kostenlos): Er liegt im *gesicherten Schlüsselbund* des Computers, nie in Ihren Projekten.],
  [Die Schaltfläche *Assistent* erscheint in der linken Leiste.],
)

#table(columns: (auto, 1fr), inset: 5pt, fill: (x, y) => if y == 0 { accent.lighten(85%) },
  table.header([*Art des Dienstes*], [*Beispiele*]),
  [Kostenlos, online], [Google Gemini, OpenRouter, Groq, NVIDIA; oder der Modus „Kopieren und Einfügen“ mit der Webseite einer KI, ganz ohne Schlüssel.],
  [Kostenlos, auf Ihrem Computer], [Ollama, LM Studio: Nichts verlässt den Computer (er muss leistungsstark sein).],
  [Kostenpflichtig], [Claude, OpenAI, DeepSeek, Mistral, Grok, Cerebras und jeder OpenAI-kompatible Dienst.],
)

Weitere Optionen auf derselben Seite: Wahl des *Modells*, Modus *in Schritten* (die KI sieht das Projekt in mehreren Durchgängen an, höchstens 12), Zugang zum *Internet*
(Typst-Dokumentation, Universe, Forum; jede andere Webseite braucht Ihre Zustimmung), automatisches *leichtes Modell* für einfache Fragen, *Live*-Antworten.

== Der Bereich „Assistent“

#grid(columns: (44%, 1fr), gutter: 1.2em,
  ecran("images-de/panneau-assistant.jpg", [Der Bereich „Assistent“.]),
  [
    - Oben die Liste der *Unterhaltungen* (eine neue pro Thema).
    - *Karten* für häufige Bitten: *Fehler korrigieren*, *Diesen Text verbessern*, *Ganzes Dokument prüfen*, *Den Fehler erklären*.
    - *Was die KI liest*: das ganze Projekt, die geöffnete Datei oder die Dateien Ihrer Wahl.
    - 📎 ein PDF oder ein Bild anhängen (eine Aufgabe, ein Bewertungsschema, ein Tafelfoto);
      👁 eine Seite der Vorschau zeigen;
      🐞 Modus zur Fehlersuche in Typst.
    - Sind die zu lesenden Dateien lang, *warnt* Sie eine Meldung vor dem Senden.
    - *KI wechseln*: Klicken Sie ganz unten auf den Namen des Dienstes. ⚙ daneben stellt Schlüssel und Modell ein. Die Wahl gilt für das geöffnete Projekt, und die Unterhaltung geht weiter.
    - Eine Schaltfläche stoppt eine zu lange Antwort.
    - #bouton[Anweisungen dieses Projekts für die KI schreiben] legt die Datei `consignes-ia.md` an: „Duze mich“, „Stil eines Praktikumsberichts“… Sie werden jeder Frage beigelegt.
  ],
)

== Vorschläge

Die KI ändert Ihre Dateien nie direkt. Sie *schlägt vor*: der alte Text in Rot, der neue in Grün, direkt im Editor.

#ecran("images/ia.png", [Ein Vorschlag der KI, anzunehmen oder abzulehnen (Bild auf Französisch).])

- #bouton[Annehmen] oder #bouton[Ablehnen], für jeden Vorschlag einzeln oder für *alle* auf einmal.
- *Vor dem Annehmen ansehen*: Lassen Sie die Maus auf der grünen Stelle oder klicken Sie auf #bouton[👁 Ergebnis ansehen]. Die Seite erscheint so, wie sie aussähe; geändert ist noch nichts.
- Ein angenommener Vorschlag lässt sich danach *rückgängig machen*.
- Typhiv *kompiliert jeden Vorschlag, bevor Sie ihn sehen*. Macht er das Dokument kaputt, muss die KI ihn neu machen; gelingt das nicht, wird er entfernt.
- Ungenaue Anfrage („mach es schöner“): Die KI stellt zuerst eine Frage mit Antworten zum Anklicken. Sie können auch eine eigene schreiben.
- *Details* unter der Antwort: das verwendete Modell, die Dauer, was die KI angesehen hat und die aufgetretenen Fehler.
- Eine Antwort in LaTeX statt in Typst wird neu angefordert.
- Möchte die KI eine Datei lesen, die Sie nicht erlaubt haben, oder eine alte Version, *fragt* sie: #bouton[Erlauben] / #bouton[Ablehnen].

#savoir[Ist ein kostenloser Dienst langsam oder überlastet, startet Typhiv nach 10 Sekunden ein zweites Modell desselben Dienstes und behält das erste, das antwortet.
  Bei einem kostenpflichtigen Dienst gibt es nie zwei Anfragen ohne Ihre Zustimmung.]

== Eine Antwort melden

Jede Antwort hat eine Schaltfläche, um sie zu *melden* (anstößiger, falscher oder gefährlicher Inhalt).

#attention[Was Sie an einen Online-Dienst senden, wird von diesem Dienst nach seinen eigenen Regeln verarbeitet. Nehmen Sie für ein vertrauliches Dokument lieber Ollama oder LM Studio.]

#pasteste[Gemini und NVIDIA wurden in echt ausprobiert. Claude, OpenAI, Groq, OpenRouter, Ollama und die anderen nur mit einer Nachbildung.]
