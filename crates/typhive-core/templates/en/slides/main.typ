// Presentation — {{name}}
// Each level 1 heading (= …) starts a new slide. “==” headings are subtitles.
// #notes[…]: your notes, visible only on the presenter screen. #pas-a-pas + #apparait(2)[…]: content that appears step by step.
#import "diapo.typ": *
#let accent = rgb("#1f5f8b")
#let backdrop = rgb("#f4f7fa")

#set document(title: "{{name}}")
#set page(
  paper: "presentation-16-9",
  margin: (x: 2.2cm, top: 1.8cm, bottom: 1.9cm),
  fill: backdrop,
  footer: context {
    set text(size: 11pt, fill: luma(110))
    [{{name}} #h(1fr) #counter(page).display("1 / 1", both: true)]
  },
)
#set text(font: "Libertinus Serif", size: 22pt, lang: "en")
#set par(leading: 0.7em)
#set list(spacing: 0.7em)
#show heading.where(level: 1): it => {
  pagebreak(weak: true)
  block(below: 0.6em, text(size: 36pt, weight: "bold", fill: accent, it.body))
}
#show heading.where(level: 2): it => block(above: 0.4em, below: 0.5em, text(size: 24pt, weight: "bold", fill: luma(60), it.body))

// ── Title slide ───────────────────────────────────────────
#page(margin: 2.5cm, fill: accent, footer: none)[
  #set text(fill: white)
  #align(left + horizon)[
    #text(size: 44pt, weight: "bold")[{{name}}]
    #v(0.5em)
    #text(size: 22pt)[Subtitle of the presentation]
    #v(2em)
    #text(size: 16pt)[First Last · #datetime.today().display("[month repr:long] [day padding:none], [year]")]
  ]
]

= Outline

+ Background
+ Method
+ Results
+ Conclusion

#notes[Your notes appear here, below the slides, on the presenter screen (press P during the presentation).]

#pas-a-pas[
  = Background

  - One idea per line, no long sentences
  #apparait(2)[- Three or four points at most]
  #apparait(3)[- Show rather than write]

  #notes[The points appear one by one: right arrow for the next one.]
]

= Method

#grid(
  columns: (1fr, 1fr),
  gutter: 1.5cm,
  [
    == Step 1
    Briefly describe the first step.
  ],
  [
    == Step 2
    Then the second one, next to it.
  ],
)

= Results

#align(center)[
  #rect(width: 80%, height: 6.5cm, stroke: 1pt + luma(170), fill: white)[
    #align(center + horizon)[
      #text(size: 16pt, fill: luma(110))[Insert an image: `#image("image.png", height: 6cm)`]
    ]
  ]
]

= Conclusion

- Key takeaway
- Next steps
- Thank you for your attention: questions?
