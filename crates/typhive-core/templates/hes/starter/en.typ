#import "../layout/0_lib.typ": *

= Introduction

This template demonstrates the main features available for creating a professional laboratory report with HES-SO.

The files to edit in order to fully customise the template are in *settings* and *references*:
- *settings/name.typ*: authors, professors, title, language, cover page;
- *references/acronymes.typ* and *abreviations.typ*: the acronyms and the abbreviations;
- *references/termes.typ*: the words to explain (glossary);
- *references/refs.bib*: the bibliography sources (for example exported from Zotero).

== Objective

The objective is to study the behavior of electrical components in alternating current and to validate the results with established theories.

== Methodology

We used an experimental approach, carried out at @hei as part of @hesso, combined with a simulation for theoretical validation.

// 2. UTILITY BOXES

#pagebreak()
= Technical content

// Numbering forced for this example (@eq:... references require a numbered equation)
#set math.equation(numbering: "(1)")
== Numbered equations
Equation numbering is enabled with "numbering" in settings/name.typ (forced here for the example).

The inductive reactance is given by:
$ X_L = 2 pi f L $ <eq:reactance>

Total impedance can also be expressed as:
$ Z = sqrt(R^2 + X_L^2) $ <eq:impedance>

According to equation @eq:reactance, we can see that reactance varies linearly with frequency. Using equation @eq:impedance, we can calculate the total impedance of the circuit.

*Equation alignment*
$ s = S_d $

$
  f(x) &= (x + 1)^2 \
       &= x^2 + 2x + 1 \
       &= "Final result"
$

$
  & f(x) = x + 2 \
  & g(x) = x^2 + 5x + 6 \
  & "Result" = 42
$

== Tables and figures

#figure(
  table(
    columns: (auto, 20%, 1fr, 25%),
    inset: 8pt,
    align: horizon,
    stroke: 0.5pt + luma(150),
    fill: (x, y) => {
      if y == 0 { green.lighten(80%) } else if x == 0 { blue.lighten(80%) } else { none }
    },
    [*Frequency*], [*Current (mA)*], [*Reactance (Ω)*], [*Inductance (mH)*],
    [1 kHz], [267.33], [13.96], [2.2],
    [1.5 kHz], [178.02], [21.46], [2.2],
    [2 kHz], [133.65], [28.92], [2.2],
  ),
  caption: [Coil inductance measurements as a function of frequency],
)

The cutoff frequency is @ca 1 kHz.

#pagebreak()
== Charts

Charts allow you to visualize the evolution of experimental data.

#info-box[Charts are created with the *lilaq* library, which offers maximum flexibility for creating scientific curves and diagrams.]

Here is an example of a chart showing the evolution of inductive reactance as a function of frequency:

#show lq.selector(lq.diagram): set text(.9em)
#show: lq.set-tick(outset: 3pt, inset: 0pt)
#show: lq.set-diagram(
  xaxis: (mirror: (ticks: false)),
  yaxis: (mirror: (ticks: false)),
)

#figure(
  lq.diagram(
    lq.plot(
      (1, 1.5, 2),
      (13.96, 21.46, 28.92),
      yerr: 0,
      mark: "o",
      stroke: (dash: "dashed"),
      label: [Reactance],
    ),
    height: 4cm,
    xlabel: [Frequency (kHz)],
    xlim: (0.5, 2.5),
    ylabel: [Reactance [Ω]],
    ylim: (13, 30),
  ),
  caption: [Inductive reactance as a function of frequency],
) <fig:reactance>

As shown in @fig:reactance, the evolution of inductive reactance is linear and proportional to the frequency, in accordance with equation @eq:reactance.

#pagebreak()
== Photo with caption

#danger-box[Beware of image quality; if the files are too large, converting the Typst code to PDF will create a very heavy PDF file. It is possible to subsequently use #link("https://www.ilovepdf.com/fr/compresser_pdf", "I-love PDF") to reduce the file size.]

#figure(
  image("/assets/picture/picture_template/logo_photo.png", width: 20%),
  caption: [image name],
) <fig:cursor_schema1>

