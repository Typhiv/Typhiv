#import "../outils.typ": *
#import "../schemas.typ": *

= Diagrams (like SmartArt)

Typhiv draws ready-made diagrams, like PowerPoint's *SmartArt* graphics: lists, steps, cycles,
org charts, pyramids, timelines… You only write the text, one line per item.

== Opening the diagram window

Type *`/diagram`* in the editor (or `/schema`, `/smartart`), then #touche[Enter].

#ecran("images-en/schema.jpg", [The "Choose a diagram" window: categories on the left, diagrams in the middle, preview and text on the right.])

#etapes(
  [On the left, choose a *category*: list, process, cycle, hierarchy, relationship, matrix, pyramid, timeline (or all).],
  [In the middle, click a *diagram*: its large preview and description appear on the right.],
  [Write your *text* in the box: one line per item. The preview follows what you type.],
  [Choose a set of *colours*: bright colours, blues, greens, greys or warm colours.],
  [#bouton[Insert diagram] (or double-click the diagram).],
)

Typhiv adds the code at the cursor, and a `schema` folder to the project. Typst's special signs (`#`, `$`, `*`…) in your text are protected automatically.

== Changing the colours or a detail

The `schema` folder holds one file per kind of diagram used: `cycle.typ`, `pyramide.typ`… Open it: its *colours* are at the very top,
the *drawing* and its sizes just below. All diagrams of that kind in the document follow. `commun.typ` holds what they share
(boxes, text, other sets of colours). These files are yours: Typhiv never overwrites them. To get the original back, delete the file and insert the diagram again.

== The 14 diagrams

Here is each of them, drawn by Typhiv itself in this guide.

=== List

#grid(columns: 2, gutter: 1em,
  [*Colour blocks* — ideas in no particular order.
   #schema-blocs(([Idea], [Idea], [Idea], [Idea], [Idea]), largeur: 2.4cm, hauteur: 1.2cm)],
  [*Bar list* — good for slightly longer sentences.
   #schema-liste(([First point], [Second point], [Third point]), largeur: 7cm)],
)

=== Process

*Steps with arrows* — steps that follow one another from left to right.
#schema-processus(([Step 1], [Step 2], [Step 3]))

*Chevrons* — interlocking steps: ideal for a plan or a schedule.
#schema-chevrons(([Before], [During], [After]))

*Staircase* — a progression, a rising level.
#schema-escalier(([Beginner], [Medium], [Advanced], [Expert]))

=== Cycle

#grid(columns: (1fr, 1fr), gutter: 1em, align: horizon,
  [*Cycle* — steps that come round again, clockwise.],
  schema-cycle(([Plan], [Do], [Check], [Act]), rayon: 2.6cm, taille: 2.3cm),
)

=== Hierarchy: the org chart

Write the head on the first line, then *indent* the lines (with spaces, or #touche[Tab] in the window) to put one box under another:

#block(breakable: false, grid(columns: (auto, 1fr), gutter: 1.2em, align: horizon,
  raw("Management\n  Team A\n    Person 1\n    Person 2\n  Team B", block: true),
  schema-organigramme(([Management], ([Team A], ([Person 1],), ([Person 2],)), ([Team B],))),
))

=== Relationship

#grid(columns: 3, gutter: 0.8em, align: bottom,
  [*Around a centre* — the first line in the centre.
   #schema-radial(([Topic], [A], [B], [C], [D]), rayon: 1.9cm, taille: 1.4cm)],
  [*Overlapping circles* — things in common (Venn).
   #schema-venn(([A], [B], [C]), rayon: 1.5cm)],
  [*Target* — from general (outside) to precise (centre).
   #schema-cible(([General], [Precise], [Core]), rayon: 2cm)],
)

=== Matrix and pyramid

#grid(columns: 3, gutter: 0.8em, align: bottom,
  [*2 × 2 matrix*
   #schema-matrice(([Strengths], [Weaknesses], [Opportunities], [Threats]), taille: 2.5cm)],
  [*Pyramid* — the base carries the rest.
   #schema-pyramide(([Top], [Middle], [Base]), largeur: 5cm, hauteur: 1cm)],
  [*Funnel* — sorting, selecting.
   #schema-entonnoir(([Everyone], [Interested], [Chosen]), largeur: 5cm, hauteur: 1cm)],
)

=== Timeline

*Timeline* — dates or moments on a line, in order.
#schema-frise(([1789: French Revolution], [1848: universal suffrage], [1870: Third Republic], [1914: Great War]))

== Good to know

- Diagrams *follow the text size* of your document: at 24 pt (presentation), they are bigger than at 11 pt.
- The boxes *grow* if your text is long.
- A diagram that is too wide or too tall *shrinks* to fit the page, leaving room for a title.
- You can change the settings in the code: `couleurs: "vert"` (green), `largeur: 3cm` (width), `colonnes: 2` (columns)… Their names are in French.

#astuce[The inserted code is easy to read and edit:
```typ
#schema-processus((
  [Step 1],
  [Step 2],
), couleurs: "bleu")
```]
