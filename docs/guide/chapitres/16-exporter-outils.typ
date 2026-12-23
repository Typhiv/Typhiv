#import "../outils.typ": *

= Exporter et les outils

== Le menu Exporter

#grid(columns: (42%, 1fr), gutter: 1.2em, align: top,
  ecran("images/menu-exporter.jpg", [Le menu Exporter.]),
  [
    #tableau(titres: ([Choix], [Résultat]),
      ([✓ Prêt à rendre ?], [Vérifie le document avant de l'exporter (voir plus bas).]),
      ([PDF — enregistrer sous…], [Le PDF où vous voulez.]),
      ([PDF — dossier build/], [Le PDF dans le dossier `build/` du projet, sans question.]),
      ([PDF/A], [Un PDF pour l'archivage (exigé par certaines écoles et administrations).]),
      ([Images PNG / SVG], [Une image par page.]),
      ([Polycopiés], [Pour les présentations (chapitre précédent).]),
    )
  ],
)

#astuce[#touche[Ctrl] + #touche[Maj] + #touche[E] refait le *dernier export* (même format, même endroit), sans aucune question.]

== Prêt à rendre ?

Avant de rendre un devoir ou d'envoyer un rapport, cette vérification passe en revue le document :

#ecran("images/pret.png", [La fenêtre « Prêt à rendre ? ».], largeur: 80%)

- *Erreurs de compilation* ;
- *Références introuvables* (`@fig:…` qui ne mène nulle part) ;
- *Choses encore à faire* : les `TODO` oubliés ;
- *Passages surlignés* restés dans le texte ;
- *Figures sans légende* ;
- *Versions de langue vides* (un document en plusieurs langues dont une partie n'est pas écrite).

Un clic sur une ligne amène à l'endroit concerné.

== Le menu Outils

#ecran("images/menu-outils.jpg", [La fenêtre Outils.], largeur: 85%)

#tableau(titres: ([Outil], [À quoi il sert]),
  ([Archive zip], [Tout le projet en un fichier `.zip` (avec ou sans l'historique Git), pour l'envoyer par mail. Et l'inverse : importer un zip.]),
  ([Modèle de projet], [*Enregistrer comme modèle…* pour repartir de ce projet ; *Gérer mes modèles…*]),
  ([Paquets Typst hors ligne], [Télécharger d'avance les paquets utilisés par le projet (avant un voyage). Si tout est déjà là, Typhiv le dit.]),
  ([Sauvegardes], [Les 20 dernières copies automatiques du projet ; #bouton[Sauvegarder maintenant] ; remettre une copie.]),
  ([Vérifier les fichiers], [Fichiers introuvables, fichiers « probablement utilisés », fichiers que rien n'utilise ; aperçu de chacun, suppression d'une sélection.]),
  ([Alléger les grosses images], [Copies réduites (1600 pixels au plus) dans `images-reduites/`, sans toucher aux originaux.]),
  ([Polices disponibles], [La liste des polices utilisables. Déposez des `.ttf` / `.otf` dans le dossier `fonts/` du projet pour en ajouter.]),
)
