// Typed bridge to the Rust commands (src-tauri/src/lib.rs).
// Arguments are in camelCase on the JS side: Tauri converts them to snake_case on the Rust side.
import type { ImportReport, OfficeExport, OfficeKind } from "./lib/convert";
import type { AgentMsg, AgentStep, ToolSpec } from "./lib/ai-agent";
import { invoke } from "@tauri-apps/api/core";
import { READ_ONLY, refuses } from "./lib/readonly";
import { currentLang } from "./i18n";
import { friendlySubject } from "./lib/commit-subject";
import { trackGit } from "./lib/git-activity";
import { announceTemplates } from "./lib/template-watch";

export type EntryKind = "dir" | "typst" | "image" | "pdf" | "bib" | "text" | "other";
export interface Entry { path: string; is_dir: boolean; kind: EntryKind; size: number; /** last change, in milliseconds */ modified?: number }

/** Question to the AI assistant (the fields stay in camelCase: Rust reads them as is). */
/** Function defined in the project (`#let name(…)`). */
export interface FnDef { name: string; params: string; file: string; line: number; doc: string }

export interface AiRequest {
  provider: string;
  kind: "ollama" | "gemini" | "claude" | "openai";
  base: string | null;
  model: string;
  lang: string;
  scope: "none" | "file" | "project";
  rootPath: string | null;
  main: string | null;
  active: string | null;
  /** Short request about a text: a single answer, reduced thinking. */
  quick?: boolean;
  /** Review of the whole document: the text is in the question, instructions made for it. */
  review?: boolean;
  /** Line of the cursor in the open file (starting from 1). */
  line: number | null;
  /** Current compilation errors, as text (null: none). */
  problems: string | null;
  /** The whole document compiles right now, without error. */
  compiles?: boolean;
  unsaved: Record<string, string>;
  /** Project files mentioned in the question: always attached. */
  mentioned?: string[];
  /** The user chose the files to read: only those of `mentioned` are attached. */
  onlyListed?: boolean;
  /** The AI may read the whole project, even if a single file is attached (short request). */
  whole?: boolean;
  /** Number of the question, to be able to stop it (`aiStop`). */
  requestId?: string;
  /** "Typst debugging" mode: guide to common errors and code around each error. */
  debug?: boolean;
  /** The AI consults the project itself: the files it is allowed to read. */
  readable?: string[];
  /** `files`: attachments (full paths of PDFs / images), sent with this message only. */
  messages: { role: string; content: string; files?: string[] }[];
}

export interface AiStepRequest {
  provider: string; kind: AiRequest["kind"]; base: string | null; model: string; system: string;
  messages: AgentMsg[]; tools: ToolSpec[]; requestId: string;
  /** Full thinking: slower, only when the quick answer was not enough. */
  deep?: boolean;
}

/** `notes`: speaker notes of the page; `group`: same number for the steps of one slide (see slides.rs);
 * `folded`: step the preview does not show, everything on it is on the last step. */
export interface PageOut { index: number; width: number; height: number; hash: string; notes?: string; group?: number; noteAt?: NotePlace; videos?: VideoMark[]; folded?: boolean; /** The slide does not fit (see deck.rs): `overflow` = this page only holds the end of the previous one. */ full?: "overflow" | "small"; /** Effects of this slide only (deck_look.rs), names of transitions.ts. */ enter?: string; reveal?: string }
/** Slides of the last compiled document, and the text they were read from (see deck.rs). */
export interface DeckSlide {
  title: string; hidden: boolean; settings: boolean; page: number | null; pages: number;
  /** Effects of this slide only (null: those of the whole presentation). */ enter: string | null; reveal: string | null;
  /** What can appear one after the other; `why`: reason why it cannot be set. */ points: { title: string; /** nothing written in it: what it is */ kind?: string | null; step: number }[]; why: string | null;
}
/** Settings prepared for one slide: only what changes. Empty effect: that of the whole presentation. */
export interface DeckChange { piece: number; enter?: string; reveal?: string; steps?: number[] }
export interface DeckView { file: string; text: string; slides: DeckSlide[]; /** Functions that make a slide, given back as is to the engine. */ makers: Record<string, string> }
export interface DeckSlot { piece: number; hidden: boolean }
export interface Rewrite { file: string; before: string; after: string }
export interface ThemeChoice { accent: string; background: string; ink: string; font: string | null; size: number | null; title_size: number; titles: "simple" | "trait" | "bandeau" | "centre"; footer: "document" | "titre-numero" | "numero" | "aucun" }
/** Video of the document: what is written in `#video("…")`, and its place on the page in points (see slides.rs). */
export interface VideoMark { source: string; x: number; y: number; width: number; height: number; autoplay: boolean; looped: boolean; muted: boolean; start: number; end: number | null }
/** Where a video stands (see video.rs). `path`: real path, or the place where it is expected. */
export interface VideoStatus {
  source: string; state: "ready" | "ask" | "denied" | "choose" | "missing" | "online" | "refused" | "web";
  path: string | null; name: string; size: number; inside: boolean; online: boolean; share: boolean; choices: string[]; message: string | null;
}
/** Video chosen or pasted: `source` = the text to write in the document. */
/** "Web presentation" folder (`file` null: size computed, nothing written). */
/** Rendering of a suggested change, not accepted yet (`changed`: pages differing from the current preview). */
export interface ProposalView { error: Diag | null; total: number; changed: number[]; page: number; width: number; height: number; image: { kind: "svg" | "png"; data: string } | null }
export interface WebExport { pages: number; bytes: number; videos: { source: string; name: string; size: number; state: VideoStatus["state"] }[]; file: string | null }
export interface VideoPicked { source: string; path: string | null; name: string; size: number; inside: boolean; online: boolean; web: boolean; share: boolean }
/** Place of a `#notes[…]` note in the text (positions of JavaScript strings), to edit it from the presenter screen. */
/** Possible place for a new note: `before` + `#notes[…]` + `after` at position `at`. */
export interface NoteSpot { file: string; at: number; before: string; after: string }
export interface NoteSpots { note: NotePlace | null; spots: NoteSpot[] }
export interface NotePlace { file: string; from: number; to: number; text: string }
export interface Diag {
  severity: "error" | "warning";
  file: string | null;
  line: number; column: number; end_line: number; end_column: number;
  message: string; hints: string[];
}
/** Box on a page, as a share of its size: x, y, width, height. */
export type Area = [number, number, number, number];
/** Pages of two versions facing each other (from 0; null: added or removed page). */
export interface PageRow { old: number | null; new: number | null; kind: "same" | "text" | "look"; oldAreas: Area[]; newAreas: Area[] }
export interface VisualDiff { broken: "old" | "new" | null; error: Diag | null; rows: PageRow[]; added: number; removed: number; oldRatios: number[]; newRatios: number[] }
export interface RenderedPage { kind: "svg" | "png"; data: string; bytes: number }
export interface CompileOutput { ok: boolean; superseded: boolean; pages: PageOut[]; diagnostics: Diag[]; ms: number; words: number; /** Trial only: project files read by Typst. */ files?: string[] }
/** `loose`: file placed alone in a large folder (Desktop, Downloads…). */
export interface Opened { root: string; file: string | null; loose: string | null }
/** `cover`: image of the first page; `modified`: seconds since 1970, 0 = unknown. */
export interface ProjectCard { cover: string | null; modified: number; /** project label */ status?: ProjectStatus | null }
export type ProjectState = "todo" | "draft" | "review" | "done";
/** Label of a project, and who chose it. */
export interface ProjectStatus { state: ProjectState; by: string; at: string }
/** Shared file of a team (logo, bibliography…). */
export interface CommonFile { name: string; size: number }
/** Copy of a shared file in a project. `outdated`: the original changed; `clash`: the copy too; `edited`: only the copy. */
export interface LinkedCommon { org: string; sub: string | null; name: string; path: string; state: "same" | "outdated" | "clash" | "edited" | "gone" | "unknown" }
export interface CachedPreview { main: string; words: number; pages: { width: number; height: number; kind: "svg" | "png" | null; data: string | null; folded?: boolean }[] }
export interface DataCell { text: string; number: number | null }
/** Part of a sheet as Excel shows it: `letters` = column numbers (1 = A), `lines` = row numbers, `last` = last row of the sheet. */
export interface DataGrid { sheets: string[]; sheet: string; letters: number[]; lines: number[]; rows: string[][]; last: number }
export interface DataTable { sheets: string[]; sheet: string; columns: string[]; rows: DataCell[][]; cut: boolean }
export interface AccessFix { file: string; at: number; before: string; after: string }
export interface AccessIssue { kind: "title" | "alt" | "heading" | "other"; file: string | null; line: number; column: number; message: string; code: string; image: string | null; fix: AccessFix | null }
export interface AccessReport { ok: boolean; issues: AccessIssue[]; formulas: number; title: string }
export interface RefPart { level: number; title: string; file: string; line: number }
export interface RefTarget { label: string | null; kind: "image" | "table" | "chart" | "code" | "equation" | "heading" | "other"; title: string; file: string; line: number; part: number }
export interface RefMap { parts: RefPart[]; targets: RefTarget[]; links: { part: number; target: number; count: number; file: string; line: number }[] }
export interface MergeInfo { table: DataTable; used: string[]; names: string[] }
export interface MergeReport { folder: string; done: number; failed: [string, string][]; stopped: boolean }
export interface CompileRequest { root: string; main: string; overlay: Record<string, string> }
export interface JumpTarget {
  kind: "file" | "url" | "page";
  file: string | null; line: number; column: number; url: string | null;
  page: number; x: number; y: number;
  /** Several possible places: we ask which one. */
  choices?: JumpChoice[];
}
export interface JumpChoice { file: string; line: number; column: number; text: string }
export interface FileIssue { kind: "broken" | "mentioned" | "unused"; file: string; line: number; target: string; bytes: number; mentions: string[] }
export interface ReduceReport { files: number; before: number; after: number; folder: string }
export interface CommentItem { file: string; line: number; start: number; end: number; raw: string; author: string | null; message: string; block: boolean }
/** Correction suggested during a review (`.typhive/relecture/`). */
export interface Suggestion { id: string; file: string; before: string; after: string; pre: string; post: string; note: string; author: string; login: string; date: string }
export interface BibEntry { key: string; kind: string; title: string; authors: string; year: string; file: string; line: number }
export interface DialogAsk { mode: "open" | "folder" | "save"; multiple: boolean; title: string | null; defaultPath: string | null; filters: { name: string; extensions: string[] }[] }
export interface RefReport { entries: BibEntry[]; labels: [string, string, number][]; missing: [string, string, number][]; unused: string[]; glossary: string[]; used_bibs: string[];
  /** Words of the acronym, abbreviation and glossary lists: [key, short form, long form]. */
  words?: [string, string, string][] }
