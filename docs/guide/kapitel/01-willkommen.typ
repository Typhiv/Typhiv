#import "../outils.typ": *
#import "../schemas.typ": *

= Willkommen bei Typhiv

== Typhiv in zwei Sätzen

*Typst* ist eine Sprache, um schöne Dokumente zu schreiben: Berichte, Semesterarbeiten, Lebensläufe, Briefe,
Präsentationen… Sie schreiben Text mit ein paar einfachen Zeichen (`= Titel`, `*fett*`, `- Liste`), und Typst macht daraus ein sauberes PDF.

*Typhiv* ist ein Editor für Typst, den Sie auf Ihrem Computer installieren. Links schreiben Sie, rechts aktualisiert sich das PDF,
fast bei jedem Buchstaben. Alles bleibt in Ihren Ordnern, kostenlos, *auch ohne Internet*. Wenn Sie möchten, dient GitHub dazu,
den Verlauf Ihrer Arbeit aufzubewahren und mit anderen zusammenzuarbeiten.

#ecran("images-de/projet.jpg", [Ein geöffnetes Projekt: links die Dateien, in der Mitte der Code, rechts das PDF.])

== Warum Typhiv?

#table(
  columns: (auto, 1fr, 1fr), inset: 6pt,
  fill: (x, y) => if y == 0 { accent.lighten(85%) },
  table.header([], [*Typhiv*], [*Web-Editor von Typst*]),
  [Preis], [Kostenlos, ohne Grenzen], [Kostenlos mit Grenzen, bezahlte Optionen],
  [Ohne Internet], [Alles funktioniert], [Nicht möglich],
  [Ihre Dateien], [In einem normalen Ordner auf Ihrem Computer], [Auf deren Servern],
  [Zusammenarbeit], [Über GitHub: jeder an seinem Teil, mit Versionen], [Live, gleichzeitig],
  [Sprache], [Französisch, Englisch, Deutsch], [Englisch],
)

Wenn Sie *zu mehreren gleichzeitig auf derselben Seite* schreiben müssen, ist der Web-Editor von Typst besser geeignet.
Typhiv ist dafür gemacht, allein zu arbeiten oder jeder an seinem Teil, ohne vom Internet abhängig zu sein.

== Was Typhiv kann, auf einen Blick

#schema-blocs((
  [Schreiben und PDF sehen],
  [Fehler beheben],
  [Recht#sym.hyph.soft;schreibung],
  [Versionen und GitHub],
  [Teams],
  [KI-Assistent],
  [Präsentieren],
  [Exportieren],
) , colonnes: 4, largeur: 3.6cm, hauteur: 1.6cm)

== Typhiv installieren

=== Unter Windows

#etapes(
  [Öffnen Sie die Seite mit den Versionen: #link("https://github.com/Typhiv/Typhiv/releases/latest")[github.com/Typhiv/Typhiv/releases].
   Laden Sie die Datei herunter, die auf `-setup.exe` endet.],
  [Starten Sie sie. Windows zeigt vielleicht „Der Computer wurde durch Windows geschützt“: Die Anwendung ist nicht mit einem bezahlten Zertifikat signiert.
   Klicken Sie auf *Weitere Informationen* und dann auf *Trotzdem ausführen*.],
  [Typhiv öffnet sich. Beim ersten Start zeigt eine kurze *geführte Tour*, wo sich alles befindet.],
)

#savoir[Typhiv gibt es auch im *Microsoft Store*: Es ist dasselbe Programm. In diesem Fall kommen die Updates über den Store
  statt über die eingebaute Aktualisierung.]

=== Unter Mac und Linux

Die Installationsdateien für Mac (`.dmg`) und Linux (`.AppImage`, `.deb`) sind auf derselben Seite. Auf dem Mac ist die Anwendung
ohne bezahltes Apple-Konto signiert: Beim ersten Start fragt macOS vielleicht nach Ihrer Zustimmung unter
*Systemeinstellungen → Datenschutz & Sicherheit → Dennoch öffnen*.

#pasteste[Typhiv wird jeden Tag unter Windows benutzt. Die Versionen für Mac und Linux werden automatisch gebaut, wurden aber noch wenig ausprobiert:
  Ihre Rückmeldungen sind wertvoll.]

=== Sonst ist nichts zu installieren

Typst (Version 0.15.1), Git und die Wörterbücher für die Rechtschreibung sind in Typhiv *enthalten*.
Sie müssen nichts anderes installieren und auch kein Konto anlegen.

== Ihr erstes Dokument in fünf Minuten

#schema-chevrons(([Neues Projekt], [Schreiben], [Ansehen], [Export]), couleurs: "bleu")

#etapes(
  [Klicken Sie auf der Startseite auf #bouton[Neues Projekt]. Wählen Sie eine Vorlage (zum Beispiel *Bericht*), einen Namen und eine Farbe, dann #bouton[Erstellen].],
  [Das Projekt öffnet sich. Schreiben Sie im Editor in der Mitte. Zum Beispiel: `= Einleitung`, dann einen Satz.],
  [Das PDF rechts aktualisiert sich von selbst. Klicken Sie auf ein Wort im PDF: Der Editor springt an diese Stelle im Code.],
  [Wenn alles fertig ist: #bouton[⬇ Exportieren] → *PDF — speichern unter…*.],
)

#astuce[Drücken Sie jederzeit #touche[F1] für die eingebaute Hilfe und #touche[Strg] + #touche[K], um einen beliebigen Befehl nach seinem Namen zu suchen.]

== Updates

Wenn eine neue Version erscheint, bietet Typhiv sie von selbst an (außer in der Version aus dem Microsoft Store, die der Store aktualisiert).
Nach dem Update fasst ein kleines Fenster die Neuigkeiten in ein paar Sätzen zusammen; Sie finden es
in der Befehlspalette wieder (#touche[Strg] + #touche[K]).

Ihre GitHub-Anmeldung, Ihre Einstellungen und Ihre Projekte bleiben bei Updates erhalten.

#savoir[Typhiv hieß bis zur Version 0.3.9 *Typhive* (mit „e“). Für Ihre Projekte hat sich nichts geändert; wenn Sie das alte Symbol
  an die Taskleiste angeheftet hatten, heften Sie das neue an.]
