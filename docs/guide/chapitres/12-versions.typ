#import "../outils.typ": *
#import "../schemas.typ": *

= Les versions (Git)

== Le principe, sans jargon

#tableau(titres: ([Mot], [Ce que ça veut dire]),
  ([Version], [Une *photo* du projet à un instant donné, avec un titre court (« introduction terminée »).]),
  ([Historique], [L'*album* de toutes les versions. On peut revenir à n'importe laquelle sans rien effacer.]),
  ([Envoyer], [Déposer vos versions sur GitHub (une copie en ligne).]),
  ([Récupérer], [Ramener sur votre ordinateur les versions de vos collègues.]),
  ([Conflit], [Deux personnes ont modifié la même ligne : Typhiv montre les deux et vous choisissez.]),
)

Tout cela est *facultatif* : sans Git ni GitHub, le reste de Typhiv fonctionne. Git est inclus dans Typhiv.

#schema-cycle(([Écrire], [Photo], [Envoyer], [Récupérer]), couleurs: "bleu", rayon: 2.6cm, taille: 2.3cm)

== Activer l'historique

Dans un dossier sans historique, le panneau *Versions* propose #bouton[Activer l'historique (Git)]. Un clic suffit.

#ecran("images/panneau-versions.jpg", [Le panneau Versions, en mode Simple, avant d'activer l'historique.], largeur: 45%)

== Mode Simple et mode Avancé

- *Simple* : Typhiv s'occupe de tout. Il enregistre des versions et les envoie *tout seul*. Vous ne voyez que l'essentiel.
- *Avancé* : vous décidez de chaque version (titre, fichiers), de l'envoi et de la récupération, et vous voyez tout l'historique.

#ecran("images/panneau-versions-avance.jpg", [Le mode Avancé.], largeur: 45%)

== Les gestes courants

#tableau(titres: ([Bouton], [Effet]),
  ([Enregistrer cette version], [Donnez un titre court, puis cliquez : la photo est prise.]),
  ([Envoyer], [Dépose vos versions sur GitHub.]),
  ([Récupérer], [Ramène celles de vos collègues.]),
  ([Synchroniser], [Récupère puis envoie en un clic (à afficher dans les Réglages).]),
  ([Comparer…], [Montre les différences entre deux versions, dans le texte des fichiers.]),
  ([Comparer en images…], [Montre *les pages* d'avant et d'après côte à côte : ce qui est ajouté en vert, ce qui est enlevé en rouge. Marche aussi avec les sauvegardes automatiques, à choisir dans la liste « Avant ».]),
  ([🕘 Fichier ouvert], [L'historique d'*un seul fichier*, jour par jour : ce qui diffère d'aujourd'hui, et #bouton[↩ Reprendre ce passage] pour remettre un ancien texte sans toucher au reste. Marche aussi sans Git, avec les sauvegardes automatiques (*Outils*).]),
  ([Revenir à cette version], [Restaure un état précédent *sans rien effacer* (une nouvelle version est créée).]),
)

- Une fenêtre *« Git travaille… »* montre ce qui se passe quand un envoi ou une récupération dure.
- Si un collègue envoie *en même temps* que vous, Typhiv récupère son travail et renvoie le vôtre tout seul.
- Un *verrou* oublié après une coupure de courant est enlevé automatiquement.
- La longue liste des fichiers modifiés se *replie* ; les dossiers de cache peuvent être laissés hors des versions en un clic.
- Un clic sur un fichier modifié montre ce qui a changé. #bouton[Aller voir →], ou un clic sur une ligne, ouvre le fichier *à cet endroit*.

== Les conflits

Quand deux personnes ont modifié la même ligne, Typhiv ouvre une vue qui montre *votre version* et *celle de votre collègue*,
avec des explications pas à pas. Vous choisissez l'une, l'autre, ou un mélange des deux.

== Versions automatiques

*Réglages → Général → Versions automatiques* : Typhiv prend une photo toutes les 5, 15 ou 30 minutes, ou toutes les heures,
si quelque chose a changé. Elles restent *sur votre ordinateur* tant que vous ne cliquez pas sur *Envoyer*.

== Gérer Git et GitHub

#bouton[Gérer Git et GitHub…] (accueil ou menu Dossier) : voir la taille des historiques et les alléger, nettoyer les fichiers non suivis,
*débrancher* un projet de GitHub (rien n'est supprimé : fichiers et versions restent sur l'ordinateur), ou supprimer un dépôt en ligne
(le vôtre uniquement, après autorisation).

#savoir[Le *mode local* (Réglages → Général) masque Git et le partage si vous travaillez seul. Activez alors les *sauvegardes automatiques* :
  toutes les 10 minutes, les 20 dernières copies du projet sont gardées sur l'ordinateur (#bouton[Outils] → Sauvegardes).]
