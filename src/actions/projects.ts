// Projects: open, close (with the questions about pushing), duplicate, zip archives, templates.
// (Part of src/actions.ts: components always import from "../actions".)
import { askKeepAnnotations, forgetAnnotations } from "./annotations";
import { open as openDialog, save as saveDialog } from "../lib/dialog";
import { pathKey } from "../lib/pinned";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { api, errMsg } from "../api";
import { editors, previews } from "../lib/bridge";
import { basename, dirname } from "../lib/tree";
import { loadSession, restorable } from "../lib/session";
import { accountToSwitchTo } from "../lib/accounts";
import { currentLang, t } from "../i18n";
import { leaveQuestion } from "../lib/leave";
import { loadProjectWords } from "../spell-actions";
import { askChoice, askConfirm, askText, emptyProject, getProject, toast, updateProject, useStore } from "../store";
import { guard, isLocalMode, refreshRecent } from "./base";
import { clashesAnswered, followDisk, touched } from "./disk";
import { countTrash, saveAll, saveBeforeClosing, openFile, setActive } from "./files";
import { followData } from "./follow-data";
import { holdCompile, keepPreviewNow, requestCompile, releaseUrl, near, showKeptPreview } from "./compile";
import { refreshGit } from "./git";
import { syncNow } from "./auto";
import { chooseAccount, switchAccount } from "./github";
import { loadClaims } from "./claims";
import { checkMentions } from "./mentions";
import { loadSuggestions } from "./suggestions";
import { checkCommons, loadStatus } from "./team-work";
import { checkAccess, restoreAccess } from "./access";
import { isReadOnly } from "../lib/readonly";
import { loadProjectSnippets } from "./snippets";

// ───────────────────────── projects ─────────────────────────

export async function openProjectAt(root: string, pane?: number, opts?: { remember?: boolean }) {
  const main = await guard(() => api.openProject(root, opts?.remember !== false));
  if (main === undefined) { void refreshRecent(); return; } // folder deleted in the meantime: it leaves the list
  useStore.setState((s) => ({ home: false, contactsOpen: false, trashOpen: false, teamsPage: { ...s.teamsPage, open: false } }));
  void loadProjectSnippets(root);
  void loadProjectWords(root);
  {
    // This project has its GitHub account: we switch to it automatically.
    const st = useStore.getState();
    const target = accountToSwitchTo(st.settings.prefs, root, st.user?.login ?? null, st.accounts.map((a) => a.login));
    if (target) await switchAccount(target, true);
  }
  const s = useStore.getState();
  const existing = s.panes.indexOf(root);
  if (existing >= 0) {
    useStore.setState({ focus: existing });
    return;
  }
  const target = pane ?? (s.panes.length === 0 ? 0 : s.focus);
  const panes = [...s.panes];
  const replaced = panes[target];
  // The replaced project closes: its annotations not kept yet are offered first (before, they were lost).
  if (replaced && replaced !== root && !panes.some((p, i) => i !== target && p === replaced) && !(await askKeepAnnotations(replaced))) return;
  if (replaced && replaced !== root && !(await saveAll(replaced))) {
    const go = await askConfirm({ title: "Fichiers non enregistrés", message: "Certaines modifications de ce dossier n'ont pas pu être enregistrées. Fermer quand même ?", confirm: "Fermer quand même", danger: true });
    if (!go) return;
  }
  restoreAccess(root); // before opening the files: a read-only project is so from the first second
  panes[target] = root;
  useStore.setState((st) => ({
    panes,
    focus: target,
    projects: { ...st.projects, [root]: { ...emptyProject(root), main: main || null } },
  }));
  if (replaced && replaced !== root && !panes.includes(replaced)) disposeProject(replaced);
  // Before the first reading: an earlier `diapo.typ` that nobody edited loses the title at each step (seen on 31 Dec 2026).
  if (!isReadOnly(root)) await api.slidesRenew(root).catch(() => false);
  await holdCompile(root, async () => { await refreshTree(root); });
  const p = getProject(root);
  if (p) {
    // All folders closed: a large project stays readable.
    updateProject(root, { collapsed: p.tree.filter((e) => e.is_dir).map((e) => e.path) });
    // We find again what was open last time in this folder.
    const saved = loadSession(root);
    const mem = saved ? restorable(saved, new Set(p.tree.map((e) => e.path))) : null;
    if (mem) updateProject(root, { compileMode: mem.compileMode, view: mem.view });
    const toOpen = mem && mem.tabs.length ? mem.tabs : p.main ? [p.main] : [];
    void showKeptPreview(root);
    await holdCompile(root, async () => {
      for (const f of toOpen) await openFile(root, f);
      if (mem?.active) setActive(root, mem.active);
    });
    requestCompile(root, true);
  }
  void refreshGit(root);
  void countTrash(root);
  void loadClaims(root);
  void checkMentions(root); // "// @you : …" comments that arrived since last time
  void loadSuggestions(root);
  void loadStatus(root);
  void loadTemplateFlag(root);
  void chooseAccount(root).then(() => checkAccess(root)).then(() => checkCommons(root)); // first the right account, then its permissions
  api.getSettings().then((settings) => useStore.setState({ settings })).catch(() => {});
}

