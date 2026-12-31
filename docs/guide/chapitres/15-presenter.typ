#import "../outils.typ": *
#import "../schemas.typ": *

= Présenter

Typhiv affiche votre document *en plein écran, page par page*, comme un diaporama. Avec un document au format présentation,
vous avez tout ce qu'il faut : notes, apparition pas à pas, écran du présentateur, stylo, laser.

== Préparer les diapositives

Tout est dans le panneau *Format*, à gauche. La section *Présentation* contient #bouton[Diapositive], #bouton[Note du présentateur]
et #bouton[Apparition pas à pas] ; la section *Insérer* contient #bouton[Schéma], #bouton[Vidéo], #bouton[Formule visuelle] et #bouton[Tableau].
Ce que vous insérez arrive à l'endroit du curseur.

Une présentation a des *pages larges*, une par diapositive. Dans un document ordinaire, #bouton[Thème] et #bouton[Trier les diapos] vous expliquent
comment en faire une.

Le plus simple pour commencer : le modèle *Présentation de démonstration* (nouveau projet). Chaque diapositive y montre une fonction ; gardez celles
qui vous servent.

== Donner un thème

Panneau *Format*, section *Présentation*, bouton #bouton[Thème] : choisissez un thème, l'aperçu montre *votre* présentation avec ses couleurs, sa police et ses titres.
Changez ce que vous voulez (une couleur, la police, le bas de page), puis #bouton[Utiliser ce thème].

#ecran("images/theme.jpg", [Le thème est essayé sur vos diapositives avant d'être posé.])

Les réglages sont dans le petit fichier `theme.typ` du projet, un par ligne : toute la présentation suit. #bouton[Retirer le thème], dans la même fenêtre, rend l'aspect d'avant.
Une couleur écrite à la main dans une diapositive ne change pas.

== Trier, copier et cacher des diapositives

#bouton[Trier les diapos], au même endroit, montre toutes les diapositives en miniature. *Tirez-en une avec la souris* pour la déplacer ;
#bouton[Copier] en ajoute une copie, #bouton[Cacher] la retire de la présentation sans la supprimer : elle reste en gris dans votre texte. Rien ne change avant #bouton[Enregistrer].

#ecran("images/trier.jpg", [Trier les diapositives. Le petit signe entre elles : une transition est choisie.])

Une diapositive qui contient un réglage pour les suivantes (⚙) reste à sa place. Vos annotations gardées suivent le numéro de la page, pas la diapositive.

*Diapositive trop pleine* : quand un texte déborde sur une deuxième page, ou est trop petit pour le fond de la salle, *⚠ diapositive à revoir* s'affiche en bas de la fenêtre.
Cliquez dessus, puis #bouton[Couper en deux]. L'alerte se désactive dans les réglages.

*Transitions* : dans la section *Présentation*, choisissez un effet #bouton[Entre les diapositives] et un autre pour les #bouton[Points qui apparaissent] : *fondu*, *glissement*, *balayage* ou *zoom léger*.
Pour un point qui apparaît, seul ce point bouge. Un petit signe entre les diapositives, dans l'aperçu, rappelle qu'une transition est choisie. Le PDF n'en a pas ; la présentation web, si (les points y apparaissent en fondu ou en balayage).

*Régler une seule diapositive* : dans #bouton[Trier les diapos], cliquez sur le signe entre deux diapositives pour choisir leur transition, ou sur une diapositive pour ouvrir ses réglages.
Chaque point y est écrit avec le moment où il apparaît (*dès le début*, *clic 1*, *clic 2*…) : changez-le, ou choisissez #bouton[Un par un]. Les flèches sous la petite image montrent la diapositive clic par clic.
La transition est écrite au-dessus de la diapositive, dans une ligne que vous pouvez changer à la main : `// transition : fondu, points : balayage`.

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

#pas-a-pas[
  = Trois types d'éruptions
  #notes[Commencer par la photo de l'Etna.]
  - Effusives : la lave coule
  #apparait(2)[- Explosives : cendres et bombes]
  #apparait(3)[- Mixtes : un peu des deux]
]
```

- `#notes[…]` : visible *seulement par vous*, sur l'écran du présentateur. Rien dans le PDF.
- `#pas-a-pas[…]` entoure *toute la diapositive* : tout reste affiché, et chaque `#apparait` s'y ajoute. Un texte écrit autour y entre tout seul.
  Le bouton #bouton[Apparition pas à pas] le fait pour vous, et ajoute un point à la suite à chaque clic.
- `#apparait(2)[…]` : ce morceau n'apparaît qu'à la *2#super[e] étape*. L'aperçu et les exports montrent la diapositive *une seule fois, complète* ;
  les points arrivent un par un quand vous présentez. Un titre écrit au-dessus de `#pas-a-pas` reste affiché aussi.

#ecran("images/presentation-etape.jpg", [La même diapositive, à la première étape.], largeur: 70%)

#savoir[Les présentations faites avec les paquets *touying* ou *polylux* fonctionnent aussi : leurs notes sont lues.]

