# How Typhiv works

> For whoever takes over the project. File by file: [CODE-MAP.md](CODE-MAP.md). Rules and pitfalls: [CLAUDE.md](../CLAUDE.md).

## The three layers

```
 src/                      Interface (React). components + panels = display only
   └─ src/actions/         what the buttons do; the only code that changes the state (src/store.ts)
        └─ src/api.ts      one typed function per engine command
 ─────────────────────────────────────────────── Tauri bridge (camelCase ⇄ snake_case)
 src-tauri/src/cmd_*.rs    thin commands: no logic, they call the engine
 ───────────────────────────────────────────────
 crates/typhive-core/      Engine (Rust): Typst, Git, GitHub, conversions, AI… testable without a window
   └─ vendor/typst-eval    our copy of one Typst crate, with a switch to stop a document that eats the memory
```

`src/lib/` holds the pure logic of the interface and the CodeMirror extensions (`cm-*.ts`): it is where most interface tests are.

## From a typed letter to the preview
1. `Editor.tsx` puts the text in `project.buffers[path]` (the version on disk is `project.saved[path]`; different = red dot).
2. `requestCompile` (`actions/compile.ts`) waits a little, depending on how long the last compilation took (`compile-delay.ts`).
3. The unsaved tabs are sent with the request (`overlay`): the preview never waits for the disk.
4. `engine.rs` compiles with `world.rs`, which keeps unchanged files and parsed text in memory. `guard.rs` watches the memory.
5. The answer lists the pages with a fingerprint (`hash`). A page with the same fingerprint keeps its picture; the others are drawn when they become visible (`ensurePage`).
6. A newer request cancels an older one (`superseded`). On an error, the last good pages stay displayed.

Saving is separate: `files.ts` writes after a pause or on Ctrl+S, one write at a time per file (`fileQueue`).

## Never lose text
These safeguards exist because each of these losses really happened. Go through them, do not write a shortcut.
- **Writing a file**: `fsx.rs` writes next to it then renames. Never `std::fs::write` on a user's file.
- **Before any action that rewrites files on disk** (pull, rename, replace…): save the typing first, stop if that fails.
- **Reading then changing a tab**: inside `fileQueue`, comparing with `sameText` (Windows line endings).
- **File changed by another program**: `actions/disk.ts` notices it and asks instead of overwriting.
- **Receiving from GitHub**: always `receive` (`actions/git.ts`), which merges what is being typed (`merge3.ts`). Never `api.gitPull` alone.
- **Unreadable settings or bibliography**: never treated as empty (`fsx::read_kept`); settings have a spare copy.
- **Deleting**: to the computer's trash (`recycle.rs`), permanent deletion only after a question.

## Where data is kept

| Where | What |
|---|---|
| The project's folder | The user's files. Typhiv adds readable Typst files only when a feature is used (`diapo.typ`, `video.typ`, `graphiques.typ`, `theme.typ`, `schema/`, `annotations/`, `donnees/`) |
| `<project>/.typhive/` | Settings shared with colleagues through Git: main file, suggested corrections (`relecture/`), state label (`etat/`), origin of shared files (`communs/`); plus a local cache |
| The application's data folder (`app.typhive.desktop`; Windows: `%APPDATA%`) | `settings.json` and its copy, `snippets.json`, `accounts.json`, `templates/`, `teams/` (offline copy), `backups/`, `apercus/` (kept previews), `typhive.log` |
| The system keyring (service `typhive`) | GitHub sign-in, AI keys. Private file only if the keyring refuses |
| The window's `localStorage` (keys `typhive-…`) | Things already seen or announced, outbox of the teams, AI remarks |
| GitHub | The user's repositories; branch `typhive-claims` (✋ claims); repositories `typhive-equipe…` (reminders, discussions, templates, shared files of a team) |

There is no Typhiv server and no statistics.

## Where to make a change

| I want to… | Start with |
|---|---|
| Add something to insert in a document | `SLASH_ITEMS` in `src/lib/slash-menu.ts`: it feeds both the "/" menu and the Format panel |
| Add an engine command | the function in `crates/typhive-core`, a `pub` command in `cmd_*.rs`, its registration in `lib.rs`, `src/api.ts`, then `src/lib/readonly.ts` if it receives `rootPath` |
| Add a setting | `prefs` through `setPref`, displayed in `SettingsModal.tsx` |
| Change a visible sentence | the French sentence in the code **and** its key in `en.ts` and `de.ts` |
| Change an included template | `crates/typhive-core/templates/`, in the **three** languages |
| Correct a one-click fix | `src/lib/quick-fix.ts` and its compiled cases `quick-fix.cases.json` |
| Add an AI service | `src/lib/ai.ts` (list), `ai.rs` and `ai_agent.rs` (formats) |
| Change the drawing files added to projects (`diapo.typ`, `graphiques.typ`) | the file, **and** the fingerprint of the released one (`DIAPO_OLD`, `CHARTS_OLD`), otherwise old projects keep it |
| Update Typst | `Cargo.toml`, then redo `vendor/typst-eval` as explained in its `TYPHIV.md` |

Contract tests catch most omissions: names and arguments of commands, translations, read-only commands, code produced by the windows (really compiled by Typst), map of the code.

## Choices already made
Do not reopen them without a new reason.
- **No live co-editing**: it needs a server. Git, ✋ claims, suggested corrections and discussions replace it.
- **Git through the `git` program**, not a library: same behaviour as everywhere else, and it is included on Windows.
- **The preview is SVG drawn page by page**, not a PDF viewer: only the pages that changed are redrawn.
- **The AI only suggests**: nothing is written before « Accepter », and a suggestion is compiled before being shown.
- **Ready-made functions are plain Typst files in the project**, not a package: the document still compiles without Typhiv, and the user can edit them.
- **No toolbar above the code**: tried and removed. Everything goes into the Format panel.
- Not wanted: Vim / Emacs mode, focus mode, team activity feed, export to LaTeX.

## What a new owner must receive
The code alone is not enough. None of this is, nor must be, in the repository:

| What | Why | If it is lost |
|---|---|---|
| The private key `typhive.key` and its password | signs the automatic updates (also in the GitHub secrets, but they cannot be read back) | installed copies refuse every later update: users must reinstall by hand |
| Administrator rights on the GitHub organisation `Typhiv` | code, releases, secrets and variables | no more versions |
| The GitHub OAuth App (`Ov23li…`) | the « Se connecter » button | a new one means that everybody signs in again |
| The Microsoft Partner Center account | the Store version | a new listing, without the existing users |

Keep at least two copies of the key, on two different devices.

## Known weak points
- Tests run on GitHub only when a version is published, and a failure does not stop the publication.
- Windows is used daily; Linux and macOS were only tried by a few users. The Windows installer is not signed (the Store version is) and the Mac one is not notarised.
- Several features were tested against a fake server only (AI services, parts of the teams): the list is in [CLAUDE.md](../CLAUDE.md), "Not checked on a real machine yet".
- `ai.rs`, `AiPanel.tsx` and `project.rs` are the largest files: read their tests before changing them.
- Typst changes often between versions: expect work on `engine.rs`, `world.rs`, `click_back.rs`, `convert/dom.rs` and `vendor/typst-eval`.
