#import "../outils.typ": *

= Bibliographie et renvois

== Les renvois dans le document

Donnez une *étiquette* à un titre, une figure, un tableau ou une équation, puis citez-la avec `@` :

```typ
= Méthode <methode>
#figure(image("assets/volcan.jpg"), caption: [L'Etna.]) <fig:etna>

Comme le montre la @fig:etna (voir la @methode)…
```

Typst écrit tout seul « Figure 1 », « Section 2 »… et met les numéros à jour. Dans l'éditeur, tapez `@` : la liste de vos étiquettes s'affiche.
#touche[F2] renomme une étiquette partout ; #touche[F12] amène à l'endroit où elle est posée.

== Le panneau Biblio

Le panneau *Bibliographie et références* (#touche[Ctrl] + #touche[Maj] + #touche[B]) montre les *étiquettes* du document et les
*références* de votre bibliographie.

#etapes(
  [#bouton[＋ Ajouter] : collez un *DOI*, une entrée *BibTeX*, ou remplissez les champs (auteur, titre, année…). Typhiv complète le fichier de sources du projet, ou en crée un.],
  [Cliquez sur #bouton[Style des citations…] et choisissez le vôtre : la bibliographie se place toute seule à la fin du document.],
  [Dans le texte, tapez `@` puis choisissez la référence : `@dupont2024`.],
)

== Vos sources

Panneau Biblio → #bouton[Sources…]. C'est la même fenêtre que le glossaire, à l'onglet *Sources*. Toutes les sources de vos fichiers `.bib` sont là, avec leur `@clé` et le nombre de fois où le texte les cite.

- #bouton[＋ Ajouter une source] : choisissez le type (livre, article, site web…) et remplissez les cases, avec *un auteur par ligne* (« Curie, Marie »). Pour un article, collez son *numéro DOI* et cliquez sur #bouton[Remplir] : Typhiv trouve le reste sur internet.
- #bouton[Placer] met la citation là où est le curseur. S'il manque la bibliographie dans le document, elle s'ajoute toute seule.
- Le mot après `@` se change avec #bouton[Modifier] (ou #bouton[F2] sur la citation) : toutes les citations du texte changent avec lui.
- #bouton[Modifier] ne change que ce que vous changez : le reste du fichier ne bouge pas. Une source encore citée n'est pas supprimée.

== Le style des citations

#bouton[Style des citations…] montre tous les styles (APA, IEEE, Chicago, ISO 690…), les plus demandés en premier. À droite, l'aperçu avec *vos* sources.
#bouton[Utiliser ce style] le change dans tout le document. Votre école a son propre style ? Mettez son fichier `.csl` dans le projet : il apparaît dans la liste.

Sans rien choisir, c'est *IEEE* : des numéros entre crochets, `[1]`, dans l'ordre du texte. C'est aussi le réglage du modèle officiel de travail de Bachelor de l'école d'ingénieurs de Sion (HES-SO Valais). Votre professeur a toujours le dernier mot.

== Acronymes, abréviations et glossaire

Panneau Biblio → #bouton[Sources…], puis l'onglet *Acronymes*, *Abréviations* ou *Glossaire*. Ou, dans le texte, #touche[/] puis « acronyme ».

#etapes(
  [#bouton[＋ Ajouter un mot] : la forme courte (HEI), la forme longue (Haute École d'Ingénierie), et une explication si vous voulez.],
  [Dans le texte, tapez `@hei`. La première fois, le lecteur voit « Haute École d'Ingénierie (HEI) », ensuite « HEI ».],
  [Ou cliquez sur #bouton[Placer] : le mot se met au curseur, et l'`#import` en haut du document s'ajoute s'il manque.],
  [Les listes se placent toutes seules à la fin, avec seulement les mots utilisés.],
)

`@hei:pl` écrit le pluriel, `@hei:long` toujours la forme longue. Rien dans votre projet ? Typhiv crée un seul dossier, `references/`, avec vos sources (`refs.bib`), vos acronymes, vos abréviations et votre glossaire, faciles à modifier à la main.
Il cherche d'abord dans tout le projet : ce qui existe déjà reste à sa place, et c'est là que Typhiv le complète.
Pas encore de document ? Il crée `main.typ`. Plusieurs fichiers et aucun `main.typ` ? Il vous demande une fois lequel est votre document principal.

== Avec Zotero

#etapes(
  [Dans Zotero, installez l'extension *Better BibTeX*.],
  [Clic droit sur votre collection → *Exporter la collection…* → format *Better BibTeX*, cochez *Garder à jour*.],
  [Enregistrez le fichier sous le nom `refs.bib` dans le dossier de votre projet.],
)

À chaque source ajoutée dans Zotero, le fichier se met à jour ; Typhiv le relit dès que vous revenez dans sa fenêtre.
Le panneau Biblio montre alors toutes vos clés (`@clé`).

== La carte des renvois

Panneau Biblio → #bouton[Carte des renvois…]. À gauche les parties du texte, à droite les figures, tableaux et formules ; un trait relie ce qui se parle.
En haut, les points à regarder : une figure dont le texte ne parle jamais, une figure sans étiquette, un renvoi qui n'existe pas. Un clic amène au bon endroit.

#savoir[Les figures créées par vos propres fonctions ou par un paquet n'apparaissent pas dans la carte.]

#astuce[Le bouton #bouton[✓ Prêt à rendre ?] (menu Exporter) signale aussi les renvois cassés et les figures sans légende.]
