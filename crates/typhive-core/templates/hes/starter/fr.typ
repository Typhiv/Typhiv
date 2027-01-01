#import "../layout/0_lib.typ": *

= Introduction

Ce modèle démontre les principales fonctionnalités disponibles pour créer un rapport de laboratoire professionnel avec HES-SO.

Les fichiers à modifier pour personnaliser entièrement le modèle sont dans *settings* et *references* :
- *settings/name.typ* : auteurs, professeurs, titre, langue, page de garde ;
- *references/acronymes.typ* et *abreviations.typ* : les acronymes et les abréviations ;
- *references/termes.typ* : les mots à expliquer (glossaire) ;
- *references/refs.bib* : les sources bibliographiques (par exemple exportées depuis Zotero).

== Objectif

L'objectif est d'étudier le comportement des composants électriques en régime alternatif et de valider les résultats avec les théories établies.

== Méthodologie

Nous avons utilisé une approche expérimentale, réalisée à la @hei dans le cadre de la @hesso, combinée à une simulation pour validation théorique.

// 2. UTILITY BOXES

#pagebreak()
= Contenu technique

// Numbering forced for this example (@eq:... references require a numbered equation)
#set math.equation(numbering: "(1)")
== Équations numérotées
La numérotation des équations s'active avec « numbering » dans settings/name.typ (ici elle est forcée pour l'exemple).

La réactance inductive est donnée par :
$ X_L = 2 pi f L $ <eq:reactance>

On peut également exprimer l'impédance totale comme :
$ Z = sqrt(R^2 + X_L^2) $ <eq:impedance>

D'après l'équation @eq:reactance, on constate que la réactance varie linéairement avec la fréquence. En utilisant l'équation @eq:impedance, on peut calculer l'impédance totale du circuit.

*Alignement des équations*
$ s = S_d $

$
  f(x) &= (x + 1)^2 \
       &= x^2 + 2x + 1 \
       &= "Résultat final"
$

$
  & f(x) = x + 2 \
  & g(x) = x^2 + 5x + 6 \
  & "Résultat" = 42
$

== Tables et figures

#figure(
  table(
    columns: (auto, 20%, 1fr, 25%),
    inset: 8pt,
    align: horizon,
    stroke: 0.5pt + luma(150),
    fill: (x, y) => {
      if y == 0 { green.lighten(80%) } else if x == 0 { blue.lighten(80%) } else { none }
    },
    [*Fréquence*], [*Intensité (mA)*], [*Réactance (Ω)*], [*Inductance (mH)*],
    [1 kHz], [267.33], [13.96], [2.2],
    [1.5 kHz], [178.02], [21.46], [2.2],
    [2 kHz], [133.65], [28.92], [2.2],
  ),
  caption: [Mesures de l'inductance de la bobine en fonction de la fréquence],
)

La fréquence de coupure vaut @ca 1 kHz.

#pagebreak()
== Graphiques

Les graphiques permettent de visualiser l'évolution des données expérimentales.

#info-box[Les graphiques sont créés avec la librairie *lilaq*, qui offre une flexibilité maximale pour créer des courbes et des diagrammes scientifiques.]

Voici un exemple de graphique montrant l'évolution de la réactance inductive en fonction de la fréquence :

#show lq.selector(lq.diagram): set text(.9em)
#show: lq.set-tick(outset: 3pt, inset: 0pt)
#show: lq.set-diagram(
  xaxis: (mirror: (ticks: false)),
  yaxis: (mirror: (ticks: false)),
)

#figure(
  lq.diagram(
    lq.plot(
      (1, 1.5, 2),
      (13.96, 21.46, 28.92),
      yerr: 0,
      mark: "o",
      stroke: (dash: "dashed"),
      label: [Réactance],
    ),
    height: 4cm,
    xlabel: [Fréquence (kHz)],
    xlim: (0.5, 2.5),
    ylabel: [Réactance [Ω]],
    ylim: (13, 30),
  ),
  caption: [Réactance inductive en fonction de la fréquence],
) <fig:reactance>

Comme le montre la @fig:reactance, l'évolution de la réactance inductive est linéaire et proportionnelle à la fréquence, conformément à l'équation @eq:reactance.

#pagebreak()
== Photo avec légende

#danger-box[Attention à la qualité des images, si le fichier est trop volumineux lorsque l'on va convertir le code Typst en PDF, cela va créer un fichier PDF ultra lourd. Il est possible de passer après par #link("https://www.ilovepdf.com/fr/compresser_pdf", "I-love PDF") pour réduire la taille du fichier.]

#figure(
  image("/assets/picture/picture_template/logo_photo.png", width: 20%),
  caption: [nom image],
) <fig:cursor_schema1>


#figure(
  grid(
    columns: (1fr, 1fr),
    gutter: 10pt,

    // Left image
    image("/assets/picture/picture_template/logo_photo.png", width: 30%),


    // Right image
    image("/assets/picture/picture_template/logo_photo.png", width: 30%),
  ),
  caption: [comment intégrer 2 images],
) <fig:double_image1>

