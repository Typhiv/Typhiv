#import "../outils.typ": *
#import "../schemas.typ": *

= The home page

This is the first page you see when you open Typhiv, and the one you return to with the *Home* button (top left).
It brings together your projects, the templates and the tools for creating new ones.

#ecran("images-en/accueil.jpg", [The home page: the search bar, the creation buttons, then your projects as covers.])

== The buttons at the top

#tableau(
  ([Search for a project], [Type a few letters: the list narrows down to projects whose name matches, with those of *your teams* below (Esc clears the search).]),
  ([#bouton[New project]], [Creates a project from a template (see below).]),
  ([#bouton[Open a folder…]], [Opens a folder that already contains `.typ` files (shortcut #touche[Ctrl] + #touche[O]).]),
  ([#bouton[Import a document…]], [Turns a Word, PowerPoint, Excel, PDF or LaTeX file into a Typst project (“Exporting” chapter).]),
  ([#bouton[Clone from GitHub…]], [Gets a project that is on GitHub (yours or a colleague's) onto your computer. Shortcut #touche[Ctrl] + #touche[Shift] + #touche[O].]),
  ([#bouton[Manage Git and GitHub…]], [Clean up, disconnect or delete a project's history, and see your GitHub repositories.]),
  ([#bouton[⋯]], [Rarer actions: pin a folder without opening it, clear the list of recent projects (your folders are not touched).]),
  ([GitHub badge], [Top right: your GitHub account, its state (signed in or not) and switching accounts.]),
)

== Your projects as covers

Each project is a *coloured cover* showing the real first page of its document. The date under the name tells
when you last opened it. One click opens the project.

- *Hover over* a cover to show its buttons: pin, rename, move, remove from the list.
- *Right-click* (or the #bouton[⋯] button under the cover): the project's *colour*, open, pin to the top (and, for a pinned project, move it one place forward or back), rename (on the computer, and on GitHub if you wish), move the folder, *Show in File Explorer*, *Remove from the home page* (the folder is not deleted) and *Delete the folder…*.
- The buttons to the right of "My projects" switch between *covers* and a more compact *list*.
- The arrow to the left of each section *folds* or unfolds it.
- A project whose folder has been deleted from the computer leaves the list by itself.

=== A project's colour

Five classic colours are offered; #bouton[Other] opens a colour picker to choose exactly the one you want.
The colour only helps you recognise your projects at a glance.

=== Deleting a whole project

Right-click a project → #bouton[Delete the folder…] (or the bin icon). For safety, Typhiv asks you to
*type the folder's name*. The folder goes to the *computer's trash*: it is never erased for good.
To get it back, open the *Trash* page (on the left of the home page): under *Deleted projects*, #bouton[↩ Put back] returns the whole folder to its place.

#attention[Typhiv refuses to delete a whole drive, your personal folder, the Desktop, Documents, or a folder that contains no `.typ` file.]

== Pinned

The projects (or files) you use most stay at the top, under *Pinned*. Hover over a project and click 📌,
or click 📌 next to a file inside a project. #bouton[Pin a folder…] pins a folder without opening it.

The two small buttons on the right show the pinned folders with their first page, or as a list.

== Creating a project

#ecran("images-en/nouveau-projet.jpg", [The "New project" window: the template on the left; the cover preview, name, colour and location on the right.], largeur: 88%)

#etapes(
  [Choose a *template*: Empty project, Report, Letter, Semester project, Lab report, CV, Meeting minutes, Presentation, Demo presentation…
   Templates marked *Built in* work without internet; their sample text is written in the language of the app.],
  [Give the project a *name*. The cover preview updates.],
  [Choose a *colour*, and the *location* (the folder where the project will be created; the #bouton[…] button picks another one).],
  [#bouton[Create]. The project opens at once.],
)

== Templates

#tableau(titres: ([Section], [What it contains]),
  ([Built-in templates], [Report, semester project, lab report, CV, meeting minutes, presentation, letter: delivered with Typhiv, no internet needed. *Demo presentation* shows each feature in nine slides, with a real video: replace the text with yours.]),
  ([Official templates], [The templates of *Typst Universe* (Typst's official catalogue), with a preview of their first page. Internet is needed to download them the first time.]),
  ([My templates], [Your own projects saved as templates (in a project: #bouton[Tools] → *Save as template…*). You can rename, edit and duplicate them.]),
  ([Team templates], [In a GitHub team, the shared templates are offered first (see the chapter on teams).]),
)

#savoir[You can also add GitHub repositories of templates (one per line, "owner/repository") in the Settings.]

== The left bar of the home page

#tableau(titres: ([Icon], [Role]),
  ([Home], [The home page.]),
  ([Contacts], [Your address book: a nickname for each GitHub username. Nicknames are shown everywhere (members, history, discussions) and are used to mention someone with "@".]),
  ([Trash], [Projects deleted as a whole, and the files and folders deleted from your recent and pinned projects. One click puts them back. A team's administrators also find its deleted projects and sub-teams there.]),
  ([Snippets], [Your ready-made pieces of code (see the "Writing" chapter).]),
  ([🔔 Notifications], [A colleague's new version, a reservation, a team invitation, a comment aimed at you…]),
  ([☾ Theme], [Switches between the dark and light themes (#touche[Ctrl] + #touche[Alt] + #touche[T]).]),
  ([⚙ Settings], [All the preferences ("Settings" chapter).]),
  ([? Help], [The built-in help, this guide, the video and the guided tour (#touche[F1]).]),
)

#astuce[The icons of the left bar can be *moved with the mouse*: drag them to change their order.]

== Opening a file from File Explorer

Double-click a `.typ` file in Windows File Explorer: it opens in Typhiv. If Typhiv is already open,
the file opens in the same window (Typhiv does not start twice).
