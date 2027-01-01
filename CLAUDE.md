# Typhiv — instructions for Claude Code

Typhiv is a **local and free** alternative to Typst's web editor.
Stack: Tauri 2 + Rust core `crates/typhive-core` + React / TypeScript / Tailwind v4 + CodeMirror 6.
Typst 0.15.1 is embedded. Collaboration through Git / GitHub. Must work **offline**.

The user speaks **French**. Answer in French, simply, without jargon: they do not program.
Always say honestly what has NOT been tested on a real Windows or the real GitHub.

**Name**: the application is called **Typhiv**, without an "e" (it was called Typhive up to 0.3.9; repository `Typhiv/Typhiv`, GitHub organisation `Typhiv`, since 17 December 2026).
Technical names keep the old name, because they are how users' data is found: `identifier` (`app.typhive.desktop`), keyring `typhive`, `.typhive/` folders,
branch `typhive-claims`, repositories `typhive-equipe…`, storage keys `typhive-…`, variables `TYPHIVE_…`, crate `typhive-core`, `MARK` (git_repair.rs), upgrade code of the `.msi` (`upgradeCode`).
Never "correct" them. The installer replaces the old Typhive: `src-tauri/windows/ancien-nom.nsh`. The GitHub sign-in application is an **OAuth App** (`Ov23li…`), not a GitHub App (`Iv23…`).

## Rules never to break
- **Code comments and `.md` notes are written in English** (requested by the user, 26 Dec 2026; `README.fr.md` and `README.de.md` stay in their language). The application itself stays trilingual.
- The interface text is written **in French in the code**; the English and German translations
  are in `src/i18n/en.ts` and `src/i18n/de.ts`, with **exactly the same keys** (a test checks it).
  Any new visible sentence = an entry in both files. (French names between « » below are those keys.)
- **No live co-editing**, and everything that works offline must keep working.
- The **AI assistant** (requested by the user) stays **optional and off by default**: it only reads the text files
  of the open project, its changes only apply after « Accepter » (one by one or all at once), and its keys go into
  the system keyring (never into the repository). Per-project instructions: file `consignes-ia.md` at the project root.
  Keep this module light, without new dependencies. At the user's request (how DBV works), the AI consults the project step by step:
  several calls per question (12 at most), adjustable (preference `aiAgent`; unticked: a single call per question).
- **Real, serious** tests for each change (no "quick and dirty" version).
- Never put a key, token or password in the repository (`*.key` is ignored by Git).

## Useful commands
- Type checking: `npx tsc --noEmit`
- Interface tests: `npx vitest run`
- Interface build: `npx vite build`
- Rust core tests: `cargo test -p typhive-core` (not `--workspace`)
  - a single test filter per call to `cargo test`
- Try the real application by itself (about a minute, Windows): `npm.cmd run essai` after `npm.cmd run build:fast`
- Check the Tauri code: `cargo check -p typhive` (long when cold, fast afterwards)
- Compile the application for the user (PowerShell): `npm.cmd run build:fast`
  - **never** run `cargo clean` (compiling becomes very long)
  - the installer comes out in `target\release\bundle\nsis\` (at the project root, not in `src-tauri`)
  - this local `.exe` has NO automatic update

## Publishing a version (automatic update)
0. Add the version's news (simple sentences, with their translation) at the top of `NEWS` in `src/lib/whats-new.ts`:
   they are shown once in the « Quoi de neuf » window after the update.
1. Push the code: `git add -A`, `git commit`, `git push`.
2. Create a **new** tag `vX.Y.Z` (never reused): `git tag vX.Y.Z` then `git push origin vX.Y.Z`.
3. GitHub Actions (`.github/workflows/release.yml`) builds Windows, macOS and Linux, signs the updates
   and creates a **draft** release. One must click **Publish release** to publish it.
- Introduction video: `npm.cmd run video` (`scripts/envoyer-video.mjs`) puts it on the page of the version written in `VIDEO_URL`, with nothing to drag by hand; to redo only if the video changes.
- The application's version number is taken from the tag.
- Repository variables / secrets: `TYPHIVE_UPDATER_PUBKEY` (variable, full content of `typhive.key.pub`),
  `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (secrets).
- The tests of the GitHub build are non-blocking: a failure shows in red but does not stop the publication.

## Microsoft Store
Unsigned MSIX package (Microsoft signs it): `npm.cmd run build:store` on the computer, or the "paquet-microsoft-store" file at the bottom of the GitHub build page.
Manifest and icons: `src-tauri/windows/store/` (identity given by Partner Center: never change it); script: `scripts/store-msix.mjs` (0.4.0 → 1.4.0.0, the Store refuses a leading 0).
Same program as the GitHub version: `cmd_app::from_store` recognises the Store and turns off the built-in update. Listing texts: `docs/store/fiche.md`; privacy: `docs/confidentialite.md`
(to be kept up to date if a feature sends something else). The Store requires the AI's « Signaler cette réponse » button and its declaration: do not remove it.

## Known pitfalls
- When the user extracts an archive over their folder, **deleted** files stay on their computer
  (that is how `FocusMode.tsx` broke the build). When you delete a file, tell them explicitly.
- Tauri command arguments: camelCase on the JS side, snake_case on the Rust side.
- Tauri commands sorted by theme in `src-tauri/src/cmd_*.rs` (`pub`, registered in `lib.rs` with the file in front:
  `cmd_git::git_status`); interface logic in `src/actions/*.ts` (`src/actions.ts` = table of contents). See DEVELOPPEMENT.md.
- Catalogue of official templates (Typst Universe): format and addresses written from memory, never tested against the real
  network; in case of trouble, see `crates/typhive-core/src/universe.rs` (`parse_index`, `thumb`, `archive`).