function disposeProject(root: string) {
  const p = getProject(root);
  p?.compile.pages.forEach((pg) => releaseUrl(pg.url));
  void keepPreviewNow(root).then(() => useStore.setState((s) => ({ coversRev: s.coversRev + 1 })));
  near.delete(root);
  forgetAnnotations(root);
  delete editors[root];
  delete previews[root];
  useStore.setState((s) => {
    const projects = { ...s.projects };
    delete projects[root];
    return { projects };
  });
}

export async function pickAndOpenProject(pane?: number) {
  const dir = await openDialog({ directory: true, multiple: false, title: t("Ouvrir un dossier de projet") });
  if (typeof dir === "string") await openProjectAt(dir, pane);
}

export async function createProjectNamed(parent: string, name: string) {
  const root = await guard(() => api.createProject(parent, name, currentLang()));
  if (root) await openProjectAt(root);
  return root;
}

export async function createFromTemplate(id: string, parent: string, name: string) {
  const root = await guard(() => api.templateCreate(id, parent, name, currentLang()));
  if (root) await openProjectAt(root);
  return root;
}

export async function saveAsTemplate(root: string, name: string, description: string): Promise<boolean> {
  if (!(await saveAll(root))) { toast("error", "Certains fichiers n'ont pas pu être enregistrés."); return false; }
  try {
    await api.templateSave(root, name, description);
    toast("success", `Modèle « ${name} » enregistré : il apparaît dans « Nouveau projet »`);
    return true;
  } catch (e) { toast("error", errMsg(e)); return false; }
}

/** Opens a personal template in the editor, in place: what is saved modifies the template. */
export async function editTemplate(id: string, name: string) {
  const path = await guard(() => api.templatePath(id));
  if (!path) return;
  useStore.setState((s) => ({ templateEdit: { ...s.templateEdit, [path]: { id, name } }, modal: null }));
  await openProjectAt(path, undefined, { remember: false });
}

/** "Save" in the banner of a template being edited: saves the files then closes the template. */
export async function finishTemplateEdit(root: string) {
  const e = useStore.getState().templateEdit[root];
  if (!e) return;
  if (!(await saveAll(root))) return toast("error", "Certaines modifications n'ont pas pu être enregistrées : le modèle reste ouvert.");
  const i = useStore.getState().panes.indexOf(root);
  if (i >= 0) closePane(i); // closePane updates the template's preview
  toast("success", `Modèle « ${e.name} » enregistré`);
}

export function closePane(index: number) {
  const s = useStore.getState();
  const root = s.panes[index];
  const editing = root ? s.templateEdit[root] : undefined;
  if (root && editing && !s.panes.some((p, i) => i !== index && p === root)) {
    // The template was modified in place: its saved preview is no longer up to date.
    useStore.setState((st) => { const t = { ...st.templateEdit }; delete t[root]; return { templateEdit: t }; });
    if (!editing.team) void api.templateTouch(editing.id).catch(() => {});
  }
  const panes = s.panes.filter((_, i) => i !== index);
  useStore.setState({ panes, focus: Math.max(0, Math.min(s.focus, panes.length - 1)) });
  if (root && !panes.includes(root)) {
    void saveBeforeClosing(root); // the text is taken before the project leaves memory
    disposeProject(root);
  }
}

/**
 * "Close this folder" (pane menu): saves first; if the disk refuses, we ask before closing.
 * Returns `false` if the user keeps the folder open.
 */
