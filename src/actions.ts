// All the application's logic (open a project, save, compile, Git…).
// Components stay thin: they read the store and call these functions.
//
// This file is the table of contents: the code is arranged by topic in the actions/ folder:
//   base       shared tools (errors displayed, settings, offline)
//   app        startup, closing, theme, language, updates, reporting a problem
//   projects   open / close / duplicate a project, zip archives, templates
//   mark-template "This project is a template": for me, or for the project's team
//   files      files and tabs, saving, renaming, import
//   disk       files modified outside Typhiv: read again, and never overwritten without asking
//   compile    compilation, preview, export, preview ⇄ code links
//   access     "read-only" projects: permissions on GitHub, lock, editable copy
//   git        versions, push and pull, tags, conflicts, backups
//   auto       what Typhiv does on its own (simple mode, automatic versions and backups)
//   github     GitHub accounts
//   claims     "✋ I am working on this file" claims
//   mentions   comments aimed at you ("// @you : …") announced in the bell
//   suggestions review: corrections suggested by a colleague
//   ai-remarks review of the whole document by the AI
//   relocate   rename a project everywhere (computer and GitHub), move its folder, send it to the trash
//   annotations annotations of the presentation, annotations.typ layer
//   videos     videos of a presentation: consents, copy into the project, video found again, adding to the document
//   team-admin team administrator: members, sub-teams, assigned projects
//   team-trash team trash: deleted projects and sub-teams
//   team-work  several people in a project: project label, requested review, shared files
//   pinned     pinned folders (at the top of the home page)
//   team       "Team" space (GitHub organisations): shared projects and internal reminders
//   snippets   snippets of the application and of the project
//   fixes      fix an error in one click (offline) or with the AI
//   editing    pasted images, bibliography and labels, code formatting
//   windows    second window: preview alone (second screen), presenter screen
export * from "./actions/base";
export * from "./actions/app";
export * from "./actions/projects";
export * from "./actions/mark-template";
export * from "./actions/files";
export * from "./actions/disk";
export * from "./actions/compile";
export * from "./actions/access";
export * from "./actions/git";
export * from "./actions/auto";
export * from "./actions/github";
export * from "./actions/claims";
export * from "./actions/team";
export * from "./actions/team-admin";
export * from "./actions/team-trash";
export * from "./actions/team-templates";
export * from "./actions/team-work";
export * from "./actions/relocate";
export * from "./actions/annotations";
export * from "./actions/insert";
export * from "./actions/text-box";
export * from "./actions/proposal-view";
export * from "./actions/notes";
export * from "./actions/videos";
export * from "./actions/web-export";
export * from "./actions/convert";
export * from "./actions/chart-ai";
export * from "./actions/data";
export * from "./actions/follow-data";
export * from "./actions/references";
export * from "./actions/pinned";
export * from "./actions/mentions";
export * from "./actions/suggestions";
export * from "./actions/next-edit";
export * from "./actions/ai-remarks";
export * from "./actions/snippets";
export * from "./actions/editing";
export * from "./actions/windows";
export * from "./actions/deck";
export * from "./actions/gather-steps";
export * from "./actions/visual-diff";
export * from "./actions/fixes";
export { dirname } from "./lib/tree";
