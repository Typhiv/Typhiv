#import "../outils.typ": *
#import "../schemas.typ": *

= A short Typst course

Typhiv spares you a lot of code thanks to the "/" menu and the panels. But a few Typst basics make everything easier.
On the left: what you type. On the right: what Typst displays.

#let exemple(code) = grid(columns: (1fr, 1fr), gutter: 0.8em,
  block(fill: luma(244), inset: 8pt, radius: 3pt, width: 100%, raw(code, lang: "typ", block: true)),
  block(stroke: 0.6pt + luma(200), inset: 8pt, radius: 3pt, width: 100%, eval(code, mode: "markup")),
)

== Text

#exemple("A *bold word*, an _italic word_.\n\nAn empty line starts a new paragraph.")

Headings start with `=`, one sign per level: `= Chapter`, `== Section`, `=== Subsection`.
With `#set heading(numbering: "1.1")`, Typst numbers them by itself, as in this guide.

== Lists

#exemple("- a bullet\n- another\n  - further in\n+ first\n+ second")

== Document settings: `#set`

The `#` sign switches from text to *code*. `#set` defines the look of the document once and for all, at the top of the file:

```typ
#set page(paper: "a4", margin: 2cm, numbering: "1")
#set text(font: "Libertinus Serif", size: 11pt, lang: "en")
#set par(justify: true)
#set heading(numbering: "1.1")
```

== Formulas

Between `$…$`: inside the text, or centred on its own line if you put spaces inside.

#exemple("The area is $pi r^2$.\n\n$ x = (-b plus.minus sqrt(b^2 - 4 a c)) / (2 a) $")

#exemple("$ sum_(k=1)^n k = (n(n+1))/2 quad integral_0^1 x dif x = 1/2 $")

#savoir[No backslash as in LaTeX: `alpha`, not `\alpha`; `a/b`, not `\frac{a}{b}`. Typhiv fixes leftover LaTeX in one click.]

== Images, figures and references

```typ
#figure(
  image("assets/etna.jpg", width: 70%),
  caption: [Mount Etna erupting.],
) <fig:etna>

As @fig:etna shows…
```

== Tables

#exemple("#table(\n  columns: 3,\n  [*Name*], [*Age*], [*City*],\n  [Lea], [21], [Leeds],\n  [Tom], [23], [York],\n)")

== Several files

A long document is split into chapters: the main file brings them together.

```typ
#include "chapters/introduction.typ"
#include "chapters/method.typ"
```

`#import "tools.typ": *` brings in the functions of another file, without displaying its content.

== Your own functions

#exemple("#let important(body) = box(\n  fill: yellow, inset: 3pt, body)\n\nThis is #important[worth remembering].")

Typhiv's editor then suggests your functions as you type, with their parameters.

== Packages

Hundreds of free packages add functions (diagrams, chemistry, sheet music, presentations…):

```typ
#import "@preview/cetz:0.4.2"
```

Typhiv downloads the package the first time, then it works offline. #bouton[Tools] → *Typst packages offline* prepares them in advance.

== Going further

- Typst's official documentation (button in Typhiv's help, or the AI assistant with internet);
- *Typst Universe*: the catalogue of packages and templates;
- the Typst *forum*, where the community answers questions.

#v(1fr)
#align(center, text(fill: accent, size: 14pt)[Happy writing with Typhiv!])
