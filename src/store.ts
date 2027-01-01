// The single state of the interface (zustand): open projects, texts being typed, settings, windows. Changed by src/actions/ only.
import { create } from "zustand";
import { api } from "./api";
import type { OutboxItem } from "./lib/outbox";
import type { News } from "./lib/whats-new";
import type { Fault, SpellLang } from "./lib/spell";
import type { CommonFile, LinkedCommon, ProjectStatus, Suggestion, AppInfo, Commit, Diag, Entry, ExtraAccess, TemplateInfo, GhUser, GitStatus, JumpChoice, People, PreviewHit, Segment, Settings, Snippet, TeamsOut, TypstUpdate } from "./api";

export type View = "both" | "code" | "preview";
export interface Notice {
  id: string;
  kind: "invitation" | "org-invitation" | "commits" | "claim" | "reminder" | "task-done" | "topic" | "mention";
  title: string;
  detail: string;
  time: string;
  /** GitHub invitation received */
  invitation?: { id: number; repo: string; clone_url: string };
  /** new versions or claim: folder concerned */
  root?: string;
  /** claim or comment aimed at you: file concerned */
  path?: string;
  /** comment aimed at you: line */
  line?: number;
  /** team reminder or discussion: team, sub-team (absent = the whole team), reminder */
  org?: string;
  sub?: string | null;
  reminderId?: string;
  /** review request: the team's project and file (absent = the whole document) */
  review?: { project: string; file: string | null };
  /** discussion: topic number and announced activity date */
  topic?: { number: number; updated: string };
}

export type Panel = "files" | "search" | "git" | "snippets" | "symbols" | "refs" | "comments" | "spell" | "outline" | "share" | "format" | "ai";
export type CompileMode = "main" | "current";

/** `url` is null as long as the page has not been drawn (it is only drawn when it becomes visible). */
export interface PageData {
  index: number; width: number; height: number; hash: string;
  url: string | null;
  /** "svg" (sharp at any zoom) or "png" (pages heavy with photos: image at the screen's resolution) */
  kind?: "svg" | "png";
  bytes?: number;
  /** width in pixels for which the "png" image was drawn */
  px?: number;
  /** Presenter notes; steps of a single slide (same `group`). */
  notes?: string;
  group?: number;
  noteAt?: import("./api").NotePlace;
  videos?: import("./api").VideoMark[];
  /** Step the preview does not show (the last step has everything). */
  folded?: boolean;
  /** The slide does not fit (see deck.rs). */
  full?: "overflow" | "small";
  /** Effects of this slide only (see deck_look.rs). */
  enter?: string;
  reveal?: string;
}

export type ChoiceDraft = { kind: "ours" | "theirs" | "both" } | { kind: "custom"; text: string };
export interface ConflictState {
  files: string[];
  current: string;
  segments: Segment[];
  binary: boolean;
  choices: (ChoiceDraft | null)[];
}

/** Review of the document by the AI: current part, remarks found, and those discarded because their passage was not found. */
export interface ReviewRun { state: "running" | "done" | "stopped" | "failed"; part: number; total: number; found: number; dropped: number; since: number; error?: string }

export interface Project {
  root: string;
  name: string;
  tree: Entry[];
  main: string | null;
  tabs: string[];
  active: string | null;
  buffers: Record<string, string>;
  saved: Record<string, string>;
  /** Incremented when the text of a file changes outside the editor (pull, restoration, replacement…) */
  rev: Record<string, number>;
  compileMode: CompileMode;
  /** `ms`: Typst's computation alone; `waited`: real duration of the last compilation, waiting included (the one displayed). */
  compile: { ok: boolean; busy: boolean; ms: number; waited: number; words: number; diagnostics: Diag[]; pages: PageData[]; done: boolean };
  git: GitStatus | null;
  log: Commit[];
  conflict: ConflictState | null;
  view: View;
  selectedDir: string;
  collapsed: string[];
}

