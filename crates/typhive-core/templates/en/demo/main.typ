// Demo presentation — {{name}}
// Each slide shows one feature of Typhiv. Keep the ones you need, delete the others, write your own text.
// A slide starts at each “= Title” and ends at the next one.
#import "diapo.typ": *
#import "schema/cycle.typ": schema-cycle
#import "video.typ": *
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
#set list(spacing: 0.8em)
#set enum(spacing: 0.8em)
#show heading.where(level: 1): it => {
  pagebreak(weak: true)
  block(below: 0.8em, text(size: 34pt, weight: "bold", fill: accent, it.body))
}

// ── Title slide ──
#page(margin: 2.5cm, fill: accent, footer: none)[
  #set text(fill: white)
  #align(left + horizon)[
    #text(size: 44pt, weight: "bold")[{{name}}]
    #v(0.5em)
    #text(size: 22pt)[A presentation that shows everything you can do]
    #v(2em)
    #text(size: 16pt)[#datetime.today().display("[day]/[month]/[year]")]
  ]
]

= Getting started

+ Press *F5*: the presentation fills the screen
+ Right arrow to move on, left arrow to go back
+ *P* key: the presenter view, with your notes and the time
+ *Esc* to come back here and write your text

#notes[This is a note: only you can see it, on the presenter view (P key). In the code, it is written between \#notes\[ and \].]

#pas-a-pas[
  = Points appear one by one

  - One idea at a time
  #apparait(2)[- The audience listens instead of reading ahead]
  #apparait(3)[- Right arrow for the next point]

  #notes[“Step-by-step reveal” button. The number says at which step the point appears.]
]

= A diagram from a list

#schema-cycle((
  [Idea],
  [Plan],
  [Trial],
  [Review],
))

#notes[“Diagram” button: type one line per item, then choose the shape (steps, cycle, org chart, pyramid…).]

= A video in the slide

#align(center, video("videos/demo.mp4", apercu: "videos/demo.png", width: 62%))

#align(center)[*K* key: play or pause · *M*: mute]

#notes[“Video” button: a file from your computer or a YouTube link. The PDF shows a picture; during the presentation (F5), the video plays.]

= Text and image side by side

#grid(
  columns: (1fr, 1.2fr),
  gutter: 1.5cm,
  [
    *Few words*

    - A picture says a lot
    - The text sums it up
  ],
  image("videos/demo.png", width: 100%),
)

#notes[Replace “videos/demo.png” with your own image: drag it into the window and it goes to the assets folder.]

= Figures and a formula

#align(center, table(
  columns: 3,
  inset: 10pt,
  stroke: 0.5pt + luma(180),
  fill: (x, y) => if y == 0 { accent.lighten(80%) },
  table.header([*Trip*], [*Time*], [*Price*]),
  [Train], [2 h 10], [38 €],
  [Bus], [3 h 05], [19 €],
  [On foot], [6 days], [0 €],
))

$ x = (-b plus.minus sqrt(b^2 - 4 a c)) / (2 a) $

#notes[“Table” button: paste straight from Excel. “Visual formula” button: fraction, root, integral, without knowing the code.]

= During the presentation

- *G*: all slides at a glance
- *L*: laser pointer
- *D*: draw on the slide
- *B* or *W*: black or white screen

#notes[What you draw can be kept: Typhiv asks you when you leave.]

= Your turn!

- Delete what you don't need, keep the rest
- “Slide” button to add one
- *Export*: PDF, PowerPoint, handout or web presentation

#notes[The handout puts two slides on a page, or three with your notes beside them.]
