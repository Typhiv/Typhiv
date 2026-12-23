// Term paper — {{name}}
#let accent = rgb("#7a1f2b")

#set document(title: "{{name}}")
#set text(font: "Libertinus Serif", size: 11pt, lang: "en")
#set par(justify: true, leading: 0.7em, first-line-indent: 0pt)
#set heading(numbering: "1.1")
#set math.equation(numbering: "(1)")
#show heading.where(level: 1): it => {
  pagebreak(weak: true)
  v(1.5cm)
  block[
    #text(size: 11pt, fill: luma(110))[#if it.numbering != none [#if it.numbering == "A.1" [Appendix] else [Chapter] #counter(heading).display()]]\
    #v(0.2em)
    #text(size: 22pt, weight: "bold", fill: accent, it.body)
  ]
  v(0.8cm)
}
#show heading.where(level: 2): set text(size: 14pt)
#show heading.where(level: 3): set text(size: 12pt, style: "italic")
#show figure.caption: set text(size: 9.5pt)
#show link: set text(fill: accent)

// ── Cover page ───────────────────────────────────────────
#page(paper: "a4", margin: 3cm, numbering: none, header: none)[
  #align(center)[
    #text(size: 12pt, tracking: 0.12em, fill: luma(90))[SCHOOL NAME · PROGRAM]
    #v(1fr)
    #text(size: 11pt, tracking: 0.1em)[TERM PAPER]
    #v(0.8em)
    #text(size: 28pt, weight: "bold", fill: accent)[{{name}}]
    #v(0.6em)
    #text(size: 14pt, fill: luma(80))[Subtitle or research question]
    #v(2fr)
    #grid(
      columns: (auto, auto),
      column-gutter: 1.2em,
      row-gutter: 0.7em,
      align: (right, left),
      [*Author*], [First Last],
      [*Supervisor*], [First Last],
      [*Term*], [Fall 2026],
      [*Date*], [#datetime.today().display("[month repr:long] [day padding:none], [year]")],
    )
  ]
]

// ── Front matter (Roman page numbers) ─────────────────────
#set page(paper: "a4", margin: (x: 2.6cm, y: 2.8cm), numbering: "i", number-align: center)
#counter(page).update(1)

#heading(numbering: none, outlined: false)[Abstract]
Summarize in about ten lines the question, the method, the main results and the conclusion. This text must be understandable without reading the rest of the paper.

#v(1em)
*Keywords:* word one, word two, word three

#pagebreak()
#outline(title: [Contents], depth: 3, indent: auto)

// ── Main part (Arabic page numbers, running header) ───────
#set page(
  numbering: "1",
  // Running header: title of the current chapter, except on the page where a chapter starts.
  header: context {
    let chapters = query(selector(heading.where(level: 1, outlined: true)))
    let here-page = here().page()
    let before = chapters.filter(h => h.location().page() < here-page)
    if before.len() > 0 and not chapters.any(h => h.location().page() == here-page) {
      set text(size: 9pt, fill: luma(100))
      [#before.last().body #h(1fr) {{name}}]
      v(-0.6em)
      line(length: 100%, stroke: 0.4pt + luma(190))
    }
  },
)
#counter(page).update(1)

= Introduction

Present the context, the problem and the goal of the paper, then announce its structure.

= Related work

== First topic

Summarize what already exists and cite your sources @example.

== Second topic

A numbered equation: @energy.

$ E = m c^2 $ <energy>

= Method

Describe what you did precisely enough for someone else to repeat it.

#figure(
  kind: image,
  supplement: [Figure],
  rect(width: 75%, height: 4.5cm, stroke: 0.5pt + luma(150), fill: luma(248))[
    #align(center + horizon)[Diagram of the method: `#image("diagram.png")`]
  ],
  caption: [Overview of the method.],
) <fig-method>

@fig-method summarizes the steps.

= Results and discussion

#figure(
  table(
    columns: (1fr, 1fr, 1fr),
    align: center,
    stroke: 0.5pt + luma(150),
    fill: (_, y) => if y == 0 { luma(235) },
    table.header[*Case*][*Value*][*Deviation*],
    [A], [12.4], [+0.3],
    [B], [11.9], [−0.2],
  ),
  caption: [Main results.],
) <tab-results>

Interpret @tab-results: what do these figures show, and what are the limits of your approach?

= Conclusion

Restate the answer to the initial question, then suggest ways to go further.

#bibliography("references.bib", title: "Bibliography")

// ── Appendices──────────────────────────────────────────────
#set heading(numbering: "A.1")
#counter(heading).update(0)

= Additional data

Add detailed tables, code or questionnaires here.