/** Citation style known by Typst. `kind`: [1], (Doe, 2024), footnote… */
export interface CiteStyle { id: string; name: string; kind: "number" | "author" | "note" | "label" | "other"; common: boolean }
/** `style` null: chosen by the user's own code. `own`: `.csl` files of the project. */
export interface CiteState { style: string | null; placed: boolean; sources: string[]; own: string[] }
/** Passage to replace (positions of the editor). */
export interface TextEdit { file: string; from: number; to: number; insert: string }
export interface GlossWord { key: string; short: string; long: string; plural: string; longplural: string; description: string }
export interface GlossList { kind: "acronyms" | "abbreviations" | "terms" | "other"; name: string; file: string; words: (GlossWord & { line: number; uses: number })[] }
export interface Glossary { lists: GlossList[]; to_connect: boolean }
/** Reference of a .bib file: fields as written, in their order. */
export interface BibSource { key: string; kind: string; fields: [string, string][] }
export type ListedSource = BibSource & { file: string; line: number; uses: number; editable: boolean };
export interface DocHeading { file: string; level: number; title: string; line: number }
export interface SpellZones { ranges: { from: number; to: number }[]; langs: { at: number; lang: string }[] }
export interface UniTemplate {
  name: string; version: string; description: string; categories: string[]; disciplines: string[]; keywords: string[]; authors: string[];
  template_path: string; entrypoint: string; updated_at: number;
}
export interface UniCatalog { items: UniTemplate[]; fetched: number | null; stale: boolean }
export interface TemplateInfo { id: string; name: string; description: string; source: string; preview: string | null; /** who shared it (team templates) */ author: string | null }

export interface PackageFetch { spec: string; ok: boolean; cached: boolean; error: string | null }

export interface GrammarMatch { offset: number; length: number; message: string; replacements: string[]; rule: string }

/** Text a file had in an automatic backup (`time` in seconds). */
export interface FileVersion { id: string; time: number; text: string }
export interface Backup { id: string; time: number; bytes: number }

export interface ReceivedInvitation { id: number; repo: string; html_url: string; clone_url: string; inviter: string; inviter_avatar: string; role: string; created_at: string }
export interface PreviewHit { page: number; x: number; y: number; w: number; h: number }

/** Parameter tooltip (`#figure(`): all the parameters of a function, and the one being written. */
export interface SigParam { name: string; types: string[]; default: string | null; positional: boolean; named: boolean; required: boolean; variadic: boolean; docs: string }
export interface Signature { name: string; docs: string; params: SigParam[]; active: number | null; returns: string[] }
export interface FileStatus { path: string; index: string; worktree: string; conflicted: boolean }
export interface GitStatus {
  is_repo: boolean; branch: string; upstream: string | null; ahead: number; behind: number;
  files: FileStatus[]; has_remote: boolean; in_merge: boolean; identity_missing: boolean;
}
export interface Commit { hash: string; short: string; subject: string; body: string; author: string; email: string; date: string; tags: string[]; unpushed: boolean }
/** Git/GitHub's automatic titles ("Merge remote-tracking branch…") are displayed in the interface language. */
const readable = (list: Commit[]): Commit[] => list.map((c) => ({ ...c, subject: friendlySubject(c.subject, currentLang()) }));
export type Claims = Record<string, { who: string; since: string; login?: string }>;
export interface PullOutcome { up_to_date: boolean; conflicts: string[]; message: string }
export type Segment =
  | { type: "text"; text: string }
  | { type: "conflict"; ours: string; theirs: string; base: string | null; ours_label: string; theirs_label: string };
