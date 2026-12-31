#import "../outils.typ": *
#import "../schemas.typ": *

= Versionen (Git)

== Das Prinzip, ohne Fachsprache

#tableau(titres: ([Wort], [Was es bedeutet]),
  ([Version], [Ein *Foto* des Projekts zu einem bestimmten Zeitpunkt, mit einem kurzen Titel („Einleitung fertig“).]),
  ([Verlauf], [Das *Album* aller Versionen. Man kann zu jeder zurückkehren, ohne etwas zu löschen.]),
  ([Senden], [Ihre Versionen auf GitHub ablegen (eine Kopie im Netz).]),
  ([Abrufen], [Die Versionen Ihrer Kollegen auf Ihren Computer holen.]),
  ([Konflikt], [Zwei Personen haben dieselbe Zeile geändert: Typhiv zeigt beide, und Sie wählen.]),
)

All das ist *freiwillig*: Ohne Git und GitHub funktioniert der Rest von Typhiv. Git ist in Typhiv enthalten.

#schema-cycle(([Schreiben], [Foto], [Senden], [Abrufen]), couleurs: "bleu", rayon: 2.6cm, taille: 2.5cm)

== Den Verlauf einschalten

In einem Ordner ohne Verlauf bietet der Bereich *Versionen* #bouton[Verlauf aktivieren (Git)] an. Ein Klick genügt.

#ecran("images-de/panneau-versions.jpg", [Der Bereich „Versionen“ im einfachen Modus, bevor der Verlauf eingeschaltet ist.], largeur: 45%)

== Einfacher und erweiterter Modus

- *Einfach*: Typhiv kümmert sich um alles. Es speichert Versionen und sendet sie *von selbst*. Sie sehen nur das Wesentliche.
- *Erweitert*: Sie entscheiden über jede Version (Titel, Dateien), über das Senden und Abrufen, und Sie sehen den ganzen Verlauf.

#ecran("images-de/panneau-versions-avance.jpg", [Der erweiterte Modus.], largeur: 45%)

== Die üblichen Handgriffe

#tableau(titres: ([Aktion], [Wirkung]),
  ([Version speichern], [Geben Sie einen kurzen Titel ein und klicken Sie: Das Foto ist gemacht.]),
  ([Senden], [Legt Ihre Versionen auf GitHub ab.]),
  ([Abrufen], [Holt die Ihrer Kollegen.]),
  ([Synchronisieren], [Ruft ab und sendet dann, mit einem Klick (in den Einstellungen einzublenden).]),
  ([Vergleichen…], [Zeigt die Unterschiede zwischen zwei Versionen im Text der Dateien.]),
  ([In Bildern vergleichen…], [Zeigt *die Seiten* vorher und nachher nebeneinander: Hinzugefügtes grün, Entferntes rot. Funktioniert auch mit den automatischen Sicherungen, in der Liste „Vorher“ auszuwählen.]),
  ([🕘 Geöffnete Datei], [Der Verlauf *einer einzelnen Datei*, Tag für Tag: was sich von heute unterscheidet, und #bouton[↩ Diese Stelle zurückholen], um einen früheren Text wiederherzustellen, ohne den Rest zu ändern. Funktioniert auch ohne Git, mit den automatischen Sicherungen (*Werkzeuge*).]),
  ([Zu dieser Version zurückkehren], [Stellt einen früheren Stand wieder her, *ohne etwas zu löschen* (es entsteht eine neue Version).]),
)

- Ein kleines Fenster zeigt, was geschieht, wenn Senden oder Abrufen länger dauert.
- Sendet ein Kollege *gleichzeitig* mit Ihnen, holt Typhiv seine Arbeit und sendet Ihre von selbst noch einmal.
- Eine nach einem Stromausfall übrig gebliebene *Sperre* wird automatisch entfernt.
- Die lange Liste der geänderten Dateien lässt sich *einklappen*; Cache-Ordner können mit einem Klick aus den Versionen herausgehalten werden.
- Ein Klick auf eine geänderte Datei zeigt, was sich geändert hat. #bouton[Dorthin →] oder ein Klick auf eine Zeile öffnet die Datei *an dieser Stelle*.

== Konflikte

Wenn zwei Personen dieselbe Zeile geändert haben, öffnet Typhiv eine Ansicht mit *Ihrer Version* und *der Ihres Kollegen*,
mit Erklärungen Schritt für Schritt. Sie wählen die eine, die andere oder eine Mischung aus beiden.

== Automatische Versionen

*Einstellungen → Allgemein → Automatische Versionen*: Typhiv macht alle 5, 15 oder 30 Minuten oder jede Stunde ein Foto,
wenn sich etwas geändert hat. Sie bleiben *auf Ihrem Computer*, bis Sie auf *Senden* klicken.

== Git und GitHub verwalten

#bouton[Git und GitHub verwalten…] (Startseite oder Menü „Ordner“): die Größe der Verläufe sehen und verkleinern, nicht verfolgte Dateien aufräumen,
ein Projekt von GitHub *trennen* (nichts wird gelöscht: Dateien und Versionen bleiben auf dem Computer) oder ein Online-Repository löschen
(nur Ihr eigenes, nach Zustimmung).

#savoir[Der *lokale Modus* (Einstellungen → Allgemein) blendet Git und das Teilen aus, wenn Sie allein arbeiten. Schalten Sie dann die *automatischen Sicherungen* ein:
  alle 10 Minuten; die letzten 20 Kopien des Projekts bleiben auf dem Computer (#bouton[Werkzeuge] → Sicherungen).]
