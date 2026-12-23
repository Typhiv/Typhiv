#set page(paper: "a4", margin: (x: 2.5cm, y: 2.5cm))
#set text(font: "Libertinus Serif", size: 11pt, lang: "en")
#set par(justify: true, leading: 0.8em)

// {{name}}
First Last \
1 Example Street \
London SW1A 1AA

#align(right)[
  Recipient \
2 Example Avenue \
Manchester M1 1AA \
#v(0.5em)
  London, #datetime.today().display("[month repr:long] [day padding:none], [year]")
]

#v(1.5em)
*Subject: *…

#v(1em)
Dear Sir or Madam,

Body of the letter.

Yours faithfully,

#v(2em)
First Last
