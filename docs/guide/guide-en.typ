// The complete Typhiv guide, in English. French version: guide.typ.
#import "outils.typ": *
#import "gabarit.typ": gabarit

#show: gabarit.with(
  langue: "en",
  titre: "Typhiv — the complete guide",
  surtitre: [COMPLETE GUIDE],
  accroche: [The free Typst editor that works on your computer, even without internet.],
  couverture: image("images-en/projet.jpg", width: 100%),
  edition: [
    Everything the application does, panel by panel, with pictures and examples. \
    December 2026
  ],
)

#page({
  v(1cm)
  text(size: 22pt, weight: "bold", fill: encre, [How to read this guide])
  v(0.6em)
  [
    This guide describes *everything* Typhiv does. You don't need to read it from start to finish:
    chapters 1 to 3 are enough to begin; read the others when you need them.

    - *Buttons* and *menus* are written as on the screen: #bouton[New project], #bouton[⬇ Export].
    - *Keyboard keys* are drawn as keys: #touche[Ctrl] + #touche[S].
    - Green boxes give a tip, red ones a warning, blue ones a useful detail.
  ]
  v(0.4em)
  astuce[This guide is itself written in Typst with Typhiv. Open the `docs/guide` folder in Typhiv
    to see how it is made: it is a good example of a large document (chapters in several files,
    images, diagrams, tables, home-made boxes).]
  v(0.8em)
  outline(title: [Contents], depth: 2, indent: 1.2em)
})

#include "chapters/01-welcome.typ"
#include "chapters/02-home.typ"
#include "chapters/03-window.typ"
#include "chapters/04-writing.typ"
#include "chapters/05-diagrams.typ"
#include "chapters/06-preview-errors.typ"
#include "chapters/07-files.typ"
#include "chapters/08-searching.typ"
#include "chapters/09-spelling.typ"
#include "chapters/10-bibliography.typ"
#include "chapters/11-comments.typ"
#include "chapters/12-versions.typ"
#include "chapters/13-sharing-teams.typ"
#include "chapters/14-ai.typ"
#include "chapters/15-presenting.typ"
#include "chapters/16-exporting-tools.typ"
#include "chapters/17-settings.typ"
#include "chapters/18-data-help.typ"
#include "chapters/19-shortcuts.typ"
#include "chapters/20-typst.typ"
