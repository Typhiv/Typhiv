#import "../outils.typ": *
#import "../schemas.typ": *

= The project window

When a project is open, the window is divided into four areas.

#ecran("images-en/projet.jpg", [The four areas of an open project.])

#schema-processus(([Left bar], [Panel], [Editor], [Preview]), couleurs: "bleu")

#tableau(titres: ([Area], [What it is for]),
  ([Left bar], [One icon per panel: Files, Search, Versions, Snippets, Symbols, References, Comments, Spelling, Outline, Format, Share, Assistant. One click opens the panel, a second one closes it.]),
  ([Panel], [The content of the chosen icon. Drag its right edge to widen it; #touche[Ctrl] + #touche[Alt] + #touche[B] hides or shows it.]),
  ([Editor], [The Typst code, with one tab per open file.]),
  ([Preview], [The PDF, updated while you type.]),
)

== The top bar

#ecran("images-en/projet-barre.jpg", [The top bar, from left to right.])

#tableau(titres: ([Element], [Role]),
  ([📁 Project name], [Reminds you which project is open.]),
  ([#bouton[Main file] / #bouton[Open file]], [What the preview shows: the whole document (from the main file, marked *MAIN*), or only the file you are editing.]),
  ([→ main.typ], [The current main file.]),
  ([#bouton[Both] / #bouton[Code] / #bouton[Preview]], [Show the editor and the preview side by side, or one of the two in large.]),
  ([#bouton[▶ Present]], [Full-screen presentation (#touche[F5]), see the "Presenting" chapter.]),
  ([#bouton[⇢ Preview]], [On: the preview follows your cursor. Off: you can look elsewhere in the PDF while you write.]),
  ([#bouton[⧉]], [The preview in a *separate window*, for example on a second screen.]),
  ([#bouton[⬇ Export]], [PDF, PDF/A, images, handout, and "Ready to hand in?".]),
  ([#bouton[Tools]], [Zip archive, template, offline packages, backups, file check, lighter images, fonts.]),
  ([#bouton[Folder ▾]], [Open another folder, new project, clone, rename, move, duplicate, close.]),
)

== The status bar, at the very bottom

It sums up the state of the document at a glance:

- *✔ No errors*, or the number of errors: a click on the errors takes you to the first one;
- the *compile time*: how long Typst took to redo the PDF;
- the number of *words* and *pages*;
- *✓ Saved* (or a red dot on files not saved yet);
- *GitHub*: signed in or not, and the version of Typst in use (0.15.1).

#savoir["Compiling…" only appears if the update takes more than half a second: it no longer flickers at every letter.]

== The "Folder" menu

#ecran("images-en/menu-dossier.jpg", [The "Folder" menu.], largeur: 45%)

#tableau(titres: ([Command], [What it does]),
  ([Open another folder…], [Closes this project and opens another one.]),
  ([New project…], [The creation window, as on the home page.]),
  ([Clone from GitHub…], [Gets a project from GitHub.]),
  ([Rename project…], [Renames the folder (and, if it is on GitHub, offers to rename the repository).]),
  ([Move folder…], [Puts the project elsewhere on the computer, without breaking anything.]),
  ([Open folder location], [Shows the folder in File Explorer.]),
  ([Manage Git and GitHub…], [Clean up or disconnect the history.]),
  ([Duplicate this project…], [A complete copy, under another name.]),
  ([This project is a template…], [Keeps it as a starting point for other projects.]),
  ([Close this folder], [Returns to the home page.]),
)

== The command palette

#touche[Ctrl] + #touche[K] opens the *palette*: type what you want to do ("export", "theme", "settings"…) and choose.
All of Typhiv's commands are there, with their shortcut if they have one.

#ecran("images-en/palette.jpg", [The command palette (#touche[Ctrl] + #touche[K]).], largeur: 70%)

#astuce[#touche[Ctrl] + #touche[P] opens quick open: type the beginning of a file name, a heading or a label to jump to it.]

== Second window and second screen

The #bouton[⧉] button opens the *preview alone* in another window, which you can place on a second screen.
Only the main window compiles: the second one receives the finished pages. Closing the main window (or the project) closes the second one too.

#pasteste[Working with two real screens has not been tried everywhere yet.]
