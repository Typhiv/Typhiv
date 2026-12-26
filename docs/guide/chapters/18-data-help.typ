#import "../outils.typ": *
#import "../schemas.typ": *

= Your data, help, problems

== Where is your data?

- Your projects are *ordinary folders*, wherever you created them. Typhiv does not hide them elsewhere.
- The settings, the list of recent projects and your snippets are on the computer, in Typhiv's folder, with a *spare copy* in case a file gets damaged.
- The keys (GitHub, AI) are in the system's *secure keychain*.
- A project's hidden `.typhive/` folder contains the suggested corrections and the project's settings.

== What goes out to the internet (and only if you want it to)

#table(columns: (auto, 1fr), inset: 5pt, fill: (x, y) => if y == 0 { accent.lighten(85%) },
  table.header([*When*], [*What*]),
  [You sign in to GitHub], [Your versions, to *your* GitHub account.],
  [The document uses a Typst package], [The download of the package (only once, then it stays on the computer).],
  [Online grammar turned on], [The text of the document (without the code), to LanguageTool.],
  [AI assistant turned on], [Your question and the allowed files, to the chosen service.],
  [Looking for updates], [A request to GitHub to know whether a new version exists.],
)

#savoir[No Typhiv account, *no statistics*, no advertising. Offline, everything else works: writing, preview, export, spelling, local versions.]

== The built-in help

#touche[F1] or *?* at the bottom left: *How it works*, by topic (getting started, writing, files, Git and GitHub, teams, spelling,
preview and export, without internet, Zotero) and the list of your shortcuts. You will also find:

- #bouton[📖 Open the guide]: *this guide*, to read in Typhiv without internet, in English, French or German. #bouton[⬇ Download the PDF…] saves it wherever you want;
- #bouton[🎬 Watch the video (10 min)]: your browser downloads the introduction video from GitHub (195 MB, internet needed);
- #bouton[Replay the guided tour];
- #bouton[Show the error log]: the file to attach to a report;
- a button to *write to the developer*, with an email already filled in with the useful information;
- the link to the *Typst documentation*.

#savoir[On Linux, the guide cannot be displayed inside Typhiv: download it, then open it with your PDF reader.]

== If something goes wrong

#tableau(titres: ([Problem], [What to do]),
  ([The document no longer compiles], [Hover over the red underline: explanation and one-click fix. The preview keeps the last valid result in the meantime.]),
  ([A file or a project has disappeared], [*Trash* button: it is there. Or #bouton[Tools] → Backups.]),
  ([Finding an old text], [Versions panel → history → *Go back to this version* (nothing is erased).]),
  ([Sending to GitHub is refused], [Typhiv explains why. A file too big? #bouton[Repair the upload].]),
  ([A team's repositories do not appear], [The organisation may restrict applications: an administrator must authorise Typhiv on GitHub.]),
  ([A package is missing offline], [Next time you are connected, #bouton[Tools] → Typst packages offline.]),
  ([Something else], [Error log + report by email or on the "Issues" page of Typhiv's GitHub repository.]),
)

== Updates

At start-up, Typhiv checks whether a new version exists and installs it in one click. The *What's new* window then presents the new features.
*Microsoft Store* version: the Store takes care of updates.
