#import "../outils.typ": *

= Les réglages

#touche[Ctrl] + #touche[,] ou la roue dentée en bas à gauche. Les réglages sont rangés en onglets.

#ecran("images/reglages.jpg", [La fenêtre des Réglages, onglet Général.], largeur: 85%)

== Général

#tableau(titres: ([Réglage], [Effet]),
  ([Enregistrement automatique], [Les fichiers s'enregistrent tout seuls pendant que vous tapez.]),
  ([Mode local], [Cache Git et GitHub si vous travaillez seul.]),
  ([Sauvegardes automatiques], [Une copie du projet toutes les 10 minutes ; les 20 dernières sont gardées.]),
  ([Noms sous les icônes], [Affiche ou cache le nom des panneaux dans la barre de gauche.]),
  ([Aide au survol du code], [La documentation de Typst au survol d'une fonction.]),
  ([Menu « / »], [Active le menu d'insertion.]),
  ([Molette en présentation], [Décochée : la molette ne change plus de page en plein écran. #touche[Ctrl] + molette zoome toujours.]),
  ([Versions automatiques], [Non, ou toutes les 5, 15, 30 minutes, toutes les heures (sur l'ordinateur seulement).]),
  ([Rester connecté à GitHub], [De 1 jour à sans limite ; 6 mois par défaut.]),
  ([Modèles GitHub], [Des dépôts de modèles à ajouter (« propriétaire/dépôt », un par ligne), et les modèles officiels de Typhiv.]),
  ([Grammaire en ligne], [LanguageTool, désactivé par défaut (chapitre « Orthographe »).]),
  ([Bouton Synchroniser], [Ajoute « Synchroniser » (récupérer puis envoyer) au panneau Versions.]),
  ([Journal d'erreurs], [Ouvre le fichier à joindre quand vous signalez un problème.]),
)

== Langue et orthographe

Langue de l'application (*français, anglais, allemand*), soulignement des fautes, langue des textes par défaut, correction automatique
des fautes évidentes (désactivée au départ), dictionnaires inclus, et vos *mots ajoutés* pour chaque langue (« Tous mes projets » ou « Ce projet »).

== Raccourcis

Tous les raccourcis se changent : cliquez sur un raccourci et tapez la nouvelle combinaison. #bouton[Tout remettre par défaut] annule tout.
La liste complète est au chapitre « Raccourcis ».

== Assistant IA

Activation, choix du service, clé, modèle, étapes, internet (chapitre « L'assistant IA »).

== Apparence

Thème *sombre* ou *clair* (#touche[Ctrl] + #touche[Alt] + #touche[T], ou la lune en bas à gauche). L'aperçu reste blanc comme le papier.
