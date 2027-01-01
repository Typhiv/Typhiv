#import "../outils.typ": *
#import "../schemas.typ": *

= Die Startseite

Das ist die erste Seite, die Sie beim Öffnen von Typhiv sehen, und die, zu der Sie mit der Schaltfläche *Startseite* (oben links) zurückkehren.
Sie vereint Ihre Projekte, die Vorlagen und die Werkzeuge, um neue Projekte anzulegen.

#ecran("images-de/accueil.jpg", [Die Startseite: Suchleiste, Schaltflächen zum Erstellen, dann Ihre Projekte als Umschläge.])

== Die Schaltflächen oben

#tableau(
  ([Projekt suchen], [Tippen Sie ein paar Buchstaben: Die Liste zeigt nur noch Projekte mit passendem Namen, darunter die *Ihrer Teams* (Esc löscht die Suche).]),
  ([#bouton[Neues Projekt]], [Legt ein Projekt aus einer Vorlage an (siehe unten).]),
  ([#bouton[Ordner öffnen…]], [Öffnet einen Ordner, der schon `.typ`-Dateien enthält (Tastenkürzel #touche[Strg] + #touche[O]).]),
  ([#bouton[Dokument importieren…]], [Macht aus einer Word-, PowerPoint-, Excel-, PDF- oder LaTeX-Datei ein Typst-Projekt (Kapitel „Exportieren“).]),
  ([#bouton[Von GitHub klonen…]], [Holt ein Projekt, das auf GitHub liegt (Ihres oder das eines Kollegen), auf Ihren Computer. Tastenkürzel #touche[Strg] + #touche[Umschalt] + #touche[O].]),
  ([#bouton[Git und GitHub verwalten…]], [Den Verlauf eines Projekts bereinigen, trennen oder löschen und Ihre GitHub-Repositorys ansehen.]),
  ([#bouton[⋯]], [Seltenere Aktionen: einen Ordner anheften, ohne ihn zu öffnen, die Liste der letzten Projekte leeren (Ihre Ordner bleiben unberührt).]),
  ([GitHub-Symbol], [Oben rechts: Ihr GitHub-Konto, sein Zustand (angemeldet oder nicht) und der Kontowechsel.]),
)

== Ihre Projekte als Umschläge

Jedes Projekt ist ein *farbiger Umschlag*, der die echte erste Seite seines Dokuments zeigt. Das Datum unter dem Namen sagt,
wann Sie es zuletzt geöffnet haben. Ein Klick öffnet das Projekt.

- *Fahren Sie über* einen Umschlag, um seine Schaltflächen zu sehen: anheften, umbenennen, verschieben, aus der Liste entfernen.
- *Rechtsklick* (oder die Schaltfläche #bouton[⋯] unter dem Umschlag): die *Farbe* des Projekts, öffnen, oben anheften (und ein angeheftetes Projekt um einen Platz verschieben), umbenennen (auf dem Computer und, wenn Sie möchten, auf GitHub), den Ordner verschieben, *Im Explorer anzeigen*, *Von der Startseite entfernen* (der Ordner wird nicht gelöscht) und *Ordner löschen…*.
- Die Schaltflächen rechts von „Meine Projekte“ wechseln zwischen *Umschlägen* und einer kompakteren *Liste*.
- Der Pfeil links von jedem Abschnitt *klappt* ihn zu oder auf.
- Ein Projekt, dessen Ordner auf dem Computer gelöscht wurde, verschwindet von selbst aus der Liste.

=== Die Farbe eines Projekts

Fünf klassische Farben werden angeboten; #bouton[Andere] öffnet eine Farbauswahl, um genau die gewünschte Farbe zu wählen.
Die Farbe dient nur dazu, Ihre Projekte auf einen Blick zu erkennen.

=== Ein ganzes Projekt löschen

Rechtsklick auf ein Projekt → #bouton[Ordner löschen…] (oder das Papierkorb-Symbol). Zur Sicherheit bittet Typhiv Sie,
*den Namen des Ordners abzutippen*. Der Ordner kommt in den *Papierkorb des Computers*: Er wird nie endgültig gelöscht.
Um ihn zurückzuholen, öffnen Sie die Seite *Papierkorb* (links auf der Startseite): Unter *Gelöschte Projekte* legt #bouton[↩ Zurücklegen] den ganzen Ordner an seinen Platz zurück.

#attention[Typhiv weigert sich, ein ganzes Laufwerk, Ihren persönlichen Ordner, den Desktop, die Dokumente oder einen Ordner ohne `.typ`-Datei zu löschen.]

== Angeheftet

Die Projekte (oder Dateien), die Sie am häufigsten benutzen, bleiben oben unter *Angeheftet*. Fahren Sie über ein Projekt und klicken Sie auf 📌,
oder klicken Sie in einem Projekt auf 📌 neben einer Datei. #bouton[Ordner anheften…] heftet einen Ordner an, ohne ihn zu öffnen.

Die beiden kleinen Schaltflächen rechts zeigen die angehefteten Ordner mit ihrer ersten Seite oder als Liste.

== Ein Projekt anlegen

#ecran("images-de/nouveau-projet.jpg", [Das Fenster „Neues Projekt“: links die Vorlage; rechts Vorschau des Umschlags, Name, Farbe und Speicherort.], largeur: 88%)

#etapes(
  [Wählen Sie eine *Vorlage*: Leeres Projekt, Bericht, Brief, Semesterarbeit, Laborbericht, Lebenslauf, Sitzungsprotokoll, Präsentation, Demo-Präsentation…
   Vorlagen mit dem Hinweis *Enthalten* funktionieren ohne Internet; ihr Beispieltext steht in der Sprache der App.],
  [Geben Sie dem Projekt einen *Namen*. Die Vorschau des Umschlags passt sich an.],
  [Wählen Sie eine *Farbe* und den *Speicherort* (den Ordner, in dem das Projekt angelegt wird; #bouton[…] wählt einen anderen).],
  [#bouton[Erstellen]. Das Projekt öffnet sich sofort.],
)

== Vorlagen

#tableau(titres: ([Abschnitt], [Was er enthält]),
  ([Enthaltene Vorlagen], [Bericht, Semesterarbeit, Laborbericht, Lebenslauf, Sitzungsprotokoll, Präsentation, Brief: mit Typhiv geliefert, ohne Internet. *Demo-Präsentation* zeigt jede Funktion auf neun Folien, mit einem echten Video: Ersetzen Sie den Text durch Ihren.]),
  ([Offizielle Vorlagen], [Die Vorlagen von *Typst Universe* (dem offiziellen Katalog von Typst), mit Vorschau der ersten Seite. Für das erste Herunterladen braucht es Internet.]),
  ([Meine Vorlagen], [Ihre eigenen Projekte, als Vorlagen gespeichert (in einem Projekt: #bouton[Werkzeuge] → *Als Vorlage speichern…*). Sie können sie umbenennen, bearbeiten und duplizieren.]),
  ([Team-Vorlagen], [In einem GitHub-Team werden die gemeinsamen Vorlagen zuerst angeboten (siehe Kapitel über Teams).]),
)

#savoir[In den Einstellungen können Sie auch GitHub-Repositorys mit Vorlagen hinzufügen (eines pro Zeile, „Besitzer/Repository“).]

== Die linke Leiste der Startseite

#tableau(titres: ([Symbol], [Aufgabe]),
  ([Startseite], [Die Startseite.]),
  ([Kontakte], [Ihr Adressbuch: ein Spitzname für jeden GitHub-Benutzernamen. Die Spitznamen erscheinen überall (Mitglieder, Verlauf, Diskussionen) und dienen dazu, jemanden mit „@“ zu erwähnen.]),
  ([Papierkorb], [Vollständig gelöschte Projekte sowie gelöschte Dateien und Ordner Ihrer letzten und angehefteten Projekte. Ein Klick legt sie zurück. Die Administratoren eines Teams finden dort auch dessen gelöschte Projekte und Unterteams.]),
  ([Snippets], [Ihre fertigen Code-Stücke (siehe Kapitel „Schreiben“).]),
  ([🔔 Benachrichtigungen], [Neue Version eines Kollegen, Reservierung, Einladung in ein Team, ein Kommentar an Sie…]),
  ([☾ Design], [Wechselt zwischen dunklem und hellem Design (#touche[Strg] + #touche[Alt] + #touche[T]).]),
  ([⚙ Einstellungen], [Alle Einstellungen (Kapitel „Einstellungen“).]),
  ([? Hilfe], [Die eingebaute Hilfe, dieses Handbuch, das Video und die geführte Tour (#touche[F1]).]),
)

#astuce[Die Symbole der linken Leiste lassen sich *mit der Maus verschieben*: Ziehen Sie sie, um ihre Reihenfolge zu ändern.]

== Eine Datei aus dem Explorer öffnen

Doppelklicken Sie im Windows-Explorer auf eine `.typ`-Datei: Sie öffnet sich in Typhiv. Ist Typhiv schon offen,
öffnet sich die Datei im selben Fenster (Typhiv startet nicht zweimal).
