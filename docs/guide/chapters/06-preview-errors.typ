#import "../outils.typ": *
#import "../schemas.typ": *

= The preview and errors

== The live preview

On the right, the preview shows the PDF exactly as it will be exported. It updates while you type, almost at every letter
for a short document. Typhiv only rereads what has changed: even a large document with images stays fast.

#tableau(titres: ([Gesture], [Effect]),
  ([Click on the preview], [The editor goes where *you wrote* this text or placed this image, even if they go through a function. If there are several possible places, Typhiv asks you which one.]),
  ([#touche[Alt] + click on the preview], [Goes into the function that lays out this text, to adjust it. A box in the *Settings* swaps the two clicks.]),
  ([#touche[Ctrl] + #touche[J]], [The reverse: the preview shows where your cursor is.]),
  ([#bouton[⇢ Preview] on], [The preview *follows your cursor* by itself. Off, you can look at another page while writing elsewhere.]),
  ([Long press on a page], [A *magnifier* enlarges the spot under the mouse.]),
  ([#touche[Ctrl] + wheel, or two fingers on the touchpad], [Zooms the preview; the #bouton[−] #bouton[100 %] #bouton[+] buttons do the same.]),
  ([Bar between the code and the preview], [Drag it to change the sizes; double-click to return to the usual split.]),
  ([#bouton[✏️ Layer]], [Shows or hides the layer of annotations kept from a presentation (see "Presenting"). Never changes the export.]),
)

When you open a project, the first pages you have already seen appear *at once*, while Typhiv prepares the rest.

== When there is an error

If the code contains an error, the preview keeps the *last valid result* (greyed out) and a red banner says so. The error is:

- *underlined in red* in the code, with a red dot in the margin;
- *written at the end of the line* concerned;
- *explained in your language* when you hover over the underline;
- counted in the status bar: a click takes you to the first one.

#ecran("images-en/erreur-bulle.jpg", [An error explained, with the one-click fix and the AI assistant's button.])

== One-click fixes, without internet

For the most common errors, the bubble offers a button that fixes it by itself: here, #bouton[Replace with image] for
a misspelled function name. Among other things, Typhiv can repair:

#grid(columns: 2, gutter: 0.6em,
  [- a forgotten parenthesis or bracket;
   - a misspelled function name (`imagee` → `image`);
   - a label copied wrongly;],
  [- an image that cannot be found (the right path is suggested);
   - leftover *LaTeX* (`\frac`, `\alpha`…) translated into Typst;
   - quotation marks or signs left unclosed.],
)

#savoir[A fix is only shown if *the whole document compiles* with it: Typhiv tries it in memory first.]

== And if that is not enough?

- #bouton[✨ Fix with AI] (if the AI assistant is turned on) asks the AI for a fix, which is also checked before you see it.
- An *explain* button, next to each error in the assistant panel, asks for a simple explanation.
- The assistant's 🐞 debugging mode specialises in compilation errors.

#schema-processus(([1. One-click fix], [2. Quick AI answer], [3. Step-by-step debugging]), couleurs: "vert", largeur: 4.9cm)

Typhiv always tries in this order: first its own fixes (immediate, offline), then the AI if you have turned it on.

#attention[Typhiv asks for confirmation before saving or sending a version whose document does not compile.]

== A document that asks for too much memory

A calculation that keeps growing (a table doubled at every turn, for example) could fill the memory and freeze the computer. Typhiv keeps watch: it *stops* the document and shows the line at fault. This can take a minute. If stopping is not enough, Typhiv saves your texts, restarts and reopens the project; the document is only compiled again after a change, or with the #bouton[Try again] button above the preview.
