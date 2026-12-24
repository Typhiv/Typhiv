#import "../outils.typ": *
#import "../schemas.typ": *

= Einstellungen

#touche[Strg] + #touche[,] oder das Zahnrad unten links. Die Einstellungen sind in Registerkarten geordnet.

#ecran("images-de/reglages.jpg", [Das Fenster „Einstellungen“, Registerkarte „Allgemein“.], largeur: 85%)

== Allgemein

#tableau(titres: ([Einstellung], [Wirkung]),
  ([Automatisch speichern], [Die Dateien werden beim Tippen von selbst gespeichert.]),
  ([Lokaler Modus], [Blendet Git und GitHub aus, wenn Sie allein arbeiten.]),
  ([Automatische Sicherungen], [Alle 10 Minuten eine Kopie des Projekts; die letzten 20 werden behalten.]),
  ([Namen unter den Symbolen], [Zeigt oder verbirgt die Namen in der linken Leiste.]),
  ([Hilfe beim Überfahren des Codes], [Die Typst-Dokumentation, wenn Sie über eine Funktion fahren.]),
  ([Menü „/“], [Schaltet das Einfügemenü ein.]),
  ([Mausrad beim Präsentieren], [Ohne Häkchen: Das Mausrad blättert im Vollbild nicht mehr. #touche[Strg] + Mausrad zoomt weiterhin.]),
  ([Automatische Versionen], [Keine, oder alle 5, 15, 30 Minuten, jede Stunde (nur auf dem Computer).]),
  ([Bei GitHub angemeldet bleiben], [Von 1 Tag bis unbegrenzt; standardmäßig 6 Monate.]),
  ([GitHub-Vorlagen], [Repositorys mit Vorlagen, die Sie hinzufügen („Besitzer/Repository“, eines pro Zeile), und die offiziellen Vorlagen von Typhiv.]),
  ([Online-Grammatik], [LanguageTool, standardmäßig ausgeschaltet (Kapitel „Rechtschreibung“).]),
  ([Schaltfläche „Synchronisieren“], [Fügt dem Bereich „Versionen“ „Synchronisieren“ (abrufen, dann senden) hinzu.]),
  ([Fehlerprotokoll], [Öffnet die Datei, die Sie beim Melden eines Problems anhängen.]),
)

== Sprache und Rechtschreibung

Sprache der Anwendung (*Französisch, Englisch, Deutsch*), Unterstreichen der Fehler, Standardsprache der Texte, automatische Korrektur
offensichtlicher Tippfehler (anfangs ausgeschaltet), enthaltene Wörterbücher und Ihre *hinzugefügten Wörter* für jede Sprache („Alle meine Projekte“ oder „Dieses Projekt“).

== Tastenkürzel

Alle Tastenkürzel lassen sich ändern: Klicken Sie auf eines und drücken Sie die neue Kombination. #bouton[Alles auf Standard zurücksetzen] macht alles rückgängig.
Die vollständige Liste steht im Kapitel „Tastenkürzel“.

== KI-Assistent

Einschalten, Wahl des Dienstes, Schlüssel, Modell, Schritte, Internet (Kapitel „Der KI-Assistent“).

== Aussehen

*Dunkles* oder *helles* Design (#touche[Strg] + #touche[Alt] + #touche[T] oder der Mond unten links). Die Vorschau bleibt weiß wie Papier.
