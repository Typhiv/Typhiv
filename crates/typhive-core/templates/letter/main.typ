#set page(paper: "a4", margin: (x: 2.5cm, y: 2.5cm))
#set text(font: "Libertinus Serif", size: 11pt, lang: "fr")
#set par(justify: true, leading: 0.8em)

// {{name}}
Prénom Nom \
1 rue Exemple \
75000 Paris

#align(right)[
  Destinataire \
2 avenue Exemple \
69000 Lyon \
#v(0.5em)
  Paris, le #datetime.today().display("[day]/[month]/[year]")
]

#v(1.5em)
*Objet : *…

#v(1em)
Madame, Monsieur,

Corps de la lettre.

Veuillez agréer, Madame, Monsieur, l'expression de mes salutations distinguées.

#v(2em)
Prénom Nom
