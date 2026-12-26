#import "../outils.typ": *
#import "../schemas.typ": *

= Ihre Daten, Hilfe, Probleme

== Wo sind Ihre Daten?

- Ihre Projekte sind *gewöhnliche Ordner*, dort, wo Sie sie angelegt haben. Typhiv versteckt sie nicht woanders.
- Die Einstellungen, die Liste der letzten Projekte und Ihre Snippets liegen auf dem Computer, im Ordner von Typhiv, mit einer *Sicherungskopie*, falls eine Datei beschädigt wird.
- Die Schlüssel (GitHub, KI) liegen im *gesicherten Schlüsselbund* des Systems.
- Der versteckte Ordner `.typhive/` eines Projekts enthält die vorgeschlagenen Korrekturen und die Einstellungen des Projekts.

== Was ins Internet geht (und nur, wenn Sie es möchten)

#table(columns: (auto, 1fr), inset: 5pt, fill: (x, y) => if y == 0 { accent.lighten(85%) },
  table.header([*Wann*], [*Was*]),
  [Sie melden sich bei GitHub an], [Ihre Versionen, an *Ihr* GitHub-Konto.],
  [Das Dokument benutzt ein Typst-Paket], [Das Herunterladen des Pakets (einmal, danach bleibt es auf dem Computer).],
  [Online-Grammatik eingeschaltet], [Der Text des Dokuments (ohne den Code), an LanguageTool.],
  [KI-Assistent eingeschaltet], [Ihre Frage und die erlaubten Dateien, an den gewählten Dienst.],
  [Suche nach Updates], [Eine Anfrage an GitHub, ob es eine neue Version gibt.],
)

#savoir[Kein Typhiv-Konto, *keine Statistiken*, keine Werbung. Offline funktioniert alles andere: Schreiben, Vorschau, Export, Rechtschreibung, lokale Versionen.]

== Die eingebaute Hilfe

#touche[F1] oder *?* unten links: Erklärungen nach Themen (erste Schritte, Schreiben, Dateien, Git und GitHub, Teams, Rechtschreibung,
Vorschau und Export, ohne Internet, Zotero) und die Liste Ihrer Tastenkürzel. Dort finden Sie auch:

- #bouton[📖 Handbuch öffnen]: *dieses Handbuch*, in Typhiv ohne Internet zu lesen, auf Deutsch, Englisch oder Französisch. #bouton[⬇ PDF herunterladen…] speichert es, wo Sie möchten;
- #bouton[🎬 Video ansehen (10 Min.)]: Ihr Browser lädt das Einführungsvideo von GitHub herunter (195 MB, Internet erforderlich);
- #bouton[Geführte Tour erneut ansehen];
- #bouton[Fehlerprotokoll anzeigen]: die Datei, die Sie einer Meldung beilegen;
- eine Schaltfläche, um *dem Entwickler zu schreiben*, mit einer E-Mail, die die nützlichen Angaben schon enthält;
- den Link zur *Typst-Dokumentation*.

#savoir[Unter Linux kann das Handbuch nicht in Typhiv angezeigt werden: Laden Sie es herunter und öffnen Sie es mit Ihrem PDF-Reader.]

== Wenn etwas nicht klappt

#tableau(titres: ([Problem], [Was tun]),
  ([Das Dokument kompiliert nicht mehr], [Fahren Sie über die rote Unterstreichung: Erklärung und Korrektur mit einem Klick. Die Vorschau behält solange das letzte gültige Ergebnis.]),
  ([Eine Datei oder ein Projekt ist weg], [Schaltfläche *Papierkorb*: Dort ist es. Oder #bouton[Werkzeuge] → Sicherungen.]),
  ([Einen alten Text wiederfinden], [Bereich „Versionen“ → Verlauf → *Zu dieser Version zurückkehren* (nichts wird gelöscht).]),
  ([Das Senden an GitHub wird abgelehnt], [Typhiv erklärt, warum. Eine zu große Datei? #bouton[Senden reparieren].]),
  ([Die Repositorys eines Teams erscheinen nicht], [Vielleicht schränkt die Organisation Anwendungen ein: Ein Administrator muss Typhiv auf GitHub erlauben.]),
  ([Offline fehlt ein Paket], [Bei der nächsten Verbindung: #bouton[Werkzeuge] → Typst-Pakete offline.]),
  ([Etwas anderes], [Fehlerprotokoll + Meldung per E-Mail oder auf der Seite „Issues“ des GitHub-Repositorys von Typhiv.]),
)

== Updates

Beim Start prüft Typhiv, ob es eine neue Version gibt, und installiert sie mit einem Klick. Danach stellt ein Fenster die Neuigkeiten vor.
Version aus dem *Microsoft Store*: Der Store übernimmt die Updates.
