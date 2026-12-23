// Guide complet de Typhiv : tout ce que fait l'application, et comment. Version anglaise : guide-en.typ.
// Ouvrez ce dossier (docs/guide) dans Typhiv : guide.typ est le fichier principal.
#import "outils.typ": *
#import "gabarit.typ": gabarit

#show: gabarit.with(
  titre: "Typhiv — le guide complet",
  surtitre: [GUIDE COMPLET],
  accroche: [L'éditeur Typst gratuit qui marche sur votre ordinateur, même sans internet.],
  couverture: image("images/projet.jpg", width: 100%),
  edition: [
    Tout ce que fait l'application, panneau par panneau, avec des images et des exemples. \
    Décembre 2026
  ],
)

#page({
  v(1cm)
  text(size: 22pt, weight: "bold", fill: encre, [Comment lire ce guide])
  v(0.6em)
  [
    Ce guide décrit *tout* ce que fait Typhiv. Vous n'avez pas besoin de le lire d'un bout à l'autre :
    les chapitres 1 à 3 suffisent pour commencer ; les suivants se lisent quand vous en avez besoin.

    - Les *boutons* et *menus* sont écrits comme à l'écran : #bouton[Nouveau projet], #bouton[⬇ Exporter].
    - Les *touches du clavier* sont dessinées comme des touches : #touche[Ctrl] + #touche[S].
    - Les encadrés verts donnent une astuce, les rouges une mise en garde, les bleus un détail utile.
  ]
  v(0.4em)
  astuce[Ce guide est lui-même écrit en Typst avec Typhiv. Ouvrez le dossier `docs/guide` dans Typhiv
    pour voir comment il est fait : c'est un bon exemple de gros document (chapitres dans plusieurs fichiers,
    images, schémas, tableaux, encadrés faits maison).]
  v(0.8em)
  outline(title: [Sommaire], depth: 2, indent: 1.2em)
})

#include "chapitres/01-bienvenue.typ"
#include "chapitres/02-accueil.typ"
#include "chapitres/03-fenetre.typ"
#include "chapitres/04-ecrire.typ"
#include "chapitres/05-schemas.typ"
#include "chapitres/06-apercu-erreurs.typ"
#include "chapitres/07-fichiers.typ"
#include "chapitres/08-chercher.typ"
#include "chapitres/09-orthographe.typ"
#include "chapitres/10-biblio.typ"
#include "chapitres/11-commentaires.typ"
#include "chapitres/12-versions.typ"
#include "chapitres/13-partage-equipes.typ"
#include "chapitres/14-ia.typ"
#include "chapitres/15-presenter.typ"
#include "chapitres/16-exporter-outils.typ"
#include "chapitres/17-reglages.typ"
#include "chapitres/18-donnees-aide.typ"
#include "chapitres/19-raccourcis.typ"
#include "chapitres/20-typst.typ"
