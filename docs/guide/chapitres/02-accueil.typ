#import "../outils.typ": *
#import "../schemas.typ": *

= La page d'accueil

C'est la première page que vous voyez en ouvrant Typhiv, et celle où vous revenez avec le bouton *Accueil* (en haut à gauche).
Elle rassemble vos projets, les modèles et les outils pour en créer de nouveaux.

#ecran("images/accueil.jpg", [La page d'accueil : la barre de recherche, les boutons de création, puis vos projets en couvertures.])

== Les boutons du haut

#tableau(
  ([Rechercher un projet], [Tapez quelques lettres : la liste se réduit aux projets dont le nom correspond, et ceux de *vos équipes* s'affichent dessous (Échap efface la recherche).]),
  ([#bouton[Nouveau projet]], [Crée un projet à partir d'un modèle (voir plus bas).]),
  ([#bouton[Ouvrir un dossier…]], [Ouvre un dossier qui contient déjà des fichiers `.typ` (raccourci #touche[Ctrl] + #touche[O]).]),
  ([#bouton[Importer un document…]], [Transforme un fichier Word, PowerPoint, Excel, PDF ou LaTeX en projet Typst (chapitre « Exporter »).]),
  ([#bouton[Cloner depuis GitHub…]], [Récupère sur votre ordinateur un projet qui est sur GitHub (le vôtre ou celui d'un collègue). Raccourci #touche[Ctrl] + #touche[Maj] + #touche[O].]),
  ([#bouton[Gérer Git et GitHub…]], [Nettoyer, débrancher ou supprimer l'historique d'un projet, voir ses dépôts GitHub.]),
  ([#bouton[⋯]], [Actions plus rares : épingler un dossier sans l'ouvrir, vider la liste des projets récents (vos dossiers ne sont pas touchés).]),
  ([Pastille GitHub], [En haut à droite : votre compte GitHub, son état (connecté ou non) et le changement de compte.]),
)

== Vos projets en couvertures

Chaque projet est une *couverture de couleur* qui montre la vraie première page de son document. La date sous le nom dit
quand vous l'avez ouvert pour la dernière fois. Un clic ouvre le projet.

- *Survolez* une couverture pour faire apparaître ses boutons : épingler, renommer, déplacer, retirer de la liste.
- *Clic droit* (ou le bouton #bouton[⋯] sous la couverture) : la *couleur* du projet, Ouvrir, Épingler en premier (et, pour un projet épinglé, l'avancer ou le reculer d'une place), Renommer… (sur l'ordinateur, et sur GitHub si vous le voulez), Déplacer le dossier…, Montrer dans l'Explorateur, Retirer de l'accueil (le dossier n'est pas supprimé) et Supprimer le dossier….
- Les boutons à droite de « Mes projets » passent de la vue en *couvertures* à la vue en *liste*, plus compacte.
- La flèche à gauche de chaque rubrique la *replie* ou la déplie.
- Un projet dont le dossier a été supprimé de l'ordinateur quitte la liste tout seul.

=== La couleur d'un projet

Cinq couleurs classiques sont proposées ; #bouton[Autre] ouvre un nuancier pour choisir exactement celle que vous voulez.
La couleur sert seulement à reconnaître vos projets d'un coup d'œil.

=== Supprimer un projet entier

Clic droit sur un projet → #bouton[Supprimer le dossier…] (ou l'icône de poubelle). Par sécurité, Typhiv vous demande de
*recopier le nom du dossier*. Le dossier part à la *corbeille de l'ordinateur* : il n'est jamais effacé définitivement.
Pour le récupérer, ouvrez la page *Corbeille* (à gauche sur l'accueil) : sous *Projets supprimés*, #bouton[↩ Remettre] rend tout le dossier à sa place.

#attention[Typhiv refuse de supprimer un disque entier, votre dossier personnel, le Bureau, les Documents, ou un dossier qui ne contient aucun fichier `.typ`.]

== Épinglés

Les projets (ou fichiers) que vous utilisez le plus restent en haut, dans *Épinglés*. Survolez un projet et cliquez sur 📌,
ou cliquez sur 📌 à côté d'un fichier dans un projet. #bouton[Épingler un dossier…] épingle un dossier sans l'ouvrir.
Les deux petits boutons à droite montrent les dossiers épinglés avec leur première page, ou en liste.

== Créer un projet

#ecran("images/nouveau-projet.jpg", [La fenêtre « Nouveau projet » : le modèle à gauche, l'aperçu de la couverture, le nom, la couleur et l'emplacement à droite.], largeur: 88%)

#etapes(
  [Choisissez un *modèle* : Projet vide, Rapport, Lettre, Travail de semestre, Rapport de laboratoire, CV, Compte rendu, Présentation, Présentation de démonstration…
   Les modèles marqués *Inclus* marchent sans internet ; leur texte d'exemple est écrit dans la langue de l'application.],
  [Donnez un *nom* au projet. L'aperçu de la couverture se met à jour.],
  [Choisissez une *couleur*, et l'*emplacement* (le dossier où le projet sera créé ; bouton #bouton[…] pour en choisir un autre).],
  [#bouton[Créer]. Le projet s'ouvre aussitôt.],
)

== Les modèles

#tableau(titres: ([Rubrique], [Ce qu'elle contient]),
  ([Modèles inclus], [Rapport, travail de semestre, rapport de laboratoire, CV, compte rendu, présentation, lettre : livrés avec Typhiv, sans internet. *Présentation de démonstration* montre chaque fonction dans neuf diapositives, avec une vraie vidéo : remplacez le texte par le vôtre.]),
  ([Modèles officiels], [Les modèles de *Typst Universe* (le catalogue officiel de Typst), avec l'aperçu de leur première page. Il faut internet pour les télécharger la première fois.]),
  ([Mes modèles], [Vos propres projets enregistrés comme modèles (dans un projet : #bouton[Outils] → *Enregistrer comme modèle…*). Vous pouvez les renommer, les modifier, les dupliquer.]),
  ([Modèles d'équipe], [Dans une équipe GitHub, les modèles communs sont proposés en premier (voir le chapitre sur les équipes).]),
)

#savoir[Vous pouvez aussi ajouter des dépôts GitHub de modèles (un par ligne, « propriétaire/dépôt ») dans les Réglages.]

== La barre de gauche de l'accueil

#tableau(titres: ([Icône], [Rôle]),
  ([Accueil], [La page d'accueil.]),
  ([Contacts], [Votre carnet d'adresses : un surnom pour chaque identifiant GitHub. Les surnoms s'affichent partout (membres, historique, discussions) et servent à citer quelqu'un avec « @ ».]),
  ([Corbeille], [Les projets supprimés en entier, et les fichiers et dossiers supprimés de vos projets récents et épinglés. Un clic les remet à leur place. Les administrateurs d'une équipe y trouvent aussi ses projets et sous-équipes supprimés.]),
  ([Snippets], [Vos morceaux de code tout prêts (voir le chapitre « Écrire »).]),
  ([🔔 Notifications], [Nouvelle version d'un collègue, réservation, invitation à une équipe, commentaire qui vous vise…]),
  ([☾ Thème], [Passe du thème sombre au thème clair (#touche[Ctrl] + #touche[Alt] + #touche[T]).]),
  ([⚙ Réglages], [Toutes les préférences (chapitre « Réglages »).]),
  ([? Aide], [L'aide intégrée, ce guide, la vidéo et la visite guidée (#touche[F1]).]),
)

#astuce[Les icônes de la barre de gauche se *déplacent à la souris* : glissez-les pour changer leur ordre.]

== Ouvrir un fichier depuis l'Explorateur

Double-cliquez sur un fichier `.typ` dans l'Explorateur de Windows : il s'ouvre dans Typhiv. Si Typhiv est déjà ouvert,
le fichier s'ouvre dans la même fenêtre (Typhiv ne se lance pas deux fois).
