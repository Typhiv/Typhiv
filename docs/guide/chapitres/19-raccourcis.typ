#import "../outils.typ": *

= Raccourcis clavier

Voici les raccourcis de départ. Ils se changent tous dans *Réglages → Raccourcis*. Sur Mac, #touche[Ctrl] devient #touche[⌘].

#let k(..ks) = box(ks.pos().map(touche).join(" + "))
#let bloc(titre, ..lignes) = [
  == #titre
  #table(columns: (1fr, auto), inset: 4.5pt, stroke: none,
    fill: (x, y) => if calc.odd(y) { luma(245) },
    ..lignes.pos().flatten())
]

#columns(2, gutter: 1.4em)[
  #bloc([Général],
    ([Palette de commandes], k("Ctrl", "K")),
    ([Ouverture rapide], k("Ctrl", "P")),
    ([Enregistrer et compiler], k("Ctrl", "S")),
    ([Compiler], k("Ctrl", "Entrée")),
    ([Réglages], k("Ctrl", ",")),
    ([Aide], k("F1")),
    ([Thème clair / sombre], k("Ctrl", "Alt", "T")),
  )
  #bloc([Projet],
    ([Ouvrir un dossier], k("Ctrl", "O")),
    ([Cloner depuis GitHub], k("Ctrl", "Maj", "O")),
    ([Nouveau fichier], k("Ctrl", "Alt", "N")),
    ([Fermer l'onglet], k("Ctrl", "W")),
    ([Exporter comme la dernière fois], k("Ctrl", "Maj", "E")),
  )
  #bloc([Éditeur],
    ([Montrer dans l'aperçu], k("Ctrl", "J")),
    ([Gras], k("Ctrl", "B")),
    ([Italique], k("Ctrl", "I")),
    ([Aller à la définition], k("F12")),
    ([Voir la définition sur place], k("Alt", "F12")),
    ([Renommer partout], k("F2")),
    ([Mettre le code au propre], k("Ctrl", "Alt", "L")),
    ([Menu d'insertion], k("/")),
  )
  #colbreak()
  #bloc([Affichage (panneaux)],
    ([Afficher / cacher le panneau], k("Ctrl", "Alt", "B")),
    ([Recherche], k("Ctrl", "Maj", "F")),
    ([Fichiers], k("Ctrl", "Maj", "X")),
    ([Versions (Git)], k("Ctrl", "Maj", "G")),
    ([Snippets], k("Ctrl", "Maj", "S")),
    ([Symboles], k("Ctrl", "Maj", "Y")),
    ([Bibliographie], k("Ctrl", "Maj", "B")),
    ([Commentaires], k("Ctrl", "Maj", "C")),
    ([Orthographe], k("Ctrl", "Maj", "L")),
    ([Plan], k("Ctrl", "Maj", "P")),
    ([Mise en forme], k("Ctrl", "Maj", "M")),
    ([Présenter], k("F5")),
  )
  #bloc([Pendant la présentation],
    ([Suivante / précédente], [#k("→") #k("←")]),
    ([Grille], k("G")),
    ([Écran noir / blanc], [#k("B") #k("W")]),
    ([Laser], k("L")),
    ([Stylo], k("D")),
    ([Vidéo : lancer / son], [#k("K") #k("M")]),
    ([Écran du présentateur], k("P")),
    ([Quitter], k("Échap")),
  )
]
