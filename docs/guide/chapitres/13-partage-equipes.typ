#import "../outils.typ": *
#import "../schemas.typ": *

= Partager et travailler en équipe

== Se connecter à GitHub

#etapes(
  [Panneau *Partage* → #bouton[Se connecter à GitHub].],
  [Typhiv affiche un *code de 8 caractères* et le copie pour vous. La page `github.com/login/device` s'ouvre.],
  [Collez le code sur cette page et acceptez. C'est fini.],
)

Votre *mot de passe n'est jamais vu* par Typhiv ; l'accès est gardé dans le *trousseau sécurisé* du système (jamais dans vos projets).
Par défaut, la connexion dure *6 mois* depuis votre dernière utilisation (réglable : de 1 jour à sans limite).

*Plusieurs comptes* sont possibles : changez de compte dans le panneau Partage ou en haut à droite de l'accueil.
À l'ouverture d'un projet, Typhiv passe tout seul sur celui de vos comptes qui peut le modifier.

#savoir[Sans compte GitHub, le projet reste 100 % local et privé sur votre ordinateur.]

== Publier un projet et inviter des collègues

#etapes(
  [Panneau *Partage* → #bouton[Publier sur GitHub]. Le projet est créé sur GitHub (privé par défaut).],
  [Invitez vos collaborateurs par leur *nom GitHub*. Ils reçoivent une invitation dans leur cloche 🔔.],
  [Chacun récupère le projet avec #bouton[Cloner depuis GitHub…] sur sa page d'accueil.],
)

Le panneau Partage montre ensuite *qui a accès* au projet, et permet d'inviter ou de retirer quelqu'un.

== Ne pas se marcher dessus

#tableau(titres: ([Outil], [À quoi il sert]),
  ([✋ « Je travaille dessus »], [À côté d'un fichier : réserve ce fichier. Vos collègues voient que vous êtes dessus.]),
  ([Étiquettes], [« version rendue », « relu par le prof »… posées sur une version et partagées tout de suite.]),
  ([🔔 Notifications], [Nouvelle version d'un collègue, réservation, commentaire qui vous vise. Elles disparaissent une fois synchronisé.]),
  ([Renommer partout], [Change à la fois le dossier et le projet sur GitHub ; les copies des collègues suivent. Réservé à l'administrateur du projet.]),
)

== Projets en lecture seule

Si GitHub ne vous laisse que *lire* un projet, Typhiv l'ouvre sans les outils de modification : vous pouvez parcourir les fichiers,
compiler, exporter le PDF, voir l'historique et récupérer la dernière version. #bouton[Faire ma copie modifiable] crée une copie à vous, séparée de l'original.

== La page « Équipes »

Une *équipe* est une « organisation » GitHub, avec ses *sous-équipes*. La page *Équipes* (icône en organigramme sur l'accueil) montre :

#ecran("images/equipe.png", [La page « Équipes » : l'organigramme à gauche ; les membres, projets et rappels à droite.])

- l'*organigramme* des sous-équipes (un cadenas signale celles où vous ne pouvez pas entrer) ;
- les *membres*, avec leurs surnoms de vos contacts ;
- les *projets* de chaque sous-équipe, en couvertures ;
- les *rappels* (dates à ne pas oublier) et les *discussions* ;
- les *modèles* de l'équipe et de chaque sous-équipe.

Avec plusieurs organisations, chacune a sa carte en haut de la page : rien n'est mélangé.

=== Modèles d'équipe

Chaque équipe et sous-équipe a ses modèles. Tous les membres les *utilisent* (ils sont proposés en premier dans « Nouveau projet ») ;
les *administrateurs* et les responsables d'une sous-équipe les gèrent. Hors ligne, les modèles déjà vus restent utilisables.

Pour en ajouter un, ouvrez un projet de l'équipe, puis #bouton[Dossier] → *Ce projet est un modèle…* : il va dans les modèles de l'équipe
(ou d'une sous-équipe, ou seulement dans les vôtres : vous choisissez). *Mettre à jour le modèle*, dans le même menu, envoie la nouvelle version à tous.

=== Outils d'administrateur

Un administrateur peut, depuis la page Équipes : inviter ou retirer des membres ; créer, renommer, déplacer ou supprimer des sous-équipes ;
confier des projets à une sous-équipe. GitHub demande son accord une seule fois, au premier changement.

#pasteste[Les équipes, sous-équipes, discussions et outils d'administrateur ont été essayés contre une imitation de GitHub, pas encore
  contre le vrai GitHub. Une organisation qui restreint les applications tierces cache ses dépôts privés à Typhiv tant qu'un administrateur ne l'a pas autorisé.]
