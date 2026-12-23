#import "../outils.typ": *
#import "../schemas.typ": *

= Exporting and tools

== The Export menu

#grid(columns: (42%, 1fr), gutter: 1.2em, align: top,
  ecran("images-en/menu-exporter.jpg", [The Export menu.]),
  [
    #tableau(titres: ([Choice], [Result]),
      ([Ready to hand in?], [Checks the document before exporting it (see below).]),
      ([PDF — save as…], [The PDF wherever you want.]),
      ([PDF — build/ folder], [The PDF in the project's `build/` folder, no questions asked.]),
      ([PDF/A], [A PDF for archiving (required by some schools and administrations).]),
      ([PNG / SVG images], [One image per page.]),
      ([Handouts], [For presentations (previous chapter).]),
    )
  ],
)

#astuce[#touche[Ctrl] + #touche[Shift] + #touche[E] repeats the *last export* (same format, same place), without any question.]

== Ready to hand in?

Before handing in an assignment or sending a report, this check goes through the document:

#ecran("images-en/pret.jpg", [The "Ready to hand in?" window.], largeur: 80%)

- *Compilation errors*;
- *References not found* (`@fig:…` leading nowhere);
- *Things still to do*: forgotten `TODO` notes;
- *Highlighted passages* left in the text;
- *Figures without caption*;
- *Empty language versions* (a document in several languages with one part not written).

A click on a line takes you to the place concerned.

== The Tools menu

#ecran("images-en/menu-outils.jpg", [The Tools window.], largeur: 85%)

#tableau(titres: ([Tool], [What it is for]),
  ([Zip archive], [The whole project in one `.zip` file (with or without the Git history), to send by email. And the reverse: import a zip.]),
  ([Project template], [*Save as template…* to start again from this project; *Manage my templates…*]),
  ([Typst packages offline], [Download in advance the packages used by the project (before a trip). If everything is already there, Typhiv says so.]),
  ([Backups], [The last 20 automatic copies of the project; #bouton[Back up now]; restore a copy.]),
  ([Check the files], [Files not found, files "probably used", files nothing uses; preview of each one, deletion of a selection.]),
  ([Lighten heavy images], [Reduced copies (1600 pixels at most) in `images-reduites/`, without touching the originals.]),
  ([Available fonts], [The list of usable fonts. Put `.ttf` / `.otf` files in the project's `fonts/` folder to add more.]),
)
