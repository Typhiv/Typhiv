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

== Not stepping on each other's toes

#tableau(titres: ([Tool], [What it is for]),
  ([✋ "I'm working on it"], [Next to a file: reserves that file. Your colleagues see that you are on it.]),
  ([Tags], ["version handed in", "checked by the teacher"… placed on a version and shared straight away.]),
  ([🔔 Notifications], [A colleague's new version, a reservation, a comment aimed at you. They disappear once you are in sync.]),
  ([Rename everywhere], [Changes both the folder and the project on GitHub; your colleagues' copies follow. Only for the project's administrator.]),
)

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

=== Administrator tools

From the Teams page, an administrator can invite or remove members; create, rename, move or delete sub-teams;
assign projects to a sub-team. GitHub asks for permission only once, at the first change.

#pasteste[Teams, sub-teams, discussions and administrator tools have been tried against an imitation of GitHub, not yet
  against the real GitHub. An organisation that restricts third-party applications hides its private repositories from Typhiv until an administrator has authorised it.]
