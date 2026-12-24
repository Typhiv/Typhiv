import { create } from "zustand";
import { api } from "./api";
import type { OutboxItem } from "./lib/outbox";
import type { News } from "./lib/whats-new";
import type { Fault, SpellLang } from "./lib/spell";
import type { CommonFile, LinkedCommon, ProgressStep, Suggestion, AppInfo, Commit, Diag, Entry, ExtraAccess, TemplateInfo, GhUser, GitStatus, JumpChoice, People, PreviewHit, Segment, Settings, Snippet, TeamsOut, TypstUpdate } from "./api";

export type View = "both" | "code" | "preview";
export interface Notice {
  id: string;
  kind: "invitation" | "org-invitation" | "commits" | "claim" | "reminder" | "task-done" | "topic" | "mention";
  title: string;
  detail: string;
  time: string;
  /** invitation GitHub reçue */
  invitation?: { id: number; repo: string; clone_url: string };
  /** nouvelles versions ou réservation : dossier concerné */
  root?: string;
  /** réservation ou commentaire qui vous vise : fichier concerné */
  path?: string;
  /** commentaire qui vous vise : ligne */
  line?: number;
  /** rappel ou discussion d'équipe : équipe, sous-équipe (absente = toute l'équipe), rappel */
  org?: string;
  sub?: string | null;
  reminderId?: string;
  /** demande de relecture : projet de l'équipe et fichier (absent = tout le document) */
  review?: { project: string; file: string | null };
  /** discussion : numéro du sujet et date d'activité annoncée */
  topic?: { number: number; updated: string };
}

export type Panel = "files" | "search" | "git" | "snippets" | "symbols" | "refs" | "comments" | "spell" | "outline" | "share" | "format" | "ai";
export type CompileMode = "main" | "current";

/** `url` est nul tant que la page n'a pas été dessinée (elle ne l'est que lorsqu'elle devient visible). */
export interface PageData {
  index: number; width: number; height: number; hash: string;
  url: string | null;
  /** "svg" (net à tout zoom) ou "png" (pages lourdes en photos : image à la résolution de l'écran) */
  kind?: "svg" | "png";
  bytes?: number;
  /** largeur en pixels pour laquelle l'image « png » a été dessinée */
  px?: number;
  /** Notes du présentateur ; étapes d'une même diapositive (même `group`). */
  notes?: string;
  group?: number;
  noteAt?: import("./api").NotePlace;
  videos?: import("./api").VideoMark[];
}

export type ChoiceDraft = { kind: "ours" | "theirs" | "both" } | { kind: "custom"; text: string };
export interface ConflictState {
  files: string[];
  current: string;
  segments: Segment[];
  binary: boolean;
  choices: (ChoiceDraft | null)[];
}

/** Relecture du document par l'IA : partie en cours, remarques trouvées, et celles écartées car leur passage est introuvable. */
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
  /** Incrémenté quand le texte d'un fichier change hors de l'éditeur (pull, restauration, remplacement…) */
  rev: Record<string, number>;
  compileMode: CompileMode;
  /** `ms` : calcul de Typst seul ; `waited` : durée réelle de la dernière compilation, attente comprise (celle affichée). */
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
  /** Reste affiché jusqu'à ce qu'on le ferme (mise à jour proposée, téléchargement en cours…). */
  sticky?: boolean;
}