export async function closeFolder(index: number): Promise<boolean> {
  const root = useStore.getState().panes[index];
  if (!root) return true;
  if (!(await askKeepAnnotations(root))) return false;
  if (!(await saveAll(root))) {
    const go = await askConfirm({ title: "Fichiers non enregistrés", message: "Certaines modifications de ce dossier n'ont pas pu être enregistrées. Fermer quand même ?", confirm: "Fermer quand même", danger: true });
    if (!go) return false;
  }
  const i = useStore.getState().panes.indexOf(root);
  if (i >= 0) closePane(i);
  if (!useStore.getState().panes.length) backToTeam([root]);
  return true;
}

/** Readable date for a version title ("4 décembre 2026, 10:41"). */
const versionDate = () => new Date().toLocaleString(currentLang(), { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });


/**
 * Before closing a project: everything is saved to disk, then we offer to save a version and
 * push it to GitHub (or keep it for later offline). Returns `false` if the user wants to stay.
 */
export async function leaveProject(root: string): Promise<boolean> {
  return (await leaveProjectDetailed(root, true)) !== "stay";
}

/**
 * stay: the user stays; answered: they answered a question (push, version, unsaved files);
 * clean: nothing pending (and `askWhenClean` false: no question asked).
 */
export async function leaveProjectDetailed(root: string, askWhenClean: boolean): Promise<"stay" | "answered" | "clean"> {
  const r = await leaveSteps(root, askWhenClean);
  return r === false ? "stay" : r;
}

/** Maximum wait before asking the question: a stuck engine must not prevent leaving. */
export const LEAVE_WAIT_MS = 8000;
const orAfter = <T>(p: Promise<T>, otherwise: T): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<T>((r) => { timer = setTimeout(() => r(otherwise), LEAVE_WAIT_MS); })]).finally(() => clearTimeout(timer));
};

async function leaveSteps(root: string, askWhenClean: boolean): Promise<false | "answered" | "clean"> {
  const name = getProject(root)?.name ?? root;
  let forced = false;
  // File also modified outside Typhiv: we wait for the answer (which version to keep), then save.
  if (!(await orAfter(saveAll(root), false)) && !((await clashesAnswered(root)) && (await orAfter(saveAll(root), false)))) {
    const go = await askConfirm({ title: "Fichiers non enregistrés", message: "Certaines modifications n'ont pas pu être enregistrées sur le disque. Fermer quand même ?", confirm: "Fermer quand même", danger: true });
    if (!go) return false;
    forced = true;
  }
  // Presentation annotations not kept yet: we ask first (keeping them changes the main file).
  if (!(await askKeepAnnotations(root))) return false;
  // Nothing to push: we ask anyway (Home button), so that an accidental click does not close the folder.
  const justAsk = async (): Promise<false | "answered" | "clean"> => {
    if (forced) return "answered";
    if (!askWhenClean) return "clean";
    return (await askChoice({
    title: "Fermer le projet",
    message: t("Voulez-vous vraiment quitter le dossier « {name} » ?", { name }),
    options: [
      { id: "stay", label: "Rester" },
      { id: "close", label: "Quitter", kind: "primary" },
    ],
  })) === "close" ? "answered" : false;
  };
  const g = await orAfter(api.gitStatus(root).catch(() => null), null);
  if (!g || isLocalMode() || isReadOnly(root)) return justAsk(); // read-only: there is nothing to push
  const changed = g.files.filter((f) => !f.conflicted).length;
  const q = leaveQuestion({ isRepo: g.is_repo, hasRemote: g.has_remote, inMerge: g.in_merge, changed, ahead: g.ahead, online: useStore.getState().online });
  if (q === "none") return justAsk();
  const message =
    q === "send" ? t("Les dernières modifications de « {name} » ne sont pas encore sur GitHub. Voulez-vous les envoyer avant de fermer ?", { name })
    : q === "send-later" ? t("Vous êtes hors ligne. Voulez-vous enregistrer une version de « {name} » ? Elle sera envoyée sur GitHub au retour d'internet.", { name })
    : t("« {name} » a des modifications qui ne sont dans aucune version. Voulez-vous enregistrer une version avant de fermer ?", { name });
  const answer = await askChoice({
    title: "Fermer le projet",
    message,
    options: [
      { id: "stay", label: "Rester" },
      { id: "close", label: "Fermer sans rien faire", kind: "plain" },
      { id: "go", label: q === "send" ? "Envoyer et fermer" : "Enregistrer et fermer", kind: "primary" },
    ],
  });
  if (answer === null || answer === "stay") return false;
  if (answer === "close") return "answered";
  const ok = await syncNow(root, { push: q === "send", subject: changed ? `${t("Modifications du")} ${versionDate()}` : undefined });
  if (ok) return "answered";
  return (await askConfirm({ title: "Fermer le projet", message: "L'envoi n'a pas abouti (voir le message). Votre travail reste enregistré sur l'ordinateur. Fermer quand même ?", confirm: "Fermer quand même" })) ? "answered" : false;
}

