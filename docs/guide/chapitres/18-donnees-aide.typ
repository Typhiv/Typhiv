#import "../outils.typ": *

= Vos données, l'aide, les problèmes

== Où sont vos données ?

- Vos projets sont des *dossiers ordinaires*, là où vous les avez créés. Typhiv ne les cache pas ailleurs.
- Les réglages, la liste des projets récents et vos snippets sont sur l'ordinateur, dans le dossier de Typhiv, avec une *copie de secours* si un fichier s'abîme.
- Les clés (GitHub, IA) sont dans le *trousseau sécurisé* du système.
- Le dossier caché `.typhive/` d'un projet contient les corrections proposées et les réglages du projet.

== Ce qui part sur internet (et seulement si vous le voulez)

#table(columns: (auto, 1fr), inset: 5pt, fill: (x, y) => if y == 0 { accent.lighten(85%) },
  table.header([*Quand*], [*Quoi*]),
  [Vous vous connectez à GitHub], [Vos versions, vers *votre* compte GitHub.],
  [Le document utilise un paquet Typst], [Le téléchargement du paquet (une seule fois, ensuite il reste sur l'ordinateur).],
  [Grammaire en ligne activée], [Le texte du document (sans le code), vers LanguageTool.],
  [Assistant IA activé], [Votre question et les fichiers permis, vers le service choisi.],
  [Recherche de mise à jour], [Une demande à GitHub pour savoir s'il existe une nouvelle version.],
)

#savoir[Pas de compte Typhiv, *pas de statistiques*, pas de publicité. Hors ligne, tout le reste fonctionne : écrire, aperçu, export, orthographe, versions locales.]

== L'aide intégrée

#touche[F1] ou *?* en bas à gauche : *Comment ça marche*, par thème (premiers pas, écrire, fichiers, Git et GitHub, équipes, orthographe,
aperçu et export, sans internet, Zotero) et la liste de vos raccourcis. Vous y trouvez aussi :

- #bouton[📖 Ouvrir le guide] : *ce guide*, à lire dans Typhiv sans internet, en français, en anglais ou en allemand. #bouton[⬇ Télécharger le PDF…] l'enregistre où vous voulez ;
- #bouton[🎬 Voir la vidéo (10 min)] : votre navigateur télécharge la vidéo de présentation depuis GitHub (195 Mo, il faut internet) ;
- #bouton[Revoir la visite guidée] ;
- #bouton[Afficher le journal d'erreurs] : le fichier à joindre à un signalement ;
- un bouton pour *écrire au développeur*, avec un mail déjà rempli des informations utiles ;
- le lien vers la *documentation de Typst*.

#savoir[Sous Linux, le guide ne peut pas s'afficher dans Typhiv : téléchargez-le, puis ouvrez-le avec votre lecteur de PDF.]

== En cas de problème

#tableau(titres: ([Problème], [Que faire]),
  ([Le document ne compile plus], [Survolez le soulignement rouge : explication et correction en un clic. L'aperçu garde le dernier rendu valide en attendant.]),
  ([Un fichier ou un projet a disparu], [Bouton *Corbeille* : il y est. Ou #bouton[Outils] → Sauvegardes.]),
  ([Retrouver un ancien texte], [Panneau Versions → historique → *Revenir à cette version* (rien n'est effacé).]),
  ([L'envoi vers GitHub est refusé], [Typhiv explique pourquoi. Un fichier trop gros ? #bouton[Réparer l'envoi].]),
  ([Les dépôts d'une équipe n'apparaissent pas], [L'organisation restreint peut-être les applications : un administrateur doit autoriser Typhiv sur GitHub.]),
  ([Un paquet manque hors ligne], [À la prochaine connexion, #bouton[Outils] → Paquets Typst hors ligne.]),
  ([Autre chose], [Journal d'erreurs + signalement par mail ou sur la page « Issues » du dépôt GitHub de Typhiv.]),
)

== Mises à jour

Typhiv vérifie au démarrage s'il existe une nouvelle version et l'installe en un clic. La fenêtre *Quoi de neuf* présente ensuite les nouveautés.
Version du *Microsoft Store* : c'est le Store qui fait les mises à jour.