export interface Toast {
  id: number; kind: "info" | "error" | "success"; text: string; details?: string; action?: { label: string; run: () => void };
  /** Stays displayed until it is closed (update offered, download in progress…). */
  sticky?: boolean;
}

export type Modal =
  | { type: "prompt"; title: string; label: string; initial: string; confirm: string; folders?: string[]; folder?: string; resolve: (v: string | null, folder?: string) => void }
  | { type: "confirm"; title: string; message: string; confirm: string; cancel?: string; danger: boolean; typed?: string; resolve: (v: boolean) => void }
  | { type: "choice"; title: string; message: string; options: ChoiceOption[]; resolve: (v: string | null) => void }
  /** Click in the preview: several possible places. */
  | { type: "places"; places: JumpChoice[]; resolve: (p: JumpChoice | null) => void }
  /** Choose a project file; `resolve("")`: "Import…", `null`: nothing. */
  | { type: "pick-file"; title: string; files: string[]; resolve: (v: string | null) => void }
  /** thenDelete: repository to delete right after signing in ("owner/name") */
  | { type: "login"; extra?: ExtraAccess; thenDelete?: string; /** go back to the page one comes from (trash), without opening "Manage Git" */ back?: boolean }
  /** Create a sub-team (`sub` absent) or edit it; `parent`: suggested parent. */
  | { type: "subteam"; org: string; sub?: string; parent?: string }
  /** Add a template to the team (`tpl` absent) or change this one. */
  | { type: "team-template"; org: string; sub: string | null; tpl?: TemplateInfo }
  /** pendingDelete: reopens the deletion confirmation of this repository (after the permission) */
  | { type: "git-manage"; pendingDelete?: string }
  | { type: "welcome-new"; tpl?: string; team?: string; sub?: string }
  | { type: "clone"; url?: string }
  | { type: "identity"; then?: () => void }
  | { type: "file-history"; root: string; path: string }
  | { type: "diff"; root: string; path: string; staged: boolean }
  | { type: "compare"; root: string; a: string; b: string }
  /** Pages of two versions face to face (`git:…`, `backup:…`, "": today). */
  | { type: "visual-diff"; root: string; a: string; b: string }
  | { type: "settings" }
  | { type: "tools"; root: string }
  | { type: "table-builder"; root: string; rows?: string[][] }
  | { type: "schema-picker"; root: string }
  | { type: "text-box"; root: string }
  | { type: "slide-sorter"; root: string }
  | { type: "theme-picker"; root: string }
  | { type: "chart-picker"; root: string }
  | { type: "linked-table"; root: string }
  | { type: "access"; root: string }
  | { type: "ref-map"; root: string }
  | { type: "cite-style"; root: string }
  | { type: "glossary"; root: string }
  | { type: "sources"; root: string; find?: string }
  | { type: "merge-run"; root: string }
  /** Convert a Word, PowerPoint, Excel, PDF or LaTeX document into a project. */
  | { type: "import-doc"; file: string }
  | { type: "export-office"; root: string }
  | { type: "math-builder"; root: string }
  | { type: "video-picker"; root: string }
  | { type: "ready"; root: string }
  | { type: "save-template"; root: string; /** also mark the folder as a template */ mark?: boolean }
  | { type: "help" }
  | { type: "guide" }
  | { type: "ai-reply"; text: string }
  | { type: "whats-new"; news: News[] }
  | { type: "my-templates" }
  | { type: "clean-comments"; root: string }
  /** Request a review; `file`: the file to review. */
  | { type: "ask-review"; root: string; file: string | null }
  | { type: "commons"; root: string }
  | { type: "suggest"; root: string; file: string; before: string; pre: string; post: string; line: number }
  | { type: "paste-image"; root: string; file: string; mime: string; base64: string; url: string; dims: { w: number; h: number } | null }
  | { type: "tag"; root: string; commit: string }
  | { type: "publish"; root: string; owner?: string; sub?: string }
  | { type: "discussion"; org: string; sub: string | null; number: number };

