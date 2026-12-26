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
  [#bouton[＋ Ajouter] : collez un *DOI*, une entrée *BibTeX*, ou remplissez les champs (auteur, titre, année…). Typhiv crée ou complète le fichier `refs.bib`.],
  [Écrivez une seule fois, à la fin du document : `#bibliography("refs.bib")`.],
  [Dans le texte, tapez `@` puis choisissez la référence : `@dupont2024`.],
)

Typst met en forme la bibliographie dans le style choisi (`style: "apa"`, `"ieee"`, `"chicago-author-date"`…).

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
