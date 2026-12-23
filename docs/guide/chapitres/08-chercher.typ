#import "../outils.typ": *

= Chercher et s'y retrouver

== La recherche dans le projet

Le panneau *Recherche* (#touche[Ctrl] + #touche[Maj] + #touche[F]) cherche un mot dans *tout le projet*, ou seulement dans le fichier ouvert.

- *Tout* / *Projet* / *Fichier ouvert* : où chercher.
- *Aa* : respecter les majuscules.
- Chaque résultat montre la ligne ; un clic y amène. Les occurrences sont surlignées dans l'éditeur.
- Vous pouvez aussi *remplacer* un mot par un autre, partout ou une occurrence à la fois.

== Le plan du document

#grid(columns: (40%, 1fr), gutter: 1.2em,
  ecran("images/panneau-plan.jpg", [Le panneau Plan.]),
  [
    Le panneau *Plan* (#touche[Ctrl] + #touche[Maj] + #touche[P]) liste tous les *titres* du document, fichier par fichier,
    avec le nombre de mots. Un clic ouvre le bon fichier à la bonne ligne.

    Le bouton en haut alterne entre *le document entier* (fichiers inclus compris) et *ce fichier seulement*.
  ],
)

== Aller vite

#tableau(titres: ([Raccourci], [Effet]),
  ([#touche[Ctrl] + #touche[P]], [*Ouverture rapide* : tapez le début d'un nom de fichier, d'un titre ou d'une étiquette.]),
  ([#touche[Ctrl] + #touche[K]], [*Palette* : toutes les commandes, par leur nom.]),
  ([#touche[F12]], [Aller là où une étiquette, une fonction ou un fichier est défini.]),
  ([#touche[F2]], [Renommer une étiquette ou une fonction dans tout le projet.]),
  ([#touche[Ctrl] + #touche[J]], [Montrer dans l'aperçu l'endroit du curseur.]),
)

#ecran("images/ctrl-p.jpg", [L'ouverture rapide (#touche[Ctrl] + #touche[P]).], largeur: 70%)
