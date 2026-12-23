#set page(paper: "a4", margin: (x: 2.5cm, y: 2.5cm))
#set text(font: "Libertinus Serif", size: 11pt, lang: "de")
#set par(justify: true, leading: 0.8em)

// {{name}}
Vorname Nachname \
Beispielstraße 1 \
10115 Berlin

#align(right)[
  Empfänger \
Beispielallee 2 \
80331 München \
#v(0.5em)
  Berlin, den #datetime.today().display("[day].[month].[year]")
]

#v(1.5em)
*Betreff: *…

#v(1em)
Sehr geehrte Damen und Herren,

Text des Briefes.

Mit freundlichen Grüßen

#v(2em)
Vorname Nachname