export type Choice = { choice: "ours" } | { choice: "theirs" } | { choice: "both" } | { choice: "custom"; text: string };

export interface CatalogItem { name: string; category: string; prefix: string; body: string; description: string; repo: string }
export interface Snippet { id: string; name: string; category: string; prefix: string; shortcut: string; body: string; /** "project" = stored in the project's .vscode/typst.code-snippets */ scope?: "global" | "project"; description?: string }
export interface Settings { github_client_id: string | null; recent_projects: string[]; autosave: boolean; auto_sync_minutes: number; prefs: Record<string, unknown> }
export interface AppInfo {
  client_id_builtin: boolean; updater: boolean; version: string; typst: string; git: string | null; git_bundled: boolean; os: string; profile: string; log_path: string | null }
export interface TypstUpdate { current: string; latest: string; update_available: boolean; url: string }

/** `over`: accounts signed out because the maximum sign-in duration (Settings) was reached. */
export interface AccountsOut { active: string | null; accounts: GhUser[]; over?: string[] }
export interface GhUser { login: string; id: number; name: string; avatar_url: string; noreply_email: string }
export interface DeviceCode { device_code: string; user_code: string; verification_uri: string; expires_in: number; interval: number }
export interface Repo { name: string; full_name: string; private: boolean; html_url: string; clone_url: string; description: string | null }
export interface Collaborator { login: string; avatar_url: string; role: "read" | "write" | "admin"; pending: boolean; invitation_id: number | null }
export interface RepoInfo { owner: string; name: string; private: boolean; html_url: string; personal?: boolean; can_write?: boolean; can_admin?: boolean }
export interface Published { repo: Repo; pushed: boolean; note: string | null }
/** Internal reminder of a team (file rappels.json of the team's private repository "typhive-equipe"). */
export interface Reminder { id: string; text: string; due: string | null; project: string | null; author: string; created: string; done_by: string | null; done_at: string | null;
  /** Assigned to this person (GitHub login); absent: for everyone. */
  assignee?: string | null;
  /** Project file concerned. */
  file?: string | null;
  /** Review request. */
  review?: boolean }
/** A team's project (repository of a GitHub organisation). `local_path`: copy already on this computer. */
export interface TeamRepo { name: string; full_name: string; private: boolean; html_url: string; clone_url: string; description: string | null; pushed_at: string | null; can_write: boolean; can_admin: boolean; local_path: string | null; /** in the team's trash since that day (YYYY-MM-DD) */ trashed?: string | null }
/** Discussion topic of a space (an "issue" of the team's or sub-team's private repository). */
export interface Topic { number: number; title: string; body: string; author: string; created: string; updated: string; replies: number; open: boolean }
export interface Message { id: number; author: string; body: string; created: string }
export interface ReplyOut { message: Message; topic: Topic }
/** Member, member of a nested sub-team, organisation owner, or nothing (only the name is visible). */
export type TeamAccess = "member" | "inherited" | "owner" | "none";
/** Team of an organisation (GitHub "team"): `repos` = projects it has access to ("organisation/project"). */
export interface SubTeam { slug: string; name: string; description: string | null; parent: string | null; parent_slug: string | null; access: TeamAccess; secret: boolean; html_url: string | null; repos: string[]; reminders: Reminder[]; reminders_error: string | null; topics: Topic[]; topics_error: string | null }
/** Deleted sub-team, still in the trash: `repo` = repository where it is stored. */
export interface TrashedTeam { repo: string; name: string; trashed: string }
export interface Team {
  /** Projects and sub-teams deleted by an administrator, kept 30 days. */
  trash?: TeamRepo[]; trash_teams?: TrashedTeam[];
  login: string; avatar_url: string; repos: TeamRepo[]; reminders: Reminder[]; reminders_error: string | null;
  topics: Topic[]; topics_error: string | null; subteams: SubTeam[];
  /** Did GitHub give the full list of teams (otherwise: only one's own)? */
  all_subteams: boolean;
  /** Is the signed-in person an owner of the organisation? */
  owner: boolean;
  /** Do all members see all projects? `null`: GitHub does not tell this account. */
  everyone_sees_all: boolean | null;
}
export interface Person { login: string; avatar_url: string }
/** Members of an organisation, and of each of its teams (absent = GitHub did not say). */
export interface People {
  everyone: Person[]; subteams: Record<string, Person[]>;
  /** Administrators and pending invitations: empty if one is not an administrator. */
  admins: string[]; invited: PendingMember[];
  /** Maintainers of each sub-team (only read for an administrator). */
  managers?: Record<string, string[]>;
}
export interface PendingMember { id: number; /** GitHub login or e-mail address */ name: string }
/** Change requested by a team administrator (see org_admin.rs). `sub`: identifier of a sub-team. */
export type OrgOp =
  | { kind: "set_member"; who: string; admin: boolean }
  | { kind: "remove_member"; login: string }
  | { kind: "cancel_invitation"; id: number }
  | { kind: "create_team"; name: string; description: string; parent: string | null; secret: boolean }
  | { kind: "edit_team"; sub: string; name: string; description: string }
  | { kind: "move_team"; sub: string; parent: string | null }
  | { kind: "delete_team"; sub: string }
  | { kind: "add_to_team"; sub: string; login: string }
  | { kind: "set_team_role"; sub: string; login: string; manager: boolean }
  | { kind: "remove_from_team"; sub: string; login: string }
  | { kind: "give_project"; sub: string; repo: string; write: boolean }
  | { kind: "take_project"; sub: string; repo: string }
  | { kind: "trash_project"; repo: string }
  | { kind: "restore_project"; repo: string }
  | { kind: "restore_team"; repo: string }
  | { kind: "purge_trash"; repo: string; expired: boolean };
export interface OrgDone { pending: boolean; sub: string | null; /** sub-team restored: what could not be */ problems?: string[] }
export interface Relocated { path: string; left_behind: boolean; repo: string | null }
/** GitHub permission only requested when needed. */
export type ExtraAccess = "delete_repo" | "admin:org";
export interface TeamsOut { teams: Team[]; fetched_at: string | null; error: string | null }
export type ReminderOp =
  | { kind: "add"; text: string; due: string | null; project: string | null; assignee?: string | null; file?: string | null; review?: boolean }
  | { kind: "set_done"; id: string; done: boolean }
  | { kind: "delete"; id: string };
export interface LoginEvent { status: "done" | "expired" | "cancelled" | "error"; user: GhUser | null; error: string | null }
export interface Blob { mime: string; data: string }
export interface SearchOptions { query: string; case_sensitive: boolean; only: string[] }
export interface SearchHit { path: string; line: number; column: number; text: string }
export interface Heading { level: number; title: string; line: number }

