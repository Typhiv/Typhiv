# Overnight report — Typhive (December 2026, archived)

> Kept as a record of the tests and fixes of those two nights. The figures are those of the time: many tests have been added since.

**Nothing was committed to Git and nothing left for GitHub at the time.**

**No file was deleted.** Test files were added (list below).

This report has two parts: **the second night** (the large tests), then the **first night** (tidying up the code).

---

# Second night: very large tests, and 20 defects fixed

## 1. The GitHub Actions warnings

The warnings were fixed in `.github/workflows/release.yml` and `watch-upstream.yml`:
- the tools use the new version of Node (24 instead of 20, soon to be dropped);
- the `uploadUpdaterJson` setting, now obsolete, is replaced with its successor `includeUpdaterJson`.

A test checks that these two warnings do not come back. **Not checked at the time**: the next real
build on GitHub (at the next tag `vX.Y.Z`).

## 2. The large tests added

The longest of these tests are made to be run once, not every time.

| Test | What it does | Result |
|---|---|---|
| **Team simulation** (real Git) | 2 to 5 virtual people work on one repository for 200 steps: they write, rename, delete, add images, create versions, synchronise, run into conflicts and choose a version. 16 different teams. | **No loss.** 1,710 versions, 293 text conflicts, 27 image conflicts, 167 renamings, 117 deletions (54 minutes of computation). |
| **Random file management** | 150 operations drawn at random (create, rename, move, delete, with tricky names: accents, spaces, `[ ]`, capitals…). After **each** operation: the document compiles, no broken link, the right main file, nothing written outside the project. Backups restored out of order, zip export/import. | Everything passes (after fixes). |
| **Badly typed templates** | Each included template is damaged 30 times at random (extra characters, cut lines…). Checks: never a crash, sensible error messages, the preview is displayed, the editor's tools hold. Also: projects with tricky names. | Everything passes. |
| **Engine coverage** | All the engine functions that had no test: hovering, "go to the definition", name protection, fonts, bibliography, settings… | 17 tests, everything passes. |
| **Paths through the interface** | 7 new files that replay the interface like a user: open, type, rename, synchronise, resolve a conflict, close, duplicate, zip, snippets, dictionary, announcements, grammar, GitHub accounts, PDF export, close the window… with a fake disk that can "refuse to write" and a fake GitHub that can be unreachable. | 92 new tests (including the one on the GitHub warnings), everything passes. |

## 3. The 20 defects found and fixed

For each one, a test that **failed** was written first, then the fix, then a check that it **passes**.

**Loss of typed text** (the most important)
1. Deleting or renaming a file **less than a second after typing** in another erased the last words.
2. « Dossier ▾ → **Fermer ce dossier** » right after typing lost the typing. It is now saved first;
   if the disk refuses, Typhive asks.
3. **Search → Replace all** did not save first: with automatic saving turned off, all the
   unsaved text of the files concerned could disappear.
4. **Typing during a GitHub pull** in a file it modifies: the typing disappeared silently.
   Now the version received is displayed, with a message and a **« Remettre ma frappe »** button.
5. **Typing during code formatting**: the typing was erased. Now nothing is changed and a message
   invites the user to run it again.
6. When a file **refuses to be saved** (disk full, locked file), several actions could
   overwrite its text: pulling from GitHub, renaming a label, moving a file. They now wait,
   with a clear message. « Synchroniser » no longer pushes anything if the pull did not take place.
7. The **PDF export** ignored text that could not be saved: the PDF is now identical to the preview.

**Teamwork**
8. Conflict screen: for an **image deleted on one side and modified on the other**, choosing the deletion failed.
9. **Project dictionary**: after a pull, the words added by a colleague were not known, and
   **adding a word erased theirs**. Same thing for the **project snippets**.
