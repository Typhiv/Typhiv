// Projets : ouvrir, fermer (avec les questions d'envoi), dupliquer, archives zip, modèles.
// (Partie de src/actions.ts : les composants importent toujours depuis « ../actions ».)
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
import { holdCompile, keepPreviewNow, requestCompile, releaseUrl, near, showKeptPreview } from "./compile";
import { refreshGit } from "./git";
import { syncNow } from "./auto";
import { chooseAccount, switchAccount } from "./github";
import { loadClaims } from "./claims";
import { checkMentions } from "./mentions";
import { loadSuggestions } from "./suggestions";
import { checkCommons, loadProgress } from "./team-work";
import { checkAccess, restoreAccess } from "./access";
import { isReadOnly } from "../lib/readonly";
import { loadProjectSnippets } from "./snippets";

// ───────────────────────── projets ─────────────────────────

export async function openProjectAt(root: string, pane?: number, opts?: { remember?: boolean }) {
  const main = await guard(() => api.openProject(root, opts?.remember !== false));
  if (main === undefined) { void refreshRecent(); return; } // dossier supprimé entre-temps : il quitte la liste
  useStore.setState((s) => ({ home: false, contactsOpen: false, trashOpen: false, teamsPage: { ...s.teamsPage, open: false } }));
  void loadProjectSnippets(root);
  void loadProjectWords(root);
  {
    // Ce projet a son compte GitHub : on bascule dessus automatiquement.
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
  // Le projet remplacé se ferme : ses annotations pas encore gardées sont proposées d’abord (avant, elles étaient perdues).
  if (replaced && replaced !== root && !panes.some((p, i) => i !== target && p === replaced) && !(await askKeepAnnotations(replaced))) return;
  if (replaced && replaced !== root && !(await saveAll(replaced))) {
    const go = await askConfirm({ title: "Fichiers non enregistrés", message: "Certaines modifications de ce dossier n'ont pas pu être enregistrées. Fermer quand même ?", confirm: "Fermer quand même", danger: true });
    if (!go) return;
  }
  restoreAccess(root); // avant d'ouvrir les fichiers : un projet en lecture seule l'est dès la première seconde
  panes[target] = root;
  useStore.setState((st) => ({
    panes,
    focus: target,
    projects: { ...st.projects, [root]: { ...emptyProject(root), main: main || null } },
  }));
  if (replaced && replaced !== root && !panes.includes(replaced)) disposeProject(replaced);
  await holdCompile(root, async () => { await refreshTree(root); });
  const p = getProject(root);
  if (p) {
    // Tous les dossiers fermés : un gros projet reste lisible.
    updateProject(root, { collapsed: p.tree.filter((e) => e.is_dir).map((e) => e.path) });
    // On retrouve ce qui était ouvert la dernière fois dans ce dossier.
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
  void checkMentions(root); // commentaires « // @vous : … » arrivés depuis la dernière fois
  void loadSuggestions(root);
  void loadProgress(root);
  void loadTemplateFlag(root);
  void chooseAccount(root).then(() => checkAccess(root)).then(() => checkCommons(root)); // d'abord le bon compte, ensuite ses droits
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

/** Ouvre un modèle personnel dans l'éditeur, sur place : ce qui est enregistré modifie le modèle. */
export async function editTemplate(id: string, name: string) {
  const path = await guard(() => api.templatePath(id));
  if (!path) return;
  useStore.setState((s) => ({ templateEdit: { ...s.templateEdit, [path]: { id, name } }, modal: null }));
  await openProjectAt(path, undefined, { remember: false });
}

/** « Enregistrer » dans le bandeau d'édition d'un modèle : enregistre les fichiers puis referme le modèle. */
export async function finishTemplateEdit(root: string) {
  const e = useStore.getState().templateEdit[root];
  if (!e) return;
  if (!(await saveAll(root))) return toast("error", "Certaines modifications n'ont pas pu être enregistrées : le modèle reste ouvert.");
  const i = useStore.getState().panes.indexOf(root);
  if (i >= 0) closePane(i); // closePane met à jour l'aperçu du modèle
  toast("success", `Modèle « ${e.name} » enregistré`);
}

export function closePane(index: number) {
  const s = useStore.getState();
  const root = s.panes[index];
  const editing = root ? s.templateEdit[root] : undefined;
  if (root && editing && !s.panes.some((p, i) => i !== index && p === root)) {
    // Le modèle a été modifié sur place : son aperçu enregistré n'est plus à jour.
    useStore.setState((st) => { const t = { ...st.templateEdit }; delete t[root]; return { templateEdit: t }; });
    if (!editing.team) void api.templateTouch(editing.id).catch(() => {});
  }
  const panes = s.panes.filter((_, i) => i !== index);
  useStore.setState({ panes, focus: Math.max(0, Math.min(s.focus, panes.length - 1)) });
  if (root && !panes.includes(root)) {
    void saveBeforeClosing(root); // le texte est pris avant que le projet ne quitte la mémoire
    disposeProject(root);
  }
}

/**
 * « Fermer ce dossier » (menu du volet) : enregistre d'abord ; si le disque refuse, on demande avant de fermer.
 * Renvoie `false` si l'utilisateur garde le dossier ouvert.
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

/** Date lisible pour un titre de version (« 4 décembre 2026, 10:41 »). */
const versionDate = () => new Date().toLocaleString(currentLang(), { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });


/**
 * Avant de fermer un projet : tout est enregistré sur le disque, puis on propose d'enregistrer une version et de
 * l'envoyer sur GitHub (ou de la garder pour plus tard hors ligne). Renvoie `false` si l'utilisateur veut rester.
 */
export async function leaveProject(root: string): Promise<boolean> {
  return (await leaveProjectDetailed(root, true)) !== "stay";
}

/**
 * stay : l'utilisateur reste ; answered : il a répondu à une question (envoi, version, fichiers non enregistrés) ;
 * clean : rien en attente (et `askWhenClean` faux : aucune question posée).
 */
export async function leaveProjectDetailed(root: string, askWhenClean: boolean): Promise<"stay" | "answered" | "clean"> {
  const r = await leaveSteps(root, askWhenClean);
  return r === false ? "stay" : r;
}

/** Attente au plus avant de poser la question : un moteur bloqué ne doit pas empêcher de partir. */
export const LEAVE_WAIT_MS = 8000;
const orAfter = <T>(p: Promise<T>, otherwise: T): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<T>((r) => { timer = setTimeout(() => r(otherwise), LEAVE_WAIT_MS); })]).finally(() => clearTimeout(timer));
};