- "Team" space (GitHub organisations, reminders in `<team>/typhive-equipe/rappels.json`): never tested against the real GitHub;
  an organisation restricting third-party applications hides its private repositories from Typhiv until an administrator allows it.
  Sub-teams (GitHub teams, repository `typhive-equipe-<sub-team>`) and discussions (issues of these repositories): never tested against the real GitHub either.
  "Teams" page (organisation chart, members, closed teams) and read-only projects (`src/lib/readonly.ts`): tested against a fake server, not the real GitHub.
  Team trash (24 Dec 2026, requested by the user, `team_trash.rs`, `actions/team-trash.ts`): projects and sub-teams, administrators only (checked by the engine), 30 days (`KEEP_DAYS` = `TRASH_DAYS`).
  Project = archived repository + topic `typhiv-corbeille-YYYY-MM-DD` (both, otherwise nothing is erased); sub-team = `sous-equipe.json` written in its repository before the deletion, repository renamed `typhive-equipe-ancien-…`.
  Erasure after 30 days: only when the Teams or Trash page is opened by an administrator who gave the `delete_repo` permission. A whole team is deleted on GitHub, not in Typhiv.
  Team trash tried on the real GitHub on 24 Dec 2026 (test team): project and sub-team deleted then restored, with the real buttons; plain member: neither 🗑 nor team trash, refused by the engine. Never tried: permanent erasure, 30 real days.
  Administrator tools (`org_admin.rs`, permission `admin:org`), renaming on GitHub and automatic account choice: tested against a fake server only; moving to another disk never tried with a real second disk.
  Team and sub-team templates (`team_templates.rs`, `modeles/` folder of the space's repository): tested against a fake server only. The old version (activation, suggestions, editors) was removed at the user's request: keep it simple.
  Templates are managed only by administrators and, for a sub-team, its maintainers (GitHub "maintainer", `team_templates::manages`); all members use them.
  « Ce projet est un modèle » in a team project (requested by the user, 23 Dec 2026): offered for the team first, `src/actions/mark-template.ts`; found again afterwards by its name, never tried on the real GitHub.
  Seen on the real GitHub (0.3.6, December 2026): creating a repository with `team_id` is refused to a plain member; create the repository, then `grant_team` (see `team::ensure_space`).
- Team templates (24 Dec 2026, seen slow and confusing on the user's computer): sent in the background (`templatesSending`), images and fonts 5 at a time, identical files not sent again, local copy edited instead of downloaded again (`follow`).
  « Modifier » = working folder `templates/edit/` (`open_work`), shared only with « Enregistrer pour l'équipe »; project marked but absent from the templates: banner (`templateNotShared`). Tried on the real GitHub on 24 Dec 2026 (test team `vrtteamessai`, administrator): adding 7 s, renaming or editing 4 to 5 s, deleting 5 s.
- Any new Tauri command receiving `rootPath` goes into `src/lib/readonly.ts` (read or write): a test checks it.
- AI assistant: misplaced changes are recovered before display (`correctEdits` in `src/lib/ai-edits.ts`:
  other file if the passage is only there, "approximate" passage at ≥ 80 % similarity); LaTeX is reported (`src/lib/latex-check.ts`).
  LaTeX → Typst equivalents given to the AI: `MATH_LATEX_TO_TYPST` (ai.rs), each compiled by a test.
  User's rule: **every suggestion shown must compile**. `onlyCompiling` / `makeTrial` (`src/lib/ai-check.ts`, `Engine::check`, does not damage
  the preview): otherwise the AI redoes it (once for a short request, 3 times otherwise), then it is removed (`dropped`, displayed with the error). Never display "it compiles" without proof
  (file not used by the document, or error already there: `false` = cannot be checked).
  "How to write Typst" guide: `typst_guide.rs` (pitfalls attached to each question, chapters through the `typst_guide` tool); each example is compiled by a test. Attachments (PDF, images,
  chosen by the user, outside the project) given again with each new question of the discussion, except a short request about a text (`load_attachments`, `toSend`, `earlierFiles`: without them, the AI spent 8 min looking for a PDF "already read"): Gemini /
  Claude / OpenAI / Ollama formats written from the documentation, never tried against the real services. Automatic light model: `pickModel`.
  Debugging mode 🐞: `DEBUG_CASES` (ai.rs), each error and its fix are compiled by a test. « Arrêter »: `requestId` + `ai_stop`
  (closes the connection; the service may still count the tokens already used). Choice of files read: `Scope` (ai.ts), `only_listed` (ai.rs).
  Undoing an accepted change: `src/lib/ai-undo.ts` (31 Dec 2026, the user saw it refused too often: `undoPlan` finds the passage again by what surrounds it and merges the edits made since; same words edited = question; place not found = nothing touched).
- AI, short request about a text (correct, rephrase, translate: `isQuickText`): a SINGLE call with the open file, short instructions (`build_quick_system`) and little thinking (`chat_quick`), never the loop;
  mistake made up by the AI (suggested text already in the file): discarded, two texts backwards: turned the right way round or asked again (`upsideDown`); passage not found: redone once; overloaded model: `otherModel`.
  The user does NOT want any time limit imposed on the AI: optimise, and only show what applies and compiles. « essai », « bonjour » (`isHello`): nothing of the project is sent;
  the AI answers `OUTILS` if the text is not there, and the loop takes over. Thinking settings: accepted by the real Gemini and NVIDIA (December 2026: 1 to 7 s instead of 54 s); Claude never tried. Real durations: "PERF IA" lines of the log.
- Debugging, in this order: `localRepair` (`src/actions/fixes.ts`: one-click fixes tried in memory, shown only if the WHOLE document compiles),
  then a single quick answer from the AI (kept if it compiles), then the steps. Trying a suggestion: ONE compilation in the usual case
  (`CompileOutput.files` says which files Typst read); do not add more, it took longer than the AI's answer.
- Reduced thinking at each step too (`send_light`); full thinking (`deep`, one step at a time) only after TWO answers without a suggestion although a change
  was requested (`wantsEdit`, `isRealAnswer`, `asksLeave`), or after a refused suggestion. First reminder: precise (`HOW`) and without long thinking (in full thinking, nemotron hesitated for 2 min over one correction out of ten, seen on 16 Dec 2026). Seen with the real NVIDIA: "I added the paragraph" without suggesting anything.
- AI, file not allowed: nothing of it gets out (content, functions, packages, code around an error), except its name and Typst's error messages;
  everything goes through `Where::allows` (ai.rs) or `readable` (steps). `whole`: the whole project is allowed, but a single file is attached.
  Answer cut by the service: `CUT_MARK` (same text in ai.rs and ai-edits.ts). Ollama: room requested by `ollama_ctx`, content limited
  by `OLLAMA_BUDGET` (never tried with a real Ollama). Deletion not found: never turned into an addition if it looks like a deletion
  (`isLostRemoval`); file creation: never redirected to another folder (`samePath`).
- Live AI (`ai_live.rs`, `src/lib/ai-live.ts`, preference `aiLive`): answer requested as a stream then put back together in the usual format; event `ai-live`.
  Formats of the four services tried against a fake server only; a service that refuses is asked again in one block. Only a 5 min silence stops the wait.
- Attached PDF (`ai_pdf.rs`): NVIDIA refuses PDFs (seen in December 2026): pages sent as images (20 at most), drawn by `hayro` (already in Typst) with
  the PDF's comments, which Typst hides; their text is attached for all services except Ollama. Images refused (nemotron-lightning does not see them; minimax's "content safety screening" filter, seen on 16 Dec 2026): asked again once with the TEXT of the PDF
  (`pictures_or_text`, `attachments_as_text`), and remembered. The passage under a highlight is attached to the comment (`marked`). Any other refusal by the filter: never asked again, clear message (`filtered`).
