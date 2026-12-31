#import "../outils.typ": *
#import "../schemas.typ": *

= Rechtschreibung und Grammatik

== Rechtschreibung, offline

Die Rechtschreibung wird *beim Schreiben* geprüft, ohne Internet: Die Wörterbücher für *Französisch, Englisch und Deutsch* sind enthalten.
Nur der Text wird geprüft, nicht der Code.

- Falsch geschriebene Wörter werden *violett gepunktet unterstrichen* (Grammatik blau). Rot steht nur für Fehler, die das Kompilieren verhindern. *Rechtsklick* (oder Klick) auf ein Wort: Vorschläge, ignorieren, zum Wörterbuch hinzufügen.
- Die *Sprache* folgt Ihrem Dokument: `#set text(lang: "de")`. Ohne diese Angabe gilt die aus den Einstellungen.
- Der Bereich *Rechtschreibung* (#touche[Strg] + #touche[Umschalt] + #touche[L]) listet die Fehler der geöffneten Datei auf; ein Klick führt dorthin.
- *abc* neben einer Datei (Bereich „Dateien“) nimmt sie von der Prüfung aus: nützlich für Code-Anhänge oder ein fremdsprachiges Zitat.

== Ihr Wörterbuch

Unter *Einstellungen → Sprache und Rechtschreibung* hat jede Sprache (FR, EN, DE) ihre Liste hinzugefügter Wörter:

- *Alle meine Projekte*: Die Wörter bleiben auf diesem Computer;
- *Dieses Projekt*: Die Wörter liegen in der Datei `.typhive-dictionary.json` des Projekts und *folgen dem Projekt auf GitHub* (Ihre Kollegen profitieren davon).

#astuce[Eine *automatische Korrektur* offensichtlicher Tippfehler gibt es, sie ist aber anfangs ausgeschaltet: Aktivieren Sie sie unter Einstellungen → Sprache und Rechtschreibung.]

== Grammatik (online, freiwillig)

Übereinstimmung, Beugung, Zeichensetzung: Aktivieren Sie *Auch die Grammatik prüfen (online)* unter Einstellungen → Allgemein. Dafür wird der Dienst
*LanguageTool* über das Internet benutzt: Der Text Ihres Dokuments (ohne den Code) wird dorthin gesendet.

#attention[Für ein vertrauliches Dokument zu vermeiden. Sie können auch Ihren eigenen LanguageTool-Server angeben.]
