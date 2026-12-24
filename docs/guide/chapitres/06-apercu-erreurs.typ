#import "../outils.typ": *
#import "../schemas.typ": *

= L'aperçu et les erreurs

== L'aperçu en direct

À droite, l'aperçu montre le PDF tel qu'il sera exporté. Il se met à jour pendant que vous tapez, presque à chaque lettre
pour un document court. Typhiv ne relit que ce qui a changé : même un gros document avec des images reste rapide.

#tableau(titres: ([Geste], [Effet]),
  ([Clic sur l'aperçu], [L'éditeur va là où *vous avez écrit* ce texte ou mis cette image, même s'ils passent par une fonction. S'il y a plusieurs endroits possibles, Typhiv vous demande lequel.]),
  ([#touche[Alt] + clic sur l'aperçu], [Va dans la fonction qui met ce texte en page, pour la régler. Une case des *Réglages* inverse les deux clics.]),
  ([#touche[Ctrl] + #touche[J]], [L'inverse : l'aperçu montre l'endroit où se trouve votre curseur.]),
  ([#bouton[⇢ Aperçu] allumé], [L'aperçu *suit votre curseur* tout seul. Éteint, vous pouvez regarder une autre page tout en écrivant ailleurs.]),
  ([Appui long sur une page], [Une *loupe* agrandit l'endroit sous la souris.]),
  ([#touche[Ctrl] + molette, ou deux doigts sur le pavé tactile], [Zoom de l'aperçu ; les boutons #bouton[−] #bouton[100 %] #bouton[+] font de même.]),
  ([Barre entre le code et l'aperçu], [Tirez-la pour changer les tailles ; double-clic pour revenir au partage habituel.]),
  ([#bouton[✏️ Calque]], [Montre ou cache le calque d'annotations gardées d'une présentation (voir « Présenter »). Ne change jamais l'export.]),
)

À l'ouverture d'un projet, les premières pages déjà vues s'affichent *aussitôt*, pendant que Typhiv prépare le reste.

== Quand il y a une erreur

Si le code contient une erreur, l'aperçu garde le *dernier rendu valide* (grisé) et un bandeau rouge l'indique. L'erreur est :

- *soulignée en rouge* dans le code, avec un point rouge dans la marge ;
- *écrite au bout de la ligne* concernée ;
- *expliquée en français* quand on survole le soulignement ;
- comptée dans la barre d'état (*✗ 1 erreur*) : un clic mène à la première.

#ecran("images/erreur-bulle.jpg", [Une erreur expliquée en français, avec la correction en un clic et le bouton de l'assistant IA.])

== Les corrections en un clic, sans internet

Pour les erreurs les plus courantes, la bulle propose un bouton qui corrige tout seul : ici #bouton[Remplacer par image] pour
un nom de fonction mal écrit. Typhiv sait réparer, entre autres :

#grid(columns: 2, gutter: 0.6em,
  [- une parenthèse ou un crochet oublié ;
   - un nom de fonction mal écrit (`imagee` → `image`) ;
   - une étiquette mal recopiée ;],
  [- une image introuvable (le bon chemin est proposé) ;
   - un reste de *LaTeX* (`\frac`, `\alpha`…) traduit en Typst ;
   - des guillemets ou des signes mal fermés.],
)

#savoir[Une correction n'est montrée que si *tout le document compile* avec elle : Typhiv l'essaie d'abord en mémoire.]

== Et si ce n'est pas assez ?

- #bouton[✨ Corriger avec l'IA] (si l'assistant IA est activé) demande une correction à l'IA, vérifiée elle aussi avant de vous être montrée.
- #bouton[Expliquer], à côté de chaque erreur dans le panneau de l'assistant, demande une explication simple.
- Le mode 🐞 *Débogage Typst* de l'assistant est spécialisé dans les erreurs de compilation.

#schema-processus(([1. Correction en un clic], [2. Réponse rapide de l'IA], [3. Débogage pas à pas]), couleurs: "vert", largeur: 4.9cm)

Typhiv essaie toujours dans cet ordre : d'abord ses propres corrections (immédiates, hors ligne), puis l'IA si vous l'avez activée.

#attention[Typhiv vous demande confirmation avant d'enregistrer ou d'envoyer une version dont le document ne compile pas.]

== Un document qui demande trop de mémoire

Un calcul qui grandit sans fin (un tableau doublé à chaque tour, par exemple) pourrait remplir la mémoire et bloquer l'ordinateur. Typhiv surveille : il *arrête* ce document et montre la ligne en cause. Cela peut prendre une minute. Si l'arrêt ne suffit pas, Typhiv enregistre vos textes, se relance et rouvre le projet ; le document n'est refait qu'après une modification, ou avec le bouton #bouton[Réessayer] au-dessus de l'aperçu.
