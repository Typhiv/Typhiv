// CV — {{name}}
// Replace the sample texts. Each “#entry(…)” is one line of the CV: copy it to add more.
#let accent = rgb("#1f5f8b")
#let grey = luma(90)

#set document(title: "{{name}}")
#set page(paper: "a4", margin: (x: 1.9cm, y: 1.6cm))
#set text(font: "Libertinus Serif", size: 10.5pt, lang: "en")
#set par(justify: false, leading: 0.62em)
#set list(indent: 0.4em, body-indent: 0.5em, spacing: 0.5em)

#let section(title) = {
  v(0.9em)
  text(size: 11.5pt, weight: "bold", fill: accent, tracking: 0.04em, upper(title))
  v(-0.55em)
  line(length: 100%, stroke: 0.7pt + accent)
  v(0.2em)
}

#let entry(when, title, place: none, body) = grid(
  columns: (3.3cm, 1fr),
  gutter: 0.9em,
  text(fill: grey)[#when],
  [*#title*#if place != none [ — #place]\ #body],
)
#v(0.15em)

// ── Header ─────────────────────────────────────────────────
#align(center)[
  #text(size: 26pt, weight: "bold", fill: accent)[First Last]\
  #v(0.2em)
  #text(size: 12pt, fill: grey)[Position you are looking for]\
  #v(0.35em)
  name\@example.com #h(0.8em) · #h(0.8em) +44 7700 900000 #h(0.8em) · #h(0.8em) City, Country
]

#section[Profile]
Two or three sentences about your background, your strengths and what you are looking for.

#section[Work experience]
#entry("2023 – today", "Current position", place: "Company, City")[
  - Main task or achievement, with a measurable result if possible.
  - Another important responsibility.
]
#v(0.5em)
#entry("2021 – 2023", "Previous position", place: "Other company, City")[
  - What you achieved.
  - The tools or methods you used.
]

#section[Education]
#entry("2018 – 2021", "Degree obtained", place: "School or university")[Grade, major, notable project.]
#v(0.5em)
#entry("2018", "Secondary school diploma", place: "Secondary school")[Subjects, grade.]

#section[Skills]
#grid(
  columns: (3.3cm, 1fr),
  gutter: 0.9em,
  row-gutter: 0.6em,
  text(fill: grey)[Technical], [Typst, Python, spreadsheets, project management],
  text(fill: grey)[Tools], [Git, office software, presentation tools],
  text(fill: grey)[Strengths], [Accuracy, independence, teamwork],
)

#section[Languages]
#grid(
  columns: (3.3cm, 1fr),
  gutter: 0.9em,
  row-gutter: 0.6em,
  text(fill: grey)[English], [Native speaker],
  text(fill: grey)[French], [Fluent (level C1)],
  text(fill: grey)[German], [Basic (level A2)],
)

#section[Interests]
Sport, reading, volunteering: one line is enough.
