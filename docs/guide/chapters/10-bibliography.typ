#import "../outils.typ": *
#import "../schemas.typ": *

= Bibliography and references

== References inside the document

Give a *label* to a heading, a figure, a table or an equation, then refer to it with `@`:

```typ
= Method <method>
#figure(image("assets/volcano.jpg"), caption: [Mount Etna.]) <fig:etna>

As @fig:etna shows (see @method)…
```

Typst writes "Figure 1", "Section 2"… by itself and keeps the numbers up to date. In the editor, type `@`: the list of your labels appears.
#touche[F2] renames a label everywhere; #touche[F12] takes you to where it is placed.

== The References panel

The *Bibliography and references* panel (#touche[Ctrl] + #touche[Shift] + #touche[B]) shows the document's *labels* and the
*references* of your bibliography.

#etapes(
  [#bouton[＋ Add]: paste a *DOI*, a *BibTeX* entry, or fill in the fields (author, title, year…). Typhiv creates or completes the `refs.bib` file.],
  [Write once, at the end of the document: `#bibliography("refs.bib")`.],
  [In the text, type `@` then choose the reference: `@smith2024`.],
)

Typst formats the bibliography in the chosen style (`style: "apa"`, `"ieee"`, `"chicago-author-date"`…).

== With Zotero

#etapes(
  [In Zotero, install the *Better BibTeX* extension.],
  [Right-click your collection → *Export Collection…* → *Better BibTeX* format, tick *Keep updated*.],
  [Save the file as `refs.bib` in your project's folder.],
)

Each time you add a source in Zotero, the file updates; Typhiv rereads it as soon as you return to its window.
The References panel then shows all your keys (`@key`).

== The reference map

References panel → #bouton[Reference map…]. On the left the parts of the text, on the right the figures, tables and formulas; a line joins what refers to what.
At the top, the points to check: a figure the text never mentions, a figure without a label, a reference that does not exist. One click takes you there.

#savoir[Figures created by your own functions or by a package do not appear in the map.]

#astuce[*Ready to hand in?* (#bouton[⬇ Export] menu) also reports broken references and figures without a caption.]