/**
 * "Home" button: closes the open projects (after the questions of `leaveProject`) and returns to the start page,
 * alone: the Snippets panel (the only one that opens without a project) and the notifications close too.
 */
export async function goHome() {
  useStore.setState((s) => ({ contactsOpen: false, trashOpen: false, teamsPage: { ...s.teamsPage, open: false } }));
  const { panes } = useStore.getState();
  for (const root of [...new Set(panes)]) {
    if (!(await leaveProject(root))) return;
  }
  for (let i = useStore.getState().panes.length - 1; i >= 0; i--) closePane(i);
  useStore.setState((s) => ({ home: false, noticesOpen: false, panel: s.panel === "snippets" ? "files" : s.panel }));
  // A team's project: we return to that team's page rather than to the home page.
  backToTeam(panes);
}

/** A team's project: opens that team's page, on the sub-team being viewed if the project is assigned to it. */
function backToTeam(roots: string[]) {
  const org = teamOfRoot(roots);
  if (!org) return;
  const keys = new Set(roots.map(pathKey));
  const tm = useStore.getState().teams?.teams.find((x) => x.login === org);
  const names = new Set(tm?.repos.filter((r) => r.local_path && keys.has(pathKey(r.local_path))).map((r) => r.full_name.toLowerCase()));
  useStore.setState((s) => {
    const last = s.teamsPage.org === org ? tm?.subteams.find((x) => x.slug === s.teamsPage.sub) : undefined;
    return { teamsPage: { open: true, org, sub: last?.repos.some((r) => names.has(r.toLowerCase())) ? last.slug : null } };
  });
}

/** Team (GitHub organisation) of which one of these folders is a downloaded project, if any. */
export function teamOfRoot(roots: string[]): string | null {
  const keys = new Set(roots.map(pathKey));
  for (const tm of useStore.getState().teams?.teams ?? []) {
    if (tm.repos.some((r) => r.local_path && keys.has(pathKey(r.local_path)))) return tm.login;
  }
  return null;
}

let treeAsked = 0;
/** Last displayed read of each project: an older read, arriving late, does not replace it. */
const treeShown = new Map<string, number>();
/** `follow`: files modified outside Typhiv are read again too (tab contents, preview). */
export async function refreshTree(root: string, quiet = false, follow = true) {
  const turn = ++treeAsked;
  const [tree, main] = await Promise.all([api.listTree(root), api.getMainFile(root)]).catch((e) => {
    if (!quiet) toast("error", errMsg(e));
    return [undefined, undefined] as const;
  });
  const p = getProject(root);
  if (!tree || !p || turn < (treeShown.get(root) ?? 0)) return false;
  treeShown.set(root, turn);
  const before = p.tree;
  const changed = before.length !== tree.length || tree.some((e, i) => e.path !== before[i]?.path || e.is_dir !== before[i]?.is_dir);
  // Read again every few seconds: without a change, nothing is redrawn.
  if (changed || p.main !== (main ?? null) || tree.some((e, i) => e.size !== before[i]?.size || e.modified !== before[i]?.modified)) updateProject(root, { tree, main: main ?? null });
  const news = follow ? touched(before, tree) : [];
  if (news.length) void followDisk(root, news);
  // A file added or removed by hand (image pasted into the folder…): the preview is recomputed with it. A PDF exported
  // into build/ does not change the document.
  const used = (l: typeof tree) => l.filter((e) => !/^build(?:\/|$)/.test(e.path)).map((e) => e.path).join("\n");
  if (changed && used(before) !== used(tree)) requestCompile(root, true);
  return changed;
}

/** "↻" button of the Files panel: reads the project folder again as it is on disk. */
export async function reloadFiles(root: string) {
  const changed = await refreshTree(root);
  toast("info", changed ? "Liste des fichiers mise à jour." : "La liste des fichiers était déjà à jour.");
}