interface State {
  ready: boolean;
  info: AppInfo | null;
  typstUpdate: TypstUpdate | null;
  settings: Settings;
  snippets: Snippet[];
  /** Snippets specific to each project (.vscode/typst.code-snippets). */
  projectSnippets: Record<string, Snippet[]>;
  /** Spelling mistakes by file (key: folder + \0 + path). */
  faults: Record<string, Fault[]>;
  /** Incremented when the dictionary or the spelling settings change: starts the check again. */
  spellRev: number;
  /** Notifications (invitations received, new versions from collaborators). */
  /** Corrections suggested in review, by project. */
  suggestions: Record<string, Suggestion[]>;
  /** label of the open projects */
  status: Record<string, ProjectStatus | null>;
  /** Copies of the team's shared files, by project. */
  commons: Record<string, LinkedCommon[]>;
  /** Shared files, by team or sub-team (key: templatesKey). */
  teamCommons: Record<string, CommonFile[]>;
  /** Review of the document by the AI, in progress or just finished. */
  aiReview: Record<string, ReviewRun>;
  notices: Notice[];
  noticesOpen: boolean;
  /** Teams (GitHub organisations) of the signed-in account, with their projects and reminders; null = not read yet. */
  teams: TeamsOut | null;
  /** "Teams" page: open or not (above the folders, which stay loaded), and what is chosen there. */
  teamsPage: { open: boolean; org: string | null; sub: string | null };
  /** Shared templates, by team or sub-team (key: templatesKey). */
  teamTemplates: Record<string, TemplateInfo[]>;
  /** "My contacts" page open? (never at the same time as the "Teams" page) */
  contactsOpen: boolean;
  /** "Trash" page (home page, or open project a file of which was deleted). */
  trashOpen: boolean;
  /** Number of items of each open project still in the computer's trash. */
  trashCount: Record<string, number>;
  /** Increases when the home page covers must be read again. */
  coversRev: number;
  /** Read-only projects: folder → name of the project on GitHub (see actions/access.ts). */
  readOnly: Record<string, string>;
  /** Members of each organisation (key: its name in lower case). */
  teamPeople: Record<string, People>;
  /** Discussions already read (see lib/discussions.ts), kept on the computer for each account. */
  seenTopics: Record<string, string>;
  /** Team outbox (lib/outbox.ts): written offline, sent when the internet is back; kept for each account. */
  outbox: OutboxItem[];
  /** guided tour: index of the step, null = closed */
  tour: number | null;
  /** Correction menu open on an underlined word. */
  /** Rendering of a suggested change, shown beside it. */
  proposalPeek: { root: string; file: string; key: string; box: { left: number; right: number; top: number; bottom: number }; pinned: boolean } | null;
  spellMenu: { root: string; path: string; from: number; to: number; word: string; lang: SpellLang; x: number; y: number; grammar?: Fault["grammar"] } | null;
  /** Right-click on a selected passage: "Ask the AI" menu. */
  aiMenu: { root: string; file: string; text: string; line1: number; line2: number; x: number; y: number } | null;
  grammarFaults: Record<string, Fault[]>;
  /** Words of the project dictionary: folder → language → words. */
  projectWords: Record<string, Record<string, string[]>>;
  user: GhUser | null;
  /** GitHub accounts signed in on this computer (the active account is `user`). */
  accounts: GhUser[];
  projects: Record<string, Project>;
  panes: string[];
  focus: number;
  panel: Panel;
  sidebarOpen: boolean;
  problemsOpen: boolean;
  paletteOpen: boolean;
  /** "I am working on this file": folder → file → who and since when (shared through .typhive/claims.json). */
  /** Folder → template name if the project is marked "template". */
  templateOf: Record<string, string | null>;
  /** Start view displayed above the open folders (which stay loaded). */
  home: boolean;
  claims: Record<string, Record<string, { who: string; since: string; login?: string }>>;
  quickOpen: boolean;
  presenting: boolean;
  /** Open folder → personal template it represents (editing a template "in place"). */
  /** `team`: template of a team, shared only with "Save for the team". */
  templateEdit: Record<string, { id: string; name: string; team?: { org: string; sub: string | null; description: string } }>;
  /** Team templates being sent (key: templatesKey): their name. */
  templatesSending: Record<string, string[]>;
  theme: "dark" | "light";
  toasts: Toast[];
  modal: Modal | null;
  dropActive: boolean;
  online: boolean;
  /** Search results in the preview (rendered text), for the project `root`. */
  previewHits: { root: string; hits: PreviewHit[]; index: number };
}

