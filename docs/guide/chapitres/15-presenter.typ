#import "../outils.typ": *
#import "../schemas.typ": *

= Présenter

Typhiv affiche votre document *en plein écran, page par page*, comme un diaporama. Avec un document au format présentation,
vous avez tout ce qu'il faut : notes, apparition pas à pas, écran du présentateur, stylo, laser.

== Lancer la présentation

#bouton[▶ Présenter] en haut, ou #touche[F5]. #touche[Échap] arrête.

#ecran("images/presentation.jpg", [La présentation en plein écran, avec les boutons du haut.])

#tableau(titres: ([Touche / geste], [Effet]),
  ([#touche[→] #touche[Espace] / #touche[←]], [Diapositive (ou étape) suivante / précédente.]),
  ([Glisser le doigt], [Suivante / précédente sur un écran tactile.]),
  ([#touche[G]], [*Grille* de toutes les diapositives : un clic pour y aller.]),
  ([#touche[B] / #touche[W]], [Écran *noir* / *blanc* (pour ramener l'attention sur vous).]),
  ([#touche[L]], [*Laser* : un point rouge suit la souris.]),
  ([#touche[D]], [*Dessiner* avec le stylo.]),
  ([#touche[P]], [Ouvrir l'*écran du présentateur*.]),
  ([#touche[Ctrl] + molette, double-clic], [Zoomer sur un détail ; double-clic revient à la page entière.]),
)

#ecran("images/presentation-grille.jpg", [La grille (#touche[G]).], largeur: 70%)

== Préparer ses diapositives

Le menu « / » propose *Note du présentateur* et *Apparition pas à pas*. Il ajoute le fichier `diapo.typ` au projet :

```typ
#import "diapo.typ": *

= Trois types d'éruptions
#notes[Commencer par la photo de l'Etna.]
#pas-a-pas[
  - Effusives : la lave coule
  #apparait(2)[- Explosives : cendres et bombes]
  #apparait(3)[- Mixtes : un peu des deux]
]
```

- `#notes[…]` : visible *seulement par vous*, sur l'écran du présentateur. Rien dans le PDF.
- `#apparait(2)[…]` : ce morceau n'apparaît qu'à la *2#super[e] étape*. Le PDF exporté montre la diapositive complète.

#ecran("images/presentation-etape.jpg", [La même diapositive, à la première étape.], largeur: 70%)

#savoir[Les présentations faites avec les paquets *touying* ou *polylux* fonctionnent aussi : leurs notes sont lues.]

== L'écran du présentateur

Sur un second écran (ou dans une fenêtre à part), vous voyez ce que le public ne voit pas.

#ecran("images/presentateur.jpg", [L'écran du présentateur.])

- *Chrono* et *heure* ; *Durée prévue* : le temps restant s'affiche (« reste 0:50 ») et vire à l'orange puis au rouge ; #bouton[Pause], #bouton[Remettre à zéro].
- *Diapositive actuelle* et *suivante*, la position en clair (« Diapositive 1 sur 3 · Encore 4 clics avant la fin »).
- Vos *notes*, en grand : #bouton[A−] #bouton[A+] changent leur taille, #bouton[✎ Modifier] les corrige sur place (le code est mis à jour). Pas encore de note ? Cliquez sur #bouton[＋ Ajouter une note] : Typhiv la range au bon endroit du document, sans rien changer à la diapositive. Ce qui n'est pas enregistré vous est proposé *quand vous quittez la présentation*.
- Boutons *Toutes les diapositives*, *Écran noir*, *Blanc*, #bouton[←] #bouton[→].
- Les zones se *redimensionnent* en tirant leurs bords ; Typhiv retient votre disposition.

== Annoter pendant la présentation

#bouton[Annoter] ouvre la barre d'outils.

#ecran("images/presentation-annoter.jpg", [La barre d'annotations, en bas de l'écran.])

#tableau(titres: ([Outil], [Usage]),
  ([Laser, stylo, surligneur], [Montrer, écrire, souligner à main levée.]),
  ([Flèche, cadre, formes ★], [Flèches (avec ou sans pointe), cadres, étoile, coche, croix, cercle, cœur.]),
  ([Étiquette], [Un mot, centré sur l'endroit cliqué.]),
  ([Encadré Typst (T)], [Du vrai Typst : formules, listes… Taille de police et largeur réglables ; 🔒 garde le texte à sa taille quand on agrandit l'encadré.]),
  ([Déplacer ✥], [Choisir une annotation, la déplacer, l'agrandir par ses poignées, changer sa couleur.]),
  ([Gomme, Effacer la page], [Enlever une annotation, ou toutes celles de la page.]),
  ([Garder (n)], [Les annotations sont proposées à la conservation en fermant le projet.]),
)

Gardées, les annotations deviennent un *calque* (`annotations.typ`) qui s'ajoute au PDF. Le bouton #bouton[✏️ Calque] de l'aperçu le montre ou le cache.

== Exporter une présentation

Menu *Exporter* : *Polycopié des diapositives* (la dernière étape de chaque diapositive, plusieurs par page) et *Polycopié avec les notes*.
À côté du PDF, Typhiv écrit aussi un fichier `.pdfpc` pour les logiciels de présentation de PDF (pdfpc, Impressive…).

#pasteste[Jamais essayé avec deux vrais écrans, un écran tactile ni un stylet. Le fichier `.pdfpc` n'a pas été essayé avec le vrai logiciel pdfpc.]