let lastFocusRefresh = 0;
/** Back in Typhiv (after adding a file with the explorer…): open projects are read again, quietly. */
export function refreshTreesOnFocus(now = Date.now()) {
  if (now - lastFocusRefresh < 2000) return;
  lastFocusRefresh = now;
  for (const root of Object.keys(useStore.getState().projects)) { void refreshTree(root, true); void countTrash(root); }
}

const TREE_EVERY_MS = 3000;
/**
 * Folder or file created or modified outside Typhiv: it appears (and its text is read again) on its own within a few seconds, even if Typhiv's window
 * never lost focus (windows side by side, OneDrive synchronisation…). Window minimised: nothing is read.
 * A folder that takes long to read (large project, network drive) is read less often. Returns a way to stop.
 */
export function watchTrees(every = TREE_EVERY_MS): () => void {
  let timer: ReturnType<typeof setTimeout>, stopped = false;
  const next = (ms: number) => { if (!stopped) timer = setTimeout(() => void look(), ms); };
  const look = async () => {
    const from = Date.now();
    if (typeof document === "undefined" || !document.hidden) {
      const { panes, projects } = useStore.getState();
      await Promise.all([...new Set(panes)].filter((r) => projects[r]).map((r) => refreshTree(r, true).then(() => followData(r)).catch(() => false)));
    }
    next(Math.max(every, (Date.now() - from) * 20));
  };
  next(every);
  return () => { stopped = true; clearTimeout(timer); };
}

// ───────────────────────── project tools: zip, fonts, checks ─────────────────────────

export async function zipExport(root: string, withGit: boolean) {
  const name = basename(root) + (withGit ? "" : "-sans-git") + ".zip";
  const dest = await saveDialog({ title: t("Enregistrer l'archive du projet"), defaultPath: `${dirname(root)}/${name}`, filters: [{ name: "Zip", extensions: ["zip"] }] });
  if (!dest) return;
  await saveAll(root);
  const n = await guard(() => api.zipExport(root, dest, withGit));
  if (n !== undefined) toast("success", `Archive créée (${n} fichiers${withGit ? ", historique Git inclus" : ""})`, { label: "Afficher", run: () => void revealItemInDir(dest) });
}

export async function zipImport() {
  const zip = await openDialog({ multiple: false, title: t("Choisir une archive zip"), filters: [{ name: "Zip", extensions: ["zip"] }] });
  if (typeof zip !== "string") return;
  const parent = await openDialog({ directory: true, multiple: false, title: t("Dans quel dossier créer le projet ?") });
  if (typeof parent !== "string") return;
  const name = await askText({ title: "Importer une archive", label: "Nom du nouveau dossier", initial: basename(zip).replace(/\.zip$/i, ""), confirm: "Importer" });
  if (!name) return;
  const dest = `${parent}/${name}`;
  const n = await guard(() => api.zipImport(zip, dest));
  if (n !== undefined) {
    toast("success", `${n} fichiers importés`);
    await openProjectAt(dest);
  }
}

// ───────────────────────── duplicate / template ─────────────────────────

export async function loadTemplateFlag(root: string) {
  const name = await api.projectTemplateGet(root).catch(() => null);
  useStore.setState((s) => ({ templateOf: { ...s.templateOf, [root]: name } }));
}

/** Copies the project into a new folder and opens it. */
export async function duplicateProject(root: string) {
  const p = getProject(root);
  if (!p) return;
  const name = await askText({ title: "Dupliquer ce projet", label: "Nom de la copie", initial: p.name + " (copie)", confirm: "Choisir le dossier…" });
  if (!name?.trim()) return;
  const parent = await openDialog({ directory: true, title: "Où créer la copie ?" });
  if (typeof parent !== "string") return;
  const withGit = p.git?.is_repo
    ? await askConfirm({ title: "Copier aussi l'historique ?", message: "Oui : la copie garde toutes les versions (et le lien GitHub). Non : la copie repart de zéro avec les fichiers actuels, idéal pour un nouveau projet.", confirm: "Copier l'historique", cancel: "Repartir de zéro" })
    : false;
  if (!(await saveAll(root))) return toast("error", "Certains fichiers n'ont pas pu être enregistrés : la copie est annulée.");
  const dest = await guard(() => api.projectDuplicate(root, parent, name.trim(), withGit));
  if (dest) { toast("success", "Copie créée"); await openProjectAt(dest, undefined); }
}