== L'écran du présentateur

Typhiv devient *votre* écran : vous y voyez ce que le public ne voit pas. Les diapositives s'ouvrent dans une *fenêtre à part*, sans aucun bouton : glissez-la vers l'écran du public, puis double-cliquez dessus pour le plein écran (ou #bouton[⛶ Plein écran]). Quand vous quittez (#bouton[✕ Quitter]), cette fenêtre se ferme : le public voit le fond d'écran, jamais votre code. Fermée par erreur ? La présentation continue, et #bouton[La rouvrir] la ramène.

#ecran("images/presentateur.jpg", [L'écran du présentateur.])

- *Chrono* et *heure* ; *Durée prévue* : le temps restant s'affiche (« reste 0:50 ») et vire à l'orange puis au rouge ; #bouton[Pause], #bouton[Remettre à zéro].
- *Diapositive actuelle* et *suivante*, la position en clair (« Diapositive 1 sur 3 · Encore 4 clics avant la fin »).
- Vos *notes*, en grand : #bouton[A−] #bouton[A+] changent leur taille, #bouton[✎ Modifier] les corrige sur place (le code est mis à jour). Pas encore de note ? Cliquez sur #bouton[＋ Ajouter une note] : Typhiv la range au bon endroit du document, sans rien changer à la diapositive. Ce qui n'est pas enregistré vous est proposé *quand vous quittez la présentation*.
- Boutons *Toutes les diapositives*, *Écran noir*, *Blanc*, #bouton[←] #bouton[→].
- Une *vidéo* de la diapositive tourne aussi ici, sans le son. Lecture, volume, vitesse et avancement agissent sur celle que voit le public ; le son sort de l'ordinateur, par la sortie choisie dans Windows ou macOS.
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

Gardées, les annotations deviennent un *calque*, rangé dans le dossier `annotations` du projet, qui s'ajoute au PDF. S'il a un problème, un message orange vous prévient et le document se fait sans lui. Le bouton #bouton[✏️ Calque] de l'aperçu le montre ou le cache.

== Mettre une vidéo dans une diapositive

Tapez #touche[/] puis *Vidéo*. Choisissez un fichier, ou collez son chemin ou un lien. Typhiv écrit le code et ajoute le fichier `video.typ` au projet :

```typ
#import "video.typ": video

#video("videos/survol.mp4", apercu: "videos/survol.jpg", width: 80%)
```

- *Fichier de l'ordinateur* : MP4 (codage H.264, le plus sûr) ou WebM. Hors du projet, deux choix : *Lier* (le fichier reste où il est) ou *Copier dans le projet*.
- *YouTube et Vimeo* : collez le lien. Il faut internet, et Typhiv demande votre accord une fois par projet.
- *Autre site, ou lien OneDrive* : un bouton ouvre le navigateur.

Le document et le PDF montrent une image. En présentation (#touche[F5]), la vidéo se lance *quand vous le décidez* :

#tableau(titres: ([Touche / bouton], [Effet]),
  ([#touche[K], ou un clic sur l'image], [Lancer ou arrêter la vidéo.]),
  ([#touche[M]], [Couper ou remettre le son.]),
  ([#bouton[⛶]], [Agrandir la vidéo à tout l'écran, puis la remettre à sa place.]),
  ([Écran du présentateur], [Les mêmes commandes, avec le temps écoulé et le temps qui reste.]),
)

La vidéo s'arrête quand vous changez de diapositive. Elle continue d'une étape à l'autre d'un `#pas-a-pas`.

Le chemin peut aussi commencer par `bureau:`, `documents:`, `videos:`, `telechargements:` ou `onedrive:`, par exemple `#video("bureau:Cours/survol.mp4")` : chaque ordinateur le comprend à sa façon. Autres options : `automatique: true`, `boucle: true`, `muet: true`, `debut: 10`, `fin: 25` (en secondes).

#savoir[Avant la première diapositive, Typhiv liste les vidéos à régler : à autoriser, introuvables, ou « en ligne seulement » dans OneDrive. *✓ Prêt à rendre ?* signale aussi celles que vos collègues n'auront pas.]

== Exporter une présentation

Menu *Exporter* : *Polycopié des diapositives* (la dernière étape de chaque diapositive, plusieurs par page) et *Polycopié avec les notes*.
À côté du PDF, Typhiv écrit aussi un fichier `.pdfpc` pour les logiciels de présentation de PDF (pdfpc, Impressive…).

*Présentation web* crée un dossier avec les diapositives et une copie des vidéos. Double-cliquez sur `presentation.html` : il s'ouvre dans un navigateur, sans internet ni Typhiv, même depuis une clé USB. Mêmes touches qu'ici, et #touche[F] pour le plein écran. La taille est annoncée avant ; vos notes n'y sont pas. Une vidéo YouTube y est remplacée par son image et un bouton vers le site.

#pasteste[Jamais essayé avec deux vrais écrans, un écran tactile ni un stylet. Le fichier `.pdfpc` n'a pas été essayé avec le vrai logiciel pdfpc.]
