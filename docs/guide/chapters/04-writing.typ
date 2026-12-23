#import "../outils.typ": *
#import "../schemas.typ": *

= Writing

== The editor

The editor, in the middle, contains the Typst code. Each open file has its tab at the top; #touche[Ctrl] + #touche[W] closes the tab.
Files are *saved automatically* (this can be turned off); #touche[Ctrl] + #touche[S] saves everything and recompiles at once.
A *red dot* on a tab (and in the Files panel) marks a file that is not saved yet.

#tableau(titres: ([What the editor does], [How to use it]),
  ([Code colours], [Headings, functions, texts and formulas each have their own colour: you find your way faster.]),
  ([Suggestions while typing], [From the first letters, the editor suggests Typst commands *and your own functions* (`#let …`), with their parameters. #touche[Tab] or #touche[Enter] accepts.]),
  ([Parameter bubble], [While you write a function, a bubble shows all its possible parameters and highlights the one you are filling in.]),
  ([Hover help], [Hover over a Typst function: its documentation appears (can be turned off).]),
  ([#touche[F12] or #touche[Ctrl] + click], [Go to the origin: where a label, a function or a file is defined.]),
  ([#touche[Alt] + #touche[F12]], [See that code *right below the line*, without leaving it; #touche[Esc] closes it.]),
  ([#touche[F2]], [Rename everywhere: a label or a function is renamed in the *whole project* at once.]),
  ([#touche[Ctrl] + #touche[B] / #touche[I]], [Bold / italic on the selection; press again to remove it.]),
  ([#touche[Ctrl] + #touche[Alt] + #touche[L]], [Tidy up the code (indentation, spaces).]),
  ([`@` references], [Type `@`: the editor suggests your labels (`<fig:volcano>`) and the bibliography references.]),
  ([Zoom], [#touche[Ctrl] + mouse wheel enlarges the code; #touche[Ctrl] + #touche[0] returns to the normal size.]),
)

== The "/" menu: insert anything without knowing Typst

Type *`/`* at the start of a line (or after a space): a menu offers what you can add. Keep typing to filter
(`/tab` → Table), then press #touche[Enter].

#ecran("images-en/menu-slash.jpg", [The "/" menu in the editor.], largeur: 85%)

#table(columns: (auto, 1fr), inset: 5pt, fill: (x, y) => if y == 0 { accent.lighten(85%) },
  table.header([*Command*], [*What it adds*]),
  [Title, Subheading, Small heading], [`= Heading`, `== Subheading`, `=== Small heading`],
  [Bulleted list, Numbered list], [`- item`, `+ item`],
  [Table], [The table window (see below)],
  [Image with caption], [`#figure(image(…), caption: […])`],
  [Visual formula], [The formula window (see below)],
  [Inline formula / Centered formula], [`$x$` in the sentence, or `$ x $` on its own line],
  [Footnote], [`#footnote[…]`],
  [Quotation], [`#quote[…]`],
  [Code block], [Three backticks followed by the name of the language],
  [Link], [`#link("address")[text]`],
  [Reference to a figure], [`@fig:…`],
  [Box], [`#rect[…]`],
  [Two columns], [`#columns(2)[…]`],
  [Page break], [`#pagebreak()`],
  [Diagram], [The diagram window, like SmartArt (next chapter)],
  [Speaker note], [`#notes[…]`: visible only to you while presenting],
  [Step-by-step reveal], [`#pas-a-pas` and `#apparait(2)[…]`],
  [Table of contents], [`#outline()`],
)

#savoir[The "/" menu can be turned off in the Settings if you prefer to type your slashes in peace.]

== Effortless tables

#ecran("images-en/tableau.jpg", [The "Table" window.], largeur: 92%)

- Fill in the cells. #bouton[+ Row] and #bouton[+ Column] enlarge the table; the ✕ buttons remove a row or a column.
- *Paste directly* a table copied from *Excel*, LibreOffice or Google Sheets into a cell: everything fills in at once.
  You can also paste an Excel table straight into the editor.
- #touche[Enter] moves to the cell below; #touche[Shift] + #touche[Enter] starts a new line inside the cell.
- Tick *First row as header*, *Center the text* or *Shade every other row* if needed.
- *Borders*: all cells, horizontal lines, header and edges (as in books), outline only, or none.
- *Color*: click in a cell, choose "the selected cell", "its row" or "its column", then a colour.
  On a dark colour, the text turns white by itself.
- A *caption* and a *label* (for example `tab:measurements`) let you then write "see `@tab:measurements`".
- The *preview* shows the real result while you type, then #bouton[Insert table].

== Formulas by clicking

#ecran("images-en/formule.jpg", [The "Formula" window.], largeur: 92%)

Click the buttons to build the formula: fractions, roots, powers, subscripts, absolute value, systems,
piecewise functions; sums, products, integrals, limits, derivatives; symbols (±, ≤, ∞, →, ∈, ∀…) and Greek letters.
A *matrix* is created by choosing its size and its brackets. Then change the example letters (a, b, x…) in the box at the bottom,
choose *Centered on its own line* or *In the text*, then #bouton[Insert formula].
The formula is *drawn live* while you build it; if something is missing, the error appears below.

#savoir[Everything these windows insert is checked by tests: the code they produce always compiles.]

== The "Formatting" panel (Format)

#ecran("images-en/panneau-format.jpg", [The "Formatting" panel.], largeur: 42%)

Select some text, then click: *bold, italic, underline, strikethrough, highlight, superscript, subscript, colour, code*;
*headings 1 to 4*; *bulleted list, numbered list, quotation, center, footnote, separator line, page break*;
*link, image, table, formula*. With no selection, an example is inserted: simply replace it. At the bottom, #bouton[Tidy up the code].

== Symbols

The *Symbols* panel inserts with one click: ready-made formulas (fraction, root, sum, integral, limit, matrix, brace, vector),
Greek letters, operators, relations, sets and logic (ℕ, ℝ, ∀, ∃…), arrows, physics and units (°, ℏ, Å, Ω…),
punctuation (« », —, …, §, €, ✓). In plain text, the symbol is wrapped in `$…$` by itself.

== Snippets: your ready-made pieces of code

A *snippet* is a piece of code you reuse often (a figure with a caption, two columns, an A4 page…).

#ecran("images-en/panneau-snippets.jpg", [The "Snippets" panel, sorted by category.], largeur: 42%)

- *Insert*: the #bouton[Insert] button, or type its *prefix* then #touche[Tab] (`fig` + #touche[Tab] → figure with caption).
- *Shortcut*: each snippet can have its own key combination (#touche[Ctrl] + #touche[Alt] + #touche[1]…).
- *Fields to fill in*: `$1`, `${2:text}`; #touche[Tab] moves to the next field (same format as VS Code).
- #bouton[+ New snippet] creates one; ✎ edits it; ⇄ moves it between "Application" (all your projects) and the project.
- *Snippet catalog (GitHub)*: shared snippets to import.

== Images and files

- *Paste an image* (#touche[Ctrl] + #touche[V], for example a screenshot): Typhiv suggests a name and a folder,
  saves the image in the project and inserts the figure's code, with a label so you can write `@fig:name`.
  The inserted code can be edited, and can become your default code.
- *Drag files* from the desktop onto the Files panel: images and PDFs go into `assets/`, `.typ` files to the root.
- ⤴ next to a file, in the Files panel, *inserts into the code* the right call (`image(…)`, `include …`).

== Working with others inside the text

Write `// @Marie: to rephrase` or `// TODO: check`: this is a *comment*, invisible in the PDF, which appears in
the Comments panel ("Comments and review" chapter).