export type Modal =
  | { type: "prompt"; title: string; label: string; initial: string; confirm: string; folders?: string[]; folder?: string; resolve: (v: string | null, folder?: string) => void }
  | { type: "confirm"; title: string; message: string; confirm: string; cancel?: string; danger: boolean; typed?: string; resolve: (v: boolean) => void }
  | { type: "choice"; title: string; message: string; options: ChoiceOption[]; resolve: (v: string | null) => void }
  /** Clic dans l'aperçu : plusieurs endroits possibles. */
  | { type: "places"; places: JumpChoice[]; resolve: (p: JumpChoice | null) => void }
  /** Choisir un fichier du projet ; `resolve("")` : « Importer… », `null` : rien. */
  | { type: "pick-file"; title: string; files: string[]; resolve: (v: string | null) => void }
  /** thenDelete : dépôt à supprimer juste après la connexion (« owner/nom ») */
  | { type: "login"; extra?: ExtraAccess; thenDelete?: string; /** revenir à la page d'où l'on vient (corbeille), sans ouvrir « Gérer Git » */ back?: boolean }
  /** Créer une sous-équipe (`sub` absent) ou la modifier ; `parent` : contenante proposée. */
  | { type: "subteam"; org: string; sub?: string; parent?: string }
  /** Ajouter un modèle à l'équipe (`tpl` absent) ou changer celui-ci. */
  | { type: "team-template"; org: string; sub: string | null; tpl?: TemplateInfo }
  /** pendingDelete : rouvre la confirmation de suppression de ce dépôt (après l’autorisation) */
  | { type: "git-manage"; pendingDelete?: string }
  | { type: "welcome-new"; tpl?: string; team?: string; sub?: string }
  | { type: "clone"; url?: string }
  | { type: "identity"; then?: () => void }
  | { type: "file-history"; root: string; path: string }
  | { type: "diff"; root: string; path: string; staged: boolean }
  | { type: "compare"; root: string; a: string; b: string }
  | { type: "settings" }
  | { type: "tools"; root: string }
  | { type: "table-builder"; root: string; rows?: string[][] }
  | { type: "schema-picker"; root: string }
  | { type: "math-builder"; root: string }
  | { type: "video-picker"; root: string }
  | { type: "ready"; root: string }
  | { type: "save-template"; root: string; /** marquer aussi le dossier comme modèle */ mark?: boolean }
  | { type: "help" }
  | { type: "guide" }
  | { type: "ai-reply"; text: string }
  | { type: "whats-new"; news: News[] }
  | { type: "my-templates" }
  | { type: "clean-comments"; root: string }
  /** Avancement des chapitres ; `file` : celui à montrer. */
  | { type: "progress"; root: string; file?: string }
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
  /** Snippets propres à chaque projet (.vscode/typst.code-snippets). */
  projectSnippets: Record<string, Snippet[]>;
  /** Fautes d'orthographe par fichier (clé : dossier + \0 + chemin). */
  faults: Record<string, Fault[]>;
  /** Incrémenté quand le dictionnaire ou les réglages d'orthographe changent : relance la vérification. */
  spellRev: number;
  /** Notifications (invitations reçues, nouvelles versions de collaborateurs). */
  /** Corrections proposées à la relecture, par projet. */
  suggestions: Record<string, Suggestion[]>;
  /** Avancement des chapitres suivis, et copies de fichiers communs de l'équipe, par projet. */
  progress: Record<string, ProgressStep[]>;
  commons: Record<string, LinkedCommon[]>;
  /** Fichiers communs, par équipe ou sous-équipe (clé : templatesKey). */
  teamCommons: Record<string, CommonFile[]>;
  /** Relecture du document par l'IA, en cours ou qui vient de finir. */
  aiReview: Record<string, ReviewRun>;
  notices: Notice[];
  noticesOpen: boolean;
  /** Équipes (organisations GitHub) du compte connecté, avec leurs projets et leurs rappels ; null = pas encore lues. */
  teams: TeamsOut | null;
  /** Page « Équipes » : ouverte ou non (par-dessus les dossiers, qui restent chargés), et ce qui y est choisi. */
  teamsPage: { open: boolean; org: string | null; sub: string | null };
  /** Modèles partagés, par équipe ou sous-équipe (clé : templatesKey). */
  teamTemplates: Record<string, TemplateInfo[]>;
  /** Page « Mes contacts » ouverte ? (jamais en même temps que la page « Équipes ») */
  contactsOpen: boolean;
  /** Page « Corbeille » (accueil, ou projet ouvert dont un fichier a été supprimé). */
  trashOpen: boolean;
  /** Nombre d'éléments de chaque projet ouvert encore dans la corbeille de l'ordinateur. */
  trashCount: Record<string, number>;
  /** Augmente quand les couvertures de l'accueil sont à relire. */
  coversRev: number;
  /** Projets en lecture seule : dossier → nom du projet sur GitHub (voir actions/access.ts). */
  readOnly: Record<string, string>;
  /** Membres de chaque organisation (clé : son nom en minuscules). */
  teamPeople: Record<string, People>;
  /** Discussions déjà lues (voir lib/discussions.ts), gardées sur l'ordinateur pour chaque compte. */
  seenTopics: Record<string, string>;
  /** Boîte d'envoi de l'équipe (lib/outbox.ts) : écrit hors ligne, envoyé au retour d'internet ; gardée pour chaque compte. */
  outbox: OutboxItem[];
  /** visite guidée : index de l'étape, null = fermée */
  tour: number | null;
  /** Menu de correction ouvert sur un mot souligné. */
  spellMenu: { root: string; path: string; from: number; to: number; word: string; lang: SpellLang; x: number; y: number; grammar?: Fault["grammar"] } | null;
  /** Clic droit sur un passage sélectionné : menu « Demander à l'IA ». */
  aiMenu: { root: string; file: string; text: string; line1: number; line2: number; x: number; y: number } | null;
  grammarFaults: Record<string, Fault[]>;
  /** Mots du dictionnaire du projet : dossier → langue → mots. */
  projectWords: Record<string, Record<string, string[]>>;
  user: GhUser | null;
  /** Comptes GitHub connectés sur cet ordinateur (le compte actif est `user`). */
  accounts: GhUser[];
  projects: Record<string, Project>;
  panes: string[];
  focus: number;
  panel: Panel;
  sidebarOpen: boolean;
  problemsOpen: boolean;
  paletteOpen: boolean;
  /** « Je travaille sur ce fichier » : dossier → fichier → qui et depuis quand (partagé via .typhive/claims.json). */
  /** Dossier → nom du modèle si le projet est marqué « modèle ». */
  templateOf: Record<string, string | null>;
  /** Vue de démarrage affichée par-dessus les dossiers ouverts (qui restent chargés). */
  home: boolean;
  claims: Record<string, Record<string, { who: string; since: string; login?: string }>>;
  quickOpen: boolean;
  presenting: boolean;
  /** Dossier ouvert → modèle personnel qu'il représente (édition d'un modèle « sur place »). */
  /** `team` : modèle d'une équipe, partagé seulement avec « Enregistrer pour l'équipe ». */
  templateEdit: Record<string, { id: string; name: string; team?: { org: string; sub: string | null; description: string } }>;
  /** Modèles d'équipe en cours d'envoi (clé : templatesKey) : leur nom. */
  templatesSending: Record<string, string[]>;
  theme: "dark" | "light";
  toasts: Toast[];
  modal: Modal | null;
  dropActive: boolean;
  online: boolean;
  /** Résultats de la recherche dans l'aperçu (texte rendu), pour le projet `root`. */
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
  spellMenu: null,
  aiMenu: null,
  suggestions: {},
  progress: {},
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
/** Les messages d'erreur du cœur ont la forme « message clair \n--\n détail technique ». */
export function toast(kind: Toast["kind"], raw: string, action?: Toast["action"], opts?: { sticky?: boolean }): number {
  const [text, ...rest] = raw.split("\n--\n");
  const details = rest.join("\n--\n") || undefined;
  // Une erreur d'identification propose directement de se reconnecter.
  if (kind === "error" && !action && /reconnectez-vous|ne vous reconna|pas connecté à GitHub|Dépôt introuvable/i.test(text)) {
    action = { label: "Se connecter", run: () => useStore.setState({ modal: { type: "login" } }) };
  }
  if (kind === "error") void api.logEvent("ERREUR", raw);
  const id = toastId++;
  const sticky = opts?.sticky === true;
  // Au plus 4 messages : les plus anciens partent, sauf ceux qui doivent rester affichés.
  useStore.setState((s) => {
    const recent = new Set(s.toasts.slice(-3).map((x) => x.id));
    return { toasts: [...s.toasts.filter((x) => x.sticky || recent.has(x.id)), { id, kind, text, details, action, sticky }] };
  });
  if (!sticky) scheduleToast(id, TOAST_MS);
  return id;
}
/** Change le texte d'un message affiché (avancement d'un téléchargement). */
export function setToastText(id: number, text: string) {
  useStore.setState((s) => ({ toasts: s.toasts.map((x) => (x.id === id ? { ...x, text } : x)) }));
}
/** Tout message disparaît seul après 5 secondes (il reste dans le journal) ; le survol le garde affiché. */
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