async function leaveSteps(root: string, askWhenClean: boolean): Promise<false | "answered" | "clean"> {
  const name = getProject(root)?.name ?? root;
  let forced = false;
  // Fichier modifié aussi en dehors de Typhiv : on attend la réponse (quelle version garder), puis on enregistre.
  if (!(await orAfter(saveAll(root), false)) && !((await clashesAnswered(root)) && (await orAfter(saveAll(root), false)))) {
    const go = await askConfirm({ title: "Fichiers non enregistrés", message: "Certaines modifications n'ont pas pu être enregistrées sur le disque. Fermer quand même ?", confirm: "Fermer quand même", danger: true });
    if (!go) return false;
    forced = true;
  }
  // Annotations de la présentation pas encore gardées : on demande d'abord (les garder change le fichier principal).
  if (!(await askKeepAnnotations(root))) return false;
  // Rien à envoyer : on demande quand même (bouton Accueil), pour qu'un clic par erreur ne ferme pas le dossier.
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
  if (!g || isLocalMode() || isReadOnly(root)) return justAsk(); // lecture seule : il n'y a rien à envoyer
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
 * Bouton « Accueil » : ferme les projets ouverts (après les questions de `leaveProject`) et revient à la page de démarrage,
 * seule : le panneau Snippets (le seul qui s'ouvre sans projet) et les notifications se referment aussi.
 */
export async function goHome() {
  useStore.setState((s) => ({ contactsOpen: false, trashOpen: false, teamsPage: { ...s.teamsPage, open: false } }));
  const { panes } = useStore.getState();
  for (const root of [...new Set(panes)]) {
    if (!(await leaveProject(root))) return;
  }
  for (let i = useStore.getState().panes.length - 1; i >= 0; i--) closePane(i);
  useStore.setState((s) => ({ home: false, noticesOpen: false, panel: s.panel === "snippets" ? "files" : s.panel }));
  // Projet d'une équipe : on revient à la page de cette équipe plutôt qu'à l'accueil.
  backToTeam(panes);
}

/** Projet d'une équipe : ouvre la page de cette équipe, sur la sous-équipe qu'on regardait si le projet lui est confié. */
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

/** Équipe (organisation GitHub) dont l'un de ces dossiers est un projet téléchargé, s'il y en a une. */
export function teamOfRoot(roots: string[]): string | null {
  const keys = new Set(roots.map(pathKey));
  for (const tm of useStore.getState().teams?.teams ?? []) {
    if (tm.repos.some((r) => r.local_path && keys.has(pathKey(r.local_path)))) return tm.login;
  }
  return null;
}

let treeAsked = 0;
/** Dernière lecture affichée de chaque projet : une lecture plus ancienne, arrivée en retard, ne la remplace pas. */
const treeShown = new Map<string, number>();
/** `follow` : les fichiers modifiés en dehors de Typhiv sont relus aussi (contenu des onglets, aperçu). */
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
  // Relu toutes les quelques secondes : sans changement, rien n'est redessiné.
  if (changed || p.main !== (main ?? null) || tree.some((e, i) => e.size !== before[i]?.size || e.modified !== before[i]?.modified)) updateProject(root, { tree, main: main ?? null });
  const news = follow ? touched(before, tree) : [];
  if (news.length) void followDisk(root, news);
  // Un fichier ajouté ou retiré à la main (image collée dans le dossier…) : l'aperçu est recalculé avec. Un PDF exporté
  // dans build/ ne change pas le document.
  const used = (l: typeof tree) => l.filter((e) => !/^build(?:\/|$)/.test(e.path)).map((e) => e.path).join("\n");
  if (changed && used(before) !== used(tree)) requestCompile(root, true);
  return changed;
}

/** Bouton « ↻ » du panneau Fichiers : relit le dossier du projet tel qu'il est sur le disque. */
export async function reloadFiles(root: string) {
  const changed = await refreshTree(root);
  toast("info", changed ? "Liste des fichiers mise à jour." : "La liste des fichiers était déjà à jour.");
}

let lastFocusRefresh = 0;
/** Retour dans Typhiv (après avoir ajouté un fichier avec l'explorateur…) : les projets ouverts sont relus, sans bruit. */
export function refreshTreesOnFocus(now = Date.now()) {
  if (now - lastFocusRefresh < 2000) return;
  lastFocusRefresh = now;
  for (const root of Object.keys(useStore.getState().projects)) { void refreshTree(root, true); void countTrash(root); }
}

const TREE_EVERY_MS = 3000;
/**
 * Dossier ou fichier créé ou modifié en dehors de Typhiv : il apparaît (et son texte est relu) tout seul en quelques secondes, même si la fenêtre de Typhiv
 * n'a jamais perdu la main (fenêtres côte à côte, synchronisation OneDrive…). Fenêtre réduite : rien n'est lu.
 * Un dossier long à lire (gros projet, disque réseau) est relu moins souvent. Renvoie de quoi arrêter.
 */
export function watchTrees(every = TREE_EVERY_MS): () => void {
  let timer: ReturnType<typeof setTimeout>, stopped = false;
  const next = (ms: number) => { if (!stopped) timer = setTimeout(() => void look(), ms); };
  const look = async () => {
    const from = Date.now();
    if (typeof document === "undefined" || !document.hidden) {
      const { panes, projects } = useStore.getState();
      await Promise.all([...new Set(panes)].filter((r) => projects[r]).map((r) => refreshTree(r, true).catch(() => false)));
    }
    next(Math.max(every, (Date.now() - from) * 20));
  };
  next(every);
  return () => { stopped = true; clearTimeout(timer); };
}

// ───────────────────────── outils du projet : zip, polices, vérifications ─────────────────────────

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

// ───────────────────────── dupliquer / modèle ─────────────────────────

export async function loadTemplateFlag(root: string) {
  const name = await api.projectTemplateGet(root).catch(() => null);
  useStore.setState((s) => ({ templateOf: { ...s.templateOf, [root]: name } }));
}

/** Copie le projet dans un nouveau dossier et l'ouvre. */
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

