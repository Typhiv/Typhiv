#import "../outils.typ": *
#import "../schemas.typ": *

= The project's files

A Typhiv project is an *ordinary folder* on your computer: you can also open it in File Explorer, copy it to a USB stick, or email it as a zip.

#grid(columns: (42%, 1fr), gutter: 1.2em,
  ecran("images-en/panneau-fichiers.jpg", [The Files panel.]),
  [
    == The Files panel

    - Folders are yellow, and each file has an icon for its type (text, image, PDF, data…).
    - The *Filter…* box narrows the list down to matching names.
    - The *MAIN* tag marks the *main file*: the one Typst compiles. The others are attached to it with `#include` (chapters) or `#import` (libraries).
    - The buttons at the top: new file, new folder, import files, ↻ read the folder again.
    - A *red dot* marks a file not saved yet, even inside a closed folder.
  ],
)

== Actions when hovering over a file

#tableau(titres: ([Icon], [Action]),
  ([★], [Make it the *main file*.]),
  ([⤴], [*Insert into the code* the right call: `#include "chapter.typ"`, `image("assets/photo.jpg")`…]),
  ([✎], [*Rename*. The `#include` lines that mention it are corrected.]),
  ([📌], [*Pin* (it appears on the home page).]),
  ([✋], ["*I'm working on it*": tells your colleagues on GitHub ("Sharing" chapter).]),
  ([abc], [*No spell check*: this file is not checked (code appendices, quotations in a foreign language).]),
  ([✕], [*Delete*: the file goes to the computer's trash.]),
)

- *Dragging* a file into another folder moves it, and Typhiv corrects the `#include` lines concerned.
- *Dragging from the desktop*: images and PDFs are copied into `assets/`, `.typ` files to the root.
- A file created *outside* Typhiv (for example an image saved from another program) appears by itself.
- A file *changed outside* Typhiv (AI assistant, another editor, syncing) is read again by itself within a few seconds. If you had also changed it here, Typhiv overwrites nothing: it asks which version to keep, or keeps *both*.
- The `build/` folder (where exported PDFs go) is visible here, but ignored everywhere else.

== Opening something other than Typst

A click on an *image* or a *PDF* displays it. The #bouton[Replace…] button puts another file in its place, *under the same name*:
your document keeps working. *Markdown*, *BibTeX*, *JSON*, *CSV*… files open in the editor.

A click on a *Word*, *Excel* or *PowerPoint* document offers to open it in its program, to read and edit it: save there, and the file of the project is up to date. Recent documents can also be converted to Typst.

== The trash

Deleting a file or a folder sends it to the *computer's trash*. A #bouton[Trash] button then appears
in the project's left bar: it lists what was deleted *in this project*, and puts it back with one click.
The *Trash* page of the home page shows the same for all your recent and pinned projects, and above that the *projects deleted as a whole*:
#bouton[↩ Put back] returns the whole folder to its place and to the home page.

#attention[On Mac, Typhiv cannot read the trash: open the computer's own trash to get a file or a project back.]

#savoir[If the computer's trash refuses a file (network drive, USB stick…), Typhiv asks you before deleting it for good.]

== Very large files

GitHub refuses files over 100 MB. Typhiv leaves them *out of the versions* (they stay on your computer) and tells you so,
instead of blocking the upload. If an upload is already blocked, #bouton[Repair the upload] unblocks it without touching the old history.

#astuce[#bouton[Tools] → *Lighten heavy images* creates reduced copies (1600 pixels at most) in `images-reduites/`.
  Your originals are never modified; point to the copies for a lighter PDF.]
