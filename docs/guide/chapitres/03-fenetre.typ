#import "../outils.typ": *
#import "../schemas.typ": *

= La fenêtre d'un projet

Quand un projet est ouvert, la fenêtre se partage en quatre zones.

#ecran("images/projet.jpg", [Les quatre zones d'un projet ouvert.])

#schema-processus(([Barre de gauche], [Panneau], [Éditeur], [Aperçu]), couleurs: "bleu")

#tableau(titres: ([Zone], [À quoi elle sert]),
  ([Barre de gauche], [Une icône par panneau : Fichiers, Recherche, Versions, Snippets, Symboles, Biblio, Commentaires, Orthographe, Plan, Format, Partage, Assistant. Un clic ouvre le panneau, un second le ferme.]),
  ([Panneau], [Le contenu de l'icône choisie. On l'élargit en tirant son bord droit ; #touche[Ctrl] + #touche[Alt] + #touche[B] le cache ou le montre.]),
  ([Éditeur], [Le code Typst, avec un onglet par fichier ouvert.]),
  ([Aperçu], [Le PDF, mis à jour pendant que vous tapez.]),
)

== La barre du haut

#ecran("images/projet-barre.jpg", [La barre du haut, de gauche à droite.])

#tableau(titres: ([Élément], [Rôle]),
  ([📁 Nom du projet], [Rappelle le projet ouvert.]),
  ([#bouton[Fichier principal] / #bouton[Fichier ouvert]], [Ce que l'aperçu montre : le document entier (à partir du fichier principal, marqué *MAIN*), ou seulement le fichier que vous modifiez.]),
  ([→ main.typ], [Le fichier principal actuel.]),
  ([#bouton[Les deux] / #bouton[Code] / #bouton[Aperçu]], [Montrer l'éditeur et l'aperçu côte à côte, ou l'un des deux en grand.]),
  ([#bouton[▶ Présenter]], [Présentation en plein écran (#touche[F5]), voir le chapitre « Présenter ».]),
  ([#bouton[⇢ Aperçu]], [Allumé : l'aperçu suit votre curseur. Éteint : vous regardez ailleurs dans le PDF pendant que vous écrivez.]),
  ([#bouton[⧉]], [L'aperçu dans une *fenêtre séparée*, par exemple sur un deuxième écran.]),
  ([#bouton[⬇ Exporter]], [PDF, PDF/A, images, polycopié, et « Prêt à rendre ? ».]),
  ([#bouton[Outils]], [Archive zip, modèle, paquets hors ligne, sauvegardes, vérification des fichiers, images allégées, polices.]),
  ([#bouton[Dossier ▾]], [Ouvrir un autre dossier, nouveau projet, cloner, renommer, déplacer, dupliquer, fermer.]),
)

== La barre d'état, tout en bas

Elle résume l'état du document en un coup d'œil :

- *✔ Aucune erreur* ou *✗ 2 erreurs* : un clic sur les erreurs amène à la première ;
- *Compilé en 194 ms* : le temps qu'il a fallu à Typst pour refaire le PDF ;
- *49 mots · 5 pages* : la longueur du document ;
- *✓ Enregistré* (ou un point rouge sur les fichiers pas encore enregistrés) ;
- *GitHub : connecté / non connecté*, et la version de Typst utilisée (0.15.1).

#savoir[« Compilation… » n'apparaît que si la mise à jour dure plus d'une demi-seconde : il ne clignote plus à chaque lettre.]

== Le menu « Dossier »

#ecran("images/menu-dossier.jpg", [Le menu « Dossier ».], largeur: 45%)

#tableau(titres: ([Commande], [Ce qu'elle fait]),
  ([Ouvrir un autre dossier…], [Ferme ce projet et en ouvre un autre.]),
  ([Nouveau projet…], [La fenêtre de création, comme sur l'accueil.]),
  ([Cloner depuis GitHub…], [Récupère un projet de GitHub.]),
  ([Renommer le projet…], [Renomme le dossier (et, s'il est sur GitHub, propose de renommer le dépôt).]),
  ([Déplacer le dossier…], [Range le projet ailleurs sur l'ordinateur, sans rien casser.]),
  ([Ouvrir l'emplacement du dossier], [Montre le dossier dans l'Explorateur.]),
  ([Gérer Git et GitHub…], [Nettoyer ou débrancher l'historique.]),
  ([Dupliquer ce projet…], [Une copie complète, sous un autre nom.]),
  ([Ce projet est un modèle…], [Le garde comme point de départ pour d'autres projets.]),
  ([Fermer ce dossier], [Revient à l'accueil.]),
)

== La palette de commandes

#touche[Ctrl] + #touche[K] ouvre la *palette* : tapez ce que vous voulez faire (« exporter », « thème », « réglages »…) et choisissez.
Toutes les commandes de Typhiv y sont, avec leur raccourci s'il existe.

#ecran("images/palette.jpg", [La palette de commandes (#touche[Ctrl] + #touche[K]).], largeur: 70%)

#astuce[#touche[Ctrl] + #touche[P] ouvre la recherche rapide : tapez le début d'un nom de fichier, d'un titre ou d'une étiquette pour y sauter.]

== Deuxième fenêtre et deuxième écran

Le bouton #bouton[⧉] ouvre l'*aperçu seul* dans une autre fenêtre, que vous pouvez placer sur un deuxième écran.
Seule la fenêtre principale compile : la deuxième reçoit les pages toutes prêtes. Fermer la fenêtre principale (ou le projet) ferme aussi la deuxième.

#pasteste[Le travail avec deux vrais écrans n'a pas encore été essayé partout.]