export const useStore = create<State>(() => ({
  ready: false,
  info: null,
  typstUpdate: null,
  settings: { github_client_id: null, recent_projects: [], autosave: true, auto_sync_minutes: 0, prefs: {} },
  snippets: [],
  projectSnippets: {},
  faults: {},
  spellRev: 0,
  notices: [],
  noticesOpen: false,
  teams: null,
  teamsPage: { open: false, org: null, sub: null },
  teamTemplates: {},
  contactsOpen: false,
  trashOpen: false,
  trashCount: {},
  coversRev: 0,
  teamPeople: {},
  readOnly: {},
  seenTopics: {},
  outbox: [],
  tour: null,
  proposalPeek: null,
  spellMenu: null,
  aiMenu: null,
  suggestions: {},
  status: {},
  commons: {},
  teamCommons: {},
  aiReview: {},
  grammarFaults: {},
  projectWords: {},
  user: null,
  accounts: [],
  projects: {},
  panes: [],
  focus: 0,
  panel: "files",
  sidebarOpen: true,
  problemsOpen: false,
  paletteOpen: false,
  claims: {},
  templateOf: {},
  home: false,
  quickOpen: false,
  presenting: false,
  templateEdit: {},
  templatesSending: {},
  theme: (typeof localStorage !== "undefined" && localStorage.getItem("typhive-theme") === "light") ? "light" : "dark",
  toasts: [],
  modal: null,
  dropActive: false,
  online: typeof navigator === "undefined" ? true : navigator.onLine,
  previewHits: { root: "", hits: [], index: 0 },
}));

export const emptyProject = (root: string): Project => ({
  root,
  name: root.split(/[\\/]/).filter(Boolean).pop() ?? root,
  tree: [],
  main: null,
  tabs: [],
  active: null,
  buffers: {},
  saved: {},
  rev: {},
  compileMode: "main",
  compile: { ok: true, busy: false, ms: 0, waited: 0, words: 0, diagnostics: [], pages: [], done: false },
  git: null,
  log: [],
  conflict: null,
  view: "both",
  selectedDir: "",
  collapsed: [],
});

export const getProject = (root: string | undefined): Project | undefined => (root ? useStore.getState().projects[root] : undefined);

export function updateProject(root: string, patch: Partial<Project> | ((p: Project) => Partial<Project>)) {
  useStore.setState((s) => {
    const p = s.projects[root];
    if (!p) return s;
    const next = typeof patch === "function" ? patch(p) : patch;
    return { projects: { ...s.projects, [root]: { ...p, ...next } } };
  });
}

export const focusedRoot = (): string | undefined => {
  const s = useStore.getState();
  return s.panes[s.focus] ?? s.panes[0];
};

export const isDirty = (p: Project, path: string) => p.buffers[path] !== undefined && p.buffers[path] !== p.saved[path];
export const dirtyPaths = (p: Project) => Object.keys(p.buffers).filter((f) => isDirty(p, f));

