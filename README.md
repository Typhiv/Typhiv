# Typhiv

**English** · [Français](README.fr.md) · [Deutsch](README.de.md)

**Write your reports in Typst, on your own computer, for free — even without internet.**

Typhiv is a desktop editor for [Typst](https://typst.app), the modern language for beautiful documents
(reports, term papers, CVs, presentations…). You write on the left, the PDF updates on the right.
Everything stays on your computer; GitHub is there, if you want it, to keep the history and work with others.

![Typhiv: files and code on the left, the PDF on the right](docs/guide/images-en/projet.jpg)

📖 **[The complete guide (PDF)](docs/guide/typhiv-guide-en.pdf)** · [Guide en français (PDF)](docs/guide/guide-typhiv.pdf) · [Handbuch auf Deutsch (PDF)](docs/guide/typhiv-handbuch-de.pdf) · 🎬 [Demo video (10 min, 195 MB)](https://github.com/Typhiv/Typhiv/releases/download/v0.6.2/typhiv-demo-10min.mp4)

> **Out of beta.** Typhiv is used daily on Windows and thoroughly tested: more than 2,000 automatic checks,
> plus real trials in the app. It has also been tried on Linux (Ubuntu) and on Mac (Apple silicon) by users of the Typst forum (see below).

---

## Why Typhiv?

| | Typhiv | Typst web editor |
|---|---|---|
| Price | Free, no limits | Free with limits, paid options |
| Without internet | ✔ Everything works | ✘ |
| Where your files are | In a normal folder on your computer | On their servers |
| Working with others | Through GitHub (taking turns, versions) | Live, at the same time |
| Interface language | English, French, German | English |

If you need to write **on the same page at the same time as others**, the Typst web editor is a better fit.
Typhiv is made for working **alone or each on your own part**, without depending on the internet.

## What you can do

- **See the PDF live** as you write, almost at every keystroke for a short document; a click on the PDF takes you to the code, and the preview follows your cursor.
- **Understand and fix errors**: they are explained in plain language and underlined in the code. The most common ones
  (forgotten bracket, misspelled name, missing image, leftover LaTeX…) are fixed **in one click 🔧, without internet**.
- **Find your way around your files**: folders and icons by type, a “Filter…” box, a **MAIN** badge on the main file.
  A deleted file goes to the computer's recycle bin, and the project's “Trash” button puts it back.
- **Recognise your projects at a glance**: the home page shows them as covers, with their real first page.
  Double-clicking a `.typ` file opens it in Typhiv.
- **Present in full screen** (F5): pages are prepared ahead so they turn quickly.
- **Check spelling** in English, French and German, with your personal dictionary.
- **Start from a template**: report, semester project, lab report, CV, minutes, presentation, letter
  (included, no internet needed), or one of the official Typst templates (with a preview of the first page).
- **Format without knowing Typst**: a “Formatting” panel (bold, headings, lists, table, image…),
  pasting an image directly, ready-made pieces of code.
- **Manage references** (BibTeX, DOI, Zotero), choose the citation style with a preview, keep acronyms and a glossary, and cross-references (`@figure`, `@chapter`).
- **Check before handing in**: the “✓ Ready?” button lists errors, forgotten to-dos,
  highlighted passages, figures without a caption and empty translations.
- **Export** to PDF, PNG or SVG, or the whole project as a zip archive.
- **Keep the history and collaborate** with GitHub: versions, going back, conflicts explained step by step.
  In **simple mode**, Typhiv saves and sends your work by itself. A file too big for GitHub (over 100 MB)
  is left out instead of blocking everything.
- **Write faster**: the editor suggests Typst commands, but also **your own functions** (`#let …`)
  with their parameters, from the first letters.
- **Work together without getting in each other's way**: ✋ “I'm working on it” reserves a file, and your colleagues
  see it; a notification announces a new version or a reservation, and disappears once you have synced.
  Tags (“version handed in”, “reviewed by the teacher”…) are shared right away.
- **Get organised as a team**: the “Teams” page shows members, sub-teams and their projects, with reminders,
  discussions, templates and shared files (logo, bibliography…). A reminder or a review can be assigned to
  someone, and each project has a label (to write, draft, to review, finished), shown on its cover. Invitations you receive appear in the notifications 🔔.
- **No nasty surprises**: Typhiv asks for confirmation before saving or sending a version
  whose document does not compile.

### In pictures

| Tables, filled in like a spreadsheet | Diagrams, from a simple list |
|:---:|:---:|
| <img src="docs/guide/images-en/tableau.jpg" width="430" alt="The table window: cells to fill in, colours, borders and a live preview"> | <img src="docs/guide/images-en/schema.jpg" width="430" alt="The diagram window: a choice of diagrams, the text to type and a preview"> |

**The “Teams” page**: sub-teams, members, projects, templates and reminders (screenshot taken with the French interface).

![The “Teams” page: the organisation chart on the left; members, projects and reminders on the right](docs/captures/equipe.png)

## The AI assistant (optional)

Off to begin with: nothing is sent until you turn it on in the Settings.

![A fix suggested in the code: the old line in red, the new one in green, with “Accept” and “Decline” (French interface)](docs/captures/ia.png)

- **It looks before it answers**: it works in steps, which you can watch. It searches the project, reads the Typst documentation,
  looks at a page of the document if needed, then answers **in the style of your document** (headings, figures, tone).
- **You choose what it reads**: the open file, your tabs, the whole project or the files you tick.
  You can also attach a PDF or an image.
- **It suggests, you decide**: each change is shown (removed lines in red, added lines in green) with its reason; you accept
  or decline it, one by one or all at once, and you can undo afterwards. It can change **several files in a single answer**.
- **Its changes are tried first**: if the document no longer compiles with them, Typhiv tells you before you accept them.
- **You stay in control**: “■ Stop” cuts an answer short; a 🐞 “Typst debugging” mode specialises in errors.
- **A click on a suggestion** opens the file at the right place.
- **It cannot make you believe just anything**: if a suggestion targets a passage that does not exist in your file,
  Typhiv says so right away, and a button asks for a new one.
- **Your instructions**: the file `settings/consignes-ia.md` (created in one click) holds your own rules,
  for example “imitate the style of chapter 1” or “write in the past tense”. It is shared with your colleagues;
  you can move or rename it, the AI will still find it.
- **Your choice of service**: several with a free offer (Gemini, Groq, OpenRouter, NVIDIA), Claude,
  or an AI **on your own computer** (Ollama, LM Studio) — in that case, nothing leaves your computer.
- Access keys are kept in the secure vault of Windows (or of your system), never in your projects.

> The assistant is recent and has not been tried much with each of these services. Always read what it suggests.

## Getting started

1. **Download** the installer of the latest version from the
   [releases page](https://github.com/Typhiv/Typhiv/releases/latest)
   — on Windows, the file ending in `-setup.exe`.
2. **Install it.** Windows may show “Windows protected your PC”: the app is not signed with a paid certificate yet.
   Click **More info**, then **Run anyway**.
3. **Create a project**: on the home page, “New project”, then choose a template and a folder.
4. **Write** in the code on the left; the PDF updates on the right. Press **F1** at any time for help.
5. **Export** your PDF with the “⬇ Export” button.

The interface language can be changed at any time in the Settings.

Optional: sign in to **GitHub** (“Share” panel) to keep your versions online and invite others.
Typhiv copies the sign-in code for you: just paste it on the GitHub page.
Nothing else to install: Typst and Git are included in Typhiv.

![The home page: new project, projects as covers, pinned projects and templates](docs/guide/images-en/accueil.jpg)

The first time you start Typhiv, a short tour shows where everything is.

## Useful shortcuts

| Keys | Action |
|---|---|
| Ctrl+S | Save and compile |
| Ctrl+K | Palette: all commands |
| Ctrl+P | Open a file, a heading or a label |
| Ctrl+B / Ctrl+I | Bold / italic |
| F12 | Go to where a label, a function or a file comes from |
| Ctrl+J | Show the cursor's place in the PDF |
| Two fingers / Ctrl + wheel | Zoom the PDF or the code (Ctrl+0: normal code size) |
| F5 | Full-screen presentation |
| F1 | Help |

## Your data

- Your documents stay in **your folders**, on your computer. Typhiv has **no account** of its own and sends
  **no statistics**.
- The internet is only used if you ask for it: GitHub, official Typst templates, Typst packages,
  online grammar checking (off to begin with), AI assistant (off to begin with).
- The GitHub sign-in and the AI keys are kept in your system's secure vault, never in your projects.
- If you turn on the AI assistant, the texts you allow it to read, the files you attach and sometimes the image of a page
  of your document are sent to the AI service **you** choose, under its own rules. With Ollama or LM Studio, nothing leaves your computer.

Details: [Privacy page](docs/confidentialite.md#english).

## Systems

- **Windows 10 and 11**: used daily.
- **Linux**: tried by a user on Ubuntu 25.10 (AppImage), full-screen presentation included.
- **macOS**: a user confirmed that it opens on a recent Mac (Apple silicon). The app is not registered with Apple, so macOS asks for a confirmation the first time.

Linux and macOS are used by fewer people than Windows: if something looks wrong, tell us.

Updates are offered inside the app as soon as a new version is published.

## A problem? An idea?

Open a request in the [Issues](https://github.com/Typhiv/Typhiv/issues) tab:
say what you were doing, what happened, and attach a screenshot if you can.
For a crash, Settings → “Show the error log” opens a file to attach
(passwords and tokens are hidden in it).

## For developers

Start with [AGENTS.md](AGENTS.md) and [how Typhiv works](docs/ARCHITECTURE.md). How to build and change it: [DEVELOPPEMENT.md](DEVELOPPEMENT.md) (Tauri 2, Rust, React / TypeScript, Typst 0.15 embedded).
Code and images taken from other projects: [docs/licences-tierces.md](docs/licences-tierces.md).

## Licence

Typhiv is free software, under the [MIT](LICENSE) licence. Typhiv was called “Typhive” up to version 0.3.9.

Typhiv is an independent project, not affiliated with or endorsed by the Typst team.
