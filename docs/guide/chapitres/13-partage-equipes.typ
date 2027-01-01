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
En haut, *Visibilité du dépôt* : #bouton[Privé] ou #bouton[Public]. Un dépôt public est lisible par tout le monde, historique compris : Typhiv vous le redemande avant.

== Ne pas se marcher dessus

#tableau(titres: ([Outil], [À quoi il sert]),
  ([✋ « Je travaille dessus »], [À côté d'un fichier : réserve ce fichier. Vos collègues voient que vous êtes dessus.]),
  ([Étiquettes], [« version rendue », « relu par le prof »… posées sur une version et partagées tout de suite.]),
  ([🔔 Notifications], [Nouvelle version d'un collègue, réservation, commentaire qui vous vise. Elles disparaissent une fois synchronisé.]),
  ([Renommer partout], [Change à la fois le dossier et le projet sur GitHub ; les copies des collègues suivent. Réservé à l'administrateur du projet.]),
)

*Vous tapez pendant que Typhiv récupère le travail d'un collègue ?* Vos mots et les siens sont réunis. Si votre collègue a *supprimé* le fichier où vous
écriviez, votre texte est gardé à côté, dans un fichier dont le nom finit par `-ma-version`.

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

Sur la page « Équipes », #bouton[Modifier] ouvre les fichiers d'un modèle dans l'éditeur : l'équipe garde l'ancien jusqu'à ce que vous cliquiez sur #bouton[Enregistrer pour l'équipe].
#bouton[Renommer] change son nom ou sa description. Si un projet est marqué comme modèle mais n'est pas partagé, Typhiv vous le dit.

=== Rappels confiés à quelqu'un

Un rappel est *pour tout le monde*, ou *confié* à un membre : choisissez son nom à côté de la date. Cette personne est prévenue dans sa cloche 🔔 ;
toute l'équipe voit le rappel et son état. Quand il est coché, la personne qui l'avait confié est prévenue à son tour.

=== Fichiers communs

Le logo, la bibliographie ou les couleurs de l'équipe sont gardés *à un seul endroit*. Les administrateurs (et les responsables d'une sous-équipe)
les ajoutent sur la page Équipes. Dans un projet : #bouton[Dossier] → *Fichiers communs de l'équipe…* → #bouton[Ajouter au projet].

- Une *vraie copie* est mise dans le dossier `communs` du projet : il compile aussi hors ligne.
- L'original change ? Typhiv vous le dit à l'ouverture du projet et propose *Mettre à jour*. Rien n'est remplacé sans votre accord.
- Vous aviez retouché la copie ? Votre version est gardée à côté, sous le nom « … (ma version) ».

=== Outils d'administrateur

Un administrateur peut, depuis la page Équipes : inviter ou retirer des membres ; créer, renommer, déplacer ou supprimer des sous-équipes ;
confier des projets à une sous-équipe. GitHub demande son accord une seule fois, au premier changement.

=== Supprimer un projet ou une sous-équipe

Seuls les *administrateurs* de l'équipe peuvent supprimer. Passez la souris sur un projet (page Équipes), puis #bouton[🗑] ; pour une sous-équipe, ouvrez-la, puis #bouton[Supprimer…].
Typhiv demande de recopier le nom.

- Rien n'est perdu tout de suite : la page *Corbeille* de l'accueil le garde *30 jours*, avec #bouton[↩ Remettre]. Le projet, lui, n'est plus visible par les autres.
- Une sous-équipe revient avec ses membres, ses projets confiés, ses rappels et ses discussions. Ses projets, eux, ne sont jamais supprimés avec elle.
- Après 30 jours, l'effacement se fait quand un administrateur ouvre Typhiv sur cette page. GitHub demande son accord une seule fois.
- Les copies déjà présentes sur les ordinateurs ne sont pas touchées.

#pasteste[Les équipes, sous-équipes, discussions, rappels confiés, demandes de relecture, fichiers communs et outils d'administrateur ont été essayés contre une imitation de GitHub, pas encore
  contre le vrai GitHub. Une organisation qui restreint les applications tierces cache ses dépôts privés à Typhiv tant qu'un administrateur ne l'a pas autorisé.]

== Où en est le projet ?

Chaque projet peut porter une *étiquette*. Cliquez sur #bouton[+ Étiquette] sur sa couverture (page d'accueil) ou au-dessus de la liste des fichiers :

#tableau(titres: ([Étiquette], [Ce qu'elle veut dire]),
  ([À écrire], [Pas encore commencé.]),
  ([Brouillon], [En cours d'écriture.]),
  ([À relire], [Écrit ; attend l'avis de quelqu'un.]),
  ([Fini], [Plus rien à faire.]),
)

Tout le monde peut la changer ou l'enlever. Dans un projet partagé, vos collègues la voient avec la prochaine version que vous envoyez.

== Demander une relecture

#etapes(
  [Dans un projet d'équipe : #bouton[Dossier] → *Demander une relecture…*.],
  [Choisissez la personne, le chapitre et, si vous voulez, une date. Typhiv peut envoyer d'abord vos dernières modifications.],
  [Votre collègue voit la demande dans sa cloche. #bouton[Ouvrir le texte] l'amène au bon fichier, où il *propose ses corrections*.],
  [Il coche la demande : vous êtes prévenu. Vous acceptez ou refusez chaque correction dans le panneau Commentaires.],
)
