#import "../outils.typ": *
#import "../schemas.typ": *

= Presenting

Typhiv shows your document *full screen, page by page*, like a slide show. With a document in presentation format,
you have everything you need: notes, step-by-step reveal, presenter view, pen, laser.

== Starting the presentation

#bouton[▶ Present] at the top, or #touche[F5]. #touche[Esc] stops it.

#ecran("images-en/presentation.jpg", [The full-screen presentation, with the buttons at the top.])

#tableau(titres: ([Key / gesture], [Effect]),
  ([#touche[→] #touche[Space] / #touche[←]], [Next / previous slide (or step).]),
  ([Swipe with a finger], [Next / previous on a touch screen.]),
  ([#touche[G]], [*Grid* of all the slides: click one to go there.]),
  ([#touche[B] / #touche[W]], [*Black* / *white* screen (to bring the attention back to you).]),
  ([#touche[L]], [*Laser*: a red dot follows the mouse.]),
  ([#touche[D]], [*Draw* with the pen.]),
  ([#touche[P]], [Open the *presenter view*.]),
  ([#touche[Ctrl] + wheel, double-click], [Zoom in on a detail; double-click returns to the whole page.]),
)

#ecran("images-en/presentation-grille.jpg", [The grid (#touche[G]).], largeur: 70%)

== Preparing your slides

The "/" menu offers *Speaker note* and *Step-by-step reveal*. It adds the file `diapo.typ` to the project:

```typ
#import "diapo.typ": *

= Three types of eruptions
#notes[Start with the photo of Etna.]
#pas-a-pas[
  - Effusive: the lava flows
  #apparait(2)[- Explosive: ash and bombs]
  #apparait(3)[- Mixed: a bit of both]
]
```

- `#notes[…]`: visible *only to you*, in the presenter view. Nothing in the PDF.
- `#pas-a-pas[…]` ("step by step") wraps a slide revealed in several steps.
- `#apparait(2)[…]` ("appears"): this piece only appears at the *2nd step*. The exported PDF shows the complete slide.

#ecran("images-en/presentation-etape.jpg", [A slide at its first step.], largeur: 70%)

#savoir[Presentations made with the *touying* or *polylux* packages are supported too: their notes are read.]

== The presenter view

On a second screen (or in a separate window), you see what the audience does not.

#ecran("images-en/presentateur.jpg", [The presenter view.])

- *Timer* and *clock*; *Planned duration*: the remaining time is displayed and turns orange, then red; buttons to pause and reset it.
- *Current* and *next slide*, and your position in plain words (slide 1 of 3, and how many clicks are left).
- Your *notes*, in large: #bouton[A−] #bouton[A+] change their size, #bouton[✎ Edit] corrects them in place (the code is updated). No note yet? Click #bouton[＋ Add a note]: Typhiv puts it in the right place in the document, without changing anything on the slide. Whatever is not saved is offered to you *when you leave the presentation*.
- Buttons for *all slides*, *black screen*, *white*, #bouton[←] #bouton[→].
- The areas can be *resized* by dragging their edges; Typhiv remembers your layout.

== Annotating during the presentation

The annotate button (or #touche[D]) opens the toolbar.

#ecran("images-en/presentation-annoter.jpg", [The annotation bar, at the bottom of the screen.])

#tableau(titres: ([Tool], [Use]),
  ([Laser, pen, highlighter], [Point, write, underline freehand.]),
  ([Arrow, frame, shapes ★], [Arrows (with or without a head), frames, star, tick, cross, circle, heart.]),
  ([Label], [A word, centred on the spot you click.]),
  ([Typst box (T)], [Real Typst: formulas, lists… Adjustable font size and width; 🔒 keeps the text at its size when you enlarge the box.]),
  ([Move ✥], [Choose an annotation, move it, enlarge it with its handles, change its colour.]),
  ([Eraser, Clear the page], [Remove one annotation, or all those on the page.]),
  ([Keep (n)], [Typhiv offers to keep the annotations when you close the project.]),
)

Once kept, the annotations become a *layer* (`annotations.typ`) added to the PDF. The preview's #bouton[✏️ Layer] button shows or hides it.

== Exporting a presentation

*Export* menu: *Slide handout* (the last step of each slide, several per page) and *Handout with notes*.
Next to the PDF, Typhiv also writes a `.pdfpc` file for PDF presentation programs (pdfpc, Impressive…).

#pasteste[Never tried with two real screens, a touch screen or a pen. The `.pdfpc` file has not been tried with the real pdfpc program.]
