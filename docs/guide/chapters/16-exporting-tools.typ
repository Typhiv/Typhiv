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
      ([Accessible PDF (PDF/UA)…], [A PDF a screen reader can read (see below).]),
      ([One PDF per person…], [Mail merge: reports, invitations, certificates (see below).]),
      ([PNG / SVG images], [One image per page.]),
      ([PowerPoint, Word or Excel…], [The document in an Office format (see below).]),
      ([Handouts], [For presentations (previous chapter).]),
    )
  ],
)

#astuce[#touche[Ctrl] + #touche[Shift] + #touche[E] repeats the *last export* (same format, same place), without any question.]

== One PDF per person (mail merge)

One document and one Excel table give one PDF per row of the table: school reports, invitations, certificates…

#etapes(
  [#bouton[⬇ Export] → *One PDF per person (mail merge)…*, then choose the table (Excel or CSV). Its first row holds the column names.],
  [In the Format panel, click a column: it goes into the text, for example `«Name»`.],
  [The arrows ◀ ▶ show each person's document in the preview.],
  [#bouton[Create the PDFs…]: all the rows or only some, and the name of each file. Typhiv points out empty cells first.],
)

The PDFs go into a new folder; nothing is replaced, nothing is sent over the internet. The table is not copied into the project.

== An accessible PDF (PDF/UA)

A blind person can listen to this PDF with a screen reader; some schools and administrations require it.
#bouton[⬇ Export] → *Accessible PDF (PDF/UA)…*: Typhiv shows each image without a description. Write a sentence next to it, then #bouton[Add to the document].
When everything is there, save the PDF.

#attention[A formula is described by the way it is written in the code ("x^2"), added only to the PDF. For an important formula, it is better to explain it in the text too.]

== To PowerPoint, Word or Excel

#bouton[⬇ Export] → *PowerPoint, Word or Excel…*

#tableau(titres: ([Format], [What you get]),
  ([PowerPoint, editable text], [One slide per page. Text, photos, tables and simple shapes are real PowerPoint objects; formulas and complex drawings stay as images.]),
  ([PowerPoint, identical to the PDF], [Each slide is an image: nothing moves, but nothing can be edited.]),
  ([Word], [Editable headings, lists, tables, notes, links and formulas. The font, margins, headers, page numbers, borders and background colours follow your document; page breaks may move a little. *Like my Word template*: choose a Word file from your school or company, and the export takes on its fonts, colours, headings, margins, logo and headers. Its text is not used.]),
  ([Excel], [Each table of the document on its own sheet, with real numbers.]),
)

Speaker notes and MP4 videos also go into the PowerPoint file. There is no export to LaTeX.

== Importing a document

On the home page, *drag the file into the window*. Or, on the home page and in the #bouton[Folder] menu, *Import a document…*: Typhiv accepts Word (`.docx`), PowerPoint (`.pptx`), Excel (`.xlsx`), PDF and LaTeX (`.tex`).

#etapes(
  [Choose the file, then the look: *Like the original*, or *Clean layout* (simple and tidy).],
  [Typhiv creates a *new project*: the text in `main.typ`, the layout in `style.typ`. Your file is never modified.],
  [A *summary* tells you what to check: a missing font, a chart to redo, an unknown LaTeX command…],
)

#astuce[In an imported Word file, cross-references (“see Figure 2”, “page 5”) and the table of contents stay live: they follow the text. Comments, drawings and Office charts are not carried over; the summary says so.]

#attention[A PDF does not say what is a heading or a table: Typhiv guesses. If you have the original Word, PowerPoint or LaTeX file, start from that instead.]

Everything happens on your computer, without internet.

== Ready to hand in?

Before handing in an assignment or sending a report, this check goes through the document:

#ecran("images-en/pret.jpg", [The "Ready to hand in?" window.], largeur: 80%)

- *Compilation errors*;
- *References not found* (`@fig:…` leading nowhere);
- *Sources to complete*: missing author, title or year, website without the date you visited it, source written twice or never cited;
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
