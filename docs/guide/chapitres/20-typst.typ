#import "../outils.typ": *

= Petit cours de Typst

Typhiv vous évite beaucoup de code grâce au menu « / » et aux panneaux. Mais quelques bases de Typst rendent tout plus facile.
À gauche : ce que vous tapez. À droite : ce que Typst affiche.

#let exemple(code) = grid(columns: (1fr, 1fr), gutter: 0.8em,
  block(fill: luma(244), inset: 8pt, radius: 3pt, width: 100%, raw(code, lang: "typ", block: true)),
  block(stroke: 0.6pt + luma(200), inset: 8pt, radius: 3pt, width: 100%, eval(code, mode: "markup")),
)

== Le texte

#exemple("Un *mot en gras*, un _mot en italique_.\n\nUne ligne vide fait un nouveau paragraphe.")

Les titres commencent par `=`, un signe par niveau : `= Chapitre`, `== Partie`, `=== Sous-partie`.
Avec `#set heading(numbering: "1.1")`, Typst les numérote tout seul, comme dans ce guide.

== Les listes

#exemple("- une puce\n- une autre\n  - plus loin\n+ premier\n+ deuxième")

== Les réglages du document : `#set`

Le signe `#` fait passer du texte au *code*. `#set` règle une fois pour toutes l'aspect du document, en haut du fichier :

```typ
#set page(paper: "a4", margin: 2cm, numbering: "1")
#set text(font: "Libertinus Serif", size: 11pt, lang: "fr")
#set par(justify: true)
#set heading(numbering: "1.1")
```

== Les formules

Entre `$…$` : collée au texte, ou centrée sur sa ligne si on met des espaces à l'intérieur.

#exemple("L'aire vaut $pi r^2$.\n\n$ x = (-b plus.minus sqrt(b^2 - 4 a c)) / (2 a) $")

#exemple("$ sum_(k=1)^n k = (n(n+1))/2 quad integral_0^1 x dif x = 1/2 $")

#savoir[Pas de barre oblique inverse comme en LaTeX : `alpha` et non `\alpha`, `a/b` et non `\frac{a}{b}`. Typhiv corrige d'un clic les restes de LaTeX.]

== Images, figures et renvois

```typ
#figure(
  image("assets/etna.jpg", width: 70%),
  caption: [L'Etna en éruption.],
) <fig:etna>

Comme le montre la @fig:etna…
```

== Les tableaux

#exemple("#table(\n  columns: 3,\n  [*Nom*], [*Âge*], [*Ville*],\n  [Léa], [21], [Lyon],\n  [Tom], [23], [Lille],\n)")

== Plusieurs fichiers

Un long document se découpe en chapitres : le fichier principal les rassemble.

```typ
#include "chapitres/introduction.typ"
#include "chapitres/methode.typ"
```

`#import "outils.typ": *` reprend les fonctions d'un autre fichier, sans afficher son contenu.

== Vos propres fonctions

#exemple("#let important(corps) = box(\n  fill: yellow, inset: 3pt, corps)\n\nC'est #important[à retenir].")

L'éditeur de Typhiv propose ensuite vos fonctions en tapant, avec leurs paramètres.

== Les paquets

Des centaines de paquets gratuits ajoutent des fonctions (schémas, chimie, partitions, présentations…) :

```typ
#import "@preview/cetz:0.4.2"
```

Typhiv télécharge le paquet la première fois, puis il marche hors ligne. #bouton[Outils] → *Paquets Typst hors ligne* les prépare d'avance.

== Pour aller plus loin

- La documentation officielle de Typst (bouton dans l'aide de Typhiv, ou l'assistant IA avec internet) ;
- *Typst Universe* : le catalogue des paquets et modèles ;
- le *forum* de Typst, où la communauté répond aux questions.

#v(1fr)
#align(center, text(fill: accent, size: 14pt)[Bonne écriture avec Typhiv !])
