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
  [#bouton[＋ Add]: paste a *DOI*, a *BibTeX* entry, or fill in the fields (author, title, year…). Typhiv completes the project's file of sources, or creates one.],
  [Click #bouton[Citation style…] and choose yours: the bibliography is placed on its own at the end of the document.],
  [In the text, type `@` then choose the reference: `@smith2024`.],
)

== Your sources

References panel → #bouton[Sources…]. It is the same window as the glossary, on the *Sources* tab. All the sources of your `.bib` files are there, with their `@key` and how many times the text cites them.

- #bouton[＋ Add a source]: choose the type (book, article, website…) and fill in the fields, with *one author per line* (“Curie, Marie”). For an article, paste its *DOI number* and click #bouton[Fill in]: Typhiv finds the rest on the internet.
- #bouton[Place] puts the citation where the cursor is. If the document has no bibliography, it is added on its own.
- The word after `@` can be changed with #bouton[Edit] (or #bouton[F2] on the citation): all the citations in the text change with it.
- #bouton[Edit] changes only what you change: the rest of the file does not move. A source that is still cited is not deleted.

== The citation style

#bouton[Citation style…] shows every style (APA, IEEE, Chicago, ISO 690…), the most requested first. On the right, the preview with *your* sources.
#bouton[Use this style] changes it in the whole document. Does your school have its own style? Put its `.csl` file in the project: it appears in the list.

If you choose nothing, it is *IEEE*: numbers in square brackets, `[1]`, in the order of the text. It is also the setting of the official Bachelor's thesis template of the engineering school in Sion (HES-SO Valais). Your teacher always has the last word.

== Acronyms, abbreviations and glossary

References panel → #bouton[Sources…], then the *Acronyms*, *Abbreviations* or *Glossary* tab. Or, in the text, #touche[/] then “acronym”.

#etapes(
  [#bouton[＋ Add a word]: the short form (HEI), the long form (Haute École d'Ingénierie), and an explanation if you like.],
  [In the text, type `@hei`. The first time, the reader sees “Haute École d'Ingénierie (HEI)”, then “HEI”.],
  [Or click #bouton[Place]: the word goes to the cursor, and the `#import` at the top of the document is added if it is missing.],
  [The lists are placed on their own at the end, with only the words used.],
)

`@hei:pl` writes the plural, `@hei:long` always the long form. Nothing in your project? Typhiv creates a single folder, `references/`, with your sources (`refs.bib`), acronyms, abbreviations and glossary, easy to edit by hand.
It first searches the whole project: what already exists stays in its place, and that is where Typhiv completes it.
No document yet? It creates `main.typ`. Several files and no `main.typ`? It asks you once which one is your main document.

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
