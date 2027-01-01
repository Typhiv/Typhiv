#import "../outils.typ": *
#import "../schemas.typ": *

= Sharing and working as a team

== Signing in to GitHub

#etapes(
  [*Share* panel → #bouton[Sign in to GitHub].],
  [Typhiv shows an *8-character code* and copies it for you. The page `github.com/login/device` opens.],
  [Paste the code on that page and accept. That's it.],
)

Typhiv *never sees your password*; the access is kept in the system's *secure keychain* (never in your projects).
By default, the sign-in lasts *6 months* from your last use (adjustable: from 1 day to no limit).

*Several accounts* are possible: switch accounts in the Share panel or at the top right of the home page.
When you open a project, Typhiv switches by itself to the one of your accounts that can edit it.

#savoir[Without a GitHub account, the project stays 100% local and private on your computer.]

== Publishing a project and inviting colleagues

#etapes(
  [*Share* panel → #bouton[Publish on GitHub]. The project is created on GitHub (private by default).],
  [Invite your collaborators by their *GitHub username*. They receive an invitation in their bell 🔔.],
  [Each of them gets the project with #bouton[Clone from GitHub…] on their home page.],
)

The Share panel then shows *who has access* to the project, and lets you invite or remove someone.
At the top, *Repository visibility*: #bouton[Private] or #bouton[Public]. Anyone can read a public repository, including its history: Typhiv asks you to confirm first.

== Not stepping on each other's toes

#tableau(titres: ([Tool], [What it is for]),
  ([✋ "I'm working on it"], [Next to a file: reserves that file. Your colleagues see that you are on it.]),
  ([Tags], ["version handed in", "checked by the teacher"… placed on a version and shared straight away.]),
  ([🔔 Notifications], [A colleague's new version, a reservation, a comment aimed at you. They disappear once you are in sync.]),
  ([Rename everywhere], [Changes both the folder and the project on GitHub; your colleagues' copies follow. Only for the project's administrator.]),
)

*Typing while Typhiv fetches a colleague's work?* Your words and theirs are merged. If your colleague *deleted* the file you were
writing in, your text is kept next to it, in a file whose name ends with `-ma-version`.

== Read-only projects

If GitHub only lets you *read* a project, Typhiv opens it without the editing tools: you can browse the files,
compile, export the PDF, see the history and fetch the latest version. #bouton[Make my own editable copy] creates a copy of your own, separate from the original.

== The "Teams" page

A *team* is a GitHub "organisation", with its *sub-teams*. The *Teams* page (org-chart icon on the home page) shows:

#ecran("images/equipe.png", [The "Teams" page: the org chart on the left; members, projects and reminders on the right (screenshot in French).])

- the *org chart* of the sub-teams (a padlock marks the ones you cannot enter);
- the *members*, with the nicknames from your contacts;
- the *projects* of each sub-team, as covers;
- the *reminders* (dates to remember) and the *discussions*;
- the *templates* of the team and of each sub-team.

With several organisations, each one has its card at the top of the page: nothing gets mixed up.

=== Team templates

Each team and sub-team has its templates. All members *use* them (they are offered first in "New project");
*administrators* and the people in charge of a sub-team manage them. Offline, templates you have already seen remain usable.

To add one, open a team project, then #bouton[Folder] → *This project is a template…*: it goes into the team's templates
(or a sub-team's, or only yours: you choose). *Update the template*, in the same menu, sends the new version to everyone.

On the "Teams" page, #bouton[Edit] opens a template's files in the editor: the team keeps the old one until you click #bouton[Save for the team].
#bouton[Rename] changes its name or description. If a project is marked as a template but not shared, Typhiv tells you.

=== Reminders assigned to someone

A reminder is *for everyone*, or *assigned* to one member: choose their name next to the date. That person is notified in their bell 🔔;
the whole team sees the reminder and its state. When it is ticked, the person who assigned it is notified in turn.

=== Shared files

The team's logo, bibliography or colours are kept *in one place*. Administrators (and the maintainers of a sub-team)
add them on the Teams page. In a project: #bouton[Folder] → *Shared team files…* → #bouton[Add to the project].

- A *real copy* is put in the project's `communs` folder: it also compiles offline.
- The original changes? Typhiv tells you when you open the project and offers *Update*. Nothing is replaced without your consent.
- You had edited the copy? Your version is kept next to it, named “… (ma version)”.

=== Administrator tools

From the Teams page, an administrator can invite or remove members; create, rename, move or delete sub-teams;
assign projects to a sub-team. GitHub asks for permission only once, at the first change.

=== Deleting a project or a sub-team

Only the team's *administrators* can delete. Move the mouse over a project (Teams page), then #bouton[🗑]; for a sub-team, open it, then #bouton[Delete…].
Typhiv asks you to type the name.

- Nothing is lost straight away: the *Trash* page on the home screen keeps it for *30 days*, with #bouton[↩ Put back]. Meanwhile, the others no longer see the project.
- A sub-team comes back with its members, assigned projects, reminders and discussions. Its projects are never deleted with it.
- After 30 days, it is erased when an administrator opens that page in Typhiv. GitHub asks for permission only once.
- Copies already on people's computers are not touched.

#pasteste[Teams, sub-teams, discussions, assigned reminders, review requests, shared files and administrator tools have been tried against an imitation of GitHub, not yet
  against the real GitHub. An organisation that restricts third-party applications hides its private repositories from Typhiv until an administrator has authorised it.]

== How is the project going?

Each project can carry a *label*. Click #bouton[+ Label] on its cover (home page) or above the list of files:

#tableau(titres: ([Label], [What it means]),
  ([To write], [Not started yet.]),
  ([Draft], [Being written.]),
  ([To review], [Written; waiting for someone's opinion.]),
  ([Done], [Nothing left to do.]),
)

Anyone can change or remove it. In a shared project, your colleagues see it with the next version you send.

== Asking for a review

#etapes(
  [In a team project: #bouton[Folder] → *Ask for a review…*.],
  [Choose the person, the chapter and, if you like, a date. Typhiv can first send your latest changes.],
  [Your colleague sees the request in their bell. #bouton[Open the text] takes them to the right file, where they *suggest corrections*.],
  [They tick the request: you are notified. You accept or refuse each correction in the Comments panel.],
)