/** Comme `askText`, avec en plus le dossier où ranger (« » = racine du projet). `folder` : celui proposé au départ. */
export const askNameIn = (o: { title: string; label: string; confirm: string; folders: string[]; folder: string }) =>
  new Promise<{ name: string; dir: string } | null>((resolve) =>
    useStore.setState({ modal: { type: "prompt", initial: "", ...o, resolve: (v, dir) => resolve(v === null ? null : { name: v, dir: dir ?? o.folder }) } }),
  );

export interface ChoiceOption { id: string; label: string; kind?: "primary" | "plain" | "ghost" | "danger" }

/** Question à plusieurs réponses. `null` si la fenêtre est fermée sans choisir (Échap, clic à côté). */
export const askChoice = (o: { title: string; message: string; options: ChoiceOption[] }) =>
  new Promise<string | null>((resolve) => useStore.setState({ modal: { type: "choice", ...o, resolve } }));

export const askPlace = (places: JumpChoice[]) =>
  new Promise<JumpChoice | null>((resolve) => useStore.setState({ modal: { type: "places", places, resolve } }));

export const askFile = (o: { title: string; files: string[] }) =>
  new Promise<string | null>((resolve) => useStore.setState({ modal: { type: "pick-file", ...o, resolve } }));

/** `typed` : le bouton ne s'active qu'une fois ce texte recopié (supprimer un projet entier). */
export const askConfirm =(o: { title: string; message: string; confirm?: string; cancel?: string; danger?: boolean; typed?: string }) =>
  new Promise<boolean>((resolve) =>
    useStore.setState({ modal: { type: "confirm", title: o.title, message: o.message, confirm: o.confirm ?? "Confirmer", cancel: o.cancel, danger: o.danger ?? false, typed: o.typed, resolve } }),
  );

/** Ferme la fenêtre ouverte en répondant « annuler » à une question en attente (sinon l'action qui attend resterait bloquée). */
export function dismissModal() {
  const m = useStore.getState().modal;
  useStore.setState({ modal: null });
  if (m?.type === "confirm") m.resolve(false);
  else if (m?.type === "prompt" || m?.type === "choice" || m?.type === "places") m.resolve(null);
}