la fonction \photo permet d'intégrer provisoirement une autre image
#photo(width: 50pt, name: "le nom ")

#pagebreak()
== Code source

La section ici explique comment importer directement du code en faisant :

*Contrôle + C Contrôle V* ou en important seulement des lignes de code

#code([Mon code tapé à la main], ```python
def verifier_moteur():
    vitesse = 100
    if vitesse > 50:
      print("Attention")
      return True
```
)<code:code_c_>


Pour afficher un bloc de code *sans légende ni numéro de figure*, il suffit de remplacer le titre par `none` :

#code(none, ```python
vitesse = 100
print(vitesse)
```
)

#code-file(read("/assets/code/example.py"), [Extrait de mon fichier], start: 1, end: 30, lang: "python")<fig:mon_code>

#code-file(read("/assets/code/example.py"), [Extrait de mon fichier], start: 1, end: 11, lang: "python")<fig:mon_code1>

#pagebreak()
= Exemples de boîtes utilitaires & stabilo

Ce texte contient des éléments #marker(color: yellow)[surbrillances en jaune], #marker(color: rgb("FF6B6B"), opacity: 70%)[en rouge], et #marker(color: green, opacity: 50%)[en vert].

Les boîtes utilitaires vous permettent de mettre en avant des informations importantes.

== Boîte d'information
#info-box[Ceci est une boîte d'information. Elle contient des détails importants et des conseils pratiques.]

== Boîte d'attention
#danger-box[Attention ! Cette zone contient un risque identifié. Respectez les consignes de sécurité.]

== Boîte de validation
#valid-box[La validation des résultats a réussi avec une précision de 98%.]

== Boîte d'erreur
#fire-box[Erreur critique détectée dans le circuit à 14h30. Calibrer les instruments.]

== Boîte d'idée
#idea-box[Suggestion : utiliser une meilleure source de signal pour améliorer la précision des mesures.]

== Boîte TODO
#todo-box[
  - Collecter les données finales
  - Vérifier les calculs
  - Rédiger la conclusion
]
#pagebreak()
== Messages d'erreur clairs

Les boîtes (`info-box`, `danger-box`...), `code`, `code-file`, `marker`, `photo`, `pdf` ainsi que les fichiers *settings* et *references* vérifient leurs arguments. En cas d'erreur, la compilation s'arrête avec un message qui explique quoi corriger, avec un exemple. Par exemple `#info-box(42)` (un nombre au lieu d'un texte) ou `#code-file("/assets/code/example.py", [Titre])` (un chemin au lieu de `read(...)`).

// 4. ACRONYMS, ABBREVIATIONS AND APPENDICES

#pagebreak()
= Acronymes et abréviations

Les acronymes se déclarent dans *references/acronymes.typ* et les abréviations dans *references/abreviations.typ*. Il suffit ensuite d'écrire leur clé dans le texte, par exemple @pwm : à la première citation la forme longue est affichée avec la forme courte entre parenthèses, ensuite seule la forme courte apparaît (la @hei, par exemple).

Chaque table est créée automatiquement à la fin du document, mais *uniquement si au moins une de ses entrées est citée*. Sans acronyme cité, la « Table des acronymes » n'existe pas ; sans abréviation citée, la « Table des abréviations » n'existe pas. Pour plus de détails, @cf la section « Bibliographie » ci-dessous.

= Annexes

Les annexes se déclarent avec `#pdf(...)` (voir le haut de ce fichier) en leur donnant une étiquette. *Une annexe n'est affichée que si elle est citée dans le texte*, comme un acronyme : l'annexe @ann:reference1 est citée ici, elle apparaît donc après la bibliographie. L'annexe `ann:reference2` n'est citée nulle part : elle est ignorée. Pour l'afficher, il suffit d'écrire sa référence dans le texte.

Si aucune annexe n'est citée, ni la page « Annexes » ni la « Table des annexes » ne sont créées. Les lettres (A, B, C...) ne sont attribuées qu'aux annexes affichées.

= Bibliographie

La bibliographie permet d'inclure une référence @Aut1 à un auteur spécifique ou même à un livre. Il faut regarder : *references/refs.bib*
L'auteur est ensuite affiché en fond de document avec la description incluse.

// 5. CONCLUSION

#pagebreak()
= Conclusion

Ce rapport a démontré l'utilisation complète du modèle HES-SO pour Typst, incluant :

✅ Mise en page professionnelle et automatisée \
✅ Boîtes utilitaires colorées et personnalisables \
✅ Tableaux et figures avec légendes \
✅ Code source numéroté \
✅ Équations numérotées avec références \
✅ Tables d'acronymes et d'abréviations (affichées seulement si utilisées) \
✅ Annexes affichées seulement si elles sont citées \
✅ Gestion complète des auteurs et professeurs \
✅ Pages de signature automatiques

Le modèle est entièrement personnalisable via le fichier `settings/name.typ`.
