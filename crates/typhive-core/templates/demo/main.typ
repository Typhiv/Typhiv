// Présentation de démonstration — {{name}}
// Chaque diapositive montre une fonction de Typhiv. Gardez celles qui vous servent, effacez les autres, écrivez votre texte.
// Une diapositive commence à chaque « = Titre » et finit au suivant.
#import "diapo.typ": *
#import "schema/cycle.typ": schema-cycle
#import "video.typ": *
#let accent = rgb("#1f5f8b")
#let fond = rgb("#f4f7fa")

#set document(title: "{{name}}")
#set page(
  paper: "presentation-16-9",
  margin: (x: 2.2cm, top: 1.8cm, bottom: 1.9cm),
  fill: fond,
  footer: context {
    set text(size: 11pt, fill: luma(110))
    [{{name}} #h(1fr) #counter(page).display("1 / 1", both: true)]
  },
)
#set text(font: "Libertinus Serif", size: 22pt, lang: "fr")
#set par(leading: 0.7em)
#set list(spacing: 0.8em)
#set enum(spacing: 0.8em)
#show heading.where(level: 1): it => {
  pagebreak(weak: true)
  block(below: 0.8em, text(size: 34pt, weight: "bold", fill: accent, it.body))
}

// ── Diapositive de titre ──
#page(margin: 2.5cm, fill: accent, footer: none)[
  #set text(fill: white)
  #align(left + horizon)[
    #text(size: 44pt, weight: "bold")[{{name}}]
    #v(0.5em)
    #text(size: 22pt)[Une présentation qui montre tout ce que vous pouvez faire]
    #v(2em)
    #text(size: 16pt)[#datetime.today().display("[day]/[month]/[year]")]
  ]
]

= Pour commencer

+ Appuyez sur *F5* : la présentation passe en plein écran
+ Flèche droite pour avancer, flèche gauche pour revenir
+ Touche *P* : l'écran du présentateur, avec vos notes et le temps
+ *Échap* pour revenir ici et écrire votre texte

#notes[Ceci est une note : vous seul la voyez, sur l'écran du présentateur (touche P). Dans le code, elle s'écrit entre \#notes\[ et \].]

#pas-a-pas[
  = Les points arrivent un par un

  - Une idée à la fois
  #apparait(2)[- Le public écoute, il ne lit pas d'avance]
  #apparait(3)[- Flèche droite pour le point suivant]

  #notes[Bouton « Apparition pas à pas ». Le chiffre dit à quelle étape le point apparaît.]
]

= Un schéma à partir d'une liste

#schema-cycle((
  [Idée],
  [Plan],
  [Essai],
  [Bilan],
))

#notes[Bouton « Schéma » : tapez une ligne par élément, choisissez la forme (étapes, cycle, organigramme, pyramide…).]

= Une vidéo dans la diapositive

#align(center, video("videos/demo.mp4", apercu: "videos/demo.png", width: 62%))

#align(center)[Touche *K* : lancer ou arrêter · *M* : couper le son]

#notes[Bouton « Vidéo » : un fichier de votre ordinateur ou un lien YouTube. Dans le PDF, on voit une image ; pendant la présentation (F5), la vidéo se lance.]

= Texte et image côte à côte

#grid(
  columns: (1fr, 1.2fr),
  gutter: 1.5cm,
  [
    *Peu de mots*

    - Une image dit beaucoup
    - Le texte la résume
  ],
  image("videos/demo.png", width: 100%),
)

#notes[Remplacez « videos/demo.png » par votre image : glissez-la dans la fenêtre, elle va dans le dossier assets.]

= Des chiffres et une formule

#align(center, table(
  columns: 3,
  inset: 10pt,
  stroke: 0.5pt + luma(180),
  fill: (x, y) => if y == 0 { accent.lighten(80%) },
  table.header([*Trajet*], [*Durée*], [*Prix*]),
  [Train], [2 h 10], [38 €],
  [Bus], [3 h 05], [19 €],
  [À pied], [6 jours], [0 €],
))

$ x = (-b plus.minus sqrt(b^2 - 4 a c)) / (2 a) $

#notes[Bouton « Tableau » : collez directement depuis Excel. Bouton « Formule visuelle » : fraction, racine, intégrale, sans connaître le code.]

= Pendant la présentation

- *G* : toutes les diapositives d'un coup
- *L* : pointeur laser
- *D* : dessiner sur la diapositive
- *B* ou *W* : écran noir ou blanc

#notes[Ce que vous dessinez peut être gardé : Typhiv vous le demande en quittant.]

= À vous !

- Effacez ce qui ne sert pas, gardez le reste
- Bouton « Diapositive » pour en ajouter une
- *Exporter* : PDF, PowerPoint, polycopié ou présentation web

#notes[Le polycopié met deux diapositives par feuille, ou trois avec vos notes à côté.]
