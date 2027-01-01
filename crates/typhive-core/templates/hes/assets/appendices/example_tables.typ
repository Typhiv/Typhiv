// APPENDIX FILE: simply write Typst content (tables, text, images...).
// Declaration in main.typ (inside the #appendices[ ... ] block):
//   #appendix-typ("example_tables.typ", "Tableaux de mesures", label: <ann:reference3>)
// Reference in the text: @ann:reference3  ->  "Appendix X" (the letter is assigned automatically)
//
// The title "Appendix X: ..." is added automatically: no title needed here.
// #figure(...) can be used here (images, tables, code): they do not appear in the
// report's lists and their numbering restarts at 1 in each appendix.

#table(
  columns: (auto, 20%, 1fr, 25%),
  inset: 8pt,
  align: horizon,
  stroke: 0.5pt + luma(150),
  fill: (x, y) => {
    if y == 0 { green.lighten(80%) } else if x == 0 { blue.lighten(80%) } else { none }
  },
  [*Fréquence*], [*Intensité (mA)*], [*Réactance (Ω)*], [*Inductance (mH)*],
  [1 kHz], [267.33], [13.96], [2.2],
  [1.5 kHz], [178.02], [21.46], [2.2],
  [2 kHz], [133.65], [28.92], [2.2],
)

#v(1cm)

#image("/assets/picture/picture_template/example.png", width: 70%)
