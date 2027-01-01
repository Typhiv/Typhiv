# Map of the code

> Written by `npm run map` from the comment at the top of each file: do not edit by hand, correct that comment instead.
> How the pieces work together: [ARCHITECTURE.md](ARCHITECTURE.md). Tests sit next to the interface files (`*.test.ts`) and in `crates/typhive-core/tests/`.

## Interface: entry points and state (`src/`)

| File | What it is for |
|---|---|
| [App.tsx](../src/App.tsx) | Root of the main window: startup, keyboard shortcuts, layout (left bar, panel, panes, windows). |
| [actions.ts](../src/actions.ts) | All the application's logic (open a project, save, compile, Git…). |
| [api.ts](../src/api.ts) | Typed bridge to the Rust commands (src-tauri/src/lib.rs). |
| [main.tsx](../src/main.tsx) | Entry point: shows the main window, or a second window (preview, slides) depending on `?w=`. |
| [notifications.ts](../src/notifications.ts) | The bell: invitations, new versions, mentions, reminders; what is checked, when, and what was already said. |
| [spell-actions.ts](../src/spell-actions.ts) | Spelling: starts the checks, personal dictionary, files left out, corrections. |
| [store.ts](../src/store.ts) | The single state of the interface (zustand): open projects, texts being typed, settings, windows. |

## Interface: what the buttons do (`src/actions/`)