#figure(
  grid(
    columns: (1fr, 1fr),
    gutter: 10pt,

    // Left image
    image("/assets/picture/picture_template/logo_photo.png", width: 30%),

    // Right image
    image("/assets/picture/picture_template/logo_photo.png", width: 30%),
  ),
  caption: [how to integrate 2 images],
) <fig:double_image1>

the \photo function allows you to temporarily integrate another image
#photo(width: 50pt, name: "the name ")

#pagebreak()
== Source code

This section explains how to directly import code by doing:

*Control + C Control V* or by importing only lines of code

#code([Python code], ```python
def verifier_moteur():
    vitesse = 100
    if vitesse > 50:
      print("Attention")
      return True
```
)<code:code_c_>

To display a code block *without a caption or figure number*, simply replace the title with `none`:

#code(none, ```python
vitesse = 100
print(vitesse)
```
)

#code-file(read("/assets/code/example.py"), [Python file excerpt], start: 7, end: 11, lang: "python")<fig:mon_code>

#code-file(read("/assets/code/example.py"), [Python file excerpt], start: 1, end: 11, lang: "python")<fig:mon_code1>

#pagebreak()
= Examples of utility boxes & highlighter

This text contains elements #marker(color: yellow)[highlighted in yellow], #marker(color: rgb("FF6B6B"), opacity: 70%)[in red], and #marker(color: green, opacity: 50%)[in green].

Utility boxes allow you to highlight important information.

== Information box
#info-box[This is an information box. It contains important details and practical advice.]

== Warning box
#danger-box[Warning! This area contains an identified risk. Follow the safety instructions.]

== Validation box
#valid-box[Result validation was successful with 98% accuracy.]

== Error box
#fire-box[Critical error detected in the circuit at 14:30. Calibrate the instruments.]

== Idea box
#idea-box[Suggestion: use a better signal source to improve measurement accuracy.]

== TODO box
#todo-box[
  - Collect final data
  - Verify calculations
  - Write the conclusion
]

== Clear error messages

The boxes (`info-box`, `danger-box`...), `code`, `code-file`, `marker`, `photo`, `pdf` and the *settings* and *references* files check their arguments. On error, compilation stops with a message explaining what to fix, with an example. For instance `#info-box(42)` (a number instead of text) or `#code-file("/assets/code/example.py", [Title])` (a path instead of `read(...)`).

// 4. ACRONYMS, ABBREVIATIONS AND APPENDICES

#pagebreak()
= Acronyms and abbreviations

Acronyms are declared in *references/acronymes.typ* and abbreviations in *references/abreviations.typ*. Then just write their key in the text, for example @pwm: on first use the long form is displayed with the short form in brackets, afterwards only the short form appears (@hei, for example).

Each list is created automatically at the end of the document, but *only if at least one of its entries is cited*. With no acronym cited, the "List of Acronyms" does not exist; with no abbreviation cited, the "List of Abbreviations" does not exist. For more details, @cf the "Bibliography" section below.

= Appendices

Appendices are declared with `#pdf(...)` (see the top of this file) and given a label. *An appendix is only displayed if it is cited in the text*, just like an acronym: appendix @ann:reference1 is cited here, so it appears after the bibliography. Appendix `ann:reference2` is cited nowhere: it is ignored. To display it, simply write its reference in the text.

If no appendix is cited, neither the "Appendices" page nor the "List of Appendices" is created. Letters (A, B, C...) are only given to displayed appendices.

= Bibliography

The bibliography allows you to include a reference @Aut1 to a specific author or even a book. You should look at: *references/refs.bib*
The author is then displayed at the end of the document with the included descriptions.

// 5. CONCLUSION

#pagebreak()
= Conclusion

This report has demonstrated the complete use of the HES-SO template for Typst, including:

✅ Professional and automated layout \
✅ Colorful and customizable utility boxes \
✅ Tables and figures with captions \
✅ Numbered source code \
✅ Numbered equations with references \
✅ Lists of acronyms and abbreviations (only shown if used) \
✅ Appendices only shown if cited \
✅ Complete management of authors and professors \
✅ Automatic signature pages

The template is fully customizable via the settings/name.typ file.