- Slow or overloaded model (`src/lib/ai-relay.ts`, `withOther` in AiPanel): after 10 s of silence (free services only), the service's other model starts in parallel and the
  first to write is kept, the other stopped; no time limit. Seen on 16 Dec 2026: 124 s of waiting with minimax (NVIDIA), 175 s with gemini-flash-lite, then "overloaded". Paid service: never two requests
  unless the user wants it. Never in parallel for full thinking (`deep`). Gemini refusing "minimal": "low" (`LOW_ONLY`).
- Badly wrapped suggestions (unescaped quotes of `P_"fr"`, list sent as text, JSON written in the answer): read again by `src/lib/ai-loose.ts`, entirely or not at all; they then go through the usual checks (exact passage, compilation).
- GitHub Models: closed by GitHub on 30 July 2026, removed from the list (its address answers "OK" to everything); do not put it back. Message for a service that does not answer like an AI: `NOT_AI` (ai.rs).
- NVIDIA: an attached PDF (also earlier in the discussion) goes through `sees` (nemotron-3.5-super-vl, seen in the public list on 16 Dec 2026, never tried with a real key); refusal or slowness: normal model.
- Answer in LaTeX (`latexAdvice`, explanations included): redone once before being shown, unless the question mentions LaTeX (`aboutLatex`). The AI knows whether the document compiles (`Where::compiles`).
- Trash page (`recycle.rs`, `components/Trash.tsx`): always on the home page; in an open project, only if something was deleted in THAT project (requested by the user, `countTrash`); only what comes from recent and pinned projects, read from the computer's trash;
  and, on the home page, projects deleted entirely (`recycle::projects`: recognised by their content, because they have left the recent list); tried with the real Windows trash, impossible on Mac, never tried on Linux.
- Home page as covers (`Home.tsx`, `covers.ts`), kept preview (`preview_cache.rs`), double-click on a `.typ` and single window (`openRequested`): see DEVELOPPEMENT.md. Double-click, association and single window: never tried
  with the installed application (Windows, Store, Mac, Linux).
- Lighter AI panel (26 Dec 2026, requested by the user): short messages, the rest in « Détails » under the answer (`ReplyDetails`, AiPanel); hide there neither a warning to read before accepting, nor « Signaler ».
  List of services: `shortList` (ai.ts) shows the recommended ones (`first`), the chosen service and those with a key; the rest under « Autres services ».
- Faster AI (26 Dec 2026, requested by the user; measured in their log: 96 % of the time = waiting for the service, hence fewer steps and less rewritten text): `likelyFiles` (ai.ts) attaches the useful files from the start (30,000 letters, not for Ollama);
  `search_project` returns the exact text around (8 results at most) and accepts "a|b"; refused suggestion: the good changes are kept (`kept`, ai-tools.ts), only the faulty ones are requested again, with the real passage (`closest`). Simulated AI: 20 calls → 13, a third less text written; never measured with a real service.
- Question from the AI (26 Dec 2026, requested by the user: "the AI must ask for clarification before working endlessly"): `ask_user` tool, `choices` buttons under the answer; `isVague` (ai.ts) requires it for a layout request with nothing precise. Never two questions in a row (`answers`, AiPanel).
  Layout = a few #set at the top, never the text copied out (seen: 8,551 tokens, 2 min 56 s, and smaller margins for "airy").
- Rest of the changes (26 Dec 2026, requested by the user, VS Code style; firm condition: slow down neither the compilation, nor the preview, nor typing): `src/lib/next-edit.ts` (the same edit on TWO lines, without AI; when in doubt, nothing), display `cm-next-edit.ts` (Tab, Alt+Enter, Esc),
  optional AI `actions/next-edit.ts` (preference `nextEditAi`, off at first because the passage leaves without a question being asked; one call per edit, 5 min of silence after a failure). No trial compilation, on purpose (exception to "every suggestion must compile"): `sameBalance` discards lines with broken brackets.
  Measured: less than 0.05 ms per letter and 5 to 17 ms of search in 20,000 lines. AI never tried with a real service.
