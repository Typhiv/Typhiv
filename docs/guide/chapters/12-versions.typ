#import "../outils.typ": *
#import "../schemas.typ": *

= Versions (Git)

== The idea, without jargon

#tableau(titres: ([Word], [What it means]),
  ([Version], [A *photo* of the project at a given moment, with a short title ("introduction finished").]),
  ([History], [The *album* of all the versions. You can go back to any of them without erasing anything.]),
  ([Send], [Put your versions on GitHub (a copy online).]),
  ([Fetch], [Bring your colleagues' versions onto your computer.]),
  ([Conflict], [Two people changed the same line: Typhiv shows both and you choose.]),
)

All this is *optional*: without Git or GitHub, the rest of Typhiv works. Git is built into Typhiv.

#schema-cycle(([Write], [Photo], [Send], [Fetch]), couleurs: "bleu", rayon: 2.6cm, taille: 2.3cm)

== Turning on the history

In a folder without history, the *Versions* panel offers #bouton[Turn on history (Git)]. One click is enough.

#ecran("images-en/panneau-versions.jpg", [The Versions panel, in Simple mode, before turning on the history.], largeur: 45%)

== Simple mode and Advanced mode

- *Simple*: Typhiv takes care of everything. It saves versions and sends them *by itself*. You only see the essentials.
- *Advanced*: you decide on each version (title, files), on sending and fetching, and you see the whole history.

#ecran("images-en/panneau-versions-avance.jpg", [Advanced mode.], largeur: 45%)

== Everyday actions

#tableau(titres: ([Action], [Effect]),
  ([Save a version], [Give it a short title, then click: the photo is taken.]),
  ([Send], [Puts your versions on GitHub.]),
  ([Fetch], [Brings back your colleagues' versions.]),
  ([Sync], [Fetches then sends in one click (to be shown from the Settings).]),
  ([Compare…], [Shows the differences between two versions, in the text of the files.]),
  ([Compare in pictures…], [Shows *the pages* before and after side by side: additions in green, removals in red. Also works with the automatic backups, to choose in the “Before” list.]),
  ([🕘 Open file], [The history of *a single file*, day by day: what differs from today, and #bouton[↩ Take back this passage] to restore an earlier text without touching the rest. Also works without Git, with the automatic backups (*Tools*).]),
  ([Go back to this version], [Restores an earlier state *without erasing anything* (a new version is created).]),
)

- A small window shows what is happening when sending or fetching takes a while.
- If a colleague sends *at the same time* as you, Typhiv fetches their work and sends yours again by itself.
- A *lock* left behind after a power cut is removed automatically.
- The long list of changed files can be *folded*; cache folders can be left out of the versions in one click.
- A click on a changed file shows what has changed. #bouton[Go there →], or a click on a line, opens the file *at that place*.

== Conflicts

When two people have changed the same line, Typhiv opens a view showing *your version* and *your colleague's*,
with step-by-step explanations. You choose one, the other, or a mix of both.

== Automatic versions

*Settings → General → Automatic versions*: Typhiv takes a photo every 5, 15 or 30 minutes, or every hour,
if something has changed. They stay *on your computer* until you click *Send*.

== Managing Git and GitHub

#bouton[Manage Git and GitHub…] (home page or Folder menu): see the size of the histories and lighten them, clean up untracked files,
*disconnect* a project from GitHub (nothing is deleted: files and versions stay on the computer), or delete an online repository
(yours only, after authorisation).

#savoir[*Local mode* (Settings → General) hides Git and sharing if you work alone. Then turn on *automatic backups*:
  every 10 minutes; the last 20 copies of the project are kept on the computer (#bouton[Tools] → Backups).]
