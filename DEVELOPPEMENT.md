# Typhiv — development notes

> Page for those who compile or modify Typhiv. The presentation for users is in [README.md](README.md) (English), [README.fr.md](README.fr.md) and [README.de.md](README.de.md).
> Names between « » are the French labels of the interface, as written in the code (their translations are in `src/i18n/`).

**Local** Typst editor with built-in Git and GitHub (Tauri 2 + Rust + React/TypeScript/Tailwind).
Typst 0.15 is embedded in the application, and so is Git on Windows (on Mac and Linux, the system's Git is used).

> Taking over the project? Start with [AGENTS.md](AGENTS.md), then [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). One line per file: [docs/CODE-MAP.md](docs/CODE-MAP.md) (`npm run map`).

## Requirements
- Rust (stable): https://rustup.rs
- Node 20+ (LTS): https://nodejs.org
- Windows: Visual Studio C++ Build Tools; Git is **not needed** by the end user (MinGit is embedded)
- Mac / Linux: Git installed on the system
- Linux: `sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libsoup-3.0-dev libssl-dev pkg-config build-essential`
- macOS: Xcode Command Line Tools · Windows: WebView2 + C++ Build Tools

## Running
```bash
npm install
cargo install tauri-cli --version "^2" --locked
cargo tauri dev            # development
cargo tauri build          # installer (.deb/.AppImage/.dmg/.msi/.exe)
```
In PowerShell, if `npm` is blocked: `npm.cmd install`.

### Embedded Git (Windows)
`cargo tauri build` automatically downloads MinGit (Git for Windows, GPL v2) into `src-tauri/resources/mingit`
and adds it to the installer: the user has nothing else to install. To prepare it by hand: `npm run prepare:git`.
If the download fails, the build goes on and Typhiv will use the Git installed on the computer.

### Error log
« Réglages → Afficher le journal d'erreurs » opens the `typhive.log` file (tokens and passwords masked) to send in case of a bug.
Tests: `cargo test -p typhive-core` (engine, Git with real conflicts, simulated GitHub) and `npx vitest run`.
- **Paths through the interface** (`src/lib/parcours-*.test.ts`): the actions are replayed as by a user, in front of
  an in-memory fake disk and fake Git (`src/lib/fake-api.ts`), with the real automatic save delays.
  The fake disk can refuse to write (`disk.failWrite`) and the fake GitHub be unreachable (`git.online`, `git.pullError`).
  Rule checked everywhere: an action that rewrites files on disk then reads them again (pull, rename,
  replace…) first saves the typing, and stops if that is not possible.
- **Seeded simulations** (engine): `tests/simulation_git.rs` (team of 2 to 5 people on a real repository),
  `tests/simulation_fichiers.rs` (random file operations), `tests/robustesse.rs` (randomly damaged templates).
  The short version runs every time; the long one is marked `#[ignore]` (a failing seed is replayed identically):
  `cargo test -p typhive-core --test simulation_git -- --ignored` (about 1 h), same with `simulation_fichiers` and `robustesse`.
`./target/debug/typhive /path/project` opens a folder directly.

## GitHub sign-in
1. github.com → Settings → Developer settings → **OAuth Apps → New**, tick **Enable Device Flow** (any callback URL).
2. Copy the **Client ID** (no secret) into Typhiv: « Partage → Se connecter → Par le navigateur ».
3. A code is displayed, you confirm it on github.com. The token is stored in the system keyring (fallback: 0600 file).

**Lasting session**: the token is read locally at launch (no network call is needed to display "signed in"). It is only erased by « Déconnexion » or if GitHub really revokes it (401 answer); a network cut, a slow keyring or a GitHub outage never sign you out. Signing in and changing account are also available on the home page. An OAuth App token does not expire; it stays valid as long as you do not revoke it on github.com.

Alternative without an OAuth App: « Jeton d'accès » tab with a Personal Access Token (`repo` scope).
Without signing in, everything works locally; Git alone is enough for the history, tags and going back.

## Built-in Client ID (one-click sign-in)
Create the OAuth App once (above), then put its **public** Client ID (`Ov23li…`) in `src-tauri/github-client-id.txt`
(or the variable `TYPHIVE_GITHUB_CLIENT_ID` when compiling). Users then have nothing to enter.

## Features
- **Editor**: live preview, translated errors, fr/en/de spelling (personal dictionary), search, outline, symbols, bibliography (BibTeX/Hayagriva, DOI), `@name` comments, pasting images, word/page counter.
- **Export**: PDF, PNG, SVG; zip archive (with or without Git); « Nettoyer avant publication » (removes review comments).
- **Tools** (project tools): **check the files** (broken, "probably used" because their name is mentioned in a library or data file, never used — with preview, checkboxes and deletion), reduce images, fonts of the `fonts/` folder, **Typst packages downloaded in advance**, **backups**, save as a **template**.
- **Git**: status, versions, history, **side-by-side comparison of two versions**, tags, guided conflicts, synchronisation.
- **Comments aimed at you** (`// @momo : relis`, or `@momo` in the middle of a comment): announced in the bell (`kind: "mention"`, « Voir » opens the file at the line) when a project opens, after each re-reading of the files (`reloadAll`, hence after a pull) and at each notification check. Your names = GitHub logins of the signed-in accounts + `mentionNames` setting (« Mes pseudos… » in the Comments panel, « Pour moi » filter). Already announced: `localStorage` `typhive-seen-mentions` (project + file + fingerprint of the text). Nothing is sent and nobody tracks who opens which file. Code: `src/lib/mentions.ts`, `src/actions/mentions.ts`.
  - An `@name` is a person only if it matches the **directory** (`lib/directory.ts`): contacts (login or nickname), my accounts and other names, members of my teams, Git authors of the project. `@preview/…` and Typst references stay plain words; unknown names are listed in the Comments panel with a "+" to make them a contact.
- **Address book** (`components/Contacts.tsx`): the same editor on the « Mes contacts » page (left bar, `contactsOpen`; hidden as soon as a project is open) and in the Sharing panel; `addContact` / `renameContact` in `lib/people.ts`.
- **Renaming / moving a project** (`actions/relocate.ts`, `lib/relocate.ts`, `project.rs::relocate`): the open project is saved, closed then reopened; settings, sessions, pinned items and backups follow the folder. « Renommer partout » also changes the GitHub repository: if GitHub refuses, the folder takes its old name back. Renaming a project linked to GitHub is reserved for its administrator, even for the local copy alone (`github.rs::rename_account`, checked by the engine); moving is allowed to all. To another disk: checked copy, then deletion of the original. For colleagues, `github_repo_info` updates the address on its own (GitHub redirects the old one).
- **Several GitHub accounts** (`chooseAccount` in `actions/github.ts`, `github.rs::best_account`): when a project opens, Typhiv switches to the account that can modify it (order: account already associated, owner of the repository, active account, the others). GitHub down or no suitable account: nothing changes.
- **Pinned folders and files**: folders at the top of the home page covers (project menu), files in the « Fichiers épinglés » section; pin on each file of the file list; command palette. Pinned files in the `pinnedFiles` setting (`{root, path}`, 50 at most), updated when renaming, moving or deleting in Typhiv (`followPinnedRename`, `forgetPinnedEntry` called by `actions/files.ts`). List kept in the `pinnedFolders` setting (30 at most; same folder recognised despite "\" or "/", a final "/" or the case on Windows). Code: `src/lib/pinned.ts`, `src/actions/pinned.ts`, `src/components/PinnedMenu.tsx`.
- **GitHub sign-in that lasts**: depending on the OAuth application's setting, GitHub gives an 8-hour token with a refresh token (6 months without use). Every GitHub action asks `load_token` / `require_token` / `git_net` (`src-tauri/src/tokens.rs`) for its token, which renews it 5 minutes before the end through `crates/typhive-core/src/session.rs` (a refresh token is used only once: lock within the program + `github-refresh.lock` between several Typhivs). The refresh token is in the keyring (`github-renewal:<account>`, fallback `tokens/<account>.renewal`). Outage or offline = nothing is lost; only a clear refusal by GitHub leads to "sign in again". « Rester connecté à GitHub » setting (`prefs.githubMaxDays`, in days; 0 = no limit; default 183 = 6 months): counted from the last sign-in (`github-sign-ins.json`), applied by `Store::connection_over`; signing out only happens if GitHub answers, never offline. Never read the token directly with `account_token` to call GitHub. Tests: `tests/session.rs`, and `cargo test -p typhive --lib` for the real keyring.
- **Teams** (home page): a team = a (free) GitHub organisation. All its projects are listed (« Télécharger » = one-click copy into DocumentsTyphive, « Ouvrir » if already there), « Nouveau projet » and « Publier » can create the repository directly in the team, and **internal reminders** (text, due date, project) are stored in `rappels.json` of the team's private repository `typhive-equipe` (created with the first reminder; written through the "contents" API with the `sha` fingerprint, new attempt if a colleague writes at the same time). Local copy `teams/<account>.json` for offline display. Reminders that are late / for today / for tomorrow in the bell. Code: `crates/typhive-core/src/team.rs`, `src-tauri/src/cmd_team.rs`, `src/actions/team.ts`, `src/components/TeamSection.tsx`. Signing in to GitHub also requests `read:org` (to see one's teams).
  - **« Équipes » page** (`components/TeamsPage.tsx`, icon in the left bar, hidden as soon as a project is open (the bell's announcements still lead to it); the home page only shows a summary): one card per organisation at the top, organisation chart on the left (`lib/team-tree.ts`), content on the right. All visible teams are named (`GET /orgs/{org}/teams`); rights = `team.rs::Access` (`member`, `inherited` through a sub-team, `owner` administrator, `none` padlock). The content of a closed team is never requested; that of a team one only administers is read when opened (`team_subteam`). Members: `team_people`, read only when the page is open, at most every 10 minutes.
  - **Administrator's tools** (`components/TeamAdmin.tsx`, `actions/team-admin.ts`, engine `org_admin.rs`): shown if `team.owner`. Invite (login or e-mail), role, remove, cancel an invitation; create, rename, move, delete a sub-team; add members to it, give it a project or take it back. Requests the GitHub permission `admin:org`, only once, at the first change (`EXTRA_SCOPES`: permissions already given are requested again with the new one, otherwise GitHub removes them). Renaming a sub-team renames its repository `typhive-equipe-<identifier>` (cancelled if that repository cannot follow); deleting it sets it aside as `typhive-equipe-ancien-<date>-<identifier>` (archived). GitHub deletes with a sub-team all those it contains: the question names them.
  - **Team templates** (`team_templates.rs`, `actions/team-templates.ts`, `components/TeamTemplates.tsx`): « Modèles » card of the « Équipes » page, for the team and for each sub-team. Stored in the space's private repository (`modeles/<folder>/`, with `template.json`: name, description, author). Adding and changing in a single version through GitHub's "Git" API (`commit_files`, never overwriting a colleague's push). Adding, changing or deleting: the team's administrators and, for a sub-team, its maintainers (GitHub's "maintainer" role); a rule kept by Typhiv, not by GitHub. « Nouveau projet » in a team offers these templates first (`src/lib/team-templates.ts`). Local copy in `<data>/templates/teams/`, read again only if the fingerprint of the `modeles` folder changed; identifier `team:<team>/<repository>:<folder>`. Tested against a fake GitHub only (`tests/team_templates.rs`).
  - **Several people in a project** (`actions/team-work.ts`, `components/TeamWork.tsx`):
    - *Assigned reminder*: fields `assignee`, `file`, `review` of `rappels.json` (absent = as before). Announcement rules in `lib/team.ts` (`dueReminders`, `givenToMe`, `doneForMe`), announcements in `notifications.ts` (`tellTasks`), "already said" kept with the mentions (`seenList`).
    - *Project state* (`status.rs`, `lib/status.ts`, `StatusChip.tsx`): one label per project (to write, draft, to review, finished), in `.typhive/etat/`; one file per person, the most recent choice counts: never a Git conflict.
  - **Conversions** (`crates/typhive-core/src/convert/`, `cmd_convert.rs`, `Convert.tsx`): import of Word, PowerPoint, Excel, PDF, LaTeX; export to Word and Excel (Typst's HTML tree, `dom.rs`), PowerPoint (pages, `pptx_out.rs` and `pptx_draw.rs`); look of a chosen Word template (`docx_model.rs`). Check with the `allerretour` example: the second round must not change anything any more.
  - **Several people, continued**:
    - *Requesting a review*: an assigned reminder with `review`; written in the project's common sub-team, otherwise in the team (`spaceFor`).
    - *Shared files* (`commons.rs`): originals in `communs/` of the space's repository (same rights as templates), copy in the project's `communs/`, origin and fingerprint in `.typhive/communs/` (Windows line endings ignored). Edited copy: kept as "… (ma version)" before being replaced.
  - **Read-only projects** (`lib/readonly.ts`, `actions/access.ts`): locked if GitHub refuses writing and the repository is private or belongs to one of my teams. The gateway `c()` of `src/api.ts` refuses every command of `WRITE_COMMANDS`; **any new command with `rootPath` must be put in `WRITE_COMMANDS` or `READ_COMMANDS`** (a test requires it). State kept in `localStorage` `typhive-readonly` for offline use; a failed check changes nothing. `copyToEdit` creates a copy without Git.
  - **Sub-teams** = the organisation's GitHub "teams" one is a member of (`/user/teams`). Each has its space: private repository `typhive-equipe-<identifier>` (created with the first reminder, template or discussion, without `team_id` — refused by GitHub to a plain member —, then "push" right given to the sub-team), its reminders and its projects (those the sub-team has access to). A project created "for a sub-team" receives the same right. If the organisation's "Base permissions" is not `none`, all members see everything: the screen reports it (`everyone_sees_all`).
  - **Discussions** = the "issues" of the space's repository (pull requests left out); replies = comments. Topics read with the list of teams, replies read when a discussion is opened and kept in `teams/<account>.json` (200 topics at most) for offline reading. "Already read": `localStorage` `typhive-seen-topics:<account>`; on the first visit to a space, its existing topics count as read. News goes into the bell (`kind: "topic"`), cleared once read. More code: `src/lib/discussions.ts`, `src/components/Discussion.tsx`.
  - **Outbox (offline)**: reminders (addition, tick, deletion), new discussions, replies and close / reopen written offline — or when GitHub does not answer — are kept in `localStorage` `typhive-team-outbox:<account>`, displayed at once (« ⏳ en attente d'envoi », « Annuler »), then sent **in order** when the internet is back (`online` event, every minute, after each refresh of the teams). Temporary error = we stop and will retry; refusal by GitHub = item marked ⚠ (« Réessayer » / « Annuler »), without blocking the following ones. Ticking then unticking offline sends nothing. Pure logic: `src/lib/outbox.ts`; sending: `sendOutbox` in `src/actions/team.ts`.
- **GitHub**: publish, clone (« Fichiers → Cloner… », Ctrl+Shift+O), collaborators, **invitations received and collaborators' new versions in the bell** (checked every 5 min).
- **Local mode** (Settings): hides Git/Sharing; automatic backups every 10 min (last 20, reversible restoration).
- **Project templates**: 7 templates included offline (report, **semester project, lab report, CV, meeting minutes, presentation**, letter — without packages, tested by compiling) + GitHub template repository (`typhive-app/templates` by default, can be changed in the Settings, custom repositories possible). Format of a repository: one folder per template containing `template.json` (`{"name","description"}`), an optional `preview.png` and the project's files; `{{name}}` is replaced with the project's name.
- **Editing**: Ctrl+P quick open (files, headings, labels, snippets) · **Formatting** panel for beginners (bold, headings, lists, table, image…) · **hover help** for Typst functions and **Ctrl+click = go to the definition** · **code formatting** (typstyle, Ctrl+Alt+L) · full-screen **presentation mode** (F5) · **rename a label** `<name>` and all its `@name` (Bibliography panel).
- **Files**: drag and drop to move (the `#include`, `#image`… follow, Undo button) · ✋ "I am working on this file" (claim shared on the technical branch `typhive-claims`, without touching the work in progress; warning when a colleague opens it).
- **Duplicate / templates**: « Dossier ▾ → Dupliquer ce projet… » (with or without history); « Ce projet est un modèle… » marks the folder (banner « Mettre à jour le modèle » / « Créer un projet à partir de celui-ci »).
- **Automatic versions** (Settings): "Automatic version" every X minutes if the project changed; grouped in the history, local until « Envoyer ».
- **Zotero**: export the collection as *Better BibTeX* "Keep updated" to `refs.bib`; Typhiv reads the file again when coming back to the window (see the help).
- **Languages**: French / English / German interface. « Comment ça marche » help (F1) and guided tour at first launch.

## Publishing versions and automatic updates
`.github/workflows/release.yml` builds the Windows, macOS (Intel and Apple silicon) and Linux installers when you push a tag:
`git tag v0.1.0 && git push origin v0.1.0` (a draft release is created on GitHub).
To enable the **automatic update**: `npx tauri signer generate -w typhive.key` (the private key `*.key` is ignored by Git: it never goes to GitHub; keep a copy outside the folder), then in the GitHub repository: secret `TAURI_SIGNING_PRIVATE_KEY` (content of `typhive.key`, + `…_PASSWORD` if needed) and variable `TYPHIVE_UPDATER_PUBKEY` (content of `typhive.key.pub`).
Without this key, the application compiles normally, without automatic updates.

## Typst and Git updates: automatic
`.github/workflows/watch-upstream.yml` checks every Monday whether Typst (crates.io) or Git for Windows have a new version.
Typst: update of `Cargo.toml`, tests, then a **pull request** (or an *issue* if the code must be adapted). Git: pull request to publish again (MinGit is downloaded at each build).
You merge the PR, push a tag `vX.Y.Z`, and the .exe is rebuilt; users receive the update in Typhiv.
Manual check: `node scripts/check-upstream.mjs`.

## Grammar checking (optional, online)
« Réglages → Vérifier aussi la grammaire »: the text (without the code) is sent to LanguageTool (public service or personal server). Off by default.

## AI assistant (optional, off by default)
« Réglages → Assistant IA → Activer l'assistant IA »: a panel appears on the left, with several discussions per project
(stored on the computer). The AI only reads the text files of the open project (the whole project, the open file, or nothing),
never `.git` nor the images. It suggests changes (blocks `<<<<<<< file / ======= / >>>>>>>`) that the user
accepts or rejects one by one, or all at once. They are displayed in the code itself (old text struck through in red,
new one in green below, « ✓ Accepter / ✗ Refuser » in place: `src/lib/cm-ai-review.ts`, `src/lib/ai-review.ts`) and go
through the editor (Ctrl+Z undoes them). The AI also receives the current compilation errors. Discussions can be renamed (✎).
The AI receives the Typst version, the main file, the packages used, the part where the cursor is, and the instructions
written in `consignes-ia.md` (project root, shared through Git).
Services: Google Gemini (free with a limit, by default), copy-paste with a web AI (without a key), Ollama and LM Studio
(on the computer, 100 % free, offline), Groq, OpenRouter `:free`, Mistral, Cerebras (free with a limit),
Claude (automatic fallback to another model in case of refusal), OpenAI, DeepSeek, Grok, and any OpenAI-compatible service.
Each project can choose its service. « Modèles disponibles » asks the service for the list of its models.
Keys go into the system keyring (otherwise a private file), never into the project.
By default, the AI works step by step (read, search, documentation, suggest, look at the page): `src/lib/ai-agent.ts` (loop),
`src/lib/ai-tools.ts` (tools), `crates/typhive-core/src/ai_agent.rs` (service formats), `typst_docs.rs` (offline documentation),
`typst_guide.rs` ("how to write Typst" guide, examples compiled by a test).
A short request about a text (correct, rephrase, translate) leaves in a single call (`isQuickText`, `chat_quick`).
"Fix this bug": first `localRepair` (`src/actions/fixes.ts`, without AI or internet), then in 🐞 mode a single answer from the AI, and the steps last.
Every suggestion is compiled before being shown (`src/lib/ai-check.ts`): otherwise the AI redoes it (once or 3 times), then it is discarded with its error.

Code: `crates/typhive-core/src/ai.rs`, `src/lib/ai.ts`, `src/lib/ai-edits.ts`, `src/panels/AiPanel.tsx`, `src/components/AiSettings.tsx`.
No GitHub Copilot: it has no simple access for another application (see the project's history).
The AI also receives a Typst cheat sheet, the list of the project's `#let name(…)` functions (also shown on hover in the code)
and, for a document in several languages (fr / en / de branches), the instruction to modify all the versions.
Imperfect answers recovered: file path badly guessed (file of the same name), backwards block (new text at the top,
empty bottom: offered as an addition in green at the end of the file); « Copier » and « Insérer au curseur » always give the useful text.

## Ready to hand in?
« ✓ Prêt ? » button (or Ctrl+K): compilation errors, references not found, `#todo` and `// TODO`, `#stabilo` /
`#highlight`, figures without a caption, a language version left empty. A click opens the place. Code: `src/lib/ready.ts`.

## Compiling fast
- **Keep the `target` folder** from one version to the next (do not delete it, do not run `cargo clean`): only what changed is compiled again. The simplest is to extract the new archive **over** the old folder, replacing the files.
- `npm.cmd install` is only useful if `package.json` changed.
- `npm.cmd run build:fast` only makes the `-setup.exe` installer (instead of all formats): the fastest.
- The `release` profile is set to compile fast (no LTO, 16 units). The versions published by GitHub Actions go back to maximum optimisation.

## Shortcuts
Ctrl+K palette · Ctrl+P quick open · F5 presentation · Ctrl+Alt+L format · Ctrl+S save+compile · Ctrl+Shift+F search · Ctrl+J cursor → preview · Ctrl+B side panel · click in the preview → code · two fingers (or Ctrl + wheel): zoom of the preview or the code, Ctrl+0 normal code size · « ⇣ Suivre »: the preview follows the cursor.
Snippets: free shortcut (Snippets panel) or `prefix` + Tab.

## Known limits
GitHub only (not GitLab) · the default template repository `typhive-app/templates` is to be created (or changed in the Settings) · what has not been tried on a real machine yet is listed in [CLAUDE.md](CLAUDE.md).

## Sharing, contacts and snippet catalogue

- **Contacts** (Sharing panel): save a nickname + GitHub login once; the nickname is displayed in the list of collaborators and the history, and one invites by choosing from the list. A button copies an invitation message for someone who does not have an account yet.
- **Snippet catalogue** (Snippets panel): GitHub repository containing `snippets.json` (list of `{ name, category, prefix, body, description }`), copy kept offline; additional repositories can be configured.

## Editor display (important)

- The window never scrolls; only the editor, the preview and the panels have their own scrolling (a safety net resets any stray scrolling).
- The syntax colours and CodeMirror's base layout are written in **static CSS** (`src/index.css`, `tok-*` classes): they do not depend on any style injected at run time. In addition, `tauri.conf.json` contains `dangerousDisableAssetCspModification: ["style-src"]`: without it, Tauri adds a "nonce" to the security policy and the web engine ignores `'unsafe-inline'`, which blocks CodeMirror's dynamic styles (editor shifted, without colours, not scrolling).
- Code / preview separator: drag the bar between the two (double-click: reset); the width is remembered.
- Temporary messages disappear after 5 s (hovering keeps them displayed).
- Launch screen: "Bonjour / Hello / Hallo" depending on the language.
- Home page (`components/Home.tsx`, `lib/covers.ts`): projects as covers (`Cover.tsx`), pinned first, then recent; 12 shown, then « Tout afficher ». Settings `homeView` (`list`) and `coverColors` ({folder: colour no.}, follows a renaming through `relocate.ts`). Image and date: command `project_cards`, read again when `coversRev` changes (a project closing) and when coming back to Typhiv. No folder is deleted from here.
- Kept preview (`preview_cache.rs`, data folder `apercus/`): first 6 pages and cover of each project (80 projects, 200 MB at most), written 4 s after a successful compilation and on closing; shown on opening while waiting for the real compilation.
- Opening by double-click: `.typ` association (`tauri.conf.json`, `AppxManifest.xml`), a single window (`tauri-plugin-single-instance`), event `open-path` → `openRequested`. File lying alone on the Desktop or in Downloads: Typhiv offers to make a project of it.

## Managing Git and GitHub without leaving the application

**« Git travaille… »** window (bottom centre, non-blocking): any long Git operation (clone, pull, push, publish,
tag, claim, version, going back, cleaning) is displayed there if it lasts more than 0.8 s, with the time elapsed.
Same window, titled « Typhiv travaille… », for the export, templates, zip archives, image reduction and restoration.
Lists of tracked commands: `GIT_LABELS` and `WORK_LABELS` in `src/lib/git-activity.ts` (connected in `c()` of `src/api.ts`).

**Trash**: deleting a file or folder sends it to the computer's trash (`delete_entry` with `permanent: false`);
if the trash refuses (network drive, USB stick…), a question offers permanent deletion (a single question for a selection).
In an open project, the « Corbeille » button only appears if something of THAT project is in it (`countTrash`, `trashCount`).

**What's new**: `src/lib/whats-new.ts` (`NEWS` list, to complete at each release); shown once per version at startup
(`showNewsIfUpdated`, preference `newsSeen`), never at the very first installation; also in the command palette.

**« Gérer Git et GitHub… »** button on the home page (also in the « Dossier » menu and the command palette):
- *On this computer*: size of the repository, **clean the history** (gc), list then delete **untracked files**, **disconnect GitHub**, **delete the Git history** (the project's files are always kept), remove from the recent list. Destructive actions ask for a second click.
- *My GitHub repositories*: clone, **delete a repository** (confirmation by typing its name; GitHub requires an additional permission, « Autoriser la suppression » button).

## Trying the real application (npm run essai)
`scripts/essai-app.mjs` opens the built `typhiv.exe` in an empty temporary folder and drives its window through the DevTools protocol of WebView2 (no dependency added). Another program can be given: `npm run essai -- target/debug/typhiv.exe` (built with `npx tauri build --debug --no-bundle`, useful when Typhiv is open from `target/release`). Windows only. The same trial runs at the end of the Windows build on GitHub; its pictures are in the "essai-images" file at the bottom of the build page.

## User guide (docs/guide)
Complete guide in Typst, in three languages: `guide.typ` + `chapitres/` (French), `guide-en.typ` + `chapters/` (English), `guide-de.typ` + `kapitel/` (German). Common layout: `gabarit.typ` and `outils.typ`;
`schemas.typ` = copy of `crates/typhive-core/src/schemas.typ`. Screenshots in `images/`, `images-en/` and `images-de/`, taken with a demonstration copy on a test project, already cropped:
no Windows user name, e-mail address or GitHub account. A name to hide is erased in the image itself (a frame placed by Typst would leave the original in the PDF).
PDFs: `guide-typhiv.pdf`, `typhiv-guide-en.pdf` and `typhiv-handbuch-de.pdf`, included in the program (`cmd_app::guide_bytes`). When the application changes: correct all three languages, then redo the three PDFs:
`cargo run --release -p typhive-core --example guide_pdf`. `tests/guide.rs` checks that all three compile. The Teams and AI pages are shown in French in the English and German guides.

## "Sources" tab
Engine: `sources.rs` (reads every .bib, returns the passage to write: only the fields that changed; unknown fields, comments and layout stay), `cite_style::connect` (file added to the `#bibliography(…)`, or the bibliography at the end). Interface: `SourcesTab.tsx` (a tab of `GlossaryModal`: one window for everything, asked by the user), `lib/sources.ts`.
"Placer" (sources and words): `place` in `actions/references.ts`, tried in memory first, one Ctrl+Z in the open file. A key never changes, and a source still cited is not deleted.

## Citation style, acronyms and glossary
Engine: `cite_style.rs` (Typst's own list of styles; finds every `bibliography(…)` of the project and says what to write), `glossary.rs` (finds the lists `#let x = ((key: …, short: …), …)` wherever they are, adds, changes or deletes a word),
`glossaire.typ` (functions copied into the project's `references/` folder, no package). Interface: `actions/references.ts`, `lib/glossary.ts`, windows `CiteStyleModal`, `GlossaryModal`. The engine only answers "what to write"; the interface tries it in memory, then writes. Tests: `tests/glossaire.rs`, `parcours-references.test.ts`.

## Charts, mail merge, accessible PDF, reference map
Engine: `data.rs` (reads Excel, CSV and pasted tables), `graphiques.typ` (drawing, added to the project), `merge.rs` (fills `«Colonne»` in memory, one PDF per row), `access.rs` (what is missing for PDF/UA and where to write it), `refmap.rs`.
Commands: `cmd_data.rs`. Interface: `actions/data.ts`, `lib/charts.ts`, `merge-fields.ts`, `ref-map.ts`, windows `ChartPicker`, `MergePanel`, `AccessModal`, `RefMapModal`.
The code produced by the « Graphique » window is compiled by `tests/graphiques.rs` from `src/lib/charts.cases.json` (to be rewritten with `WRITE_CASES=1 npx vitest run src/lib/charts`).

## Code organisation

- **Interface** (`src/`): components stay thin; all the logic is in `src/actions/`, sorted by theme
  (`files`, `compile`, `git`, `team`, `insert`…: see the map of the code).
  `src/actions.ts` is now only the table of contents (`export *`): components always import from `../actions`.
  `src/actions/modules.test.ts` checks that each file loads whatever the order and that no name is exported twice.
- **Tauri shell** (`src-tauri/src/`): `lib.rs` keeps the shared state, the startup and the `generate_handler!` list;
  the commands are sorted by theme in `cmd_app.rs`, `cmd_projects.rs`, `cmd_document.rs`, `cmd_git.rs`,
  `cmd_github.rs`, `cmd_ai.rs`, `cmd_team.rs`, `cmd_video.rs`, `cmd_convert.rs`, `cmd_data.rs`, and the GitHub token in `tokens.rs`. A command must be `pub` and registered with
  its file in front of its name (`cmd_git::git_status`).
- **Contract test** (`src/lib/tauri-contract.test.ts`): reads `src/api.ts` and the whole Tauri shell again, and checks the names of
  commands, arguments (camelCase ⇄ snake_case), registration, the file of each command and the fields of the structures exchanged.
- **Core** (`crates/typhive-core`): all the testable logic (Git, GitHub, compilation, AI…). Reading Git's output
  is done by pure functions tested separately (`tests/git_parsers.rs`).

## Earlier fixes worth knowing
- Guided tour: the frame and the bubble always stay entirely visible (targets at the edge of the window included).
- Presentation mode: whole A4 page visible, zoom (Ctrl+wheel / pinch, +/−, drag, double-click).
- Document outline: the button states the possible action (« Voir ce fichier seulement » / « Voir le document entier »).
- Offline packages: only « Paquets utilisés par ce projet »; "already downloaded" message if everything is cached.
- React error #185 (rendering loop) when opening the Snippets panel: a store selector made a new array at each call. A test (`selectors.test.ts`) now forbids this pattern.
- The editor allows scrolling about 15 lines past the end of the text, no more.
- Full review: atomic writes of all files (settings, accounts, project files, CRLF kept), safe backup restoration (extraction first, project intact if the archive is unreadable), size cap for backups, secure zip import (Git configuration cleaned, `__MACOSX` folders ignored), renaming of the main file followed in the configuration, renaming that only changes the case, protected deletion (`.git`, root), case-insensitive search/replace for all alphabets, project names with special characters, GitHub pagination (more than 100 repositories), repository deletion refused if the owner is another account, GitHub sign-in tolerant of network cuts, hardened Git (hooks/fsmonitor disabled, minimum version), BibTeX parsing without crashing, spell checking in linear time.
- Startup: the welcome word is in the HTML (displayed before the code loads), the interface no longer waits for the network or Git, the editor (CodeMirror) is loaded on demand, Git is checked in the background.
- Preview: no more recompilation loop on a one- or two-page document (the scrollbar no longer changes the available width).
- Grammar: the whole document is checked (up to 180,000 characters), not only the beginning.
- Start page: three collapsible sections (Recent, Official templates, My templates). The « Accueil » button (top of the icon bar) **closes the project** and returns there: everything is saved, then Typhiv offers to save a version and push it to GitHub if there is unsent work (« Rester » cancels).
- **Simple Git mode** (top of the Git panel, « Simple / Avancé »): Typhiv saves a version and pushes it to GitHub every N minutes (5 to 60), pulls the others' work, and the « Synchroniser maintenant » button does the same at once. Offline, versions stay on the computer and leave when the internet is back. The Git identity is taken from the signed-in GitHub account.
- **Left bar** (`components/Rail.tsx`, `.rail…` classes of `index.css`): a coloured badge, a drawing and a short name per panel (`RAIL`). Names hidden by the `barNames` setting or if the window is less than 690 pixels high.
- **Nicknames**: the nickname given in « Mes contacts » is displayed instead of the Git name (history, shared files, ✋ claims, notifications). The person is recognised by their GitHub login, found in their "noreply" address.
- **Spelling by file or folder**: <s>abc</s> button in the Files panel, or checkboxes in the Spelling panel. Personal setting (specific to the computer), which follows renamings.
- **Pasted images**: the path written in the code starts from the open file (`../assets/x.png` from `main/chapitre.typ`), as Typst requires.
- **Project names**: characters refused by Windows (`< > : " | ? *`) become `-` in the folder name; the document's title keeps the full name.
- Official Typst templates: Typst Universe catalogue (`packages.typst.org/preview/index.json`), search by name, keyword, category, discipline or author, thumbnail of the first page, enlargement, project creation in one click. The catalogue, thumbnails and archives are kept on disk (search usable offline after a first load). The packages imported by the template are downloaded in the background on creation.
- « Ce dossier est le modèle… » banner: ✕ button (remembered by folder; « Afficher le bandeau » and « Mettre à jour le modèle » stay in the « Dossier » menu).
- « ↻ Actualiser » button in the Git panel and the notifications: reads the local state again, pulls the others' versions and the GitHub invitations, then says what changed.
- Focus mode removed.
- Version titles in the interface language: merges made by Typhiv are written « Fusion des changements de GitHub (main) »; old automatic English titles (`Merge remote-tracking branch…`, `Update x.typ`, `Initial commit`…) are displayed in French or German in the history.
- Git light at the bottom right: green = up to date, orange = to save or push, red = to receive (more recent version online), conflict or merge in progress. Red comes before orange. A click opens the Git panel and checks again. Automatic check every 2 minutes and each time the window comes back.
- « ✋ Je travaille sur ce fichier »: the claim is shared at once, without a commit or push of your work nor a pull for the others. It is stored on a technical branch `typhive-claims` (a single file `claims.json`), built without touching your folder, your index or your branch. When someone else is working on the open file, a red bar is displayed at the top of the code (« Vérifier », « Prendre la main »). Offline, claiming fails with a clear message rather than suggesting that it is shared. The old file `.typhive/claims.json` is no longer read.