- AI services as a list (`AiServices.tsx`, `serviceState`): « Prêt » = key accepted by the service itself (1 Jan 2027, requested by the user: `ai::key_works`, `key-checks.ts`, once a day, nothing of the project sent), otherwise « Paramètres »; badges with initials, because the official logos are trademarks. Ollama and LM Studio are not queried.
- `Git::status`: two Git runs in parallel, no more (each takes up to 0.5 s on Windows, and closing a project waits for it).
- File choice windows: go through `src/lib/dialog.ts` (command `file_dialog`), never through `@tauri-apps/plugin-dialog`: that module crashed
  without answering ("RecvError", seen on the user's computer in December 2026, cause never found).
- Step-by-step AI: loop `src/lib/ai-agent.ts`, tools `src/lib/ai-tools.ts` (none writes: `propose_changes` produces the usual blocks),
  service formats `crates/typhive-core/src/ai_agent.rs`, offline Typst documentation `typst_docs.rs`, image of a page `Engine::page_image`.
  A file that is not allowed is never read (`readable`). Service or model without tools: automatic return to the old method (`toolsRefused`).
  Formats written from the documentation, tested against a fake server only. Adapted from DBV (MIT): keep the notice in `docs/licences-tierces.md`.
- Access request by the AI (requested by the user): `read_file` on a file that is not allowed, or `list_versions` / `read_version` (old Git versions), shows « Autoriser / Refuser » in the panel
  (`ask` in ai-tools.ts, `askAccess` in AiPanel), for this question only; a refusal is never asked again. The user mentions old versions themselves (`asksPast`): granted from the start.
- AI and the internet (requested by the user, `ai_web.rs`, preference `aiWeb`, tools `web_search` / `web_read`): official documentation, Universe, "Typst Examples Book" and forum read freely; any other site requires
  consent with the whole address; never the local network. The search is done on the computer in the downloaded pages; the forum's search is forbidden to programs (robots.txt): do not use it. Real sites: test `ai_web -- --ignored`.
- Visual writing (0.5.0): "/" menu (`src/lib/slash-menu.ts`, preference `slashMenu`), tables (`table-builder.ts` + `.cases.json`, pasting from Excel into the editor) and formulas (`math-builder.ts`, `math-pieces.json`): all inserted code is compiled by `tests/builders.rs`.
  Parameter tooltip: `signature.rs` + `src/lib/signature-help.ts`; F2 = `rename_symbol` (project.rs) or `rename_label`. "Like last time" export: `src/lib/export-memory.ts`.
  Table (borders, cell colours) and formula: drawn live by `annotation_preview` (`src/lib/use-typst-shot.ts`).
- Texts inserted into the document, in the interface language: included templates (`templates/`, `templates/en/`, `templates/de/`: changing a template = changing all THREE, `tests/templates.rs` checks it),
  starter snippets (`src/lib/starter-snippets.ts`, never those the user changed), fields of the "/" menu (`localTpl`) and words of formulas (`localPiece`). Displayed shortcuts: always `pretty` or `shortcutOf` (keymap.ts), never a hard-coded « Ctrl+Maj ».
  Typst errors: words translated in `WORDS` (typst-errors.ts); an unknown hint stays entirely in English.
- Second window (preview alone, or slides for the audience): `src/lib/second-window.ts`, `actions/windows.ts`, `components/SecondWindow.tsx` (chosen in `main.tsx` by `?w=`). Only the main window compiles; events `typhiv-pages`, `typhiv-present`…
  Labels `apercu` / `diapositives` in `capabilities/default.json`; closing the main window quits everything (`closeSecondWindows`, then `on_window_event`, lib.rs); closing the project closes its second window (`closeOrphans`). Never tried with two real screens.
- Review by the AI (requested by the user: meaning, off-topic, logic, contradictions; never spelling or style): `src/lib/ai-remarks.ts` (splitting, reading the answers, finding the passage), `src/actions/ai-remarks.ts` (one request per part of about
  12,000 letters, one after the other, with the summary of the previous parts), instructions `build_review_system` (ai.rs). Remarks kept in `typhive-remarques-ia` (local storage), never in `.typhive/relecture/`. Full thinking on purpose. Remarks shown as soon as they are fully written (`onText` in `readPart`), the complete answer only adds what is missing. Never tried with a real service.
- Review (corrections suggested by a colleague, requested by the user): one file per correction in `.typhive/relecture/` (`suggestions.rs`), sent with the Git versions; place found by `placeSuggestion` (`src/lib/suggestions.ts`,
  never guessed); red / green display shared with the AI (`ai-review.ts`, keys `relecture:…`). Exchange between two copies tested with the real Git, never between two people on the real GitHub.
- `build/` folder: shown in Files (`list_shown`), ignored everywhere else (`list_tree`). Cover: number 0 to 5 or free colour `#rrggbb` (`paint`, covers.ts); five colours offered (`PICKED`), the sixth is kept for old projects.
- One-click fixes: `src/lib/quick-fix.ts` + `src/lib/quick-fix.cases.json` (each case is compiled by `tests/quick_fix.rs`).
- Presentation (F5): `src/lib/page-loader.ts` prepares the neighbouring pages; a started preparation is never thrown away.
- Presentation (21 Dec 2026, requested by the user): notes `#notes[…]` and appearance `#pas-a-pas` / `#apparait(k)` from `diapo.typ` (crates/typhive-core/src/diapo.typ, added to the project by the "/" menu),
  read by `slides::page_marks` (labels `<typhiv-notes>`, `<typhiv-etape>`; `<pdfpc>` of touying / polylux according to their documentation, never tried); pages → slides: `src/lib/slides.ts`.
  Keys G (grid), B / W (black / white screen), L (laser), D (pen). Annotations (`AnnotationLayer.tsx`, `actions/annotations.ts`): in memory as long as the project is open,
  question « Garder ? » when it closes → `annotations/` folder (24 Dec 2026, requested by the user; at the root before 0.6.1, tidied by `tidy_annotations` at the next « Garder »): `annotations.json` + layer `annotations.typ` (encadres.typ + calque.typ, `page(foreground:)`); during the presentation, the kept layer is
  editable and hidden from the preview by `previewOverlay` (compile.ts, never for the export). Presenter screen synchronised through events (`EV.layer`, `layerOp`, `laser`, `screen`).
  Editing (✥): handles `handles` / `resized` (annotations.ts), colour changed if an annotation is chosen; label and Typst box written in `AnnotationEditor` (live preview, « Poser » only if it compiles;
  while writing, the presentation shortcuts wait: `writing()`). « ✏️ Calque » button of the preview: `setLayerHidden` (never the export).
  Never tried with two real screens, a touch screen or a stylus.
- Damaged annotation layer (requested by the user): never blocking. `engine::build` compiles again without it and returns a warning (`LAYER_IGNORED`, orange banner of the preview), exports included; any new compilation of the document goes through `build`.
  An AI trial changing `annotations.typ` itself must compile as is (`check`). The presenter screen closes when leaving the presentation (`closeSlides`); wheel: preference `wheelPages`.
  Presenter screen (swapped on 24 Dec 2026, requested by the user): it is displayed INSIDE Typhiv (`Presenter.tsx`, `usePresenter`), and the second window (`Audience.tsx`) only contains the slide, to drag onto the audience's screen; leaving closes it: the audience sees the wallpaper, never the code.
  Closed by hand: banner and « La rouvrir (P) ». The audience's video has the sound, the presenter's is always muted (`PresenterVideo.tsx`, realigned by `adrift`);
  volume, speed and progress (`PlayerOp`) act on the audience's. YouTube: second muted player, realigned to within 1.5 s. Never tried with two real screens.
- Presentation, continued (22 Dec 2026, requested by the user): shapes (star, tick, cross, circle, heart) and arrow heads (`arrowGeom`, `starPoints`… in annotations.ts, same computations in calque.typ);
  centred labels (measured width, `Label`); with the label / box tools: drag = move, double-click = rewrite (`HANDS`). Typst box: `taille` (14 pt by default, `STICKER_SIZE` / `TYPST_SIZE`) and width;
  when enlarged, its text grows with it unless `fixe` (🔒). Presenter screen: position in plain words (`positionText`), resizable areas (`presenter-layout.ts`), planned duration (`timeState`),
  note edited in place (`noteAt` given by `slides::note_place`, UTF-16 positions; the main window checks the passage then writes: `EV.noteEdit`). Finger swipe: next / previous slide (`swipeDir`).
  Export: `name.pdfpc` next to the PDF of a presentation (`pdfpc_json`, written from the documentation, never tried with the real pdfpc); handout (`export_handout`, last step of each slide, SVG images in memory).
  Large buttons for fingers: `useTouch`. Typst box: the image has a margin (`sticker_pad`), otherwise `$x_2$` was cut.
- Notes written from the presenter screen (23 Dec 2026, requested by the user): kept in memory (`src/actions/notes.ts`, `useNoteDrafts`), question when leaving the presentation together with the annotations (`askKeepAnnotations`).
  New note: places offered by `note_spot.rs` (`note_spots`), each TRIED in memory (`note_fits`: right slide, no page changed, `drawn`) before writing. Text that does not compile ("50 $"): written as plain text (`plainNote`).
- Several people in a project (24 Dec 2026, requested by the user): assigned reminder (`assignee`), requested review (`review`), project state (`status.rs`, `StatusChip.tsx`: ONE label per project, À écrire / Brouillon / À relire / Fini, which everybody can change; replaces the progress by chapter, 25 Dec 2026, at their request),
  shared files (`commons.rs`); interface: `actions/team-work.ts`, `TeamWork.tsx`. Assigned reminder and shared files tried on the real GitHub on 24 Dec 2026 (administrator).
  Two accounts of the user on the same computer, real GitHub, 24 Dec 2026 (personal project and team project): invitation, claims, crossed pushes, conflict, suggested correction, requested review, progress: everything works. Only trouble: download refused right after an invitation (`patient`, git.rs). Versions take the name set in the computer's Git, not that of the chosen account. A Typhiv older than 0.6.1 that changes a reminder erases `assignee` / `review` from ALL reminders.
- Conversions (25 Dec 2026, requested by the user: "clean and easy to edit"): `crates/typhive-core/src/convert/`, `cmd_convert.rs`, `Convert.tsx`. Import of Word, PowerPoint, Excel, PDF, LaTeX (« comme l'original » or « propre »);
  export to Word, PowerPoint, Excel (no LaTeX). Word and Excel start from Typst's HTML tree (`dom.rs`, one more compilation, with rules recording colour, size and side); PowerPoint starts from the pages (`pptx_out.rs`, shapes and tables: `pptx_draw.rs`), the rest goes into the background image.
  After any change: `cargo run -p typhive-core --example allerretour -- <file> <folder> [propre]`: the second round must not change anything any more. In created styles, never name a variable like a math function (`accent`: vectors displayed "rgb(…)").
  Word made reliable (31 Dec 2026, requested by the user: import and export are indispensable for a colleague; no separate tool, no comments nor tracked changes): import = `docx_in.rs` + `docx_table.rs` (borders and table styles), page settings and headers go to `style.typ` (header removed, with the note `header`, if it does not compile).
  Export reads two things: Typst's HTML tree with our `#show` rules (`dom.rs`) and the laid out pages (font, margins, headers and footers); with the user's Word template, the template decides. Tried on 34 varied documents in the real Word (Windows, French); drawings and SmartArt are left out, with a note. Tests: `tests/convert_word.rs`.
  Tried with the real Office (Windows). Never tried: real PDF made by LaTeX, scanned PDF, LibreOffice, video played in PowerPoint.
- Presentations (26 Dec 2026, requested by the user): no bar above the code (tried then removed the same day at their request: "it breaks everything"): everything is in the Format panel, except « Présenter », only at the top next to the views (its second button in the panel was judged useless); included template `demo` (`templates/demo`, `en/demo`, `de/demo`, video and image in `demo-media`).
  « Apparition pas à pas » button (26 Dec 2026, seen on the user's computer: the points went alone to another page): `stepsEdit` (`src/lib/steps.ts`) puts the WHOLE slide into `#pas-a-pas[…]` and adds the point after the others; settings or labels in the slide: old template and message.
  `#pas-a-pas`: the current step is read from a style setting (`terms.separator`), not from a `state`: with a state, the document did not converge. The bullet of a hidden point is hidden; not if the bullet is set inside `#pas-a-pas`, nor in old projects (their `diapo.typ` is never overwritten).
  Preview (26 Dec 2026, chosen by the user): a slide in steps is shown once, complete. `PageMark::folded` (`fold_steps`, slides.rs) marks the steps whose content is all on the last one; the others stay visible, never hide them.
  `compile.pages` keeps ALL the pages (presentation, exports): what displays the preview goes through `previewPages` / `shownPage` (slides.ts).
  Everything on the slide stays (31 Dec 2026, requested by the user): the title above the block is repeated by `diapo.typ`; any other text around it goes into the block by itself after 1.5 s without typing (`gatherSteps`, `actions/gather-steps.ts`), only if the trial compiles with the same number of pages; Ctrl+Z stops it for that file.
  Exports: each slide once, complete, as in the preview (31 Dec 2026, requested by the user): `slides::kept` leaves the folded pages out after the layout (kept annotations follow the page numbers, never renumber); Word and PDF/UA use `typhiv-complet` (`diapo.typ`). Only the web presentation keeps the steps.
  `slides::renew`, at the opening of a project: an earlier `diapo.typ` nobody edited, and the slide number of a 0.6.4 `theme.typ`, are brought up to date (never in a read-only project).
- Slides as a whole (26 Dec 2026, requested by the user), all in the Format panel, « Présentation » section (`DeckTools`): theme (`theme.rs`, `theme.typ`, `ThemePicker.tsx`, `themes.ts`): one small file per project, one setting per line, never overwrites the user's own `theme.typ` nor their edits; refused with touying / polylux.
  Sorter (`deck.rs`, `SlideSorter.tsx`, `actions/deck.ts`): slides read by Typst's own parser, everything tried in memory then written in one go (one Ctrl+Z); hidden slide = comment `/* [diapositive cachée] … */`; a `#set` / `#let` between two slides is a wall. Kept annotations follow the page number, not the moved slide.
  Slides made by a function (26 Dec 2026, seen in a presentation of the user: `#diapo[…]` = `page(…)[…]`, a single slide was found): `deck::makers` reads the `#let` of the file and of the project files it imports; packages (touying, polylux) are not read. `#let` between two slides: moved to the top when the order needs it (`hoist`), a wall only if the name is used before.
  Settings of one slide (26 Dec 2026, requested by the user; `deck_look.rs`, `SlideSettings`): effects = comment above the slide (`// transition : fondu, points : balayage`, changes no page), order of the points = `#pas-a-pas` / `#apparait(k)` written by Typhiv; a reason (`why`) is shown when it is not certain. `diapo.typ` is renewed only if nobody edited it (`DIAPO_OLD`: add the fingerprint of the released one when it changes).
  « Trop pleine » alert: `PageMark::full` (`mark_full`), only when sure (preference `slideAlerts`); « Couper en deux » must reduce the overflow, otherwise refused. A new field of `PageMark` must also be copied in `runCompile` (compile.ts), forgotten once.
  Transitions (`src/lib/transitions.ts`, preferences `slideEffect` / `stepEffect`, "none" at first): fade, slide, wipe, light zoom. The real page is in place at once and the effect plays above it; turning pages fast never waits. For a step, only what changed moves (`changedAreas`); the web export has its own copy in `web_export.html`, where a step only fades or is wiped.
  Sign between the slides (`TransitionSign`): preview and sorter only. Tried in a browser with the real engine; never in the installed application nor with two real screens.
- Home page: dragged file = conversion, folder or `.typ` = opening (`dropFiles`, app.ts); within a project, nothing changes (`importDropped`).
- Word export with the user's template (`docx_model.rs`, preference `wordModel`): styles found by their NAME (German or French Word), headers, logo and theme copied, text never taken, template never modified. Background colours kept (`dom.rs`: `div.box`, `span.back`).
- Rendering of an AI suggestion on hover (25 Dec 2026, requested by the user): `proposal_view` (engine.rs, trial in memory), `ProposalPeek.tsx`.
- « Bloc de texte » (26 Dec 2026, requested by the user): `TextBoxPicker.tsx`, `src/lib/text-box.ts` (code: one setting per line, commented in the interface language), preview = the real page through `proposal_view` (in memory), moved with the mouse; x / y start from the corner of the text (`place`), not from the edge of the sheet.
- « Insérer » section of the Format panel (25 Dec 2026, requested by the user: the "/" menu could not be found): built from `SLASH_ITEMS` (`group`, `sample`, `hint`), never a second list; placed by `placeItem` (`actions/insert.ts`), selection never erased.
  Grey reminder on empty lines: `slash-hint.ts`, preference `slashHint`. Compiled cases: `slash-menu.cases.json` (to be rewritten with `ECRIRE_CAS=1 npx vitest run src/lib/slash-insert`).
- Spelling mistakes are never underlined in red (31 Dec 2026, seen by the user: it looked like a compilation error): purple dots, blue for grammar; red is only for Typst errors (`underline-colors.test.ts`).
- Spell checker (25 Dec 2026, seen on the user's computer): grammar remarks follow the text (`followFaults`), otherwise the correction replaced a piece of the word; repeated letter: `unrepeat` (speller.ts).
- « Voir la définition ici » (Alt+F12, `src/lib/peek.ts`) and history of a file (`FileHistory.tsx`, `file-history.ts`: Git versions + backups, `backup::versions_of`), requested by the user on 23 Dec 2026.
- SmartArt-style diagrams (22 Dec 2026, requested by the user, instead of the "ready-made slides" judged "useless"): "/" menu → `SchemaPicker.tsx`
  (categories, thumbnails and preview compiled by `schema_preview`, nothing written), text → code through `src/lib/schemas.ts` (one line per item, indented lines = organisation chart),
  `schema/` folder of the project (26 Dec 2026, requested by the user): one file per diagram used, colours at the top (`mes-couleurs`), plus `commun.typ`, taken from `schemas.typ` by `slides::schema_files`, never overwritten; an old edited `schemas.typ` is still used (`own_schemas`),
  functions in `crates/typhive-core/src/schemas.typ` (the only code to maintain). Sizes in em (follow the text), diagram that is too large reduced (`_sch-ajuste`, 70 % of the height);
  each case of `schemas.cases.json` is compiled, and must leave the margins blank at 24 pt (`tests/builders.rs`, checked on the image).
- Videos (`#video("…")`, 23 Dec 2026, requested by the user): `video.typ` added to the project by the "/" menu (old projects included); `video.rs` checks the files (real MP4 / WebM, network refused, links followed,
  consent per project kept in the settings' `videos.json`, never in the project); playback through the internal address `typhiv-video` (2 MB pieces, `cmd_video::serve`). Nothing starts on its own (`automatique: false`): K, M, click or
  presenter screen (`src/lib/players.ts`, `EV.videoOp`). YouTube / Vimeo: consent per project (`typhiv-videos-sites`), site page loaded only when started, controlled by messages (`siteOrder`, `siteNews`).
  Really tried on Windows: 90 MB, YouTube from the application. Never tried: Vimeo, Mac, Linux, OneDrive download, two real screens.
  A direct https link to an .mp4 opens in the browser: do not widen the CSP without the user's agreement.
- « Présentation web » export (`web_export.rs`, `web_export.html`): standalone folder, never written into an existing folder, without the notes; YouTube refuses a page opened by double-click: image and button.
- Deleting a whole project (home page, « Supprimer le dossier… » / 🗑, requested by the user): folder name to copy out (`typed` of `askConfirm`), whole folder to the trash
  (`recycle::delete_project`), never permanent erasure; refused for a disk, the home folder, Desktop, Documents… and a folder without a `.typ` (`project_folder`). Tried by the tests only, not with the real trash.
- « Compilation… » only appears after 600 ms (`src/lib/calm-busy.ts`) and its place is fixed: before, it flickered at each keystroke and made « − 100 % + » move.
- Complete guide (requested by the user, 23 Dec 2026): `docs/guide` (French, English, German, same chapters), PDFs included in the program (`cmd_app::guide_pdf`, `guide_save`, `GuideModal.tsx`), readable offline; compiled by `tests/guide.rs`.
  A feature changes: correct all THREE languages and redo the three PDFs. On Linux, download only (the window does not display PDFs there). Video: GitHub link `VIDEO_URL` (`src/lib/guide.ts`), downloaded by the browser.
- German spelling (`src/lib/german.ts`, 23 Dec 2026): nspell mixed the two entries of one word ("gehen" underlined) and ignores compound words; dictionary split in two before it, compounds checked according to the flags j / e / oz.
  Strict rule on purpose: accepting any noun as a start let more mistakes through.
- Trash: deleting a file sends it to the computer's trash (crate `trash`, in `recycle.rs`);
  if it refuses, the interface asks before deleting permanently. Real macOS / Linux trash never tried by a test.
- Files over 100 MB (`git_repair.rs`): left out of versions (`.git/info/exclude`), « Réparer l'envoi » only rewrites the versions
  not sent yet and keeps the old history under `refs/typhive/avant-reparation`. Tested against a fake server, not the real GitHub.
- Compilation speed: `world.rs` keeps between two compilations the unchanged files (size + date) and the already parsed text (`Source::replace`).
  Measure before and after any change: `cargo run --release -p typhive-core --example vitesse -- <folder> <file> [main]`.
- Invitations to a team (`github_org_invitations`): announced in the bell, accepted on GitHub's page; tested against a fake server only.
- « Mes modèles » lists: read again by `src/lib/template-watch.ts`; any new command that changes these templates must be added to it.
- Recent projects: the list belongs to the engine (`recent_list` removes deleted folders, `recent_change`); `save_settings` ignores `recent_projects`.
- File modified outside Typhiv (seen on the user's computer, 23 Dec 2026: the tab kept the old text): `src/actions/disk.ts`. `Entry.modified` (date in ms) is compared at each reading of the list (3 s), then `followDisk` reads the tab again;
  `saveFile` reads the file again before writing and never overwrites a version not read yet (`settleClash`: mine / both / the folder's). Always go through `fileQueue` to read then change a tab, and compare with `sameText` (Windows line endings).
- Typing during a pull (24 Dec 2026, found while trying to break the application: 6 to 8 words lost each time): always go through `receive` (git.ts), never `api.gitPull` alone: download (`git_fetch`), then `whileHeld`
  (files.ts: no saving while Git changes the files), then `merge3` (`src/lib/merge3.ts`) merges the typing and the text received; same passage changed on both sides: « Remettre ma frappe ». Ctrl+Z never removes the work received (`received`, bridge.ts).
- Document eating up the memory (24 Dec 2026, requested by the user; 100 GB seen before): `guard.rs`. Beyond 30 % of the memory (2.5 to 8 GB), `typst_eval::STOP` stops Typst (our copy `vendor/typst-eval`, two additions, to redo when Typst changes: `TYPHIV.md`);
  otherwise (70 %, or a single oversized request, `Careful`): `save-now`, restart, project reopened but not compiled again before a change (`asleep`). Every compilation goes through `compile_doc` (engine.rs). Really tried on Windows (stopped in 30 to 60 s); never on Mac nor Linux.
  Test with a low threshold (`TYPHIVE_MEMOIRE_MO`).
- Click in the preview (requested by the user, 23 Dec 2026): `click_back.rs` goes back from the function that draws to the written text (text or image name searched for in the `.typ` files read, otherwise the places where the `#let` is used; decided by the neighbours on the page).
  Doubt: list (`PlacesModal`), never guessed; Alt + click = old behaviour. Errors do not go through it.
- Colours of code without "#": `src/lib/typst-lang.ts` keeps a stack (`stack`) of the open braces, round and square brackets.
- « Aller voir » in the window of Git changes: `DiffModal.tsx`, `src/lib/diff-view.ts` (line found again if the text was edited since).
- « ✋ je travaille dessus » claims: Git branch `typhive-claims`, never tested against the real GitHub
  (a branch protection could forbid creating it).
- Data (26 Dec 2026, requested by the user, "easy to use"): charts from Excel / CSV (`data.rs`, `graphiques.typ`, `ChartPicker.tsx`, `charts.ts`; data in `donnees/`, never another drawing online), mail merge (`merge.rs`, `MergePanel.tsx` at the top of the Format panel, fields `«Colonne»`, table never copied into the project, new folder),
  PDF/UA (`access.rs`, `AccessModal.tsx`: one sentence per image without a description; formulas described by their code, in the PDF only), reference map (`refmap.rs`, `RefMapModal.tsx`, Biblio panel). Commands: `cmd_data.rs`. No code taken from another editor.
  Tried in a browser with the real engine; never in the installed application, nor with a real screen reader, nor with a PDF/UA checker (veraPDF, PAC). In German « Graphique » = "Datendiagramm", because "Diagramm" = diagram (schema).
- Charts, continued (requested by the user: standard deviation, change the style afterwards, "see the pure code and edit it"): error bars `erreurs` / `moyenne` (n - 1), `tendance` in `graphiques.typ`; chart already placed = `src/lib/chart-edit.ts`
  (cursor inside it, then « Graphique »): only the changed settings are rewritten, settings and code follow each other (`Draft`). Excel address kept on the computer only (`typhive-graphiques`).
  Several charts in one figure (« ＋ Graphique à côté »): `chartBeside`, a `grid` of 2 or 3 columns.
  When `graphiques.typ` changes after a release: add the fingerprint of the old one to `CHARTS_OLD` (slides.rs), otherwise old projects keep it.
- Citations and glossary (27 Dec 2026, requested by the user, on the model of their own template): `cite_style.rs`, `glossary.rs`, `glossaire.typ` (offline: never the "glossarium" package, but the same entry format), `CiteStyleModal`, `GlossaryModal`.
  Lists already in a project (`settings/acronymes.typ` of their template…) are edited where they are and nothing else is added; the `references/` folder is only for projects without any. Comments, unknown fields and `[content]` values of an entry are kept.
  Requested by the user (27 Dec 2026): ONE folder `references/` for everything (`refs.bib`, the three lists, `glossaire.typ`), and only after searching the whole project (`glossary::install`, `cite_style::sources`): never a second `.bib` nor a second list.
  A word in a table of contents is short and does not count as used (`_glo-muet`). Changing `glossaire.typ` after a release: old projects keep theirs (add a fingerprint, as for `CHARTS_OLD`).
- "Sources" tab (31 Dec 2026, requested by the user: read, change and place the references of the .bib files "like the acronyms"): `sources.rs`, `SourcesTab.tsx` (a tab of `GlossaryModal`: one window for everything, asked by the user). `#bibliography("../settings/refs.bib")` in a subfolder: always compare plain names (`normalize_inside`), `..` is refused when writing.
  Lists missing from a project that has its own (only acronyms, for example) keep their tab: the first word makes them in `references/`, never a second list of the same kind (`glossary::install`, helper without that list). DOI and Zotero exports: never tried here with the real services.
  No document in the project: `main.typ` is made (`ensureMain`); no `main.typ` and several files: asked once (`main_choices`, `needed`, `mainAsker`), then kept as the main file. Files added by Typhiv (`references/`, `diapo.typ`…) are never taken for the document (`main_file`).
  Key of a source changed everywhere (`sources::rename`, `renameSource`; F2 on a citation too, `renameLabel` alone would forget the .bib file). « Prêt à rendre ? » checks the sources (`checkSources`, ready.ts).
  Lists kept in `references/` by a template with its own glossary (glossarium): `WordList.own`, nothing is added to it. The user's template was reorganised that way on 31 Dec 2026.
- Solidity (26 Dec 2026, requested by the user: "everything that exists must be rock solid"): `tests/convert_abime.rs` feeds damaged files to the conversions (`-- --ignored`: 3,000 files); XML nested beyond 150 levels refused (`office::parse`);
  `guard::roomy_stacks` (first line of `run`): 16 MB of stack per thread, otherwise a very nested document closed the application. A stack overflow cannot be caught.
  Before rewriting a file, never take an unreadable one for an empty one (`fsx::read_kept`, `append_bibtex`); settings and snippets have a spare copy (`….json.copie`, store.rs). File deleted by a colleague while one types in it: typing kept in "…-ma-version" (`reloadAll`).

- Seven faults found by trying the installed 0.6.4, corrected in 0.6.5 (31 Dec 2026): anything inserted from a panel or a window calls `settleCursor` first (`actions/insert.ts`, rules in `src/lib/insert-place.ts`): a cursor still among the settings at the top goes to the end of the text, before the bibliography. A new insertion must call it too; never for snippets nor AI code (they may be settings).
  Slide number = `numero-diapo()` / `slide-number()` (`diapo.typ`), and the same computation in `theme.typ`: the steps count once. A `theme.typ` from 0.6.4 is put right when a theme is chosen again (`NUMBER_OLD`, theme.rs).
  French words written as they sound: `soundsLike` (speller.ts). Word: the bookmark of a table is before it, given on import to the caption that follows (`held`, docx_in.rs).

- Compare in pictures (31 Dec 2026, requested by the user): `visual_diff.rs`, `VisualDiff.tsx`, `actions/visual-diff.ts`. The old version (Git or automatic backup) is written into a temporary folder and compiled there, never in the project.
  Colour = words REWRITTEN, compared over the whole document (Myers), not pixels: a text that only slid to the next page is "layout moved" (`look`), never coloured. A slide in steps counts once (`slides::kept`). 300 pages: about 1 s.
- Automatic trial of the real application (31 Dec 2026, requested by the user): `npm run essai` (`scripts/essai-app.mjs`), Windows only: opens `typhiv.exe`, clicks, types, exports, compares, presents, closes; pictures in `target/essai/`.
  `TYPHIVE_ESSAI` (`trial`, lib.rs) = separate folder for settings and projects, keyring in memory, file windows answered by `reponse.txt`: never the user's data. Last step of the Windows build in `release.yml`: if it is red, do not publish the draft. A feature moves: correct the script too. `TYPHIVE_ESSAI_PORT` opens the port the script drives the window through (`context`, lib.rs; only during a trial). `essai.yml` runs the trial alone on GitHub, without publishing. `TYPHIVE_ESSAI_TAILLE=1024x600` gives the window GitHub's small screen: try it before sending a new step.
- Data that follow their file (1 Jan 2027, requested by the user, in 0.6.9): `actions/follow-data.ts`, called every 3 s by `watchTrees`: date and size of the Excel / CSV file (`data::stamp`), then `donnees/*.csv` is rewritten. Copy edited in the project: question, never overwritten; missing column or sheet: message, nothing changed; waits while the user types or a window is open.
  Addresses of the files stay on the computer (`typhive-graphiques`, `ChartSource`): on a colleague's computer nothing follows, the last numbers stay.
  « Tableau lié à Excel » (`LinkedTable.tsx`, `linked-table.ts`): same mechanism, cells as Excel displays them (`text`). Codes compiled by `tests/graphiques.rs` (`linked-table.cases.json`, rewritten with `ECRIRE_CAS=1`).
  Part of a sheet (`SheetGrid.tsx`, `zone.ts`, `Zone` in data.rs: "A5:C40"): small Excel preview, mouse or typed rows and columns; names of the columns found above the part, or at the top of the sheet. The mouse release reads `now` (ref), not the state: a quick move lost the last cell.
- Word / Excel / PowerPoint document of a project (1 Jan 2027, requested by the user): never read as text, `OfficeFile.tsx` offers its own program (`office-files.ts`), in a tab and in the window of changes.
- Welcome note of the author, in English on purpose (`WelcomeNote.tsx`, `data-no-i18n`), at the first start and under the news. `CONTACT_MAIL`: address given by the user for this on 1 Jan 2027, public; never another one without their agreement.
- Chart window (1 Jan 2027, requested by the user): empty rows of a sheet are left out before its XML is parsed (`Rows`, xlsx_in.rs: a sheet formatted down to row 1,048,576 took 8 s) and the last workbook stays in memory (`opened`, data.rs); `⤢ Agrandir` (SheetGrid).
  « Proposition de l'IA » (`chart-ai.ts`, `ChartIdeas.tsx`): the AI only chooses settings, Typhiv writes the code; only the column names and the first 30 rows are sent, on a click; a chart that does not draw is not shown. Never tried with a real service.
- Bundled template "hes" (1 Jan 2027, requested by the user, from their public repository; `template_hes.rs`, `templates/hes/`): one folder for the three languages (`WORDS`), packages included (`hes-paquets.zip`) so that it works offline. Never put back the author's signature, name or address, nor the HES-SO logo (trademark).
- Description fields: `LongInput` (ui.tsx), which grows with its text; 350 letters at most on GitHub.
- Pinned folders as covers (preference `pinnedView`), like the projects.

## Not checked on a real machine yet
(Checked by the user in December 2026: the automatic update works and the GitHub sign-in survives an update. Checked by users of the Typst forum in December 2026:
the application opens on an Apple silicon Mac, and the full-screen presentation works on Ubuntu 25.10.)
GitHub sign-in lasting several weeks, embedded Git (MinGit),
two-finger zoom on a real touchpad (tested only by computation; on Windows it arrives as Ctrl + wheel),
previews of the official templates (addresses `thumbnails/…-small.webp` checked on 3 templates only),
renaming that only changes the case, real full screen, EXIF rotation in « Alléger les grosses images »,
existence of the repository `typhive-app/templates`, real startup speed (WebView2),
AI assistant against the real services (Ollama, Groq, OpenRouter, Claude: tested only against a fake server; Gemini and NVIDIA really tried in December 2026, without an attachment;
default model names written from memory, to be checked in case of a 404 error).

## Delivery
Before saying "it is done": type checking + tests pass. Sum up in a few sentences what changes for the user,
then give the exact command to run if there is one.
Other notes: `AGENTS.md` (entry page for any person or AI), `docs/ARCHITECTURE.md` (how the pieces work together, what a new owner must receive), `docs/CODE-MAP.md` (one line per file: `npm run map` after adding, renaming or deleting a file, a test checks it), `DEVELOPPEMENT.md` (compiling, each feature); `README.md` is the presentation page for users.