/** Calls the engine. A read-only project refuses here any command that would modify it (see lib/readonly.ts). */
/** Call of a Rust command; long Git operations are displayed in the "Git is working…" window (`lib/git-activity.ts`). */
const c = <T>(cmd: string, args?: Record<string, unknown>): Promise<T> =>
  refuses(cmd, args) ? Promise.reject(new Error(READ_ONLY)) : trackGit(cmd, () => announceTemplates(cmd, invoke<T>(cmd, args)));

/** Trash item coming from the project; `deleted`: seconds since 1970 (0: unknown). */
export interface Trashed { id: string; rel: string; deleted: number }

export const api = {
  appInfo: () => c<AppInfo>("app_info"),
  logEvent: (level: string, message: string) => c<void>("log_event", { level, message }).catch(() => {}),
  /** Folder or .typ file the computer asks to open (double-click); given only once. */
  openedPath: (dropped?: string) => c<Opened | null>("opened_path", { dropped }),
  projectFromFile: (parent: string, file: string) => c<string>("project_from_file", { parent, file }),
  /** Cover and date of each home page project, in the same order. */
  projectCards: (roots: string[]) => c<ProjectCard[]>("project_cards", { roots }),
  previewSave: (rootPath: string, main: string) => c<boolean>("preview_save", { rootPath, main }),
  previewCached: (rootPath: string, main: string) => c<CachedPreview | null>("preview_cached", { rootPath, main }),
  defaultProjectsDir: () => c<string>("default_projects_dir"),
  checkTypstUpdate: () => c<TypstUpdate>("check_typst_update"),
  getSettings: () => c<Settings>("get_settings"),
  /** Recent projects whose folder still exists. */
  recentList: () => c<string[]>("recent_list"),
  /** Removes projects from the recent ones, or records their new address. */
  recentChange: (changes: [string, string | null][]) => c<string[]>("recent_change", { changes }),
  saveSettings: (settings: Settings) => c<void>("save_settings", { settings }),
  snippetCatalog: (refresh: boolean) => c<{ items: CatalogItem[]; problems: string[] }>("snippet_catalog", { refresh }),
  getSnippets: () => c<Snippet[]>("get_snippets"),
  saveSnippets: (snippets: Snippet[]) => c<void>("save_snippets", { snippets }),

  createProject: (parent: string, name: string, lang?: string) => c<string>("create_project", { parent, name, lang }),
  openProject: (rootPath: string, remember = true) => c<string>("open_project", { rootPath, remember }),
  listTree: (rootPath: string) => c<Entry[]>("list_tree", { rootPath }),
  readText: (rootPath: string, rel: string) => c<string>("read_text", { rootPath, rel }),
  /** Typhiv's complete guide (PDF included in the program). */
  guidePdf: (lang: string) => c<Blob>("guide_pdf", { lang }),
  guideSave: (lang: string, path: string) => c<void>("guide_save", { lang, path }),
  readBlob: (rootPath: string, rel: string) => c<Blob>("read_blob", { rootPath, rel }),
  writeText: (rootPath: string, rel: string, content: string) => c<void>("write_text", { rootPath, rel, content }),
  createFile: (rootPath: string, rel: string, content: string) => c<void>("create_file", { rootPath, rel, content }),
  createDir: (rootPath: string, rel: string) => c<void>("create_dir", { rootPath, rel }),
  /** Deleted files of this project, still in the system trash. */
  /** The whole folder of a (closed) project to the system trash. */
  trashProject: (folder: string) => c<void>("trash_project", { folder }),
  /** Project folders deleted as a whole (`rel`: full path), still in the trash; `known`: projects of the home page. */
  trashProjects: (known: string[]) => c<Trashed[]>("trash_projects", { known }),
  trashProjectRestore: (id: string) => c<string>("trash_project_restore", { id }),
  trashProjectPurge: (id: string) => c<void>("trash_project_purge", { id }),
  trashLists: (roots: string[]) => c<Trashed[][]>("trash_lists", { roots }),
  trashRestore: (rootPath: string, id: string) => c<string>("trash_restore", { rootPath, id }),
  trashPurge: (rootPath: string, ids: string[]) => c<number>("trash_purge", { rootPath, ids }),
  /** To the system trash; `permanent`: permanent deletion (only if the trash refused). */
  deleteEntry: (rootPath: string, rel: string, permanent = false) => c<void>("delete_entry", { rootPath, rel, permanent }),
  openInSystem: (rootPath: string, rel: string) => c<void>("open_in_system", { rootPath, rel }),
  renameEntry: (rootPath: string, old: string, newPath: string) => c<string[]>("rename_entry", { rootPath, old, new: newPath }),
  /** Image or PDF replaced by `source`: same name, same folder (the extension follows the format). */
  replaceFile: (rootPath: string, rel: string, source: string, permanent = false) => c<{ path: string; changed: string[] }>("replace_file", { rootPath, rel, source, permanent }),
  importPaths: (rootPath: string, dest: string, sources: string[]) => c<string[]>("import_paths", { rootPath, dest, sources }),
  getMainFile: (rootPath: string) => c<string | null>("get_main_file", { rootPath }),
  mainChoices: (rootPath: string) => c<string[]>("main_choices", { rootPath }),
  setMainFile: (rootPath: string, rel: string) => c<void>("set_main_file", { rootPath, rel }),
  searchProject: (rootPath: string, options: SearchOptions) => c<SearchHit[]>("search_project", { rootPath, options }),
  replaceProject: (rootPath: string, options: SearchOptions, withText: string) =>
    c<[string, number][]>("replace_project", { rootPath, options, with: withText }),

  compile: (request: CompileRequest) => c<CompileOutput>("compile", { request }),
  /** To be called before a compilation requested by hand: a paused document (memory full) starts again. */
  compileRetry: (rootPath: string) => c<void>("compile_retry", { rootPath }),
  /** Trial compilation (AI changes not accepted yet): does not touch the preview. */
  checkCompile: (request: CompileRequest) => c<CompileOutput>("check_compile", { request }),
  noteSpots: (request: CompileRequest, first: number, last: number) => c<NoteSpots>("note_spots", { request, first, last }),
  /** In-memory trial of a note: "ok", "error" (does not compile), "moved" (a page changes, or the note lands elsewhere). */
  noteFits: (request: CompileRequest, changed: Record<string, string>, first: number, last: number, wanted: boolean) =>
    c<"ok" | "error" | "moved">("note_fits", { request, changed, first, last, wanted }),
  slidesRenew: (rootPath: string) => c<boolean>("slides_renew", { rootPath }),
  slidesHelper: (rootPath: string) => c<boolean>("slides_helper", { rootPath }),
  videoHelper: (rootPath: string) => c<boolean>("video_helper", { rootPath }),
  videoStatus: (rootPath: string, sources: string[]) => c<VideoStatus[]>("video_status", { rootPath, sources }),
  videoDecide: (rootPath: string, source: string, path: string, allow: boolean) => c<VideoStatus>("video_decide", { rootPath, source, path, allow }),
  videoLink: (rootPath: string, source: string, path: string) => c<VideoStatus>("video_link", { rootPath, source, path }),
  videoDescribe: (rootPath: string, text: string) => c<VideoPicked>("video_describe", { rootPath, text }),
  videoCopy: (rootPath: string, path: string) => c<string>("video_copy", { rootPath, path }),
  videoKeepOffline: (rootPath: string, source: string) => c<void>("video_keep_offline", { rootPath, source }),
  /** `source`: video of the document (consent checked); `picked`: file the user just chose. Returns the name of its internal address. */
  videoOpen: (rootPath: string, source: string | null, picked: string | null) => c<string>("video_open", { rootPath, source, picked }),
  videoClose: (id: string) => c<void>("video_close", { id }),
  /** File drawing a diagram (`schema-cycle` → `schema/cycle.typ`), written if it is not there. */
  schemasHelper: (rootPath: string, name: string) => c<{ file: string; added: boolean }>("schemas_helper", { rootPath, name }),
  chartsHelper: (rootPath: string) => c<boolean>("charts_helper", { rootPath }),
  chartPreview: (rootPath: string, code: string, csv: string) => c<{ svg: string; width: number; height: number }>("chart_preview", { rootPath, code, csv }),
  /** `zone`: only this part of the sheet, as in Excel ("A5:C40", "A:C", "5:40"). */
  tableRead: (file: string, sheet: string | null, lang: string, zone: string | null = null) => c<DataTable>("table_read", { file, sheet, zone, lang }),
  /** Small preview of a sheet, 1,000 rows at a time from row `from`. */
  tableGrid: (file: string, sheet: string | null, from: number, lang: string) => c<DataGrid>("table_grid", { file, sheet, from, lang }),
  /** Date and size of each file (null: not there). */
  tableStamps: (files: string[]) => c<(string | null)[]>("table_stamps", { files }),
  tablePaste: (text: string) => c<DataTable>("table_paste", { text }),
  accessCheck: (request: CompileRequest) => c<AccessReport>("access_check", { request }),
  refMap: (rootPath: string, main: string, overrides: Record<string, string>) => c<RefMap>("ref_map", { rootPath, main, overrides }),
  mergeInfo: (request: CompileRequest, file: string, sheet: string | null, pattern: string, lang: string) => c<MergeInfo>("merge_info", { request, file, sheet, pattern, lang }),
  mergeCompile: (request: CompileRequest, file: string, sheet: string | null, row: number, lang: string) => c<CompileOutput>("merge_compile", { request, file, sheet, row, lang }),
  mergeRun: ({ request, file, sheet, rows, parent, folder, pattern, lang }: { request: CompileRequest; file: string; sheet: string | null; rows: number[]; parent: string; folder: string; pattern: string; lang: string }) =>
    c<MergeReport>("merge_run", { request, file, sheet, rows, parent, folder, pattern, lang }),
  mergeStop: () => c<void>("merge_stop"),
  deckRead: (rootPath: string) => c<DeckView>("deck_read", { rootPath }),
  deckArrange: (rootPath: string, deck: DeckView, changes: DeckChange[], order: DeckSlot[], lang: string) => c<Rewrite[]>("deck_arrange", { rootPath, file: deck.file, text: deck.text, changes, order, makers: deck.makers, lang }),
  deckCut: (request: CompileRequest, page: number, lang: string) => c<Rewrite>("deck_cut", { request, page, lang }),
  themePlan: (request: CompileRequest, choice: ThemeChoice | null, lang: string) => c<Rewrite[]>("theme_plan", { request, choice, lang }),
  schemaPreview: (rootPath: string, code: string) => c<{ svg: string; width: number; height: number }>("schema_preview", { rootPath, code }),
  annotationsRead: (rootPath: string) => c<string | null>("annotations_read", { rootPath }),
  annotationsTidy: (rootPath: string) => c<boolean>("annotations_tidy", { rootPath }),
  annotationsWrite: (rootPath: string, json: string) => c<void>("annotations_write", { rootPath, json }),
  annotationPreview: (rootPath: string, code: string, width?: number, size?: number) => c<{ svg: string; width: number; height: number; pad?: number }>("annotation_preview", { rootPath, code, width: width ?? null, size: size ?? null }),
  renderPage: (rootPath: string, index: number, hash: string, widthPx: number) => c<RenderedPage | null>("render_page", { rootPath, index, hash, widthPx }),
  convertImport: (file: string, parent: string, name: string, clean: boolean, lang: string) => c<ImportReport>("convert_import", { file, parent, name, clean, lang }),
  convertExport: (request: CompileRequest, dest: string, kind: OfficeKind, slides: "exact" | "editable", notes: boolean, lang: string, model: string | null) => c<OfficeExport>("convert_export", { request, dest, kind, slides, notes, lang, model }),
  exportWeb: (request: CompileRequest, into: string | null, name: string, lang: string, texts: Record<string, string>) => c<WebExport>("export_web", { request, into, name, lang, texts }),
  exportPages: (request: CompileRequest, dest: string, format: "pdf" | "pdfa" | "pdfua" | "png" | "svg" | "handout" | "handout-notes", ppi: number) => c<string[]>("export_pages", { request, dest, format, ppi }),
  savePastedImage: (rootPath: string, rel: string, base64: string) => c<string>("save_pasted_image", { rootPath, rel, base64 }),
  scanComments: (rootPath: string, overrides?: Record<string, string>) => c<CommentItem[]>("scan_comments", { rootPath, overrides: overrides ?? null }),
  statusGet: (rootPath: string) => c<ProjectStatus | null>("status_get", { rootPath }),
  statusSet: (rootPath: string, state: ProjectState | "", by: string) => c<ProjectStatus | null>("status_set", { rootPath, state, by }),
  commonsStatus: (rootPath: string, refresh: boolean) => c<LinkedCommon[]>("commons_status", { rootPath, refresh }),
  commonsUse: (rootPath: string, org: string, sub: string | null, names: string[]) => c<string[]>("commons_use", { rootPath, org, sub, names }),
  commonsUpdate: (rootPath: string, paths: string[]) => c<LinkedCommon[]>("commons_update", { rootPath, paths }),
  commonsUnlink: (rootPath: string, path: string) => c<LinkedCommon[]>("commons_unlink", { rootPath, path }),
  suggestionsList: (rootPath: string) => c<Suggestion[]>("suggestions_list", { rootPath }),
  suggestionSave: (rootPath: string, suggestion: Suggestion) => c<void>("suggestion_save", { rootPath, suggestion }),
  suggestionDelete: (rootPath: string, id: string) => c<void>("suggestion_delete", { rootPath, id }),
  signatureHelp: (rootPath: string, file: string, text: string, pos: number) => c<Signature | null>("signature_help", { rootPath, file, text, pos }),
  hoverInfo: (rootPath: string, file: string, line: number, column: number) => c<[string, string] | null>("hover_info", { rootPath, file, line, column }),
  definitionAt: (rootPath: string, file: string, line: number, column: number) => c<JumpTarget | null>("definition_at", { rootPath, file, line, column }),
  formatTypst: (text: string) => c<string>("format_typst", { text }),
  renameSymbol: (rootPath: string, old: string, newName: string) => c<string[]>("rename_symbol", { rootPath, old, new: newName }),
  renameLabel: (rootPath: string, old: string, newName: string) => c<string[]>("rename_label", { rootPath, old, new: newName }),
  projectDuplicate: (rootPath: string, parent: string, name: string, withGit: boolean) => c<string>("project_duplicate", { rootPath, parent, name, withGit }),
  projectTemplateGet: (rootPath: string) => c<string | null>("project_template_get", { rootPath }),
  projectTemplateSet: (rootPath: string, name: string | null) => c<void>("project_template_set", { rootPath, name }),
  outlineDocument: (rootPath: string, main: string, overrides?: Record<string, string>) => c<DocHeading[]>("outline_document", { rootPath, main, overrides: overrides ?? null }),
  cleanComments: (rootPath: string, items: CommentItem[]) => c<number>("clean_comments", { rootPath, items }),
  exportCleanZip: (rootPath: string, dest: string, items: CommentItem[]) => c<number>("export_clean_zip", { rootPath, dest, items }),
  bibAnalyze: (rootPath: string) => c<RefReport>("bib_analyze", { rootPath }),
  citeStyles: () => c<CiteStyle[]>("cite_styles"),
  citeState: (rootPath: string, overrides: Record<string, string>) => c<CiteState>("cite_state", { rootPath, overrides }),
  citeChange: (rootPath: string, main: string, overrides: Record<string, string>, style: string) => c<TextEdit[]>("cite_change", { rootPath, main, overrides, style }),
  citePreview: (rootPath: string, style: string, lang: string) => c<{ svg: string; width: number; height: number }>("cite_preview", { rootPath, style, lang }),
  glossaryRead: (rootPath: string, overrides: Record<string, string>) => c<Glossary>("glossary_read", { rootPath, overrides }),
  glossaryEdit: (rootPath: string, overrides: Record<string, string>, file: string, name: string, action: "add" | "change" | "delete", word: GlossWord) =>
    c<TextEdit>("glossary_edit", { rootPath, overrides, file, name, action, word }),
  referencesInstall: (rootPath: string, lang: string) => c<string[]>("references_install", { rootPath, lang }),
  glossaryConnect: (rootPath: string, main: string, overrides: Record<string, string>) => c<TextEdit[]>("glossary_connect", { rootPath, main, overrides }),
  sourcesRead: (rootPath: string, overrides: Record<string, string>) => c<ListedSource[]>("sources_read", { rootPath, overrides }),
  sourcesEdit: (rootPath: string, overrides: Record<string, string>, file: string, action: "add" | "change" | "delete", source: BibSource) => c<TextEdit>("sources_edit", { rootPath, overrides, file, action, source }),
  sourcesRename: (rootPath: string, overrides: Record<string, string>, old: string, newKey: string) => c<TextEdit[]>("sources_rename", { rootPath, overrides, old, new: newKey }),
  sourcesParse: (text: string) => c<BibSource>("sources_parse", { text }),
  sourcesConnect: (rootPath: string, main: string, overrides: Record<string, string>, file: string) => c<TextEdit[]>("sources_connect", { rootPath, main, overrides, file }),
  bibAdd: (rootPath: string, file: string, entry: string) => c<string>("bib_add", { rootPath, file, entry }),
  bibDoi: (doi: string) => c<string>("bib_doi", { doi }),
  readExternalText: (path: string) => c<string>("read_external_text", { path }),
  writeExternalText: (dir: string, name: string, content: string) => c<void>("write_external_text", { dir, name, content }),
  spellZones: (text: string) => c<SpellZones>("spell_zones", { text }),
  updaterCheck: () => c<{ version: string; notes: string | null } | null>("updater_check"),
  updaterInstall: () => c<void>("updater_install"),
  templateList: () => c<TemplateInfo[]>("template_list"),
  templateRefresh: () => c<string[]>("template_refresh"),
  universeList: () => c<UniCatalog>("universe_list"),
  universeRefresh: () => c<number>("universe_refresh"),
  universeThumb: (name: string, version: string, large = false) => c<string>("universe_thumb", { name, version, large }),
  templateCreate: (id: string, parent: string, name: string, lang?: string) => c<string>("template_create", { id, parent, name, lang }),
  templateSave: (rootPath: string, name: string, description: string) => c<string>("template_save", { rootPath, name, description }),
  templateDelete: (id: string) => c<void>("template_delete", { id }),
  templateRename: (id: string, name: string, description: string) => c<string>("template_rename", { id, name, description }),
  templateDuplicate: (id: string) => c<string>("template_duplicate", { id }),
  templatePreview: (id: string) => c<string>("template_preview", { id }),
  templatePath: (id: string) => c<string>("template_path", { id }),
  templateTouch: (id: string) => c<void>("template_touch", { id }),
  prefetchPackages: (rootPath: string | null, popular: boolean) => c<PackageFetch[]>("prefetch_packages", { rootPath, popular }),
  grammarCheck: (text: string, lang: string, url: string | null) => c<GrammarMatch[]>("grammar_check", { text, lang, url }),
  logTail: (lines: number) => c<string>("log_tail", { lines }),
  backupNow: (rootPath: string) => c<Backup | null>("backup_now", { rootPath }),
  compareVersions: (request: CompileRequest, old: string, now: string) => c<VisualDiff>("compare_versions", { request, old, new: now }),
  comparedPage: (rootPath: string, old: boolean, page: number, widthPx: number) => c<RenderedPage | null>("compared_page", { rootPath, old, page, widthPx }),
  compareClose: () => c<void>("compare_close"),
  backupList: (rootPath: string) => c<Backup[]>("backup_list", { rootPath }),
  backupVersions: (rootPath: string, path: string) => c<FileVersion[]>("backup_versions", { rootPath, path }),
  backupRestore: (rootPath: string, id: string) => c<number>("backup_restore", { rootPath, id }),
  githubReceivedInvitations: () => c<ReceivedInvitation[]>("github_received_invitations"),
  /** Teams (GitHub organisations) inviting me that I have not joined yet. */
  githubOrgInvitations: () => c<{ org: string; role: string }[]>("github_org_invitations"),
  githubAnswerInvitation: (id: number, accept: boolean) => c<void>("github_answer_invitation", { id, accept }),
  claimsLoad: (rootPath: string) => c<Claims>("claims_load", { rootPath }),
  /** `keepOthers`: do not overwrite another person's claim (the current state is then returned as is). */
  claimsSet: (rootPath: string, path: string, claim: { who: string; since: string; login?: string } | null, author: string, keepOthers = false) => c<Claims>("claims_set", { rootPath, path, claim, author, keepOthers }),
  gitIncoming: (rootPath: string) => c<Commit[]>("git_incoming", { rootPath }).then(readable),
  zipExport: (rootPath: string, dest: string, withGit: boolean) => c<number>("zip_export", { rootPath, dest, withGit }),
  zipImport: (zipPath: string, dest: string) => c<number>("zip_import", { zipPath, dest }),
  listFonts: (rootPath: string) => c<[string, boolean][]>("list_fonts", { rootPath }),
  checkFiles: (rootPath: string) => c<FileIssue[]>("check_files", { rootPath }),
  reduceImages: (rootPath: string, minKb: number, maxPx: number, quality: number) => c<ReduceReport>("reduce_images", { rootPath, minKb, maxPx, quality }),
  exportPdf: (request: CompileRequest, dest: string) => c<number>("export_pdf", { request, dest }),
  /** `direct`: the place that draws what is seen, even inside a function (Alt + click). */
  previewClick: (rootPath: string, page: number, x: number, y: number, direct: boolean) => c<JumpTarget | null>("preview_click", { rootPath, page, x, y, direct }),
  previewLocate: (rootPath: string, file: string, line: number, column: number) =>
    c<JumpTarget | null>("preview_locate", { rootPath, file, line, column }),
  previewSearch: (rootPath: string, query: string, caseSensitive: boolean) =>
    c<PreviewHit[]>("preview_search", { rootPath, query, caseSensitive }),

  gitStatus: (rootPath: string) => c<GitStatus>("git_status", { rootPath }),
  gitInit: (rootPath: string) => c<void>("git_init", { rootPath }),
  gitStage: (rootPath: string, paths: string[]) => c<void>("git_stage", { rootPath, paths }),
  /** Returns the files left aside because GitHub would refuse them (over 100 MB). */
  gitStageAll: (rootPath: string) => c<string[]>("git_stage_all", { rootPath }),
  gitRepairPush: (rootPath: string) => c<{ files: string[]; versions: number }>("git_repair_push", { rootPath }),
  gitUnstage: (rootPath: string, paths: string[]) => c<void>("git_unstage", { rootPath, paths }),
  gitDiscard: (rootPath: string, path: string) => c<void>("git_discard", { rootPath, path }),
  gitCommit: (rootPath: string, subject: string, body: string) => c<string>("git_commit", { rootPath, subject, body }),
  /** `path`: only the versions that changed this file. */
  gitLog: (rootPath: string, limit: number, path?: string) => c<Commit[]>("git_log", { rootPath, limit, path }).then(readable),
  gitDiff: (rootPath: string, path: string, staged: boolean) => c<string>("git_diff", { rootPath, path, staged }),
  gitCreateTag: (rootPath: string, name: string, commit: string, message: string | null) =>
    c<void>("git_create_tag", { rootPath, name, commit, message }),
  gitDeleteTag: (rootPath: string, name: string) => c<void>("git_delete_tag", { rootPath, name }),
  /** Sends (or removes, `remove`) a tag on GitHub at once. */
  gitShareTag: (rootPath: string, name: string, remove: boolean) => c<void>("git_share_tag", { rootPath, name, remove }),
  gitRestoreVersion: (rootPath: string, commit: string, force: boolean) => c<void>("git_restore_version", { rootPath, commit, force }),
  gitChangedBetween: (rootPath: string, a: string, b: string) => c<{ status: string; path: string }[]>("git_changed_between", { rootPath, a, b }),
  gitFileAt: (rootPath: string, commit: string, path: string) => c<string>("git_file_at", { rootPath, commit, path }),
  gitSetIdentity: (rootPath: string, name: string, email: string) => c<void>("git_set_identity", { rootPath, name, email }),
  gitFetch: (rootPath: string) => c<void>("git_fetch", { rootPath }),
  /** `fetched`: `gitFetch` was just done, only merging the versions is left. */
  gitPull: (rootPath: string, fetched: boolean) => c<PullOutcome>("git_pull", { rootPath, fetched }),
  gitPush: (rootPath: string) => c<string>("git_push", { rootPath }),
  gitConflictSegments: (rootPath: string, path: string) => c<Segment[]>("git_conflict_segments", { rootPath, path }),
  gitResolveConflicts: (rootPath: string, path: string, choices: Choice[]) => c<void>("git_resolve_conflicts", { rootPath, path, choices }),
  gitResolveSide: (rootPath: string, path: string, ours: boolean) => c<void>("git_resolve_side", { rootPath, path, ours }),
  gitFinishMerge: (rootPath: string, message: string | null) => c<void>("git_finish_merge", { rootPath, message }),
  gitAbortMerge: (rootPath: string) => c<void>("git_abort_merge", { rootPath }),

  githubLoginStart: (extra: ExtraAccess | null = null) => c<DeviceCode>("github_login_start", { extra }),
  githubCanDelete: () => c<boolean>("github_can_delete"),
  aiKeySet: (provider: string, key: string) => c<void>("ai_key_set", { provider, key }),
  aiKeyStatus: (provider: string) => c<boolean>("ai_key_status", { provider }),
  /** Does the service accept the saved key? Nothing of the project is sent. */
  aiKeyCheck: (provider: string, kind: AiRequest["kind"], base: string | null) => c<"ok" | "bad" | "unknown">("ai_key_check", { provider, kind, base }),
  aiChat: (req: AiRequest) => c<string>("ai_chat", { req }),
  aiModels: (provider: string, kind: AiRequest["kind"], base: string | null) => c<string[]>("ai_models", { provider, kind, base }),
  aiPrompt: (req: AiRequest) => c<string>("ai_prompt", { req }),
  /** Starting instructions when the AI consults the project itself (see lib/ai-agent.ts), then one step of the loop. */
  aiAgentSystem: (req: AiRequest) => c<string>("ai_agent_system", { req }),
  aiAgentStep: (req: AiStepRequest) => c<AgentStep>("ai_agent_step", { req }),
  /** Typst documentation, offline. */
  /** A chapter of the "how to code in Typst" guide (src: typst_guide.rs). */
  typstGuide: (topic: string) => c<string>("typst_guide", { topic }),
  typstDocs: (query: string) => c<string | null>("typst_docs", { query }),
  /** Internet for the AI (ai_web.rs). `ask`: address to be accepted by the user first. */
  aiWebSearch: (query: string) => c<string>("ai_web_search", { query }),
  aiWebRead: (url: string, part: number, allowed: boolean) => c<{ ask: string | null; text: string }>("ai_web_read", { url, part, allowed }),
  /** Image of a page (PNG in base64) and number of pages; the preview is not touched. */
  proposalView: (request: CompileRequest, file: string, from: number, to: number, page: number | null, widthPx: number) => c<ProposalView>("proposal_view", { request, file, from, to, page, widthPx }),
  pageImage: (request: CompileRequest, page: number) => c<[string, number]>("page_image", { request, page }),
  /** Cuts the answer in progress (the connection to the service is closed). */
  /** Among these attachments, those that still exist. */
  aiFilesLeft: (files: string[]) => c<string[]>("ai_files_left", { files }),
  aiStop: (requestId: string) => c<boolean>("ai_stop", { requestId }),
  /** Image pasted into the question: stored outside the project, returns its path (to attach it). */
  fileDialog: (ask: DialogAsk) => c<string[] | null>("file_dialog", { ask }),
  aiSavePasted: (data: string, ext: string, name?: string) => c<string>("ai_save_pasted", { data, ext, name: name ?? null }),
  projectFunctions: (rootPath: string, unsaved: Record<string, string>) => c<FnDef[]>("project_functions", { rootPath, unsaved }),
  githubDeleteRepo: (fullName: string) => c<void>("github_delete_repo", { fullName }),
  gitMaintenance: (rootPath: string) => c<[number, number]>("git_maintenance", { rootPath }),
  gitRepoSize: (rootPath: string) => c<number>("git_repo_size", { rootPath }),
  gitCleanPreview: (rootPath: string) => c<string[]>("git_clean_preview", { rootPath }),
  gitCleanUntracked: (rootPath: string) => c<void>("git_clean_untracked", { rootPath }),
  gitRemoveRemote: (rootPath: string) => c<void>("git_remove_remote", { rootPath }),
  gitRemoveRepo: (rootPath: string) => c<void>("git_remove_repo", { rootPath }),
  githubLoginCancel: () => c<void>("github_login_cancel"),
  githubTokenLogin: (token: string) => c<GhUser>("github_token_login", { token }),
  githubUser: () => c<GhUser | null>("github_user"),
  /** Account saved on this computer, without network (immediate "signed in" display). */
  githubUserCached: () => c<GhUser | null>("github_user_cached"),
  githubLogout: (login?: string) => c<AccountsOut>("github_logout", { login: login ?? null }),
  githubAccounts: () => c<AccountsOut>("github_accounts"),
  githubSwitch: (login: string) => c<GhUser | null>("github_switch", { login }),
  /** `owner`: a team (GitHub organisation); absent = the personal account. `team`: a sub-team that gets write access. */
  githubPublish: (rootPath: string, name: string, isPrivate: boolean, description: string, owner?: string | null, team?: string | null) =>
    c<Published>("github_publish", { rootPath, name, private: isPrivate, description, owner: owner ?? null, team: team ?? null }),
  teamList: (refresh: boolean) => c<TeamsOut>("team_list", { refresh }),
  teamSubteam: (org: string, sub: string) => c<SubTeam>("team_subteam", { org, sub }),
  teamPeople: (org: string, refresh: boolean) => c<People>("team_people", { org, refresh }),
  teamCanManage: () => c<boolean>("team_can_manage"),
  teamAdmin: (org: string, op: OrgOp) => c<OrgDone>("team_admin", { org, op }),
  /** Templates of a team (`sub` null) or a sub-team; `refresh`: read them again on GitHub. */
  teamTemplates: (org: string, sub: string | null, refresh: boolean) => c<TemplateInfo[]>("team_templates", { org, sub, refresh }),
  /** Reads again those of all my teams (the list then arrives with templateList). */
  teamTemplatesRefresh: () => c<void>("team_templates_refresh"),
  /** `source`: "mine:x", a project's folder, or null (keep the files). */
  teamTemplateSave: (org: string, sub: string | null, id: string | null, name: string, description: string, source: string | null) =>
    c<TemplateInfo[]>("team_template_save", { org, sub, id, name, description, source }),
  teamTemplateRemove: (org: string, sub: string | null, id: string) => c<TemplateInfo[]>("team_template_remove", { org, sub, id }),
  /** Does the signed-in person manage these templates (administrator, or maintainer of the sub-team)? */
  teamTemplatesManager: (org: string, sub: string | null) => c<boolean>("team_templates_manager", { org, sub }),
  teamCommons: (org: string, sub: string | null, refresh: boolean) => c<CommonFile[]>("team_commons", { org, sub, refresh }),
  teamCommonsAdd: (org: string, sub: string | null, sources: string[]) => c<CommonFile[]>("team_commons_add", { org, sub, sources }),
  teamCommonsRemove: (org: string, sub: string | null, name: string) => c<CommonFile[]>("team_commons_remove", { org, sub, name }),
  /** Files of a team template to change in the editor: is started work waiting, open it, forget it. */
  teamTemplateStarted: (id: string) => c<boolean>("team_template_started", { id }),
  teamTemplateOpen: (id: string, resume: boolean) => c<string>("team_template_open", { id, resume }),
  teamTemplateForget: (id: string) => c<void>("team_template_forget", { id }),
  teamTemplateCopy: (id: string) => c<string>("team_template_copy", { id }),
  teamClone: (cloneUrl: string, name: string) => c<string>("team_clone", { cloneUrl, name }),
  /** `sub`: a sub-team (its GitHub identifier); `null` = the whole team. */
  teamReminder: (org: string, sub: string | null, op: ReminderOp) => c<Reminder[]>("team_reminder", { org, sub, op }),
  teamTopicNew: (org: string, sub: string | null, title: string, body: string) => c<Topic>("team_topic_new", { org, sub, title, body }),
  teamMessages: (org: string, sub: string | null, number: number, refresh: boolean) => c<Message[]>("team_messages", { org, sub, number, refresh }),
  teamReply: (org: string, sub: string | null, number: number, body: string) => c<ReplyOut>("team_reply", { org, sub, number, body }),
  teamTopicOpen: (org: string, sub: string | null, number: number, open: boolean) => c<Topic>("team_topic_open", { org, sub, number, open }),
  githubListRepos: () => c<Repo[]>("github_list_repos"),
  githubClone: (cloneUrl: string, parent: string) => c<string>("github_clone", { cloneUrl, parent }),
  githubRenameRepo: (fullName: string, name: string) => c<string>("github_rename_repo", { fullName, name }),
  githubBestAccount: (rootPath: string, prefer: string | null) => c<string | null>("github_best_account", { rootPath, prefer }),
  /** Renames or moves the folder; `repoName`: new name on GitHub at the same time. */
  /** Name of the project on GitHub ("owner/name"), `null` if it is not there; error if one is not an administrator. */
  projectRenameRight: (rootPath: string) => c<string | null>("project_rename_right", { rootPath }),
  projectRelocate: (rootPath: string, o: { parent?: string; name?: string; repoName?: string }) =>
    c<Relocated>("project_relocate", { rootPath, parent: o.parent ?? null, name: o.name ?? null, repoName: o.repoName ?? null }),
  githubRepoInfo: (rootPath: string) => c<RepoInfo | null>("github_repo_info", { rootPath }),
  githubSetVisibility: (rootPath: string, isPrivate: boolean) => c<boolean>("github_set_visibility", { rootPath, private: isPrivate }),
  githubCollaborators: (rootPath: string) => c<Collaborator[]>("github_collaborators", { rootPath }),
  githubInvite: (rootPath: string, username: string, role: string) => c<boolean>("github_invite", { rootPath, username, role }),
  githubRemoveCollaborator: (rootPath: string, username: string) => c<void>("github_remove_collaborator", { rootPath, username }),
  githubCancelInvitation: (rootPath: string, id: number) => c<void>("github_cancel_invitation", { rootPath, id }),
};

/** Rust errors arrive as text. */
export const errMsg = (e: unknown): string => (typeof e === "string" ? e : e instanceof Error ? e.message : JSON.stringify(e));
