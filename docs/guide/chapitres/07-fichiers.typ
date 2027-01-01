#import "../outils.typ": *
#import "../schemas.typ": *

= Les fichiers du projet

Un projet Typhiv est un *dossier ordinaire* de votre ordinateur : vous pouvez aussi l'ouvrir avec l'Explorateur, le copier sur une clé, l'envoyer par mail en zip.

#grid(columns: (42%, 1fr), gutter: 1.2em,
  ecran("images/panneau-fichiers.jpg", [Le panneau Fichiers.]),
  [
    == Le panneau Fichiers

    - Les dossiers sont jaunes, chaque fichier a une icône selon son type (texte, image, PDF, données…).
    - La case *Filtrer…* réduit la liste aux noms qui correspondent.
    - L'étiquette *MAIN* marque le *fichier principal* : celui que Typst compile. Les autres y sont rattachés avec `#include` (chapitres) ou `#import` (bibliothèques).
    - Les boutons du haut : nouveau fichier, nouveau dossier, importer des fichiers, ↻ relire le dossier.
    - Un *point rouge* marque un fichier pas encore enregistré, même dans un dossier fermé.
  ],
)

== Les actions au survol d'un fichier

#tableau(titres: ([Icône], [Action]),
  ([★], [En faire le *fichier principal*.]),
  ([⤴], [*Insérer dans le code* l'appel qui convient : `#include "chapitre.typ"`, `image("assets/photo.jpg")`…]),
  ([✎], [*Renommer*. Les `#include` qui le citent sont corrigés.]),
  ([📌], [*Épingler* (il apparaît sur l'accueil).]),
  ([✋], [« *Je travaille dessus* » : prévient vos collègues sur GitHub (chapitre « Partager »).]),
  ([abc], [*Sans orthographe* : ce fichier n'est pas vérifié (annexes de code, citations en langue étrangère).]),
  ([✕], [*Supprimer* : le fichier part à la corbeille de l'ordinateur.]),
)

- *Glisser-déposer* un fichier dans un autre dossier le déplace, et Typhiv corrige les `#include` qui le concernent.
- *Glisser depuis le bureau* : les images et PDF sont copiés dans `assets/`, les `.typ` à la racine.
- Un fichier créé *en dehors* de Typhiv (par exemple une image enregistrée depuis un autre logiciel) apparaît tout seul.
- Un fichier *modifié en dehors* de Typhiv (assistant IA, autre éditeur, synchronisation) est relu tout seul en quelques secondes. Si vous l'aviez aussi changé ici, Typhiv n'écrase rien : il demande quelle version garder, ou garde *les deux*.
- Le dossier `build/` (où vont les PDF exportés) est visible ici, mais ignoré partout ailleurs.

== Ouvrir autre chose que du Typst

Un clic sur une *image* ou un *PDF* l'affiche. Le bouton #bouton[Remplacer…] met un autre fichier à sa place, *sous le même nom* :
votre document continue de marcher. Les fichiers *Markdown*, *BibTeX*, *JSON*, *CSV*… s'ouvrent dans l'éditeur.

Un clic sur un document *Word*, *Excel* ou *PowerPoint* propose de l'ouvrir dans son programme pour le lire et le modifier : enregistrez là-bas, le fichier du projet est à jour. Les documents récents peuvent aussi être convertis en Typst.

== La corbeille

Supprimer un fichier ou un dossier l'envoie dans la *corbeille de l'ordinateur*. Un bouton #bouton[Corbeille] apparaît alors
dans la barre de gauche du projet : il liste ce qui a été supprimé *dans ce projet*, et le remet à sa place d'un clic.
La page *Corbeille* de l'accueil montre la même chose pour tous vos projets récents et épinglés, et au-dessus les *projets supprimés en entier* :
#bouton[↩ Remettre] rend tout le dossier à sa place et à l'accueil.

#attention[Sur Mac, Typhiv ne peut pas lire la corbeille : ouvrez celle de l'ordinateur pour récupérer un fichier ou un projet.]

#savoir[Si la corbeille de l'ordinateur refuse un fichier (disque réseau, clé USB…), Typhiv vous demande avant de le supprimer définitivement.]

== Les fichiers très gros

GitHub refuse les fichiers de plus de 100 Mo. Typhiv les laisse *en dehors des versions* (ils restent sur votre ordinateur) et vous le dit,
au lieu de bloquer l'envoi. Si un envoi est déjà bloqué, #bouton[Réparer l'envoi] le débloque sans toucher à l'ancien historique.

#astuce[#bouton[Outils] → *Alléger les grosses images* crée des copies réduites (1600 pixels au plus) dans `images-reduites/`.
  Vos originaux ne sont jamais modifiés ; pointez vers les copies pour un PDF plus léger.]
