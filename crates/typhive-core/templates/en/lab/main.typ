// Lab report — {{name}}
#set document(title: "{{name}}")
#set page(paper: "a4", margin: 2.5cm, numbering: "1", number-align: center)
#set text(font: "Libertinus Serif", size: 11pt, lang: "en")
#set par(justify: true)
#set heading(numbering: "1.1")
#set math.equation(numbering: "(1)")
#show heading.where(level: 1): set text(size: 15pt)
#show heading: set block(above: 1.4em, below: 0.8em)
#show figure.caption: set text(size: 9.5pt)
#show figure: set block(above: 1.4em, below: 1.4em)

// ── Title page ───────────────────────────────────────────
#align(center)[
  #v(1fr)
  #text(size: 12pt, tracking: 0.1em)[LAB REPORT]
  #v(0.8em)
  #text(size: 24pt, weight: "bold")[{{name}}]
  #v(1.5em)
  #grid(
    columns: (auto, auto),
    column-gutter: 1.2em,
    row-gutter: 0.7em,
    align: (right, left),
    [*Course*], [Course name],
    [*Authors*], [First Last, First Last],
    [*Group*], [Group 1],
    [*Supervisor*], [First Last],
    [*Date of the experiment*], [January 1, 2026],
    [*Submission date*], [#datetime.today().display("[month repr:long] [day padding:none], [year]")],
  )
  #v(2fr)
]
#pagebreak()

= Objective

Describe in two or three sentences what the experiment aims to measure or verify.

= Theory

Recall the laws you use. Equations are numbered and can be referenced: @eq-speed links the speed $v$ to the distance $d$ and the time $t$.

$ v = d / t $ <eq-speed>

= Materials and method

== Materials

- Measuring device (reference, precision)
- Sample or setup
- Stopwatch, ruler, scale…

== Procedure

+ Prepare the setup and check the zero of the devices.
+ Take each measurement at least three times.
+ Write the values and their uncertainty in the table.

= Results

The measurements are listed in @tab-measurements; the trend is shown in @fig-curve.

#figure(
  table(
    columns: (1fr, 1fr, 1fr),
    align: center,
    stroke: 0.5pt + luma(150),
    fill: (_, y) => if y == 0 { luma(235) },
    table.header[*Trial*][*Distance $d$ (m)*][*Time $t$ (s)*],
    [1], [1.00], [0.52],
    [2], [1.00], [0.49],
    [3], [1.00], [0.51],
  ),
  caption: [Measurements taken during the experiment.],
) <tab-measurements>

#figure(
  kind: image,
  supplement: [Figure],
  rect(width: 70%, height: 5cm, stroke: 0.5pt + luma(150), fill: luma(248))[
    #align(center + horizon)[Insert your chart here: `#image("figure.png")`]
  ],
  caption: [Trend of the measured quantity.],
) <fig-curve>

= Discussion

Compare your results with the theory. List the sources of error (precision of the devices, measuring conditions) and estimate the final uncertainty. You can cite a source: @example.

= Conclusion

Answer the objective: does the measurement confirm the theory? How precisely?

#bibliography("references.bib", title: "References")
