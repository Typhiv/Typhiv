#import "../outils.typ": *
#import "../schemas.typ": *

= Écrire

== L'éditeur

L'éditeur, au milieu, contient le code Typst. Chaque fichier ouvert a son onglet en haut ; #touche[Ctrl] + #touche[W] ferme l'onglet, et #bouton[Tout fermer], à droite des onglets, les ferme tous après les avoir enregistrés.
Les fichiers sont *enregistrés automatiquement* (réglable) ; #touche[Ctrl] + #touche[S] enregistre tout et recompile aussitôt.
Un *point rouge* sur un onglet (et dans le panneau Fichiers) signale un fichier pas encore enregistré.

#tableau(titres: ([Ce que fait l'éditeur], [Comment s'en servir]),
  ([Couleurs du code], [Les titres, les fonctions, les textes et les formules ont chacun leur couleur : on s'y retrouve plus vite.]),
  ([Propositions en tapant], [Dès les premières lettres, l'éditeur propose les commandes de Typst *et vos propres fonctions* (`#let …`), avec leurs paramètres. #touche[Tab] ou #touche[Entrée] accepte.]),
  ([Bulle des paramètres], [En écrivant une fonction, une bulle montre tous ses paramètres possibles et met en valeur celui que vous remplissez.]),
  ([Aide au survol], [Survolez une fonction de Typst : sa documentation s'affiche (réglable).]),
  ([#touche[F12] ou #touche[Ctrl] + clic], [Aller à l'origine : là où une étiquette, une fonction ou un fichier est défini.]),
  ([#touche[Alt] + #touche[F12]], [Voir ce code *juste sous la ligne*, sans la quitter ; #touche[Échap] le ferme.]),
  ([#touche[F2]], [Renommer partout : une étiquette ou une fonction est renommée dans *tout le projet* d'un coup.]),
  ([#touche[Ctrl] + #touche[B] / #touche[I]], [Gras / italique sur la sélection ; un second appui l'enlève.]),
  ([#touche[Ctrl] + #touche[Alt] + #touche[L]], [Mettre le code au propre (indentation, espaces).]),
  ([Références `@`], [Tapez `@` : l'éditeur propose vos étiquettes (`<fig:volcan>`) et les références de la bibliographie.]),
  ([Zoom], [#touche[Ctrl] + molette agrandit le code ; #touche[Ctrl] + #touche[0] revient à la taille normale.]),
)

== Le menu « / » : tout insérer sans connaître Typst

Tapez *`/`* en début de ligne (ou après une espace) : un menu propose ce que vous pouvez ajouter. Continuez à taper pour filtrer
(`/tab` → Tableau), puis #touche[Entrée].

#ecran("images/menu-slash.jpg", [Le menu « / » dans l'éditeur.], largeur: 85%)

#table(columns: (auto, 1fr), inset: 5pt, fill: (x, y) => if y == 0 { accent.lighten(85%) },
  table.header([*Commande*], [*Ce qu'elle ajoute*]),
  [Titre, Sous-titre, Petit titre], [`= Titre`, `== Sous-titre`, `=== Petit titre`],
  [Liste à puces, Liste numérotée], [`- élément`, `+ élément`],
  [Tableau], [La fenêtre des tableaux (voir plus bas)],
  [Image avec légende], [`#figure(image(…), caption: […])`],
  [Formule visuelle], [La fenêtre des formules (voir plus bas)],
  [Formule dans le texte / centrée], [`$x$` dans la phrase, ou `$ x $` sur sa propre ligne],
  [Note de bas de page], [`#footnote[…]`],
  [Citation], [`#quote[…]`],
  [Bloc de code], [Trois accents graves suivis du nom du langage],
  [Lien], [`#link("adresse")[texte]`],
  [Référence à une figure], [`@fig:…`],
  [Encadré], [`#rect[…]`],
  [Deux colonnes], [`#columns(2)[…]`],
  [Saut de page], [`#pagebreak()`],
  [Schéma], [La fenêtre des schémas, comme les SmartArt (chapitre suivant)],
  [Graphique], [Courbes, barres, points ou secteurs depuis Excel (voir plus bas)],
  [Note du présentateur], [`#notes[…]` : visible seulement par vous en présentation],
  [Apparition pas à pas], [`#pas-a-pas` et `#apparait(2)[…]`],
  [Table des matières], [`#outline()`],
)

Sur une ligne vide, un texte gris rappelle ce menu ; il n'est jamais dans le document. Les mêmes éléments sont en boutons dans le panneau #bouton[Format].

#savoir[Le menu « / » et son rappel gris se désactivent dans les Réglages si vous préférez taper vos barres obliques tranquillement.]

== La suite de vos modifications

Faites la même retouche sur deux lignes : un « / » à la fin, du gras, un tiret au début, un mot remplacé… Typhiv propose les suivantes, en vert.
- #bouton[Tab] accepte la proposition et montre la suivante. Si elle est loin, le premier #bouton[Tab] vous y emmène.
- #bouton[Alt] + #bouton[Entrée] les accepte toutes ; un seul #bouton[Ctrl] + #bouton[Z] les annule.
- #bouton[Échap] refuse. Continuer à écrire la fait disparaître aussi.

Tout se passe sur votre ordinateur, sans IA. L'IA peut aussi proposer une suite moins évidente : à activer dans ses réglages, car elle reçoit alors d'elle-même le passage que vous retouchez.

== Les tableaux sans effort

#ecran("images/tableau.jpg", [La fenêtre « Tableau ».], largeur: 92%)

- Remplissez les cases. #bouton[+ Ligne] et #bouton[+ Colonne] agrandissent le tableau ; les ✕ enlèvent une ligne ou une colonne.
- *Collez directement* un tableau copié depuis *Excel*, LibreOffice ou Google Sheets dans une case : tout se remplit d'un coup.
  Vous pouvez aussi coller un tableau d'Excel directement dans l'éditeur.
- #touche[Entrée] passe à la case du dessous ; #touche[Maj] + #touche[Entrée] va à la ligne dans la case.
- Cochez *Première ligne en titre*, *Centrer le texte* ou *Une ligne sur deux grisée* si besoin.
- *Bordures* : toutes les cases, lignes horizontales, titre et bords (comme dans les livres), contour seulement, ou aucune.
- *Colorer* : cliquez dans une case, choisissez « la case choisie », « sa ligne » ou « sa colonne », puis une couleur.
  Sur une couleur foncée, le texte passe en blanc tout seul.
- Une *légende* et une *étiquette* (par exemple `tab:mesures`) permettent d'écrire ensuite « voir `@tab:mesures` ».
- L'*aperçu* montre le vrai résultat pendant que vous tapez, puis #bouton[Insérer le tableau].

== Les graphiques depuis Excel

Menu « / » → *Graphique*, ou le même bouton dans le panneau #bouton[Format].

#ecran("images/graphique.jpg", [La fenêtre « Graphique ».], largeur: 92%)

#etapes(
  [Choisissez un fichier *Excel* ou *CSV*, ou collez un tableau copié.],
  [Cliquez sur un dessin : barres, barres couchées, barres empilées, courbes, points ou secteurs. L'aperçu est le vrai résultat.],
  [Cochez les colonnes à dessiner, ajoutez une légende si vous voulez, puis #bouton[Insérer le graphique].],
)

Les données sont copiées dans le dossier `donnees/` du projet ; votre fichier Excel n'est pas modifié.

*Choisir la zone* : un petit aperçu montre la feuille avec ses lettres et ses numéros. Glissez la souris sur les cellules à prendre, ou tapez les lignes et les colonnes (5 à 40, A à C). Les onglets au-dessus changent de feuille. Si la zone commence sous les noms des colonnes, Typhiv les reprend tout seul. #bouton[⤢ Agrandir] montre la feuille en grand pour choisir plus facilement.

*Proposition de l'IA* : si l'assistant IA est activé, ce bouton envoie le nom des colonnes et les 30 premières lignes à votre service, et montre jusqu'à trois graphiques tout faits. Cliquez sur celui qui vous plaît, puis changez ce que vous voulez.

*Le graphique suit votre fichier* : changez un chiffre dans Excel (ou dans le CSV), enregistrez, et le dessin change en quelques secondes. Cela marche sur l'ordinateur où vous avez choisi le fichier, tant qu'il reste à la même place. Pour arrêter, décochez *Suivre* dans la fenêtre du graphique.

*Barres d'erreur* : une colonne nommée « Écart-type » (ou « SD », « Incertitude »…) est reconnue toute seule. Typhiv peut aussi calculer
la *moyenne et l'écart-type* de mesures répétées, une colonne par mesure, ou mettre la *même marge* partout (0,5 ou 5 %).
Avec des nombres sur l'axe du bas, la *droite de tendance* s'ajoute avec son équation.

*Changer un graphique déjà posé* : mettez le curseur dedans, puis cliquez sur #bouton[Graphique]. Vous retrouvez ses réglages.
#bouton[↻ Relire Excel] met les nouveaux chiffres tout de suite. *Code du graphique* montre le code, que vous pouvez modifier : l'aperçu suit.
#bouton[＋ Graphique à côté] en met deux ou trois dans la même figure, avec les mêmes données ou d'autres.
Le fichier `graphiques.typ` du projet dessine tous les graphiques ; ses couleurs sont tout en haut.

#savoir[Des nombres trop serrés ne sont pas écrits sur le dessin, et au-delà de 10 parts un graphique en secteurs regroupe les plus petites dans « Autres ».]

== Un tableau lié à Excel

Menu « / » → *Tableau lié à Excel*, ou le même bouton dans le panneau #bouton[Format]. Choisissez le fichier, la zone et les colonnes à montrer, un titre et une couleur, puis #bouton[Insérer le tableau].
Quand vous enregistrez le fichier Excel ou CSV, le tableau du document change en quelques secondes. Le code garde un réglage par ligne : couleurs, traits et alignement se changent à la main.

== Les formules en cliquant

#ecran("images/formule.jpg", [La fenêtre « Formule ».], largeur: 92%)

Cliquez sur les boutons pour construire la formule : fractions, racines, puissances, indices, valeur absolue, systèmes,
fonctions par morceaux ; sommes, produits, intégrales, limites, dérivées ; symboles (±, ≤, ∞, →, ∈, ∀…) et lettres grecques.
Une *matrice* se crée en choisissant sa taille et ses parenthèses. Modifiez ensuite les lettres d'exemple (a, b, x…) dans la case du bas,
choisissez *Centrée sur sa ligne* ou *Dans le texte*, puis #bouton[Insérer la formule].
La formule est *dessinée en direct* pendant que vous la construisez ; s'il manque quelque chose, l'erreur s'affiche dessous.

#savoir[Tout ce que ces fenêtres insèrent est vérifié par des tests : le code produit compile toujours.]

== Le panneau « Mise en forme » (Format)

#ecran("images/panneau-format.jpg", [Le panneau « Mise en forme ».], largeur: 36%)

Sélectionnez du texte puis cliquez : *Gras, Italique, Souligné, Barré, Surligné, Exposant, Indice, Couleur, Code* ;
*Titre 1 à 4* ; *Liste à puces, Liste numérotée, Citation, Centrer, Note de bas de page, Ligne de séparation, Saut de page* ;

*Insérer* contient tout ce que propose le menu « / » : lien, tableau, image, vidéo, formules, bloc de code, référence, encadré, deux colonnes,
schéma, table des matières. *Présentation* ajoute une diapositive, une note du présentateur ou une apparition pas à pas.
Laissez la souris sur un bouton : une bulle dit à quoi il sert et comment l'obtenir au clavier.

#bouton[Bloc de texte] ouvre une fenêtre déjà remplie : taille du texte, position, largeur, hauteur, fond, bordure. L'aperçu est votre vraie page :
*tirez dessus* pour déplacer le bloc. Dans le code, chaque réglage a sa ligne et son nom en clair ; changez les chiffres quand vous voulez.

Sans sélection, un exemple est inséré : remplacez-le simplement. En bas, #bouton[Mettre le code au propre].

== Les symboles

Le panneau *Symboles* insère d'un clic : formules toutes prêtes (fraction, racine, somme, intégrale, limite, matrice, accolade, vecteur),
lettres grecques, opérateurs, relations, ensembles et logique (ℕ, ℝ, ∀, ∃…), flèches, physique et unités (°, ℏ, Å, Ω…),
ponctuation (« », —, …, §, €, ✓). Dans du texte, le symbole est entouré de `$…$` tout seul.

== Les snippets : vos morceaux de code tout prêts

Un *snippet* est un morceau de code que vous réutilisez souvent (une figure avec légende, deux colonnes, une page A4…).

#ecran("images/panneau-snippets.jpg", [Le panneau « Snippets », rangé par catégories.], largeur: 42%)

- *Insérer* : bouton #bouton[Insérer], ou tapez son *préfixe* puis #touche[Tab] (`fig` + #touche[Tab] → figure avec légende).
- *Raccourci* : chaque snippet peut avoir sa combinaison de touches (#touche[Ctrl] + #touche[Alt] + #touche[1]…).
- *Champs à remplir* : `$1`, `${2:texte}` ; #touche[Tab] passe au champ suivant (même format que VS Code).
- #bouton[+ Nouveau snippet] en crée un ; ✎ le modifie ; ⇄ le déplace entre « Application » (tous vos projets) et le projet.
- *Catalogue de snippets (GitHub)* : des snippets partagés à importer.

== Images et fichiers

- *Coller une image* (#touche[Ctrl] + #touche[V], par exemple une capture d'écran) : Typhiv propose un nom et un dossier,
  enregistre l'image dans le projet et insère le code de la figure, avec une étiquette pour écrire `@fig:nom`.
  Le code inséré se modifie, et peut devenir votre code par défaut.
- *Glisser des fichiers* depuis le bureau sur le panneau Fichiers : images et PDF vont dans `assets/`, les `.typ` à la racine.
- ⤴ à côté d'un fichier, dans le panneau Fichiers, *insère dans le code* le bon appel (`image(…)`, `include …`).

== Le travail à plusieurs dans le texte

Écrivez `// @Marie : à reformuler` ou `// TODO : vérifier` : c'est un *commentaire*, invisible dans le PDF, qui apparaît dans
le panneau Commentaires (chapitre « Commentaires et relecture »).
