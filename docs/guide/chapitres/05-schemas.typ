#import "../outils.typ": *
#import "../schemas.typ": *

= Les schémas (comme les SmartArt)

Typhiv dessine des schémas tout faits, comme les graphiques *SmartArt* de PowerPoint : listes, étapes, cycles,
organigrammes, pyramides, frises… Vous écrivez seulement le texte, une ligne par élément.

== Ouvrir la fenêtre des schémas

Tapez *`/schema`* dans l'éditeur (ou `/smartart`, `/diagramme`, `/organigramme`), puis #touche[Entrée].

#ecran("images/schema.jpg", [La fenêtre « Choisir un schéma » : catégories à gauche, schémas au milieu, aperçu et texte à droite.])

#etapes(
  [À gauche, choisissez une *catégorie* : Liste, Processus, Cycle, Hiérarchie, Relation, Matrice, Pyramide, Chronologie (ou Tous).],
  [Au milieu, cliquez sur un *schéma* : l'aperçu en grand et sa description s'affichent à droite.],
  [Écrivez votre *texte* dans la case : une ligne par élément. L'aperçu suit ce que vous tapez.],
  [Choisissez un jeu de *couleurs* : couleurs vives, bleus, verts, gris ou couleurs chaudes.],
  [#bouton[Insérer le schéma] (ou double-clic sur le schéma).],
)

Typhiv ajoute le code au curseur, et un dossier `schema` au projet. Les signes spéciaux de Typst (`#`, `$`, `*`…) dans votre texte sont protégés automatiquement.

== Changer les couleurs ou un détail

Le dossier `schema` contient un fichier par sorte de schéma utilisée : `cycle.typ`, `pyramide.typ`… Ouvrez-le : ses *couleurs* sont tout en haut,
le *dessin* et ses tailles juste en dessous. Tous les schémas de cette sorte suivent dans le document. `commun.typ` contient ce qu'ils partagent
(boîtes, texte, autres jeux de couleurs). Ces fichiers sont à vous : Typhiv ne les écrase jamais. Pour retrouver l'original, supprimez le fichier et insérez le schéma de nouveau.

== Les 14 schémas

Voici chacun d'eux, dessiné par Typhiv lui-même dans ce guide.

=== Liste

#grid(columns: 2, gutter: 1em,
  [*Blocs de couleur* — des idées sans ordre particulier.
   #schema-blocs(([Idée], [Idée], [Idée], [Idée], [Idée]), largeur: 2.4cm, hauteur: 1.2cm)],
  [*Liste à barres* — bien pour des phrases un peu longues.
   #schema-liste(([Premier point], [Deuxième point], [Troisième point]), largeur: 7cm)],
)

=== Processus

*Étapes avec flèches* — des étapes qui se suivent de gauche à droite.
#schema-processus(([Étape 1], [Étape 2], [Étape 3]))

*Chevrons* — des étapes emboîtées : idéal pour un plan ou un déroulé.
#schema-chevrons(([Avant], [Pendant], [Après]))

*Escalier* — une progression, un niveau qui monte.
#schema-escalier(([Débutant], [Moyen], [Avancé], [Expert]))

=== Cycle

#grid(columns: (1fr, 1fr), gutter: 1em, align: horizon,
  [*Cycle* — des étapes qui reviennent en boucle, dans le sens des aiguilles d'une montre.],
  schema-cycle(([Prévoir], [Faire], [Vérifier], [Corriger]), rayon: 2.6cm, taille: 2.3cm),
)

=== Hiérarchie : l'organigramme

Écrivez la tête sur la première ligne, puis *décalez* les lignes (avec des espaces, ou #touche[Tab] dans la fenêtre) pour mettre une case sous une autre :

#block(breakable: false, grid(columns: (auto, 1fr), gutter: 1.2em, align: horizon,
  raw("Direction\n  Équipe A\n    Personne 1\n    Personne 2\n  Équipe B", block: true),
  schema-organigramme(([Direction], ([Équipe A], ([Personne 1],), ([Personne 2],)), ([Équipe B],))),
))

=== Relation

#grid(columns: 3, gutter: 0.8em, align: bottom,
  [*Autour d'un centre* — la première ligne au centre.
   #schema-radial(([Thème], [A], [B], [C], [D]), rayon: 1.9cm, taille: 1.4cm)],
  [*Cercles qui se chevauchent* — des points communs (Venn).
   #schema-venn(([A], [B], [C]), rayon: 1.5cm)],
  [*Cible* — du général (dehors) au précis (centre).
   #schema-cible(([Général], [Précis], [Cœur]), rayon: 2cm)],
)

=== Matrice et pyramide

#grid(columns: 3, gutter: 0.8em, align: bottom,
  [*Matrice 2 × 2*
   #schema-matrice(([Forces], [Faiblesses], [Opportunités], [Menaces]), taille: 2.5cm)],
  [*Pyramide* — la base porte le reste.
   #schema-pyramide(([Haut], [Milieu], [Base]), largeur: 5cm, hauteur: 1cm)],
  [*Entonnoir* — un tri, une sélection.
   #schema-entonnoir(([Tous], [Intéressés], [Choisis]), largeur: 5cm, hauteur: 1cm)],
)

=== Chronologie

*Frise* — des dates ou des moments sur une ligne, dans l'ordre.
#schema-frise(([1789 : Révolution], [1848 : suffrage universel], [1870 : III#super[e] République], [1914 : Grande Guerre]))

== Bon à savoir

- Les schémas *suivent la taille du texte* de votre document : à 24 pt (présentation), ils sont plus grands qu'à 11 pt.
- Les cases *s'agrandissent* si votre texte est long.
- Un schéma trop large ou trop haut *rétrécit* pour tenir dans la page, en laissant la place d'un titre.
- Vous pouvez changer les réglages dans le code : `couleurs: "vert"`, `largeur: 3cm`, `colonnes: 2`…

#astuce[Le code inséré est simple à relire et à modifier :
```typ
#schema-processus((
  [Étape 1],
  [Étape 2],
), couleurs: "bleu")
```]