10. Dictionary that cannot be saved: the error went unnoticed.
11. "Dominique added 2 versions" announcement → **pulling** offline: the announcement disappeared without pulling anything.
12. **Simple mode without a GitHub account**: the "your name" window popped up on its own every 10 minutes, in the
    middle of typing. It is now a single message with an « Indiquer mon nom » button.

**Files and projects**
13. **Moving a folder** broke the paths that go up (`../images/…`).
14. **Renaming `main.typ`** made a chapter the main file.
15. **Zip export then import** of a project entirely stored in a single folder: that folder was lost.
16. **Automatic backup skipped** if the change kept the same size within the same second (19 times out of 20
    in the test).
17. A **project name** starting with "=", "-", "+" or "1." became a heading or a list in the
    document; the Presentation template did not even compile any more.
18. Importing an image then **« Insérer dans le code »** wrote a wrong path when the open file is in a
    subfolder: the image could not be found.
19. **Moving a snippet** into the project when the file cannot be written: the snippet disappeared.

**Labels**
20. Renaming a label to a name that **ends with a dot** ("fin.") or **starts with ":"** broke all
    its `@…` references. These names are now refused with an explanation.

In addition: the GitHub Actions warnings (part 1), and a few code comments put back in the right place.

## 4. What changed on screen

- New, rare message: the file changed on disk while you were typing, with **« Remettre ma frappe »**.
- Label name: it must start with a letter and not end with "." or ":".
- Simple mode without a GitHub account: a message with **« Indiquer mon nom »** instead of a window.
- Disk refusing to save: pulling, moving, replacing and renaming a label wait, with a message.

## 5. The tests: before / after that night

| | Before | After |
|---|---|---|
| Interface (`npx vitest run`) | 335 | **427** (run 3 times in a row, always green) |
| Rust engine (`cargo test -p typhive-core`) | 225 | **253**, plus 3 long variants run separately |

Type checking and interface build: OK. Check of the Tauri part (`cargo check -p typhive`): no
warning. Installer rebuilt (without automatic updates, as always for a local build).

Long variants: team simulation ✓; damaged templates ✓; file management ✓ (12 series of 400 operations, 23 minutes).

## 6. What was NOT checked

- **Nobody clicked in the real application.** The paths through the interface are replayed with a fake disk and a
  fake GitHub, and the editor is imitated: neither the real CodeMirror nor the real WebView2.
- **Nothing against the real GitHub**: the team simulation uses the real Git, but a local "server".
- Mac and Linux: nothing tried.
- If a colleague **deletes** a file while you are typing in it, the tab closes and the unsaved typing is
  lost (very rare case, not fixed that night).

## 7. New files of that night (all tests)

- Engine: `crates/typhive-core/tests/simulation_git.rs`, `simulation_fichiers.rs`, `robustesse.rs`, `couverture.rs`;
- Interface: `src/lib/fake-api.ts` (the fake disk and the fake GitHub), `src/lib/parcours-fichiers.test.ts`,
  `parcours-git.test.ts`, `parcours-auto.test.ts`, `parcours-projets.test.ts`, `parcours-equipe.test.ts`,
  `parcours-ecriture.test.ts`, `parcours-fermeture.test.ts`, `workflows.test.ts`.

To run the long variants again (the longest takes about an hour):

```powershell
cargo test -p typhive-core --test simulation_git -- --ignored
```

---

# First night: tidying up the code

## 1. The other discussion's work applied

Another discussion had prepared its changes from the code **of 4 December**. Many things had changed
since then (AI, claims, tags…), so they were carried over carefully, without losing anything:

- **its fixes**, applied as is and without conflict:
  - automatic backups and synchronisations could be skipped;
  - two projects open side by side interfered with each other's bibliography;
  - colons in a file name are refused on Windows;
  - the AI can no longer target a `.git` folder hidden in a subfolder;
  - the message "GitHub is having a temporary problem" replaces "no connection" when GitHub is down;
- **its new tests**: the "contract" test between the interface and the Rust engine, the tests with random data,
  and those for reading Git's output;
