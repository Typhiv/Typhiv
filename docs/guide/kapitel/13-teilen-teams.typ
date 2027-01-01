#import "../outils.typ": *
#import "../schemas.typ": *

= Teilen und im Team arbeiten

== Bei GitHub anmelden

#etapes(
  [Bereich *Teilen* → #bouton[Bei GitHub anmelden].],
  [Typhiv zeigt einen *Code mit 8 Zeichen* und kopiert ihn für Sie. Die Seite `github.com/login/device` öffnet sich.],
  [Fügen Sie den Code auf dieser Seite ein und stimmen Sie zu. Fertig.],
)

Typhiv *sieht Ihr Passwort nie*; der Zugang liegt im *gesicherten Schlüsselbund* des Systems (nie in Ihren Projekten).
Standardmäßig hält die Anmeldung *6 Monate* ab der letzten Benutzung (einstellbar: von 1 Tag bis unbegrenzt).

*Mehrere Konten* sind möglich: Wechseln Sie das Konto im Bereich „Teilen“ oder oben rechts auf der Startseite.
Beim Öffnen eines Projekts wechselt Typhiv von selbst zu dem Konto, das es bearbeiten darf.

#savoir[Ohne GitHub-Konto bleibt das Projekt zu 100 % lokal und privat auf Ihrem Computer.]

== Ein Projekt veröffentlichen und Kollegen einladen

#etapes(
  [Bereich *Teilen* → #bouton[Auf GitHub veröffentlichen]. Das Projekt wird auf GitHub angelegt (standardmäßig privat).],
  [Laden Sie Ihre Mitarbeitenden über ihren *GitHub-Benutzernamen* ein. Sie erhalten eine Einladung in ihrer Glocke 🔔.],
  [Alle holen sich das Projekt mit #bouton[Von GitHub klonen…] auf ihrer Startseite.],
)

Der Bereich „Teilen“ zeigt danach, *wer Zugang* zum Projekt hat, und erlaubt es, jemanden einzuladen oder zu entfernen.
Oben steht *Sichtbarkeit des Repositorys*: #bouton[Privat] oder #bouton[Öffentlich]. Ein öffentliches Repository kann jeder lesen, auch seinen Verlauf: Typhiv fragt vorher nach.

== Sich nicht in die Quere kommen

#tableau(titres: ([Werkzeug], [Wozu es dient]),
  ([✋ „Ich arbeite daran“], [Neben einer Datei: reserviert diese Datei. Ihre Kollegen sehen, dass Sie daran arbeiten.]),
  ([Etiketten], [„Abgegebene Version“, „vom Lehrer gelesen“… an eine Version geheftet und sofort geteilt.]),
  ([🔔 Benachrichtigungen], [Neue Version eines Kollegen, Reservierung, ein Kommentar an Sie. Sie verschwinden, sobald alles synchron ist.]),
  ([Überall umbenennen], [Ändert sowohl den Ordner als auch das Projekt auf GitHub; die Kopien der Kollegen ziehen nach. Nur für den Administrator des Projekts.]),
)

*Sie tippen, während Typhiv die Arbeit eines Kollegen abruft?* Ihre Wörter und die anderen werden zusammengeführt. Wurde die Datei, in der Sie
schreiben, im Team *gelöscht*, bleibt Ihr Text daneben erhalten, in einer Datei, deren Name auf `-ma-version` endet.

== Schreibgeschützte Projekte

Wenn GitHub Ihnen nur das *Lesen* eines Projekts erlaubt, öffnet Typhiv es ohne die Bearbeitungswerkzeuge: Sie können die Dateien durchsehen,
kompilieren, das PDF exportieren, den Verlauf ansehen und die neueste Version abrufen. #bouton[Eigene bearbeitbare Kopie erstellen] legt eine eigene, vom Original getrennte Kopie an.

== Die Seite „Teams“

Ein *Team* ist eine „Organisation“ auf GitHub mit ihren *Unterteams*. Die Seite *Teams* (Organigramm-Symbol auf der Startseite) zeigt:

#ecran("images/equipe.png", [Die Seite „Teams“: links das Organigramm; rechts Mitglieder, Projekte und Erinnerungen (Bild auf Französisch).])

- das *Organigramm* der Unterteams (ein Schloss kennzeichnet die, zu denen Sie keinen Zutritt haben);
- die *Mitglieder* mit den Spitznamen aus Ihren Kontakten;
- die *Projekte* jedes Unterteams als Umschläge;
- die *Erinnerungen* (wichtige Termine) und die *Diskussionen*;
- die *Vorlagen* des Teams und jedes Unterteams.

Bei mehreren Organisationen hat jede ihre Karte oben auf der Seite: Nichts wird vermischt.

=== Team-Vorlagen

Jedes Team und Unterteam hat seine Vorlagen. Alle Mitglieder *benutzen* sie (sie werden in „Neues Projekt“ zuerst angeboten);
die *Administratoren* und die Verantwortlichen eines Unterteams verwalten sie. Offline bleiben bereits gesehene Vorlagen benutzbar.

