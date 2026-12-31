#import "../outils.typ": *
#import "../schemas.typ": *

= Presenting

Typhiv shows your document *full screen, page by page*, like a slide show. With a document in presentation format,
you have everything you need: notes, step-by-step reveal, presenter view, pen, laser.

== Preparing the slides

Everything is in the *Format* panel, on the left. The *Presentation* section has #bouton[Slide], #bouton[Speaker note]
and #bouton[Step-by-step reveal]; the *Insert* section has #bouton[Diagram], #bouton[Video], #bouton[Visual formula] and #bouton[Table].
What you insert goes where the cursor is.

A presentation has *wide pages*, one per slide. In an ordinary document, #bouton[Theme] and #bouton[Sort slides] explain
how to make one.

The easiest way to start: the *Demo presentation* template (new project). Each of its slides shows one feature; keep the ones
you need.

== Choosing a theme

*Format* panel, *Presentation* section, #bouton[Theme] button: choose a theme, and the preview shows *your* presentation with its colours, its font and its headings.
Change whatever you like (a colour, the font, the footer), then #bouton[Use this theme].

#ecran("images-en/theme.jpg", [The theme is tried on your own slides before it is applied.])

The settings are in the small `theme.typ` file of the project, one per line: the whole presentation follows. #bouton[Remove the theme], in the same window, brings the old look back.
A colour written by hand in a slide does not change.

== Sorting, copying and hiding slides

#bouton[Sort slides], in the same place, shows all the slides as thumbnails. *Drag one with the mouse* to move it;
#bouton[Copy] adds a copy, #bouton[Hide] takes it out of the presentation without deleting it: it stays in grey in your text. Nothing changes before #bouton[Save].

#ecran("images-en/trier.jpg", [Sorting the slides. The small sign between them: a transition is chosen.])

A slide that contains a setting for the next ones (⚙) stays in its place. Your kept annotations follow the page number, not the slide.

*Slide too full*: when some text spills onto a second page, or is too small for the back of the room, *⚠ slide to check* appears at the bottom of the window.
Click it, then #bouton[Split in two]. The alert can be turned off in the settings.

*Transitions*: in the *Presentation* section, choose an effect #bouton[Between slides] and another one for #bouton[Points that appear]: *fade*, *slide in*, *wipe* or *light zoom*.
For a point that appears, only that point moves. A small sign between the slides, in the preview, recalls that a transition is chosen. The PDF has none; the web presentation does (points appear there with a fade or a wipe).

*Setting a single slide*: in #bouton[Sort slides], click the sign between two slides to choose their transition, or click a slide to open its settings.
Each point is listed with the moment it appears (*from the start*, *click 1*, *click 2*…): change it, or choose #bouton[One by one]. The arrows below the small picture show the slide click by click.
The transition is written above the slide, on a line you can change by hand: `// transition: fade, points: wipe`.

== Starting the presentation

#bouton[▶ Present] at the top, or #touche[F5]. #touche[Esc] stops it.

#ecran("images-en/presentation.jpg", [The full-screen presentation, with the buttons at the top.])