let toastId = 1;
/** The core's error messages have the form "clear message \n--\n technical detail". */
export function toast(kind: Toast["kind"], raw: string, action?: Toast["action"], opts?: { sticky?: boolean }): number {
  const [text, ...rest] = raw.split("\n--\n");
  const details = rest.join("\n--\n") || undefined;
  // An authentication error directly offers to sign in again.
  if (kind === "error" && !action && /reconnectez-vous|ne vous reconna|pas connecté à GitHub|Dépôt introuvable/i.test(text)) {
    action = { label: "Se connecter", run: () => useStore.setState({ modal: { type: "login" } }) };
  }
  if (kind === "error") void api.logEvent("ERREUR", raw);
  const id = toastId++;
  const sticky = opts?.sticky === true;
  // At most 4 messages: the oldest leave, except those that must stay displayed.
  useStore.setState((s) => {
    const recent = new Set(s.toasts.slice(-3).map((x) => x.id));
    return { toasts: [...s.toasts.filter((x) => x.sticky || recent.has(x.id)), { id, kind, text, details, action, sticky }] };
  });
  if (!sticky) scheduleToast(id, TOAST_MS);
  return id;
}
/** Changes the text of a displayed message (progress of a download). */
export function setToastText(id: number, text: string) {
  useStore.setState((s) => ({ toasts: s.toasts.map((x) => (x.id === id ? { ...x, text } : x)) }));
}
/** Every message disappears on its own after 5 seconds (it stays in the log); hovering keeps it displayed. */
export const TOAST_MS = 5000;
const toastTimers = new Map<number, ReturnType<typeof setTimeout>>();
function scheduleToast(id: number, ms: number) {
  clearTimeout(toastTimers.get(id));
  toastTimers.set(id, setTimeout(() => dismissToast(id), ms));
}
export const holdToast = (id: number) => { clearTimeout(toastTimers.get(id)); toastTimers.delete(id); };
export const releaseToast = (id: number) => { if (!useStore.getState().toasts.find((x) => x.id === id)?.sticky) scheduleToast(id, 2000); };
export const dismissToast = (id: number) => {
  holdToast(id);
  useStore.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
};

export const askText = (o: { title: string; label: string; initial?: string; confirm?: string }) =>
  new Promise<string | null>((resolve) =>
    useStore.setState({ modal: { type: "prompt", title: o.title, label: o.label, initial: o.initial ?? "", confirm: o.confirm ?? "Valider", resolve } }),
  );

/** Like `askText`, plus the folder where to store ("" = project root). `folder`: the one offered at first. */
export const askNameIn = (o: { title: string; label: string; confirm: string; folders: string[]; folder: string }) =>
  new Promise<{ name: string; dir: string } | null>((resolve) =>
    useStore.setState({ modal: { type: "prompt", initial: "", ...o, resolve: (v, dir) => resolve(v === null ? null : { name: v, dir: dir ?? o.folder }) } }),
  );

export interface ChoiceOption { id: string; label: string; kind?: "primary" | "plain" | "ghost" | "danger" }

/** Question with several answers. `null` if the window is closed without choosing (Esc, click outside). */
export const askChoice = (o: { title: string; message: string; options: ChoiceOption[] }) =>
  new Promise<string | null>((resolve) => useStore.setState({ modal: { type: "choice", ...o, resolve } }));

export const askPlace = (places: JumpChoice[]) =>
  new Promise<JumpChoice | null>((resolve) => useStore.setState({ modal: { type: "places", places, resolve } }));

export const askFile = (o: { title: string; files: string[] }) =>
  new Promise<string | null>((resolve) => useStore.setState({ modal: { type: "pick-file", ...o, resolve } }));

/** `typed`: the button is only enabled once this text has been copied (deleting a whole project). */
export const askConfirm =(o: { title: string; message: string; confirm?: string; cancel?: string; danger?: boolean; typed?: string }) =>
  new Promise<boolean>((resolve) =>
    useStore.setState({ modal: { type: "confirm", title: o.title, message: o.message, confirm: o.confirm ?? "Confirmer", cancel: o.cancel, danger: o.danger ?? false, typed: o.typed, resolve } }),
  );

/** Closes the open window by answering "cancel" to a pending question (otherwise the waiting action would stay stuck). */
export function dismissModal() {
  const m = useStore.getState().modal;
  useStore.setState({ modal: null });
  if (m?.type === "confirm") m.resolve(false);
  else if (m?.type === "prompt" || m?.type === "choice" || m?.type === "places") m.resolve(null);
}
