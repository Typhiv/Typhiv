#import "../outils.typ": *
#import "../schemas.typ": *

= Searching and finding your way

== Searching the project

The *Search* panel (#touche[Ctrl] + #touche[Shift] + #touche[F]) looks for a word in the *whole project*, or only in the open file.

- *All* / *Project* / *Open file*: where to search.
- *Aa*: match upper and lower case.
- Each result shows the line; a click takes you there. The matches are highlighted in the editor.
- You can also *replace* one word with another, everywhere or one match at a time.

== The document outline

#grid(columns: (40%, 1fr), gutter: 1.2em,
  ecran("images-en/panneau-plan.jpg", [The Outline panel.]),
  [
    The *Outline* panel (#touche[Ctrl] + #touche[Shift] + #touche[P]) lists all the *headings* of the document, file by file,
    with the number of words. A click opens the right file at the right line.

    The button at the top switches between *the whole document* (included files too) and *this file only*.
  ],
)

== Moving fast

#tableau(titres: ([Shortcut], [Effect]),
  ([#touche[Ctrl] + #touche[P]], [*Quick open*: type the beginning of a file name, a heading or a label.]),
  ([#touche[Ctrl] + #touche[K]], [*Palette*: all the commands, by name.]),
  ([#touche[F12]], [Go to where a label, a function or a file is defined.]),
  ([#touche[F2]], [Rename a label or a function in the whole project.]),
  ([#touche[Ctrl] + #touche[J]], [Show the cursor's position in the preview.]),
)

#ecran("images-en/ctrl-p.jpg", [Quick open (#touche[Ctrl] + #touche[P]).], largeur: 70%)
