#import "../outils.typ": *
#import "../schemas.typ": *

= Welcome to Typhiv

== Typhiv in two sentences

*Typst* is a language for writing beautiful documents: reports, semester projects, CVs, letters,
presentations… You write text with a few simple signs (`= Title`, `*bold*`, `- list`), and Typst turns it into a polished PDF.

*Typhiv* is an editor for Typst that installs on your computer. You write on the left, and the PDF updates on the right,
almost at every letter. Everything stays in your folders, for free, *even without internet*. If you want, GitHub is there
to keep the history of your work and to work with others.

#ecran("images-en/projet.jpg", [An open project: files on the left, code in the middle, PDF on the right.])

== Why Typhiv?

#table(
  columns: (auto, 1fr, 1fr), inset: 6pt,
  fill: (x, y) => if y == 0 { accent.lighten(85%) },
  table.header([], [*Typhiv*], [*Typst web editor*]),
  [Price], [Free, no limits], [Free with limits, paid options],
  [Without internet], [Everything works], [Not possible],
  [Your files], [In a normal folder on your computer], [On their servers],
  [With others], [Through GitHub: each on their own part, with versions], [Live, at the same time],
  [Language], [French, English, German], [English],
)

If you need to write *several people at once on the same page*, the Typst web editor is a better fit.
Typhiv is made for working alone, or each on their own part, without depending on the internet.

== What Typhiv can do, at a glance

#schema-blocs((
  [Write and see the PDF],
  [Fix errors],
  [Spelling],
  [Versions and GitHub],
  [Teams],
  [AI assistant],
  [Present],
  [Export],
) , colonnes: 4, largeur: 3.6cm, hauteur: 1.6cm)

== Installing Typhiv

=== On Windows

#etapes(
  [Go to the releases page: #link("https://github.com/Typhiv/Typhiv/releases/latest")[github.com/Typhiv/Typhiv/releases].
   Download the file ending in `-setup.exe`.],
  [Run it. Windows may show "Windows protected your PC": the application is not signed with a paid certificate.
   Click *More info*, then *Run anyway*.],
  [Typhiv opens. The first time, a short *guided tour* shows where everything is.],
)

#savoir[Typhiv is also in the *Microsoft Store*: it is the same program. In that case, updates come through the Store
  instead of the built-in updater.]

=== On Mac and Linux

The Mac (`.dmg`) and Linux (`.AppImage`, `.deb`) installers are on the same page. On Mac, the application is signed
without a paid Apple account: the first time, macOS may ask for your permission in
*System Settings → Privacy & Security → Open Anyway*.

#pasteste[Typhiv is used every day on Windows. The Mac and Linux versions are built automatically but have been tried very little so far:
  your feedback is valuable.]

=== Nothing else to install

Typst (version 0.15.1), Git and the spelling dictionaries are *built into* Typhiv.
You don't need to install anything else, or create an account.

== Your first document in five minutes

#schema-chevrons(([New project], [Write], [Look at the PDF], [Export]), couleurs: "bleu")

#etapes(
  [On the home page, click #bouton[New project]. Choose a template (for example *Report*), a name and a colour, then #bouton[Create].],
  [The project opens. Write in the editor, in the middle. For example: `= Introduction`, then a sentence.],
  [The PDF, on the right, updates by itself. Click a word in the PDF: the editor jumps to that place in the code.],
  [When it's ready, #bouton[⬇ Export] → *PDF — save as…*.],
)

#astuce[Press #touche[F1] at any time for the built-in help, and #touche[Ctrl] + #touche[K] to find any command by its name.]

== Updates

When a new version is published, Typhiv offers it by itself (except the Microsoft Store version, updated by the Store).
After the update, a small *"What's new"* window sums up the new features in a few sentences; you can find it again
in the command palette (#touche[Ctrl] + #touche[K], "What's new?").

Your GitHub sign-in, your settings and your projects survive updates.

#savoir[Typhiv was called *Typhive* (with an "e") until version 0.3.9. Nothing changed for your projects; if you had pinned
  the old icon to the taskbar, pin the new one.]
