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

== Sich nicht in die Quere kommen

#tableau(titres: ([Werkzeug], [Wozu es dient]),
  ([✋ „Ich arbeite daran“], [Neben einer Datei: reserviert diese Datei. Ihre Kollegen sehen, dass Sie daran arbeiten.]),
  ([Etiketten], [„Abgegebene Version“, „vom Lehrer gelesen“… an eine Version geheftet und sofort geteilt.]),
  ([🔔 Benachrichtigungen], [Neue Version eines Kollegen, Reservierung, ein Kommentar an Sie. Sie verschwinden, sobald alles synchron ist.]),
  ([Überall umbenennen], [Ändert sowohl den Ordner als auch das Projekt auf GitHub; die Kopien der Kollegen ziehen nach. Nur für den Administrator des Projekts.]),
)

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

=== Werkzeuge für Administratoren

Ein Administrator kann auf der Seite „Teams“ Mitglieder einladen oder entfernen, Unterteams anlegen, umbenennen, verschieben oder löschen
und einem Unterteam Projekte anvertrauen. GitHub fragt nur einmal nach der Zustimmung, bei der ersten Änderung.

#pasteste[Teams, Unterteams, Diskussionen und Administrator-Werkzeuge wurden mit einer Nachbildung von GitHub ausprobiert, noch nicht
  mit dem echten GitHub. Eine Organisation, die fremde Anwendungen einschränkt, verbirgt ihre privaten Repositorys vor Typhiv, bis ein Administrator es erlaubt hat.]