Um eine hinzuzufügen, öffnen Sie ein Projekt des Teams, dann #bouton[Ordner] → *Dieses Projekt ist eine Vorlage…*: Es kommt in die Vorlagen des Teams
(oder eines Unterteams, oder nur in Ihre eigenen: Sie wählen). *Vorlage aktualisieren* im selben Menü sendet die neue Fassung an alle.

Auf der Seite „Teams“ öffnet #bouton[Bearbeiten] die Dateien einer Vorlage im Editor: Das Team behält die alte, bis Sie auf #bouton[Für das Team speichern] klicken.
#bouton[Umbenennen] ändert Namen oder Beschreibung. Ist ein Projekt als Vorlage markiert, aber nicht geteilt, sagt Typhiv es Ihnen.

=== Zugewiesene Erinnerungen

Eine Erinnerung ist *für alle* oder einem Mitglied *zugewiesen*: Wählen Sie den Namen neben dem Datum. Diese Person wird in ihrer Glocke 🔔 benachrichtigt;
das ganze Team sieht die Erinnerung und ihren Stand. Wird sie abgehakt, erfährt es auch die Person, die sie zugewiesen hat.

=== Gemeinsame Dateien

Logo, Literaturverzeichnis oder Farben des Teams liegen *an einem einzigen Ort*. Administratoren (und die Verantwortlichen eines Unterteams)
fügen sie auf der Seite Teams hinzu. In einem Projekt: #bouton[Ordner] → *Gemeinsame Teamdateien…* → #bouton[Zum Projekt hinzufügen].

- Eine *echte Kopie* kommt in den Ordner `communs` des Projekts: Es kompiliert auch offline.
- Das Original ändert sich? Typhiv sagt es beim Öffnen des Projekts und bietet *Aktualisieren* an. Nichts wird ohne Ihre Zustimmung ersetzt.
- Sie hatten die Kopie geändert? Ihre Version bleibt daneben unter dem Namen „… (ma version)“ erhalten.

=== Werkzeuge für Administratoren

Ein Administrator kann auf der Seite „Teams“ Mitglieder einladen oder entfernen, Unterteams anlegen, umbenennen, verschieben oder löschen
und einem Unterteam Projekte anvertrauen. GitHub fragt nur einmal nach der Zustimmung, bei der ersten Änderung.

=== Ein Projekt oder ein Unterteam löschen

Nur die *Administratoren* des Teams können löschen. Fahren Sie mit der Maus über ein Projekt (Seite „Teams“), dann #bouton[🗑]; ein Unterteam öffnen Sie zuerst, dann #bouton[Löschen…].
Typhiv lässt Sie den Namen abtippen.

- Nichts geht sofort verloren: Die Seite *Papierkorb* der Startseite bewahrt es *30 Tage* auf, mit #bouton[↩ Zurücklegen]. Die anderen sehen das Projekt in dieser Zeit nicht mehr.
- Ein Unterteam kommt mit seinen Mitgliedern, zugeteilten Projekten, Erinnerungen und Diskussionen zurück. Seine Projekte werden nie mit ihm gelöscht.
- Nach 30 Tagen wird es gelöscht, sobald ein Administrator diese Seite in Typhiv öffnet. GitHub fragt nur einmal nach der Zustimmung.
- Kopien, die schon auf Computern liegen, bleiben unberührt.

#pasteste[Teams, Unterteams, Diskussionen, zugewiesene Erinnerungen, Prüfungsanfragen, gemeinsame Dateien und Administrator-Werkzeuge wurden mit einer Nachbildung von GitHub ausprobiert, noch nicht
  mit dem echten GitHub. Eine Organisation, die fremde Anwendungen einschränkt, verbirgt ihre privaten Repositorys vor Typhiv, bis ein Administrator es erlaubt hat.]

== Wie weit ist das Projekt?

Jedes Projekt kann ein *Etikett* tragen. Klicken Sie auf #bouton[+ Etikett] auf dem Umschlag (Startseite) oder über der Dateiliste:

#tableau(titres: ([Etikett], [Bedeutung]),
  ([Zu schreiben], [Noch nicht begonnen.]),
  ([Entwurf], [Wird gerade geschrieben.]),
  ([Zu prüfen], [Geschrieben; wartet auf eine Meinung.]),
  ([Fertig], [Nichts mehr zu tun.]),
)

Alle können es ändern oder entfernen. In einem geteilten Projekt sehen es Ihre Kollegen mit der nächsten Version, die Sie senden.

== Um eine Prüfung bitten

#etapes(
  [In einem Teamprojekt: #bouton[Ordner] → *Um Prüfung bitten…*.],
  [Wählen Sie die Person, das Kapitel und, wenn Sie möchten, ein Datum. Typhiv kann zuerst Ihre letzten Änderungen senden.],
  [Ihr Kollege sieht die Anfrage in seiner Glocke. #bouton[Text öffnen] führt zur richtigen Datei, wo er *Korrekturen vorschlägt*.],
  [Er hakt die Anfrage ab: Sie werden benachrichtigt. Sie nehmen jede Korrektur im Bereich Kommentare an oder lehnen sie ab.],
)
