# Typhiv — start here

For a person or an AI assistant (Codex, Cursor, Gemini, Claude…) taking over this project.

**What it is**: a free, offline desktop editor for [Typst](https://typst.app) with live preview, Git / GitHub, teams, presentations, Office conversions
and an optional AI assistant. Tauri 2 + a Rust engine (`crates/typhive-core`) + React / TypeScript. MIT licence.

## Read in this order
1. This page.
2. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the pieces work together, where data is kept, where to make a change, what a new owner must receive.
3. [CLAUDE.md](CLAUDE.md): **the rules and the pitfalls, valid for every AI and every person**. Read the "Rules never to break" section entirely; search the rest for the feature you touch.
4. [docs/CODE-MAP.md](docs/CODE-MAP.md): one line per source file.
5. [DEVELOPPEMENT.md](DEVELOPPEMENT.md): installing, compiling, publishing, and how each feature works.

[RAPPORT-NUIT.md](RAPPORT-NUIT.md) is an old test report, kept as an archive: no need to read it.

## First run
```bash
npm install                      # PowerShell: npm.cmd install
cargo install tauri-cli --version "^2" --locked
cargo tauri dev                  # the first compilation is long, the next ones are fast
```

## Before saying "it is done"
```bash
npx tsc --noEmit                 # types
npx vitest run                   # interface
cargo test -p typhive-core       # engine (never --workspace)
cargo check -p typhive           # Tauri commands, if one changed
```
GitHub does **not** run the tests when you push, only when a version is published: run them yourself.

## The rules people break most often
- Visible text is written in French in the code; every sentence needs its entry in `src/i18n/en.ts` **and** `src/i18n/de.ts`.
- Comments and `.md` files are in English.
- The app is called Typhiv, but technical names keep the old spelling `typhive`: renaming them loses users' data.
- Everything that worked offline must still work offline. No live co-editing.
- A lost text is the worst defect: never overwrite a file, a tab or an unreadable setting without the existing safeguards (ARCHITECTURE.md, "Never lose text").
- Every change comes with a real test. A file added, renamed or deleted: `npm run map`.
- Never commit a key, token or password. Never run `cargo clean`. Never reuse a version tag.
- Say honestly what was not tried on a real computer or the real GitHub.
