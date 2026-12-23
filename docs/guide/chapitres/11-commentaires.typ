#import "../outils.typ": *
#import "../schemas.typ": *

= Commentaires et relecture

== Les commentaires dans le texte

Un commentaire commence par `//` : il est *invisible dans le PDF*. Typhiv en fait un outil de relecture.

```typ
// TODO : vérifier cette date
// @Marie : à reformuler, c'est un peu long
```

Le panneau *Commentaires* (#touche[Ctrl] + #touche[Maj] + #touche[C]) les rassemble, et se met à jour pendant que vous tapez :

- *À traiter* : ceux qui vous visent ; *TODO* : les choses à faire ; *Autres* ; *Tous*.
- Un clic sur un commentaire amène à sa ligne.
- Tapez `// @` pour choisir une personne : vos contacts, les membres de vos équipes et les auteurs du projet.
  Quand Marie reçoit votre version, *sa cloche 🔔 la prévient*. Tout autre « `@mot` » reste un simple commentaire.
- #bouton[Mes pseudos…] : les noms sous lesquels on peut vous citer.
- #bouton[🧹 Nettoyer avant publication…] : retire les commentaires de relecture avant de rendre le document.

== Proposer une correction à un collègue

Vous voulez corriger le texte d'un collègue *sans toucher à son texte* ? Sélectionnez le passage, puis
#bouton[✎ Proposer une correction…] (panneau Commentaires, ou clic droit si l'assistant IA est activé).

#schema-processus(([Vous proposez], [Elle part avec votre version], [L'auteur accepte ou refuse]), couleurs: "vert", largeur: 4.2cm)

L'auteur voit l'ancien texte *en rouge* et le nouveau *en vert*, et décide pour chaque correction. Les propositions voyagent avec les versions Git
(un petit fichier par correction, dans le dossier `.typhive/relecture/` du projet).

#savoir[Tout le monde doit avoir Typhiv 0.5.2 ou plus récent pour voir les propositions.]

== Faire relire le document par l'IA

#bouton[✨ Faire relire le document par l'IA…] (assistant IA activé) : l'IA lit *tout le document*, partie par partie, et signale :

- les phrases incompréhensibles ;
- les passages hors contexte ;
- les soucis de logique ;
- les contradictions.

Chaque remarque apparaît *dès qu'elle est trouvée* : vous pouvez commencer à les lire pendant que l'IA continue.

Elle ne s'occupe *ni de l'orthographe ni du style*. Ses remarques restent sur votre ordinateur ; vous décidez pour chacune, et rien ne change sans *Accepter*.