- **its large tidying of `src/actions.ts`**: **not** copied, because it started from the old code and would have
  erased recent changes. The splitting was **redone from the current code**, with the same plan, using
  a program that moves the code without modifying it. Check: **171 pieces of code out of 171 identical** to
  the original.

## 2. New layout: the Rust part of the application

`src-tauri/src/lib.rs` was 1,490 lines long: all the commands between the interface and the engine, mixed together.
It is now sorted by theme, like `src/actions/`:

| File | Content |
|---|---|
| `lib.rs` (129 lines) | startup and list of commands |
| `cmd_app.rs` | information, updates, settings, log |
| `cmd_projects.rs` | projects, files, templates, zip archives |
| `cmd_document.rs` | compilation, preview, export, tools, bibliography, backups |
| `cmd_git.rs` | versions, tags, pushing, conflicts, claims |
| `cmd_github.rs` | sign-in, accounts, repositories, collaborators |
| `cmd_ai.rs` | AI assistant |
| `tokens.rs` | GitHub token in the keyring |

Checks:
- each line of code is found once and only once;
- the compilation gives no warning;
- the "contract" test now reads all these files. It also checks that each command is registered
  with the right file. Two errors were introduced on purpose to check that it catches them, then removed.

## 3. Defects found that night, and fixed

1. **A question could pop up on its own.** The question "the document does not compile, are you sure?" had been
   added before pushing a version. But **automatic synchronisation** ("every N minutes" setting) went through
   the same path: the window could have opened in the middle of work. The question is now only asked when
   the **user** clicks.
2. **✋ claim offline**: if the push failed and the re-reading failed too, the ✋ stayed displayed although
   it was not saved. It now disappears at once.
3. **Role of collaborators**: the "personal repository" message was displayed for *any* GitHub error.
   If GitHub gives a precise reason (for example "person already invited"), that is what is displayed now.
4. **AI instructions file**: it could be renamed "notes.md", and the AI no longer found it.
   It can now be moved anywhere, but it must keep a recognised name.
5. **Pasted image (Ctrl+V)**: it was written in one go; a cut at that moment left a damaged image.
   It is now written beside then renamed, like all the other files.
6. **Contract test**: it found on its own a field added on the Rust side (`owner`) but not declared on the
   interface side. This has no consequence, and is now documented in the test.
7. **Code that had become useless** removed: the old function of the « Comparer… » button.

For each fix, the new test was checked to **fail without the fix** and **pass with it**.

## 4. The tests: before / after

| | Evening | Morning |
|---|---|---|
| Interface (`npx vitest run`) | 253 | **335** |
| Rust core (`cargo test -p typhive-core`) | about 210 | **225** |

Everything passes:
- type checking;
- the Tauri check (`cargo check -p typhive`), without a warning;
- the interface build.

The interface tests ran 5 times in a row without failure. A loading test was sometimes too slow when
all the tests run together; it was given more time.

## 5. What was NOT checked

- **Nobody clicked in the real application.** Both reorganisations are checked by the compilation, the tests and
  the "identical code" checks.
- Nothing was tried against the real GitHub.
- Mac and Linux: checked only through the logic of the code.

## 6. New files

- `src/actions/` (11 files and 1 test);
- `src-tauri/src/cmd_*.rs` and `src-tauri/src/tokens.rs`;
- `src/lib/instructions.ts`, `src/lib/schedule.ts`;
- new tests: `src/lib/tauri-contract.test.ts`, `src/lib/schedule.test.ts`, `src/lib/ai-edits.property.test.ts`,
  `crates/typhive-core/tests/git_parsers.rs`.

`src/actions.ts` and `src-tauri/src/lib.rs` still exist: they are now tables of contents.

## 7. Ideas for later (not done that night)

- `Modals.tsx` and `Shell.tsx` could be sorted in the same way. It is more delicate without testing with the mouse.
- A tag deleted **offline** is not removed from GitHub, and it comes back at the next synchronisation.
  This is a rare case.