#tableau(titres: ([Key / gesture], [Effect]),
  ([#touche[→] #touche[Space] / #touche[←]], [Next / previous slide (or step).]),
  ([Swipe with a finger], [Next / previous on a touch screen.]),
  ([#touche[G]], [*Grid* of all the slides: click one to go there.]),
  ([#touche[B] / #touche[W]], [*Black* / *white* screen (to bring the attention back to you).]),
  ([#touche[L]], [*Laser*: a red dot follows the mouse.]),
  ([#touche[D]], [*Draw* with the pen.]),
  ([#touche[P]], [Open the *presenter view*.]),
  ([#touche[Ctrl] + wheel, double-click], [Zoom in on a detail; double-click returns to the whole page.]),
)

#ecran("images-en/presentation-grille.jpg", [The grid (#touche[G]).], largeur: 70%)

== Preparing your slides

The "/" menu offers *Speaker note* and *Step-by-step reveal*. It adds the file `diapo.typ` to the project:

```typ
#import "diapo.typ": *

#pas-a-pas[
  = Three types of eruptions
  #notes[Start with the photo of Etna.]
  - Effusive: the lava flows
  #apparait(2)[- Explosive: ash and bombs]
  #apparait(3)[- Mixed: a bit of both]
]
```

- `#notes[…]`: visible *only to you*, in the presenter view. Nothing in the PDF.
- `#pas-a-pas[…]` ("step by step") wraps *the whole slide*: everything stays visible, and each `#apparait` is added to it. A text written around it moves inside by itself.
  The #bouton[Step-by-step reveal] button does it for you, and adds one more point at each click.
- `#apparait(2)[…]` ("appears"): this piece only appears at the *2nd step*. The preview and the exports show the slide *only once, complete*;
  the points arrive one by one while you present. A title written above `#pas-a-pas` stays visible too.

#ecran("images-en/presentation-etape.jpg", [A slide at its first step.], largeur: 70%)

#savoir[Presentations made with the *touying* or *polylux* packages are supported too: their notes are read.]

== The presenter view

Typhiv becomes *your* screen: you see what the audience does not. The slides open in a *separate window*, without any button: drag it to the audience's screen, then double-click it for full screen (or #bouton[⛶ Full screen]). When you leave (#bouton[✕ Leave]), that window closes: the audience sees the desktop, never your code. Closed by mistake? The presentation goes on, and #bouton[Reopen it] brings it back.

#ecran("images-en/presentateur.jpg", [The presenter view.])

- *Timer* and *clock*; *Planned duration*: the remaining time is displayed and turns orange, then red; buttons to pause and reset it.
- *Current* and *next slide*, and your position in plain words (slide 1 of 3, and how many clicks are left).
- Your *notes*, in large: #bouton[A−] #bouton[A+] change their size, #bouton[✎ Edit] corrects them in place (the code is updated). No note yet? Click #bouton[＋ Add a note]: Typhiv puts it in the right place in the document, without changing anything on the slide. Whatever is not saved is offered to you *when you leave the presentation*.
- Buttons for *all slides*, *black screen*, *white*, #bouton[←] #bouton[→].
- A *video* on the slide also plays here, without sound. Playback, volume, speed and position act on the one the audience sees; the sound comes from the computer, through the output chosen in Windows or macOS.
- The areas can be *resized* by dragging their edges; Typhiv remembers your layout.

== Annotating during the presentation

The annotate button (or #touche[D]) opens the toolbar.

#ecran("images-en/presentation-annoter.jpg", [The annotation bar, at the bottom of the screen.])

#tableau(titres: ([Tool], [Use]),
  ([Laser, pen, highlighter], [Point, write, underline freehand.]),
  ([Arrow, frame, shapes ★], [Arrows (with or without a head), frames, star, tick, cross, circle, heart.]),
  ([Label], [A word, centred on the spot you click.]),
  ([Typst box (T)], [Real Typst: formulas, lists… Adjustable font size and width; 🔒 keeps the text at its size when you enlarge the box.]),
  ([Move ✥], [Choose an annotation, move it, enlarge it with its handles, change its colour.]),
  ([Eraser, Clear the page], [Remove one annotation, or all those on the page.]),
  ([Keep (n)], [Typhiv offers to keep the annotations when you close the project.]),
)

Once kept, the annotations become a *layer*, stored in the project's `annotations` folder and added to the PDF. If it has a problem, an orange message warns you and the document is made without it. The preview's #bouton[✏️ Layer] button shows or hides it.

== Putting a video in a slide

Type #touche[/] then *Video*. Choose a file, or paste its path or a link. Typhiv writes the code and adds the `video.typ` file to the project:

```typ
#import "video.typ": video

#video("videos/flight.mp4", apercu: "videos/flight.jpg", width: 80%)
```

- *File on the computer*: MP4 (H.264 encoding, the safest) or WebM. Outside the project, two choices: *Link* (the file stays where it is) or *Copy into the project*.
- *YouTube and Vimeo*: paste the link. Internet is needed, and Typhiv asks once per project.
- *Another site, or a OneDrive link*: a button opens the browser.

The document and the PDF show a picture. When presenting (#touche[F5]), the video starts *when you decide*:

#tableau(titres: ([Key / button], [Effect]),
  ([#touche[K], or a click on the picture], [Play or pause the video.]),
  ([#touche[M]], [Turn the sound off or on.]),
  ([#bouton[⛶]], [Enlarge the video to the whole screen, then put it back.]),
  ([Presenter view], [The same controls, with the elapsed and remaining time.]),
)

The video stops when you change slides. It goes on from one step of a `#pas-a-pas` to the next.

The path can also start with `bureau:` (Desktop), `documents:`, `videos:`, `telechargements:` (Downloads) or `onedrive:`, for example `#video("bureau:Course/flight.mp4")`: each computer finds its own folder. Other options: `automatique: true` (starts by itself), `boucle: true` (repeats), `muet: true` (muted), `debut: 10`, `fin: 25` (start and end, in seconds).

#savoir[Before the first slide, Typhiv lists the videos to sort out: to allow, not found, or “online-only” in OneDrive. *✓ Ready to hand in?* also lists the ones your colleagues will not have.]

== Exporting a presentation

*Export* menu: *Slide handout* (the last step of each slide, several per page) and *Handout with notes*.
Next to the PDF, Typhiv also writes a `.pdfpc` file for PDF presentation programs (pdfpc, Impressive…).

*Web presentation* creates a folder with the slides and a copy of the videos. Double-click `presentation.html`: it opens in a browser, without internet or Typhiv, even from a USB stick. Same keys as here, and #touche[F] for full screen. The size is announced first; your notes are not included. A YouTube video is replaced by its picture and a button to the site.

#pasteste[Never tried with two real screens, a touch screen or a pen. The `.pdfpc` file has not been tried with the real pdfpc program.]