| File | What it is for |
|---|---|
| [access.ts](../src/actions/access.ts) | "Read-only" projects: know whether a project can be modified, lock it, and make one's own copy of it. |
| [ai-remarks.ts](../src/actions/ai-remarks.ts) | Review of the whole document by the AI: incomprehensible sentences, out-of-context passages, logic issues, contradictions. |
| [annotations.ts](../src/actions/annotations.ts) | Presentation annotations, seen from the main window (the only one to keep them): in memory as long as the project is open, shared with the presenter screen, and kept in the `annotations.typ` layer if the user wants to (question asked when… |
| [app.ts](../src/actions/app.ts) | Application startup and closing, theme, language, updates, reporting a problem. |
| [auto.ts](../src/actions/auto.ts) | What Typhiv does on its own: Git's simple mode, automatic versions, periodic synchronisation and backups. |
| [base.ts](../src/actions/base.ts) | Shared tools: displayed errors, settings, offline mode. |
| [chart-ai.ts](../src/actions/chart-ai.ts) | "Ready-made charts from the AI" in the "Chart" window: one request, then each chart is drawn before being shown. |
| [claims.ts](../src/actions/claims.ts) | "✋ I am working on this file" claims, shared without touching the work in progress. |
| [compile.ts](../src/actions/compile.ts) | Compilation, preview (page memory), export, and preview ⇄ code links. |
| [convert.ts](../src/actions/convert.ts) | Import an Office, PDF or LaTeX document; export to PowerPoint, Word or Excel. |
| [data.ts](../src/actions/data.ts) | Charts, mail merge, accessible PDF and reference map: what their windows do. |
| [deck.ts](../src/actions/deck.ts) | Presentations: slide sorter, slide too full split in two, themes. |
| [disk.ts](../src/actions/disk.ts) | Files modified outside Typhiv (AI assistant in another program, synchronisation, another editor…). |
| [editing.ts](../src/actions/editing.ts) | Writing aids: pasted images, bibliography and labels, code formatting. |
| [files.ts](../src/actions/files.ts) | Files and tabs: open, modify, save (in order), rename, delete, import. |
| [fixes.ts](../src/actions/fixes.ts) | Fixes for a compilation error: in one click (offline, src/lib/quick-fix.ts) or by the AI assistant. |
| [follow-data.ts](../src/actions/follow-data.ts) | Charts and linked tables follow the Excel or CSV file they come from (asked by the user on 1 Jan 2027). |
| [gather-steps.ts](../src/actions/gather-steps.ts) | Slides with "step by step" points: whatever is written on the slide stays at every step (asked by the user on 31 Dec 2026). |
| [git.ts](../src/actions/git.ts) | Git: status, versions, push and pull, tags, going back, merge conflicts. |
| [github.ts](../src/actions/github.ts) | GitHub accounts: checking the sign-in, switching account, signing out. |
| [insert.ts](../src/actions/insert.ts) | What the "/" menu offers can also be placed in one click, from "Insert" in the "Formatting" panel. |
| [mark-template.ts](../src/actions/mark-template.ts) | "This project is a template": in "My templates", or, for a team's project, in that team's templates. |
| [mentions.ts](../src/actions/mentions.ts) | Comments aimed at you ("// @momo : relis ce paragraphe"): announced in the bell as soon as they arrive (project opened, colleagues' versions pulled, regular check). |
| [next-edit.ts](../src/actions/next-edit.ts) | Next edits suggested by the AI (`nextEditAi` preference, off by default: it sends a passage without being asked). |
| [notes.ts](../src/actions/notes.ts) | Notes written in the presenter screen, seen from the main window. |
| [pinned.ts](../src/actions/pinned.ts) | Pinned folders and files (at the top of the home page): pin, unpin, reorder, open; pinned files follow the renamings and deletions made in Typhiv. |
| [projects.ts](../src/actions/projects.ts) | Projects: open, close (with the questions about pushing), duplicate, zip archives, templates. |
| [proposal-view.ts](../src/actions/proposal-view.ts) | Rendering of a suggested change (AI or colleague) before accepting it: hover the green passage, or "👁 See the result". |
| [references.ts](../src/actions/references.ts) | Citation style, and lists of acronyms, abbreviations and terms: what their windows do. |
| [relocate.ts](../src/actions/relocate.ts) | Rename a project everywhere at once (computer folder and GitHub repository), or move its folder. |
| [snippets.ts](../src/actions/snippets.ts) | Snippets: those of the application and those of the project (.vscode/typst.code-snippets), import and export. |
| [suggestions.ts](../src/actions/suggestions.ts) | Review: suggest a correction, show it in the text (red / green), accept or reject it. |
| [team-admin.ts](../src/actions/team-admin.ts) | Tools of a team administrator: members, sub-teams, projects assigned to a sub-team. |
| [team-templates.ts](../src/actions/team-templates.ts) | Templates shared by a team or sub-team: read them, add some, change them, remove them, copy them. |
| [team-trash.ts](../src/actions/team-trash.ts) | Trash of a team: projects and sub-teams deleted by an administrator, kept 30 days on GitHub. |
| [team-work.ts](../src/actions/team-work.ts) | Several people in a project: project label, review requested from a colleague, shared files of the team. |
| [team.ts](../src/actions/team.ts) | "Team" space: projects of a GitHub organisation and its sub-teams, one-click copy, creating a project in the team, internal reminders and discussions. |
| [text-box.ts](../src/actions/text-box.ts) | "Text box": tried in memory on the real page, then written at the cursor (or in place of the selected text). |
| [videos.ts](../src/actions/videos.ts) | Videos of a presentation: consents (kept on this computer), video found again, copy into the project, adding to the document. |
| [visual-diff.ts](../src/actions/visual-diff.ts) | "Compare in pictures": which versions, and opening the window. |
| [web-export.ts](../src/actions/web-export.ts) | "Web presentation" export: a folder that opens with a double-click in a browser (crates/typhive-core/src/web_export.rs). |
| [windows.ts](../src/actions/windows.ts) | Second window (preview alone, audience slides) seen from the main window: open it, announce the pages to it after each compilation and the page being presented. |

## Interface: what is displayed (`src/components/`)

| File | What it is for |
|---|---|
| [AccessModal.tsx](../src/components/AccessModal.tsx) | "Accessible PDF" window (PDF/UA): what Typst requires, with a field to answer beside each image. |
| [AccountSelect.tsx](../src/components/AccountSelect.tsx) | Choice of the GitHub account in use (home page and "Teams" page): the accounts already signed in, or add another. |
| [AiMenu.tsx](../src/components/AiMenu.tsx) | Right-click on a passage selected in the code: "Ask the AI" (rephrase, shorten, correct, translate, explain). |
| [AiServices.tsx](../src/components/AiServices.tsx) | AI services as a list: badge, name, model and state ("Ready", "Key missing"…). |
| [AiSettings.tsx](../src/components/AiSettings.tsx) | Settings of the AI assistant: service, model, address and key. |
| [AnnotationLayer.tsx](../src/components/AnnotationLayer.tsx) | Annotations over a page during the presentation (main window and presenter screen): drawing the annotations in points (like the Typst layer), tools (pen, highlighter, arrow, frame, label, Typst box, eraser, select: move, enlarge with the… |
| [Audience.tsx](../src/components/Audience.tsx) | Slides window, to drag to the audience screen: the slide, its videos, the annotations and the laser, nothing else (no button, note or code). |
| [Builders.tsx](../src/components/Builders.tsx) | "Table" and "Formula" windows: fill in a grid (or paste into it from Excel) and click on buttons, without knowing Typst code. |
| [ChartIdeas.tsx](../src/components/ChartIdeas.tsx) | Ready-made charts suggested by the AI, in the "Chart" window. |
| [ChartPicker.tsx](../src/components/ChartPicker.tsx) | "Chart" window: 1. the table (Excel, CSV or pasted), 2. the columns, 3. the kind of chart, with a large preview. |
| [CiteStyleModal.tsx](../src/components/CiteStyleModal.tsx) | "Citation style" window: the list on the left, what it looks like with the project's own references on the right. |
| [ConflictView.tsx](../src/components/ConflictView.tsx) | Conflict screen: keep the local version, the remote one, both, or write one's own. |
| [Contacts.tsx](../src/components/Contacts.tsx) | Address book: a nickname for each GitHub login. "My contacts" page (left bar) and Sharing panel. |
| [Convert.tsx](../src/components/Convert.tsx) | Conversion windows: import a document (Word, PowerPoint, Excel, PDF, LaTeX) and export to Office. |
| [Cover.tsx](../src/components/Cover.tsx) | Cover of a project: a coloured book, with the document's real first page when it is known. |
| [Dialog.tsx](../src/components/Dialog.tsx) | Window over the application (closed by Esc or a click beside it). |
| [DiffModal.tsx](../src/components/DiffModal.tsx) | "What changed in this file" (Versions panel): each passage has its "Go and see" button, and a click on a line opens the file at that line. |
| [DiffRows.tsx](../src/components/DiffRows.tsx) | Rows of a two-column comparison, shared by "Compare two versions" and the history of a file. |
| [Discussion.tsx](../src/components/Discussion.tsx) | Window of a team discussion: the starting message, the replies, and the area to reply. |
| [Editor.tsx](../src/components/Editor.tsx) | The code editor (CodeMirror): connects typing, colours, completions, spelling, errors and AI review to the state. |
| [ErrorBoundary.tsx](../src/components/ErrorBoundary.tsx) | Safety net: a display error shows an explanation instead of a white screen. |
| [FileCheck.tsx](../src/components/FileCheck.tsx) | Tools: broken references and unused files, with preview and deletion. |
| [FileHistory.tsx](../src/components/FileHistory.tsx) | History of a file: its old versions (Git and automatic backups) day by day, what differs from today, and "Take this passage back". |
| [FileIcons.tsx](../src/components/FileIcons.tsx) | Small drawings of the file list: yellow folder, sheet coloured by type, and toolbar buttons. |
| [FileViewer.tsx](../src/components/FileViewer.tsx) | Shows an image or a PDF of the project in a tab. |
| [GitLogo.tsx](../src/components/GitLogo.tsx) | Official Git logo (git-scm.com), by Jason Long, Creative Commons Attribution 3.0 licence: neither the drawing nor the colour is changed. |
| [GitManage.tsx](../src/components/GitManage.tsx) | « Gérer Git et GitHub » window: size, cleaning, disconnecting, deleting repositories. |
| [GlossaryModal.tsx](../src/components/GlossaryModal.tsx) | "Glossary" window: acronyms, abbreviations and words to explain, in the project's own lists. |
| [GuideModal.tsx](../src/components/GuideModal.tsx) | Typhiv's complete guide (PDF): read in the application, without internet, and downloadable. |
| [HelpModal.tsx](../src/components/HelpModal.tsx) | Help window (F1): short chapters, links to the guide and the video. |
| [Home.tsx](../src/components/Home.tsx) | Home page: projects as covers on opening, a single bar at the top, the rest (teams, templates, account) below. |
| [LinkedTable.tsx](../src/components/LinkedTable.tsx) | "Table linked to Excel" window: the file, the part of the sheet, the columns, the look; the preview is drawn by Typst, nothing is written before "Insert". |
| [Loupe.tsx](../src/components/Loupe.tsx) | Magnifier of the preview, shown by a long press. |
| [MarkdownView.tsx](../src/components/MarkdownView.tsx) | Preview of an open .md file. |
| [MergePanel.tsx](../src/components/MergePanel.tsx) | Mail merge, at the top of the "Format" panel (never above the code: refused by the user): columns to place in the text, row-by-row preview, then "Create the PDFs". |
| [Modals.tsx](../src/components/Modals.tsx) | Displays the window requested by the state (`modal`), and holds the small ones (questions, new project, export…). |
| [MyTemplates.tsx](../src/components/MyTemplates.tsx) | Management of personal templates. |
| [OfficeFile.tsx](../src/components/OfficeFile.tsx) | A Word, Excel or PowerPoint document of the project, in a tab: opens it in its own program, or converts it. |
| [PageImage.tsx](../src/components/PageImage.tsx) | Image of a page drawn by the engine, at the requested size (presenter screen, slide grid). |
| [Pane.tsx](../src/components/Pane.tsx) | One work area: tabs, code, preview, and the buttons above them (views, Present, Export). |
| [PasteImageModal.tsx](../src/components/PasteImageModal.tsx) | Window shown when an image is pasted: name, folder, caption. |
| [PinnedMenu.tsx](../src/components/PinnedMenu.tsx) | "Pinned" section of the home page, foldable like "Recent": all the pinned folders and files, reopened in one click. |
| [PlacesModal.tsx](../src/components/PlacesModal.tsx) | Click in the preview on a text written (or used) in several places: each line is shown, the user chooses. |
| [Presentation.tsx](../src/components/Presentation.tsx) | Full-screen presentation: one page at a time, keys, pointer, videos, annotations. |
| [Presenter.tsx](../src/components/Presenter.tsx) | Presenter screen: in Typhiv's window (current page, next one, notes, stopwatch, time). |
| [PresenterVideo.tsx](../src/components/PresenterVideo.tsx) | Video of the slide in the presenter screen: the same image, without sound and kept in step with the audience's, and its controls (playback, volume, speed, progress). |
| [Preview.tsx](../src/components/Preview.tsx) | The preview: pages drawn when visible, zoom, click towards the code. |
| [ProposalPeek.tsx](../src/components/ProposalPeek.tsx) | Picture of the page with an AI suggestion applied, shown on hover. |
| [QuickOpen.tsx](../src/components/QuickOpen.tsx) | Ctrl+P: jump to a file, a heading, a label, or insert a snippet. |
| [Rail.tsx](../src/components/Rail.tsx) | Buttons of the left bar: a coloured badge, a simple drawing and the name written below. |
| [ReadyModal.tsx](../src/components/ReadyModal.tsx) | « Prêt ? » window: what was forgotten before handing in. |
| [RefMapModal.tsx](../src/components/RefMapModal.tsx) | "Reference map" window: on the left the parts of the document, on the right the figures, tables and formulas they mention. |
| [SchemaPicker.tsx](../src/components/SchemaPicker.tsx) | "Diagram" window ("/" menu), like SmartArt graphics: categories on the left, diagrams in the middle, large preview on the right with its description, the text to type (one line per item) and the colours. |
| [SecondWindow.tsx](../src/components/SecondWindow.tsx) | Second window: the preview alone (for a second screen) or the slides seen by the audience (Audience.tsx). |
| [SettingsModal.tsx](../src/components/SettingsModal.tsx) | Settings window. |
| [SheetGrid.tsx](../src/components/SheetGrid.tsx) | Small preview of an Excel sheet or a CSV file: the part to use is chosen with the mouse, as in Excel, or by typing its rows and columns (asked by the user on 1 Jan 2027). |
| [Shell.tsx](../src/components/Shell.tsx) | Frame around the work areas: temporary messages, Git progress, order of the panels, status bar. |
| [SidePanel.tsx](../src/components/SidePanel.tsx) | Left panel, with its draggable width. |
| [SlideAlert.tsx](../src/components/SlideAlert.tsx) | "Slide too full": a discreet reminder in the status bar and in the "Formatting" panel; it opens the slide sorter. |
| [SlideSorter.tsx](../src/components/SlideSorter.tsx) | "Sort the slides" window: every slide as a thumbnail; drag to move, repeat, hide without deleting. |
| [SourcesTab.tsx](../src/components/SourcesTab.tsx) | "Sources" tab of the glossary window: the references of the project's .bib files, to read, change, delete, add, and place in the text. |
| [SpellMenu.tsx](../src/components/SpellMenu.tsx) | Small menu on an underlined word. |
| [StatusChip.tsx](../src/components/StatusChip.tsx) | Label of a project, the same on its cover and in the open project: a click opens the choice. |
| [Suggestions.tsx](../src/components/Suggestions.tsx) | Review: "Suggest a correction" window and list of pending corrections (at the top of the Comments panel). |
| [TeamAdmin.tsx](../src/components/TeamAdmin.tsx) | Administrator tools on the "Teams" page: manage members, create, change or delete a sub-team, assign a project to it. |
| [TeamSection.tsx](../src/components/TeamSection.tsx) | Teams: the home page summary (one card per organisation, the rest is in TeamsPage.tsx), and the "projects", "reminders", "discussions" blocks of a team or sub-team, used by the "Teams" page. |
| [TeamTemplates.tsx](../src/components/TeamTemplates.tsx) | "Templates" card of a team or sub-team: all the members use them; administrators (and the maintainers of a sub-team) add, change and delete them. |
| [TeamWork.tsx](../src/components/TeamWork.tsx) | Several people in a project: review requested from a colleague, and shared files of the team (card of the "Teams" page, project window). |
| [TeamsPage.tsx](../src/components/TeamsPage.tsx) | "Teams" page: on the left, the organisation's chart (team, sub-teams, nested sub-teams), on the right the content of what was chosen. |
| [TemplateBrowser.tsx](../src/components/TemplateBrowser.tsx) | Templates of the home page: included, Typst Universe, personal. |
| [TemplateMenu.tsx](../src/components/TemplateMenu.tsx) | Right-click menu on a template. |
| [TextBoxPicker.tsx](../src/components/TextBoxPicker.tsx) | "Text box" window: size, position, background, border and dimensions already filled in. |
| [ThemePicker.tsx](../src/components/ThemePicker.tsx) | "Theme" window: ready-made themes on the left, one's own presentation with the theme on the right (compiled in memory). |
| [ToolsModal.tsx](../src/components/ToolsModal.tsx) | Tools of a project: files, images, fonts, packages, backups, template. |
| [Tour.tsx](../src/components/Tour.tsx) | Guided tour of the first launch. |
| [TransitionSign.tsx](../src/components/TransitionSign.tsx) | Sign between two slides when a transition is chosen (requested by the user): seen only in Typhiv, never while presenting nor in the exports. |
| [Trash.tsx](../src/components/Trash.tsx) | "Trash" page (left bar). |
| [VideoLayer.tsx](../src/components/VideoLayer.tsx) | Real video players placed on the slide, exactly in place of the `#video("…")` frame (position given by Typst). |
| [VideoPicker.tsx](../src/components/VideoPicker.tsx) | "/" menu → "Video": choose a file or paste a path or link, link or copy it, choose the preview image. |
| [VideoState.tsx](../src/components/VideoState.tsx) | What is wrong with a video, and the buttons to settle it: the same under the image during the presentation, in the list before the presentation and in "✓ Ready?". |
| [ViewToggle.tsx](../src/components/ViewToggle.tsx) | "Covers / List" buttons of a section of the home page. |
| [VisualDiff.tsx](../src/components/VisualDiff.tsx) | "Compare in pictures": the pages of two versions face to face, the rewritten words in colour (asked by the user on 31 Dec 2026). |
| [WelcomeNote.tsx](../src/components/WelcomeNote.tsx) | Word from the author of Typhiv (asked by the user on 1 Jan 2027): in English for everybody, at the first installation and in "What's new". |
| [WhatsNew.tsx](../src/components/WhatsNew.tsx) | "What's new" window: news of the version (shown once after an update, then from the palette). |
| [ui.tsx](../src/components/ui.tsx) | Small shared pieces: buttons, choices, red dot. |

## Interface: panels on the left (`src/panels/`)

| File | What it is for |
|---|---|
| [AiPanel.tsx](../src/panels/AiPanel.tsx) | AI panel: discussions, sending a question, answers, accepting and undoing changes. |
| [CommentsPanel.tsx](../src/panels/CommentsPanel.tsx) | Comments panel: comments, tasks and mentions of the project. |
| [FilesPanel.tsx](../src/panels/FilesPanel.tsx) | Files panel: tree, creation, moving, trash, claims. |
| [FormatPanel.tsx](../src/panels/FormatPanel.tsx) | Format panel: everything that can be inserted or laid out without knowing Typst. |
| [GitPanel.tsx](../src/panels/GitPanel.tsx) | Git panel: simple and advanced modes, versions, history, tags. |
| [OutlinePanel.tsx](../src/panels/OutlinePanel.tsx) | Outline panel: headings of the whole document or of the open file. |
| [RefsPanel.tsx](../src/panels/RefsPanel.tsx) | Bibliography panel: entries, DOI, labels, missing references. |
| [SearchPanel.tsx](../src/panels/SearchPanel.tsx) | Search and replace in the project. |
| [SharePanel.tsx](../src/panels/SharePanel.tsx) | Sharing panel: GitHub sign-in, publishing, collaborators, contacts. |
| [SnippetsPanel.tsx](../src/panels/SnippetsPanel.tsx) | Snippets panel: personal snippets and online catalogue. |
| [SpellPanel.tsx](../src/panels/SpellPanel.tsx) | Spelling panel: languages, mistakes, dictionary, files left out. |
| [SymbolsPanel.tsx](../src/panels/SymbolsPanel.tsx) | Symbols panel. |

## Interface: pure logic and editor extensions (`src/lib/`)

| File | What it is for |
|---|---|
| [accounts.ts](../src/lib/accounts.ts) | GitHub account remembered by project: { project folder → GitHub login }, stored in the preferences. |
| [ai-agent.ts](../src/lib/ai-agent.ts) | The AI works by steps: it requests a tool (read, search, suggest, look at the page…), Typhiv runs it and returns the result, until it answers. |
| [ai-check.ts](../src/lib/ai-check.ts) | Trial compilation of the changes suggested by the AI, BEFORE accepting them: Typhiv applies them in memory (never in the files), compiles the whole project and looks whether NEW errors appear. |
| [ai-edits.ts](../src/lib/ai-edits.ts) | Changes suggested by the AI: blocks &lt;&lt;&lt;&lt;&lt;&lt;&lt; path/of/the/file.typ current passage ======= new passage >>>>>>> Nothing is applied without the user's agreement (Accept / Reject, or all at once). |
| [ai-live.ts](../src/lib/ai-live.ts) | What the AI thinks and writes, displayed while it works (the engine's "ai-live" event, see ai_live.rs). |
| [ai-loose.ts](../src/lib/ai-loose.ts) | Changes badly wrapped by the AI. |
| [ai-relay.ts](../src/lib/ai-relay.ts) | Two models for one request: if the first is slow, the other starts in parallel and the first to answer is kept. |
| [ai-remarks.ts](../src/lib/ai-remarks.ts) | Review of the whole document by the AI: split the text, read its remarks (even badly presented), find the targeted passage. |
| [ai-review.ts](../src/lib/ai-review.ts) | AI changes awaiting review in the editor (old text in red, new in green, ✓ / ✗ in place). |
| [ai-tools.ts](../src/lib/ai-tools.ts) | Tools of the AI (see ai-agent.ts). |
| [ai-undo.ts](../src/lib/ai-undo.ts) | Undo an AI change already accepted, even later and even if the file changed elsewhere in the meantime. |
| [ai.ts](../src/lib/ai.ts) | AI assistant (optional, off by default): services offered, discussions stored by project, splitting answers into text and code blocks. |
| [annotations.ts](../src/lib/annotations.ts) | Annotations made during the presentation (requested by the user, 21 Dec 2026): pen, highlighter, arrow, frame, label, Typst box. |
| [bib-files.ts](../src/lib/bib-files.ts) | Which .bib file a new reference goes into (« Biblio » panel). |
| [bridge.ts](../src/lib/bridge.ts) | Small bridges between components: the editor and the preview register here so that the panels (snippets, search, outline…) can drive them without going through React state. |
| [calm-busy.ts](../src/lib/calm-busy.ts) | Shows « Compilation… » only when it lasts, so that the text does not flicker. |
| [chart-ai.ts](../src/lib/chart-ai.ts) | "Ready-made charts from the AI" (asked by the user on 1 Jan 2027): the question, and the reading of its answer. |
| [chart-edit.ts](../src/lib/chart-edit.ts) | A chart already placed: found in the text, its settings read, and only the changed ones written again. |
| [charts.ts](../src/lib/charts.ts) | "Chart" window: a table (Excel, CSV, pasted) → a data file in the project and the call to graphiques.typ. |
| [click-pref.ts](../src/lib/click-pref.ts) | Click in the preview: should we go straight to the function that draws? "clickToText" setting (on by default); Alt does the opposite. |
| [clipboard.ts](../src/lib/clipboard.ts) | Copies a text to the clipboard. |
| [cm-ai-review.ts](../src/lib/cm-ai-review.ts) | Review of the AI's changes in the editor: the replaced passage is struck through in red, the new text appears in green right below, with "✓ Accept" and "✗ Reject". |
| [cm-next-edit.ts](../src/lib/cm-next-edit.ts) | Display of the next edits (lib/next-edit.ts): grey text, Tab to accept, Alt+Enter for all, Esc to reject. |
| [code-langs.ts](../src/lib/code-langs.ts) | Code highlighting inside ```language … ``` blocks of a Typst document (C, Python, Java…). |
| [commit-subject.ts](../src/lib/commit-subject.ts) | Automatic Git version titles, displayed in the interface language. |
| [compile-delay.ts](../src/lib/compile-delay.ts) | How long to wait after a typed letter: almost nothing when the document compiles fast, a little more when it is slow (otherwise the computer would spend its time on compilations outdated at once). |
| [completions.ts](../src/lib/completions.ts) | What the editor offers while typing: Typst and project functions, file paths, people, references. |
| [convert.ts](../src/lib/convert.ts) | Conversions (Word, Excel, PowerPoint, PDF, LaTeX): report sentences. |
| [covers.ts](../src/lib/covers.ts) | Home page covers: colours, order and search. |
| [deck.ts](../src/lib/deck.ts) | Slide sorter and "slide too full" alert: rules without side effects, tested alone. |
| [delete-project.ts](../src/lib/delete-project.ts) | "Delete the folder…" of a project from the home page (requested by the user, 20 Dec 2026): the cross only removes the project from the home page; here the whole folder goes to the system trash, after copying its name. |
| [dialog.ts](../src/lib/dialog.ts) | System "Open" and "Save" windows. |
| [diff-view.ts](../src/lib/diff-view.ts) | "What changed in this file" window (Versions panel): Git's text becomes passages, each with the line of the file to go to. |
| [directory.ts](../src/lib/directory.ts) | Directory of the people who can be mentioned with "@" in a comment: the address book (nickname or login), the members of your teams, and the real Git names of the project's authors. |
| [discussions.ts](../src/lib/discussions.ts) | Team discussions: spaces (the whole team or a sub-team), "unread" topics, without side effects. |
| [duration.ts](../src/lib/duration.ts) | Readable durations. |
| [editor-ext.ts](../src/lib/editor-ext.ts) | CodeMirror extensions specific to Typhiv. |
| [eol.ts](../src/lib/eol.ts) | Line endings: Windows writes them as two characters, the editor as one. |
| [errors.ts](../src/lib/errors.ts) | Errors of the Rust core have the form "clear message \n--\n technical detail". |
| [export-memory.ts](../src/lib/export-memory.ts) | Saved export settings: each project remembers its last export (format, file, resolution). "Like last time" does the same export again in one click, at the same place. |
| [fake-api.ts](../src/lib/fake-api.ts) | Fake engine for the tests of the interface paths: an in-memory disk behind the same `api` functions as the application. |
| [fake-table.ts](../src/lib/fake-table.ts) | Small data table for the tests (charts, mail merge). |
| [fig-label.ts](../src/lib/fig-label.ts) | Figure label name from a file name: "Schéma labo.png" → "fig:schema-labo". |
| [file-history.ts](../src/lib/file-history.ts) | History of a file: its Git versions and automatic backups in a single list, and taking back an old passage. |
| [filecheck.ts](../src/lib/filecheck.ts) | File check: kinds of preview, groups, and which files may be offered for deletion. |
| [fn-hover.ts](../src/lib/fn-hover.ts) | Hover tooltip for functions defined in the project (`#let photo(img, legende: none) = …`): shows what they expect, their comment and where they are written. |
| [fullscreen.ts](../src/lib/fullscreen.ts) | Full screen of the presentation. |
| [german.ts](../src/lib/german.ts) | German dictionary: nspell mixes the two entries of one word ("gehen" and its form reserved for compound words, flag o: the word was rejected) and does not know compound words ("Rechtschreibprüfung"). |
| [git-activity.ts](../src/lib/git-activity.ts) | Operations that may take time (network, large project): a small "Git is working…" window (or "Typhiv is working…" for export, templates, archives) shows them, so that nobody thinks the application is stuck. |
| [git-cache.ts](../src/lib/git-cache.ts) | Files that have no place in versions: caches left by other editors (e.g. |
| [git-signal.ts](../src/lib/git-signal.ts) | Colour of the Git light at the bottom right. |
| [glossary.ts](../src/lib/glossary.ts) | Glossary window: names of the lists, key suggested from the short form, words found by a search. |
| [greeting.ts](../src/lib/greeting.ts) | Welcome word and language at launch. |
| [guide.ts](../src/lib/guide.ts) | Languages of the complete guide (docs/guide): the three of the interface. |
| [heading-title.ts](../src/lib/heading-title.ts) | Readable title of a heading that contains Typst code. |
| [home-search.ts](../src/lib/home-search.ts) | Home page search: your projects, and those of your teams (already on the computer or only on GitHub). |
| [inline-error.ts](../src/lib/inline-error.ts) | Compilation error written at the end of its line, in addition to the underlining. |
| [insert-place.ts](../src/lib/insert-place.ts) | Where a chart, a citation, an image… goes when the cursor is still in the settings at the top of the file. |
| [instructions.ts](../src/lib/instructions.ts) | File where the user writes their instructions for the AI (same default name as the Rust core). |
| [key-checks.ts](../src/lib/key-checks.ts) | Answers of the AI services about the saved keys: asked once a day at most, and again when a key changes. |
| [keymap.ts](../src/lib/keymap.ts) | Keyboard shortcuts of the application: default values adapted to the system, customisable in the settings. |
| [latex-check.ts](../src/lib/latex-check.ts) | Spots LaTeX in the code suggested by the AI (many models write it out of habit, especially in equations). |
| [latex-math.ts](../src/lib/latex-math.ts) | Translates a LaTeX formula into a Typst formula, offline and without AI. |
| [leave.ts](../src/lib/leave.ts) | What must be asked before closing a project (return to the home page). |
| [linediff.ts](../src/lib/linediff.ts) | Line-by-line difference of two texts, in two columns. |
| [linked-table.ts](../src/lib/linked-table.ts) | Table linked to an Excel or CSV file: its text is in `donnees/`, rewritten when the file is saved (actions/follow-data.ts); the document only holds its look, one setting per line, easy to change by hand. |
| [loupe.ts](../src/lib/loupe.ts) | Preview magnifier: holding the mouse button enlarges the place under the cursor. |
| [markdown.ts](../src/lib/markdown.ts) | Simple, safe Markdown rendering: all the text is escaped, only recognised markup produces HTML. |
| [marks.ts](../src/lib/marks.ts) | Ctrl+B and Ctrl+I: makes the chosen passage (or the word under the cursor) bold or italic, and removes it if it already is. |
| [math-builder.ts](../src/lib/math-builder.ts) | Visual formulas: buttons (fraction, root, integral, matrix, Greek letters…) that write the Typst code for you. |
| [mentions.ts](../src/lib/mentions.ts) | Comments aimed at you: "// @momo : relis ce paragraphe". |
| [merge-fields.ts](../src/lib/merge-fields.ts) | Mail merge: rules without side effects (name of a row, empty cells), and what the preview must show. |
| [merge3.ts](../src/lib/merge3.ts) | Merge two versions of a text that started from a common version: what one just typed and what a colleague sent. |
| [next-edit.ts](../src/lib/next-edit.ts) | "The rest of your edits" (requested by the user on 26 Dec 2026, modelled on VS Code): the same edit made on two lines ("/" at the end, bold, replaced word…) is recognised here, without AI or internet. |
| [notices.ts](../src/lib/notices.ts) | Teamwork notifications: "X added a version" and "X is working on such a file". |
| [office-files.ts](../src/lib/office-files.ts) | Word, Excel and PowerPoint documents kept in a project: Typhiv does not show them as text, it offers to open them in their own program. |
| [outbox.ts](../src/lib/outbox.ts) | Outbox of the "Team" space: what is written offline (reminders, discussions, replies, close / reopen) is kept on the computer, displayed at once with "⏳ waiting to be sent", then sent in order when the internet is back (see… |
| [packages.ts](../src/lib/packages.ts) | Sentence summing up a download of Typst packages. |
| [page-loader.ts](../src/lib/page-loader.ts) | Pages prepared in advance for the presentation mode. |
| [page-prepare.ts](../src/lib/page-prepare.ts) | Draws a page in advance at the screen's size: the presentation and the audience window change page without waiting. |
| [peek.ts](../src/lib/peek.ts) | "See the definition here" (Alt+F12): an inset under the line shows the code of a function, of a label or the start of a file, without leaving the place where one is writing. |
| [people.ts](../src/lib/people.ts) | People's names: the nickname given in "My contacts" (home page, Sharing panel) comes before the Git name, often incomprehensible (nickname, address "12345+login@users.noreply.github.com"…). |
| [pinch.ts](../src/lib/pinch.ts) | Gesture zoom, whatever the device: - touchpad (two fingers): Chromium / WebView2 sends it as a wheel with Ctrl pressed; - mouse: Ctrl + wheel; - touch screen (two fingers on the screen): two touch "pointers" whose gap is followed. |
| [pinned.ts](../src/lib/pinned.ts) | Pinned folders: a short list of folders to reopen in one click (at the top of the home page), kept in the settings. |
| [players.ts](../src/lib/players.ts) | Video players of the slide shown: the presentation registers them here, the keys (K, M) and the presenter screen control them. |
| [presenter-layout.ts](../src/lib/presenter-layout.ts) | Presenter screen: place of the areas (slide shown, next one, notes), kept from one time to the next, and finger swipe to change slide. |
| [quick-fix.ts](../src/lib/quick-fix.ts) | One-click fixes of Typst errors: computed on the computer, offline and without AI. |
| [readonly.ts](../src/lib/readonly.ts) | "Read-only" projects: GitHub lets the person read them, not push versions. |
| [ready.ts](../src/lib/ready.ts) | "Ready to hand in?": what is often forgotten before sending a report (to-do boxes, highlights, figures without a caption, a language version left empty, broken references, compilation errors). |
| [ref-map.ts](../src/lib/ref-map.ts) | Reference map: what is shown, and what deserves to be reported. |
| [relocate.ts](../src/lib/relocate.ts) | A project changed folder (renamed or moved): everything Typhiv remembers about it must follow. |
| [relpath.ts](../src/lib/relpath.ts) | Path to write in the file `fromFile` to designate `target` (both relative to the project root). |
| [run-action.ts](../src/lib/run-action.ts) | Runs an action from its name (keyboard shortcut or palette). |
| [schedule.ts](../src/lib/schedule.ts) | Periodic tasks (backups, automatic synchronisation): "is it time?". |
| [schemas.ts](../src/lib/schemas.ts) | "Diagram" window (like SmartArt graphics): the text typed (one line per item, indented lines for an organisation chart) becomes the call of a function of schemas.typ. |
| [second-window.ts](../src/lib/second-window.ts) | Second window: the preview alone (to place on a second screen) or the slides seen by the audience (the presenter screen stays in Typhiv). |
| [serial.ts](../src/lib/serial.ts) | Queue by key: tasks sharing a key run one after the other, in call order. |
| [session.ts](../src/lib/session.ts) | Remembers, for each folder, what was open (tabs, active file, display mode…) to find it again on reopening. |
| [shortcuts.ts](../src/lib/shortcuts.ts) | Name of the main key, according to the computer's keyboard: - a letter = the one written on the key (`key`): on a Swiss or German keyboard (QWERTZ), the Z key gives "Z", on a French keyboard (AZERTY), the A key gives "A"; - if the key does… |
| [side-width.ts](../src/lib/side-width.ts) | Limits of the width of the left panel. |
| [signature-help.ts](../src/lib/signature-help.ts) | Parameter tooltip (as in other editors): when typing `#figure(`, all the possible parameters with their types as badges, the default value and the help of the current parameter. |
| [slash-hint.ts](../src/lib/slash-hint.ts) | On an empty line, a grey text reminds of the "/" menu: without it, one had to know it to use it. |
| [slash-menu.ts](../src/lib/slash-menu.ts) | "/" menu: in the text, typing "/" at the start of a line or after a space offers heading, list, table, image, formula… (like Notion, Glyph or Typserif). |
| [slides.ts](../src/lib/slides.ts) | PDF pages → slides: the steps of one slide (step-by-step appearance, `group` given by the engine) only count as one. |
| [snippet-syntax.ts](../src/lib/snippet-syntax.ts) | Snippets in VS Code format (`$1`, `${1:text}`, `${1\|a,b\|}`, `$0`) → CodeMirror template (`${1:text}`, `${}`). |
| [snippets-flat.ts](../src/lib/snippets-flat.ts) | All known snippets in one list, to detect shortcut conflicts. |
| [sources.ts](../src/lib/sources.ts) | "Sources" window: which fields each type of source shows, authors one per line, "@" word suggested, words found by a search. |
| [spell-ext.ts](../src/lib/spell-ext.ts) | Underlined mistakes in the editor (CodeMirror extension). |
| [spell-scope.ts](../src/lib/spell-scope.ts) | Files and folders where spelling (and grammar) are not checked, by project. |
| [spell.ts](../src/lib/spell.ts) | Spelling rules: which words are checked, languages, mistakes that follow the text. |
| [spell.worker.ts](../src/lib/spell.worker.ts) | Spell checker: runs in a Worker because loading a dictionary (several seconds for French) must never freeze the interface. |
| [speller.ts](../src/lib/speller.ts) | One checker per language, from the dictionary. |
| [split.ts](../src/lib/split.ts) | Width shared between the code and the preview. |
| [starter-snippets.ts](../src/lib/starter-snippets.ts) | The five starter snippets (store.rs, default_snippets) in the interface language. |
| [status.ts](../src/lib/status.ts) | Label of a project (to write, draft, to review, finished): names and colours. |
| [steps.ts](../src/lib/steps.ts) | "Step-by-step appearance": each step is a page, and only what is INSIDE #pas-a-pas[…] is repeated from one step to the next. |
| [suggestions.ts](../src/lib/suggestions.ts) | Review: corrections suggested by a colleague. |
| [symbols.ts](../src/lib/symbols.ts) | Symbol palette: [Typst name, displayed character, keywords for the search]. |
| [table-builder.ts](../src/lib/table-builder.ts) | Visual tables: a grid to fill in (or pasted from Excel, LibreOffice, Google Sheets, Word) becomes a Typst table. |
| [team-templates.ts](../src/lib/team-templates.ts) | "New project" in a team: its templates first (those of the chosen sub-team, then those of the whole team). |
| [team-trash.ts](../src/lib/team-trash.ts) | Days spent in a team's trash (same number as KEEP_DAYS, team_trash.rs). |
| [team-tree.ts](../src/lib/team-tree.ts) | Organisation chart of a GitHub organisation: teams and sub-teams arranged in a tree, with what the signed-in person can open or not. |
| [team.ts](../src/lib/team.ts) | "Team" space: small rules without side effects (reminder dates, name of a project on GitHub…), tested alone. |
| [template-watch.ts](../src/lib/template-watch.ts) | "My templates" are displayed in several places (home page, "Manage" window, new project). |
| [text-box.ts](../src/lib/text-box.ts) | "Text box" window: settings → simple Typst code, one line per setting with its plain name, easy to edit by hand. |
| [themes.ts](../src/lib/themes.ts) | Ready-made themes of presentations. |
| [transitions.ts](../src/lib/transitions.ts) | Transitions of the presentation (own screen, audience window): one effect between two slides, one for the steps of a slide. |
| [tree.ts](../src/lib/tree.ts) | File tree: built from the flat list of the engine, filtered, folded. |
| [typst-errors.ts](../src/lib/typst-errors.ts) | (Best-effort) translation of Typst's error messages, which are in English. |
| [typst-lang.ts](../src/lib/typst-lang.ts) | Colours of Typst code in the editor (light reader, not Typst's own parser). |
| [universe.ts](../src/lib/universe.ts) | Typst Universe templates: identifiers and search without accents. |
| [use-typst-shot.ts](../src/lib/use-typst-shot.ts) | Live preview of a small piece of Typst ("Table" and "Formula" windows): compiled by Typst, nothing is written. |
| [videos.ts](../src/lib/videos.ts) | Videos of a presentation (`#video("…")`): recognise YouTube and Vimeo links, find the videos written in the text, keep the same player from one step to the next, say what is wrong. |
| [visual-diff.ts](../src/lib/visual-diff.ts) | "Compare in pictures" window: rules without side effects, tested alone. |
| [web-plan.ts](../src/lib/web-plan.ts) | What is announced before writing a "Web presentation": total size, videos copied, videos that will not be in it. |
| [whats-new.ts](../src/lib/whats-new.ts) | "What's new": after an update, a small window sums up the news in a few simple sentences. |
| [zone.ts](../src/lib/zone.ts) | Part of an Excel sheet, written as Excel does: "A5:C40", "A:C", "5:40". |
| [zoom.ts](../src/lib/zoom.ts) | Zoom and movement of a page in the presentation. |

## Interface: translations (`src/i18n/`)

| File | What it is for |
|---|---|
| [de.ts](../src/i18n/de.ts) | Translations (key: French text). |
| [en.ts](../src/i18n/en.ts) | Translations (key: French text). |
| [index.ts](../src/i18n/index.ts) | Interface translation (French ↔ English ↔ German). |

## Tauri shell: commands offered to the interface (`src-tauri/src/`)

| File | What it is for |
|---|---|
| [cmd_ai.rs](../src-tauri/src/cmd_ai.rs) | AI assistant (optional, off by default): keys in the keyring, never sent back to the interface. |
| [cmd_app.rs](../src-tauri/src/cmd_app.rs) | Application commands: information, updates, settings, snippets, log, files outside the project. |
| [cmd_convert.rs](../src-tauri/src/cmd_convert.rs) | Conversions: Word, Excel, PowerPoint, PDF, LaTeX → Typst project; document → PowerPoint, Word, Excel (core: `convert`). |
| [cmd_data.rs](../src-tauri/src/cmd_data.rs) | Data tables (Excel, CSV): charts and mail merge; accessible PDF; reference map. |
| [cmd_document.rs](../src-tauri/src/cmd_document.rs) | Document commands: compilation, preview, export, preview ⇄ code links, tools (fonts, images, comments), bibliography, local backups. |
| [cmd_git.rs](../src-tauri/src/cmd_git.rs) | Git commands: status, versions, tags, push and pull, conflicts, maintenance, claims. |
| [cmd_github.rs](../src-tauri/src/cmd_github.rs) | GitHub commands: sign-in with a code, accounts, repositories, sharing, collaborators and invitations. |
| [cmd_projects.rs](../src-tauri/src/cmd_projects.rs) | Project and file commands: create, open, read, write, rename, search, templates, zip archives. |
| [cmd_team.rs](../src-tauri/src/cmd_team.rs) | Commands of the "Team" space: projects of a GitHub organisation and its sub-teams, one-click copy, internal reminders and discussions. |
| [cmd_video.rs](../src-tauri/src/cmd_video.rs) | Presentation videos: state, consents, copy, and streaming through the internal address `typhiv-video`. |
| [lib.rs](../src-tauri/src/lib.rs) | Tauri shell: exposes the core (`typhive-core`) to the frontend as commands. |
| [main.rs](../src-tauri/src/main.rs) | Prevents a console from opening on Windows in the final version. |
| [tokens.rs](../src-tauri/src/tokens.rs) | GitHub token (system keyring, otherwise old private file), saved accounts and Git's network access. |

## Engine (Rust) (`crates/typhive-core/src/`)

| File | What it is for |
|---|---|
| [access.rs](../crates/typhive-core/src/access.rs) | Accessible PDF (PDF/UA-1 standard): readable by a screen reader, required by some schools and public bodies. |
| [accounts.rs](../crates/typhive-core/src/accounts.rs) | Several GitHub accounts on the same computer. |
| [ai.rs](../crates/typhive-core/src/ai.rs) | Optional AI assistant (off by default). |
| [ai_agent.rs](../crates/typhive-core/src/ai_agent.rs) | AI assistant that consults the project itself: ONE call to the model with tools (read, search, suggest, look at the page…). |
| [ai_live.rs](../crates/typhive-core/src/ai_live.rs) | Streamed answer: what the AI thinks and writes is displayed while it works. |
| [ai_pdf.rs](../crates/typhive-core/src/ai_pdf.rs) | PDF attached to a question. |
| [ai_web.rs](../crates/typhive-core/src/ai_web.rs) | Internet for the AI assistant (`web_search` and `web_read` tools, `aiWeb` preference). |
| [backup.rs](../crates/typhive-core/src/backup.rs) | Automatic local backups (for working without Git): the last N versions of a project, stored as zips in Typhiv's data folder. |
| [bib.rs](../crates/typhive-core/src/bib.rs) | Bibliography and references: reading .bib / Hayagriva (.yml) files, cited keys, labels. |
| [cite_style.rs](../crates/typhive-core/src/cite_style.rs) | Citation style of the document (APA, IEEE, Chicago…): the list known by Typst, the one in use, and where to write another. |
| [click_back.rs](../crates/typhive-core/src/click_back.rs) | Click in the preview: go back to where the user wrote what they see. |
| [commons.rs](../crates/typhive-core/src/commons.rs) | Shared files of a team or sub-team: logo, bibliography, colours… kept in a single place. |
| [data.rs](../crates/typhive-core/src/data.rs) | Reads a data table (Excel or CSV), for charts and mail merge. |
| [deck.rs](../crates/typhive-core/src/deck.rs) | A presentation seen as a list of slides: where each one starts and ends in the text, which ones do not fit on their page, and how to reorder, hide, repeat or split them. |
| [deck_look.rs](../crates/typhive-core/src/deck_look.rs) | Settings of one slide, made in the slide sorter: its own effects, and the order in which its content appears. |
| [engine.rs](../crates/typhive-core/src/engine.rs) | Typst compilation, SVG preview, PDF export and code ⇄ preview navigation. |
| [error.rs](../crates/typhive-core/src/error.rs) | The errors of the engine; their French text is shown to the user (translated by the interface). |
| [fsx.rs](../crates/typhive-core/src/fsx.rs) | File writes that never leave a half-written file: we write to a neighbouring file with a unique name, then rename it. |
| [git.rs](../crates/typhive-core/src/git.rs) | Git through the system's `git` binary. |
| [git_claims.rs](../crates/typhive-core/src/git_claims.rs) | "I am working on this file", shared without committing or pushing the work in progress. |
| [git_repair.rs](../crates/typhive-core/src/git_repair.rs) | Git failures a beginner cannot fix alone: - a file over 100 MB in a version: GitHub refuses EVERY push, even after deleting it (it stays in the history). |
| [github.rs](../crates/typhive-core/src/github.rs) | GitHub API: sign-in (device flow), repositories, collaborators, and checking the latest Typst version. |
| [glossary.rs](../crates/typhive-core/src/glossary.rs) | Acronyms, abbreviations and glossary: find the lists of a project, add, change or delete a word, install the lists. |
| [grammar.rs](../crates/typhive-core/src/grammar.rs) | Online grammar checking through LanguageTool (public service or personal server). |
| [guard.rs](../crates/typhive-core/src/guard.rs) | Protects the computer from a document that eats up the memory (array doubled forty times: 100 GB seen on 24 Dec 2026). |
| [journal.rs](../crates/typhive-core/src/journal.rs) | Error log: a simple text file the user can send in case of a bug. |
| [lib.rs](../crates/typhive-core/src/lib.rs) | Typhiv core: everything that is not the interface. |
| [merge.rs](../crates/typhive-core/src/merge.rs) | Mail merge: a document and a table (Excel, CSV) → one PDF per row, without writing code. |
| [note_spot.rs](../crates/typhive-core/src/note_spot.rs) | Speaker note added from the presenter screen: where to write it in the document? |
| [org_admin.rs](../crates/typhive-core/src/org_admin.rs) | Tools of a team administrator (GitHub organisation): invite and remove members, create, rename, move and delete sub-teams, assign projects to them, and rename a project on GitHub. |
| [preview_cache.rs](../crates/typhive-core/src/preview_cache.rs) | Last known preview of each project, kept on the computer (Typhiv's data folder, never in the project): the first pages are displayed as soon as it opens, while Typst compiles, and the first page serves as a cover on the home page. |
| [project.rs](../crates/typhive-core/src/project.rs) | Operations on a project's folder: file tree, creation, renaming (updating references in the Typst code), importing files from the desktop, search/replace. |
| [recycle.rs](../crates/typhive-core/src/recycle.rs) | Trash of a project: what was deleted from THIS folder and is still in the system trash. |
| [refmap.rs](../crates/typhive-core/src/refmap.rs) | Reference map: which part of the document mentions which figure, table, formula or heading. |
| [session.rs](../crates/typhive-core/src/session.rs) | Long-lasting GitHub sign-in: automatic renewal. |
| [signature.rs](../crates/typhive-core/src/signature.rs) | Help while typing a function call ("signature help"): when typing `#figure(`, all the possible parameters, their types, their default value and the help of the one being written. |
| [slides.rs](../crates/typhive-core/src/slides.rs) | Slides: speaker notes, steps (gradual reveal) and annotation layer. |
| [snippet_catalog.rs](../crates/typhive-core/src/snippet_catalog.rs) | Snippet catalogue hosted on GitHub: a `snippets.json` file at the root of a repository. |
| [sources.rs](../crates/typhive-core/src/sources.rs) | "Sources" window: the references of the project's .bib files, read, added, changed, deleted, and placed in the document. |
| [spell.rs](../crates/typhive-core/src/spell.rs) | Areas to be checked by the spell checker: only the real text of the document, never Typst code, formulas, code strings, raw blocks, labels or comments. |
| [status.rs](../crates/typhive-core/src/status.rs) | Label of a project: to write, draft, to review or done. |
| [store.rs](../crates/typhive-core/src/store.rs) | Storage of the user's settings and snippets (application configuration folder), and fallback storage of the token if the system keyring is not available. |
| [suggestions.rs](../crates/typhive-core/src/suggestions.rs) | Review: corrections suggested by a colleague, accepted or rejected one by one. |
| [team.rs](../crates/typhive-core/src/team.rs) | "Team" space: a Typhiv team is a (free) GitHub organisation. |
| [team_templates.rs](../crates/typhive-core/src/team_templates.rs) | Templates shared by a team, or by a single sub-team. |
| [team_trash.rs](../crates/typhive-core/src/team_trash.rs) | Trash of a team: its deleted projects and sub-teams (team administrators only). |
| [template_hes.rs](../crates/typhive-core/src/template_hes.rs) | "HES-SO report" bundled template, published by its author on GitHub (asked by the user on 1 Jan 2027). |
| [templates.rs](../crates/typhive-core/src/templates.rs) | Project templates: bundled templates (offline), GitHub template repositories (cached list), and personal templates ("Save as template"). |
| [theme.rs](../crates/typhive-core/src/theme.rs) | Theme of a presentation: a small `theme.typ` file, settings first, that the user can edit. |
| [tools.rs](../crates/typhive-core/src/tools.rs) | Project tools: zip archive, file check, image reduction. |
| [typst_docs.rs](../crates/typhive-core/src/typst_docs.rs) | Typst documentation, offline: it is in the engine itself, hence always that of the installed version. |
| [typst_guide.rs](../crates/typhive-core/src/typst_guide.rs) | "How to code in Typst": guide given to the AI assistant so that it writes correct code the first time. |
| [universe.rs](../crates/typhive-core/src/universe.rs) | Catalogue of Typst's official templates (Typst Universe, https://typst.app/universe). |
| [update.rs](../crates/typhive-core/src/update.rs) | Application update: clear messages and new attempts when the network falters. |
| [video.rs](../crates/typhive-core/src/video.rs) | Videos of a presentation (`#video("…")`, see `video.typ`): find the file, check that we may read it, then give it to the player piece by piece (a 90 MB video is never loaded into memory). |
| [visual_diff.rs](../crates/typhive-core/src/visual_diff.rs) | Two versions of a document compared page by page, in pictures (asked by the user on 31 Dec 2026). |
| [web_export.rs](../crates/typhive-core/src/web_export.rs) | "Web presentation" export: a folder with `presentation.html`, one SVG image per page and a copy of the videos. |
| [world.rs](../crates/typhive-core/src/world.rs) | The Typst "world": where the compiler fetches files, fonts and packages. |

## Engine: conversions (`crates/typhive-core/src/convert/`)

| File | What it is for |
|---|---|
| [docx_in.rs](../crates/typhive-core/src/convert/docx_in.rs) | Word → Typst: headings, lists, tables, images, notes, formulas, headers. |
| [docx_model.rs](../crates/typhive-core/src/convert/docx_model.rs) | "Like a Word template": the export takes the styles, headers, footers, margins and colours of a Word file chosen by the user (school, company). |
| [docx_out.rs](../crates/typhive-core/src/convert/docx_out.rs) | Typst document → Word: real headings, lists, tables, notes, links and editable formulas. |
| [docx_table.rs](../crates/typhive-core/src/convert/docx_table.rs) | Tables of a Word file: borders and colours of the table styles ("Grid Table 4"…), first row, first column, banded rows. |
| [dom.rs](../crates/typhive-core/src/convert/dom.rs) | Document compiled into a tree (headings, paragraphs, tables, formulas) for the Word and Excel exports. |
| [latex_in.rs](../crates/typhive-core/src/convert/latex_in.rs) | LaTeX → Typst. |
| [math.rs](../crates/typhive-core/src/convert/math.rs) | Formulas: shared building blocks (text → Typst, grouping) and reading those of Word and PowerPoint (OMML). |
| [mod.rs](../crates/typhive-core/src/convert/mod.rs) | Conversions: Word, Excel, PowerPoint, PDF and LaTeX → Typst project; document → PowerPoint, Word and Excel. |
| [office.rs](../crates/typhive-core/src/convert/office.rs) | Office files (.docx, .xlsx, .pptx): zips of XML text. |
| [pdf_in.rs](../crates/typhive-core/src/convert/pdf_in.rs) | PDF → Typst. |
| [pptx_draw.rs](../crates/typhive-core/src/convert/pptx_draw.rs) | Drawings and tables of a page → real PowerPoint shapes and tables. |
| [pptx_in.rs](../crates/typhive-core/src/convert/pptx_in.rs) | PowerPoint → Typst. "Like the original": every item in its place (`#pose`), template backgrounds and logos in `style.typ`. "Typhiv layout": titles, texts and images poured into a brand new presentation. |
| [pptx_out.rs](../crates/typhive-core/src/convert/pptx_out.rs) | Document → PowerPoint, one slide per page. "Faithful": the page as an image, identical to the PDF. "Editable": texts and photos become real PowerPoint objects, in their place, like simple shapes and tables; formulas and complex drawings… |
| [typ.rs](../crates/typhive-core/src/convert/typ.rs) | Writing clean Typst from any text: nothing coming from other software becomes code by accident. |
| [xlsx_in.rs](../crates/typhive-core/src/convert/xlsx_in.rs) | Excel → Typst: one heading and one table per sheet, with numbers and dates written as in Excel. |
| [xlsx_out.rs](../crates/typhive-core/src/convert/xlsx_out.rs) | Tables of the document → Excel: one sheet per table, with real numbers, merged cells and bold headers. |

## Engine: small programs run by hand (`crates/typhive-core/examples/`)

| File | What it is for |
|---|---|
| [allerretour.rs](../crates/typhive-core/examples/allerretour.rs) | Round trip of an Office file: `cargo run -p typhive-core --example allerretour -- file folder [propre]`. |
| [convertir.rs](../crates/typhive-core/examples/convertir.rs) | Try a conversion: `cargo run -p typhive-core --example convertir -- file folder [propre]`. |
| [exporter.rs](../crates/typhive-core/examples/exporter.rs) | Try an export: `cargo run -p typhive-core --example exporter -- folder main.typ output.docx [exact \| template.docx]`. |
| [guide_pdf.rs](../crates/typhive-core/examples/guide_pdf.rs) | Rebuilds the three guide PDFs (run after each change to docs/guide): `cargo run --release -p typhive-core --example guide_pdf` |
| [taille_ia.rs](../crates/typhive-core/examples/taille_ia.rs) | Size of the instructions sent to the AI, part by part: `cargo run --release -p typhive-core --example taille_ia -- &lt;folder> &lt;file>`. |
| [vitesse.rs](../crates/typhive-core/examples/vitesse.rs) | Measures compilation while typing: cargo run --release -p typhive-core --example vitesse -- &lt;folder> &lt;file> [main] |

## Scripts (`scripts/`)

| File | What it is for |
|---|---|
| [check-upstream.mjs](../scripts/check-upstream.mjs) | Checks whether Typst (crates.io) or Git for Windows (MinGit) have a new version. node scripts/check-upstream.mjs → displays the result node scripts/check-upstream.mjs --apply → updates Cargo.toml (Typst) and upstream-state.json Also writes… |
| [code-map.mjs](../scripts/code-map.mjs) | Writes docs/CODE-MAP.md: one line per source file, taken from the comment at the top of each file. |
| [envoyer-video.mjs](../scripts/envoyer-video.mjs) | Puts the introduction video on the page of its GitHub release, without dragging anything by hand: npm run video The version and file name are read from VIDEO_URL (src/lib/guide.ts); the video is taken from the video/ folder. |
| [essai-app.mjs](../scripts/essai-app.mjs) | Automatic trial of the REAL application (requested by the user on 31 Dec 2026): opens Typhiv, clicks, types and exports like a person, then says what works. |
| [extract-i18n.mjs](../scripts/extract-i18n.mjs) | Lists the French texts displayed by the interface, to prepare/check the translations (src/i18n/*.ts). |
| [fetch-mingit.mjs](../scripts/fetch-mingit.mjs) | Downloads MinGit (Git for Windows, minimal version) into src-tauri/resources/mingit to bundle it in the Windows installer. |
| [store-msix.mjs](../scripts/store-msix.mjs) | Microsoft Store package (MSIX), from the already built application (`npm run build:fast`). |
