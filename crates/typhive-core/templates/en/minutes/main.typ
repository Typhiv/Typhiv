// Meeting minutes — {{name}}
#let accent = rgb("#2b6a4f")

#set document(title: "{{name}}")
#set page(paper: "a4", margin: (x: 2.2cm, y: 2.2cm), numbering: "1 / 1", number-align: right)
#set text(font: "Libertinus Serif", size: 11pt, lang: "en")
#set par(justify: true)
#set heading(numbering: none)
#show heading.where(level: 1): it => block(above: 1.6em, below: 0.7em)[
  #text(fill: accent, size: 13pt, it.body)
  #v(-0.5em)
  #line(length: 100%, stroke: 0.6pt + accent)
]

#text(size: 22pt, weight: "bold")[Meeting minutes]\
#text(size: 13pt, fill: luma(90))[{{name}}]

#v(0.8em)
#grid(
  columns: (3.2cm, 1fr),
  row-gutter: 0.6em,
  [*Date*], [January 1, 2026, 2:00 – 3:30 pm],
  [*Place*], [Room or video call link],
  [*Minutes by*], [First Last],
  [*Present*], [First Last, First Last, First Last],
  [*Apologies*], [First Last],
)

= Agenda

+ Progress update
+ Topic to decide
+ Any other business

= Discussion

== Progress update
Summary of the discussion in a few sentences: what was said, by whom, and what to remember.

== Topic to decide
The options considered and the arguments exchanged.

= Decisions

- *Decision 1.* What was decided, in one sentence.
- *Decision 2.* Another decision made during the meeting.

= Action items

#table(
  columns: (2.2fr, 1.1fr, 1fr),
  stroke: 0.5pt + luma(170),
  inset: 7pt,
  fill: (_, y) => if y == 0 { accent.lighten(80%) },
  table.header[*Action*][*Owner*][*Due*],
  [Write the first draft of the document], [Name], [Jan 15, 2026],
  [Send the invitation to the team], [Name], [Jan 8, 2026],
  [Approve the budget], [Name], [Jan 22, 2026],
)

= Next meeting

February 1, 2026, 2:00 pm, same place. Planned topics: review of the action items, schedule update.
