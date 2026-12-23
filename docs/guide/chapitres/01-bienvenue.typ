#import "../outils.typ": *
#import "../schemas.typ": *

= Bienvenue dans Typhiv

== Typhiv en deux phrases

*Typst* est un langage pour écrire de beaux documents : rapports, travaux de semestre, CV, lettres,
présentations… On écrit du texte avec quelques signes simples (`= Titre`, `*gras*`, `- liste`), et Typst en fait un PDF soigné.

*Typhiv* est un éditeur pour Typst qui s'installe sur votre ordinateur. Vous écrivez à gauche, le PDF se met à jour à droite,
presque à chaque lettre. Tout reste dans vos dossiers, gratuitement, *même sans internet*. GitHub sert, si vous le voulez,
à garder l'historique de votre travail et à travailler à plusieurs.

#ecran("images/projet.jpg", [Un projet ouvert : les fichiers à gauche, le code au milieu, le PDF à droite.])

== Pourquoi Typhiv ?

#table(
  columns: (auto, 1fr, 1fr), inset: 6pt,
  fill: (x, y) => if y == 0 { accent.lighten(85%) },
  table.header([], [*Typhiv*], [*Éditeur web de Typst*]),
  [Prix], [Gratuit, sans limite], [Gratuit avec limites, options payantes],
  [Sans internet], [Tout fonctionne], [Impossible],
  [Vos fichiers], [Dans un dossier normal de votre ordinateur], [Sur leurs serveurs],
  [À plusieurs], [Par GitHub : chacun sa partie, avec des versions], [En direct, en même temps],
  [Langue], [Français, anglais, allemand], [Anglais],
)

Si vous devez écrire *à plusieurs en même temps sur la même page*, l'éditeur web de Typst reste plus adapté.
Typhiv est fait pour travailler seul, ou chacun sur sa partie, sans dépendre d'internet.

== Ce que Typhiv sait faire, en un coup d'œil

#schema-blocs((
  [Écrire et voir le PDF],
  [Corriger les erreurs],
  [Orthographe],
  [Versions et GitHub],
  [Équipes],
  [Assistant IA],
  [Présenter],
  [Exporter],
) , colonnes: 4, largeur: 3.6cm, hauteur: 1.6cm)

== Installer Typhiv

=== Sous Windows

#etapes(
  [Allez sur la page des versions : #link("https://github.com/Typhiv/Typhiv/releases/latest")[github.com/Typhiv/Typhiv/releases].
   Téléchargez le fichier qui finit par `-setup.exe`.],
  [Lancez-le. Windows peut afficher « Windows a protégé votre ordinateur » : l'application n'est pas signée par un certificat payant.
   Cliquez sur *Informations complémentaires*, puis *Exécuter quand même*.],
  [Typhiv s'ouvre. Au premier lancement, une courte *visite guidée* montre où se trouve chaque chose.],
)

#savoir[Typhiv existe aussi dans le *Microsoft Store* : c'est le même programme. Dans ce cas, les mises à jour passent par le Store
  au lieu de la mise à jour intégrée.]

=== Sous Mac et Linux

Les installateurs Mac (`.dmg`) et Linux (`.AppImage`, `.deb`) sont sur la même page. Sur Mac, l'application est signée
sans compte Apple payant : au premier lancement, macOS peut demander votre accord dans
*Réglages Système → Confidentialité et sécurité → Ouvrir quand même*.

#pasteste[Typhiv est utilisé tous les jours sous Windows. Les versions Mac et Linux sont construites automatiquement mais encore peu essayées :
  vos retours sont précieux.]

=== Rien d'autre à installer

Typst (version 0.15.1), Git et les dictionnaires d'orthographe sont *inclus* dans Typhiv.
Vous n'avez pas besoin d'installer autre chose, ni de créer un compte.

== Votre premier document en cinq minutes

#schema-chevrons(([Nouveau projet], [Écrire], [Regarder le PDF], [Exporter]), couleurs: "bleu")

#etapes(
  [Sur la page d'accueil, cliquez sur #bouton[Nouveau projet]. Choisissez un modèle (par exemple *Rapport*), un nom et une couleur, puis #bouton[Créer].],
  [Le projet s'ouvre. Écrivez dans l'éditeur, au milieu. Par exemple : `= Introduction`, puis une phrase.],
  [Le PDF, à droite, se met à jour tout seul. Cliquez sur un mot du PDF : l'éditeur saute à l'endroit du code.],
  [Quand c'est prêt, #bouton[⬇ Exporter] → *PDF — enregistrer sous…*.],
)

#astuce[Appuyez sur #touche[F1] à tout moment pour l'aide intégrée, et sur #touche[Ctrl] + #touche[K] pour chercher n'importe quelle commande par son nom.]

== Les mises à jour

Quand une nouvelle version est publiée, Typhiv la propose tout seul (sauf la version du Microsoft Store, mise à jour par le Store).
Après la mise à jour, une petite fenêtre *« Quoi de neuf »* résume les nouveautés en quelques phrases ; vous la retrouvez
dans la palette de commandes (#touche[Ctrl] + #touche[K], « Quoi de neuf ? »).

Votre connexion GitHub, vos réglages et vos projets survivent aux mises à jour.

#savoir[Typhiv s'appelait *Typhive* (avec un « e ») jusqu'à la version 0.3.9. Rien n'a changé pour vos projets ; si vous aviez épinglé
  l'ancienne icône à la barre des tâches, épinglez la nouvelle.]
