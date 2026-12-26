// Demo-Präsentation — {{name}}
// Jede Folie zeigt eine Funktion von Typhiv. Behalten Sie, was Sie brauchen, löschen Sie den Rest, schreiben Sie Ihren Text.
// Eine Folie beginnt bei jedem „= Titel“ und endet beim nächsten.
#import "diapo.typ": *
#import "schema/cycle.typ": schema-cycle
#import "video.typ": *
#let accent = rgb("#1f5f8b")
#let hintergrund = rgb("#f4f7fa")

#set document(title: "{{name}}")
#set page(
  paper: "presentation-16-9",
  margin: (x: 2.2cm, top: 1.8cm, bottom: 1.9cm),
  fill: hintergrund,
  footer: context {
    set text(size: 11pt, fill: luma(110))
    [{{name}} #h(1fr) #counter(page).display("1 / 1", both: true)]
  },
)
#set text(font: "Libertinus Serif", size: 22pt, lang: "de")
#set par(leading: 0.7em)
#set list(spacing: 0.8em)
#set enum(spacing: 0.8em)
#show heading.where(level: 1): it => {
  pagebreak(weak: true)
  block(below: 0.8em, text(size: 34pt, weight: "bold", fill: accent, it.body))
}

// ── Titelfolie ──
#page(margin: 2.5cm, fill: accent, footer: none)[
  #set text(fill: white)
  #align(left + horizon)[
    #text(size: 44pt, weight: "bold")[{{name}}]
    #v(0.5em)
    #text(size: 22pt)[Eine Präsentation, die alles zeigt, was möglich ist]
    #v(2em)
    #text(size: 16pt)[#datetime.today().display("[day].[month].[year]")]
  ]
]

= Erste Schritte

+ *F5* drücken: Die Präsentation füllt den Bildschirm
+ Pfeil rechts: weiter, Pfeil links: zurück
+ Taste *P*: die Referentenansicht mit Ihren Notizen und der Zeit
+ *Esc*: zurück hierher, um Ihren Text zu schreiben

#notes[Das ist eine Notiz: Nur Sie sehen sie, in der Referentenansicht (Taste P). Im Code steht sie zwischen \#notes\[ und \].]

#pas-a-pas[
  = Die Punkte erscheinen nacheinander

  - Ein Gedanke nach dem anderen
  #apparait(2)[- Das Publikum hört zu, statt vorauszulesen]
  #apparait(3)[- Pfeil rechts für den nächsten Punkt]

  #notes[Schaltfläche „Schrittweise einblenden“. Die Zahl sagt, bei welchem Schritt der Punkt erscheint.]
]

= Ein Diagramm aus einer Liste

#schema-cycle((
  [Idee],
  [Plan],
  [Versuch],
  [Bilanz],
))

#notes[Schaltfläche „Diagramm“: eine Zeile pro Element, dann die Form wählen (Schritte, Kreislauf, Organigramm, Pyramide…).]

= Ein Video in der Folie

#align(center, video("videos/demo.mp4", apercu: "videos/demo.png", width: 62%))

#align(center)[Taste *K*: starten oder anhalten · *M*: Ton aus]

#notes[Schaltfläche „Video“: eine Datei von Ihrem Computer oder ein YouTube-Link. Im PDF steht ein Bild; während der Präsentation (F5) läuft das Video.]

= Text und Bild nebeneinander

#grid(
  columns: (1fr, 1.2fr),
  gutter: 1.5cm,
  [
    *Wenige Worte*

    - Ein Bild sagt viel
    - Der Text fasst es zusammen
  ],
  image("videos/demo.png", width: 100%),
)

#notes[Ersetzen Sie „videos/demo.png“ durch Ihr Bild: Ziehen Sie es ins Fenster, es kommt in den Ordner assets.]

= Zahlen und eine Formel

#align(center, table(
  columns: 3,
  inset: 10pt,
  stroke: 0.5pt + luma(180),
  fill: (x, y) => if y == 0 { accent.lighten(80%) },
  table.header([*Weg*], [*Dauer*], [*Preis*]),
  [Zug], [2 h 10], [38 €],
  [Bus], [3 h 05], [19 €],
  [Zu Fuß], [6 Tage], [0 €],
))

$ x = (-b plus.minus sqrt(b^2 - 4 a c)) / (2 a) $

#notes[Schaltfläche „Tabelle“: direkt aus Excel einfügen. Schaltfläche „Visuelle Formel“: Bruch, Wurzel, Integral, ganz ohne Code.]

= Während der Präsentation

- *G*: alle Folien auf einen Blick
- *L*: Laserpointer
- *D*: auf die Folie zeichnen
- *B* oder *W*: schwarzer oder weißer Bildschirm

#notes[Ihre Zeichnungen können bleiben: Typhiv fragt beim Beenden danach.]

= Jetzt sind Sie dran!

- Löschen Sie, was Sie nicht brauchen
- Schaltfläche „Folie“ für eine neue
- *Exportieren*: PDF, PowerPoint, Handout oder Web-Präsentation

#notes[Das Handout zeigt zwei Folien pro Blatt oder drei mit Ihren Notizen daneben.]
