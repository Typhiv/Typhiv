// Fichiers et onglets : ouvrir, modifier, enregistrer (dans l'ordre), renommer, supprimer, importer.
// (Partie de src/actions.ts : les composants importent toujours depuis « ../actions ».)
import { open as openDialog } from "../lib/dialog";
import { api, errMsg, type Trashed } from "../api";
import { editors, received } from "../lib/bridge";
import { basename, isTypst, keepExtension } from "../lib/tree";
import { pathFrom } from "../lib/relpath";
import { makeSerial } from "../lib/serial";
import { sameText } from "../lib/eol";
import { merge3 } from "../lib/merge3";
import { t } from "../i18n";
import { deletesInstructions, renameLosesInstructions } from "../lib/instructions";
import { followSpellOffRename, loadProjectWords } from "../spell-actions";
import { askConfirm, askNameIn, askText, dirtyPaths, focusedRoot, getProject, toast, updateProject, useStore, type Project } from "../store";
import { refuseIfReadOnly } from "./access";
import { guard, refreshRecent } from "./base";
import { refreshTree } from "./projects";
import { checkTabs, clashesAnswered, keepCopy, outsideText, settleClash } from "./disk";
import { requestCompile } from "./compile";
import { refreshGit } from "./git";
import { loadClaims } from "./claims";
import { followPinnedRename, forgetPinnedEntry } from "./pinned";
import { checkMentions } from "./mentions";
import { loadSuggestions, moveAiRemarks } from "./suggestions";
import { loadCommons, loadProgress } from "./team-work";
import { loadProjectSnippets } from "./snippets";

// ───────────────────────── fichiers et onglets ─────────────────────────

const kindOf = (p: Project, path: string) => p.tree.find((e) => e.path === path)?.kind;
export const isTextKind = (k: string | undefined) => k === "typst" || k === "text" || k === "bib" || k === "other";

export async function openFile(root: string, path: string) {
  const p = getProject(root);
  if (!p) return;
  const kind = kindOf(p, path);
  if (isTextKind(kind) && p.buffers[path] === undefined) {
    const text = await guard(() => api.readText(root, path));
    if (text === undefined) return;
    updateProject(root, (q) => ({ buffers: { ...q.buffers, [path]: text }, saved: { ...q.saved, [path]: text } }));
  }
  else if (p.buffers[path] !== undefined) await checkTabs(root, [path]); // déjà ouvert : a-t-il changé dans le dossier ?
  updateProject(root, (q) => ({ tabs: q.tabs.includes(path) ? q.tabs : [...q.tabs, path], active: path }));
  const q = getProject(root)!;
  if (q.compileMode === "current" && isTypst(path)) requestCompile(root);
  else if (!q.compile.done) requestCompile(root, true);
}

export async function closeTab(root: string, path: string) {
  const p = getProject(root);
  if (!p) return;
  if (p.buffers[path] !== undefined && p.buffers[path] !== p.saved[path] && !(await saveFile(root, path)) && !((await clashesAnswered(root, path)) && (await saveFile(root, path)))) {
    const go = await askConfirm({ title: "Fichier non enregistré", message: `« ${path} » n'a pas pu être enregistré. Fermer l'onglet fait perdre ses dernières modifications.`, confirm: "Fermer quand même", danger: true });
    if (!go) return;
  }
  updateProject(root, (q) => {
    const tabs = q.tabs.filter((t) => t !== path);
    const buffers = { ...q.buffers };
    const saved = { ...q.saved };
    delete buffers[path];
    delete saved[path];
    const idx = q.tabs.indexOf(path);
    return { tabs, buffers, saved, active: q.active === path ? tabs[Math.min(idx, tabs.length - 1)] ?? null : q.active };
  });
}

export function setActive(root: string, path: string) {
  updateProject(root, { active: path });
  const p = getProject(root);
  if (p?.compileMode === "current" && isTypst(path)) requestCompile(root);
}

const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
const gitTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function setBuffer(root: string, path: string, text: string) {
  if (refuseIfReadOnly(root)) return;
  updateProject(root, (p) => ({ buffers: { ...p.buffers, [path]: text } }));
  scheduleSave(root, path);
  if (isTypst(path)) requestCompile(root);
}

function scheduleSave(root: string, path: string) {
  if (!useStore.getState().settings.autosave) return;
  const key = root + "\0" + path;
  clearTimeout(saveTimers.get(key));
  saveTimers.set(key, setTimeout(() => void saveFile(root, path), 800));
}

/** Remplace un passage : dans l'éditeur si le fichier y est affiché (Ctrl+Z l'annule), sinon dans son onglet. */
export async function writeRange(root: string, file: string, text: string, at: { from: number; to: number; insert: string }) {
  const h = editors[root];
  if (getProject(root)?.active === file && h && h.getText() === text) { h.replaceRange(at.from, at.to, at.insert); return; }
  updateProject(root, (q) => ({
    ...(q.buffers[file] === undefined ? { buffers: { ...q.buffers, [file]: text }, saved: { ...q.saved, [file]: text } } : {}),
    rev: { ...q.rev, [file]: (q.rev[file] ?? 0) + 1 }, tabs: q.tabs.includes(file) ? q.tabs : [...q.tabs, file],
  }));
  setBuffer(root, file, text.slice(0, at.from) + at.insert + text.slice(at.to));
}

/** Les écritures d'un même fichier passent l'une après l'autre (jamais une ancienne version écrite en dernier). */
export const fileQueue = makeSerial();

/** Projets dont Git change les fichiers en ce moment : les enregistrements attendent que ce soit fini. */
const held = new Map<string, Promise<void>>();
export const heldUntil = (root: string) => held.get(root);
/** Derniers enregistrements d'un projet qu'on ferme. */
const closing = new Map<string, Promise<unknown>>();

/**
 * Pendant `work`, rien n'est écrit dans le dossier par l'éditeur : un enregistrement automatique tombé au mauvais moment
 * remplaçait la version reçue d'un collègue. Ce qui est tapé reste à l'écran et s'enregistre juste après.
 */
export async function whileHeld<T>(root: string, work: () => Promise<T>): Promise<T> {
  while (held.get(root)) await held.get(root);
  let free = () => {};
  held.set(root, new Promise<void>((r) => { free = r; }));
  try {
    // Les écritures déjà commencées se terminent d'abord.
    await Promise.all([closing.get(root), ...Object.keys(getProject(root)?.buffers ?? {}).map((f) => fileQueue(root + "\0" + f, async () => {}))]);
    return await work();
  } finally {
    held.delete(root);
    free();
  }
}

/** Écrit le fichier sur le disque. Renvoie `false` si l'écriture a échoué (l'erreur est affichée). */
export function saveFile(root: string, path: string): Promise<boolean> {
  const wait = held.get(root);
  if (wait) return wait.then(() => saveFile(root, path));
  return fileQueue(root + "\0" + path, async () => {
    const before = getProject(root);
    const typed = before?.buffers[path];
    if (typed === undefined || typed === before?.saved[path]) return true;
    // Changé ailleurs depuis la dernière lecture : ne jamais écrire par-dessus, demander.
    if ((await outsideText(root, path, before?.saved[path], typed)) !== null) { void settleClash(root, path); return false; }
    // Le texte est lu au moment d'écrire : c'est toujours la version la plus récente qui part sur le disque.
    const text = getProject(root)?.buffers[path] ?? typed;
    const ok = await guard(async () => {
      await api.writeText(root, path, text).catch((e) => {
        // Fichier en lecture seule ou dossier protégé : « os error 5 » (Windows), 13 ou 30 (Mac, Linux) ne dit rien à personne.
        throw /os error (?:5|13|30)\)/.test(errMsg(e)) ? new Error(`${t("« {f} » est protégé : l'ordinateur refuse de l'enregistrer. Votre texte reste à l'écran : copiez-le dans un autre fichier, ou enlevez la protection du fichier.", { f: path })}\n--\n${errMsg(e)}`) : e;
      });
      return true;
    });
    if (ok) {
      updateProject(root, (q) => ({ saved: { ...q.saved, [path]: text } }));
      scheduleGitRefresh(root);
    }
    return !!ok;
  });
}

/** Enregistre tous les fichiers modifiés. Renvoie `true` si tout est bien sur le disque. */
export async function saveAll(root: string): Promise<boolean> {
  const p = getProject(root);
  if (!p) return true;
  const results = await Promise.all(dirtyPaths(p).map((f) => saveFile(root, f)));
  return results.every(Boolean);
}

/**
 * Projet qu'on ferme : le texte de chaque fichier modifié est pris tout de suite (le projet quitte la mémoire juste
 * après) puis écrit, dans la file d'écriture du fichier, après une éventuelle écriture en cours. Sans cela, fermer le
 * dossier moins d'une seconde après la frappe la perdait.
 */
export function saveBeforeClosing(root: string): Promise<boolean> {
  const p = getProject(root);
  if (!p) return Promise.resolve(true);
  const wait = held.get(root);
  const jobs = dirtyPaths(p).map((path) => {
    const key = root + "\0" + path;
    clearTimeout(saveTimers.get(key));
    saveTimers.delete(key);
    const text = p.buffers[path]!;
    const saved = p.saved[path];
    const write = () => fileQueue(key, async () => !!(await guard(async () => {
      const disk = await outsideText(root, path, saved, text);
      // Travail d'un collègue arrivé juste à ce moment : les deux sont réunis si possible.
      const both = wait && disk !== null ? merge3(saved!, text, disk) : null;
      if (both !== null) await api.writeText(root, path, both);
      // Changé ailleurs, et plus personne pour répondre : les deux versions sont gardées.
      else if (disk !== null) toast("info", t("« {f} » avait aussi changé en dehors de Typhiv : votre version est gardée dans « {g} ».", { f: path, g: await keepCopy(root, path, text) }));
      else await api.writeText(root, path, text);
      return true;
    })));
    return wait ? wait.then(write) : write();
  });
  const all = Promise.all(jobs).then((r) => r.every(Boolean));
  if (!wait) { // une récupération qui commence maintenant attendra ces écritures
    closing.set(root, all);
    void all.finally(() => { if (closing.get(root) === all) closing.delete(root); });
  }
  return all;
}

export function scheduleGitRefresh(root: string) {
  clearTimeout(gitTimers.get(root));
  gitTimers.set(root, setTimeout(() => void refreshGit(root), 600));
}

/**
 * Relit le disque : arbre, onglets ouverts, état Git, puis recompile.
 * `from` : le travail d'un collègue vient d'arriver ; `conflicts` : fichiers où il faut encore choisir entre deux textes.
 */
export async function reloadAll(root: string, from?: { conflicts: string[] }) {
  await refreshTree(root, false, false); // les fichiers ouverts sont relus ci-dessous
  void loadClaims(root);
  void checkMentions(root); // un collègue a pu vous viser dans un commentaire
  void loadSuggestions(root);
  void loadProgress(root);
  void loadCommons(root, false);
  // Dictionnaire et snippets du projet : partagés par Git, un collègue a pu en ajouter.
  void loadProjectWords(root);
  void loadProjectSnippets(root);
  const p = getProject(root);
  if (!p) return;
  const exists = new Set(p.tree.map((e) => e.path));
  const open = p.tabs.filter((t) => exists.has(t));
  const loaded = await Promise.all(
    open.filter((t) => isTextKind(kindOf(p, t))).map(async (t) => [t, await api.readText(root, t).catch(() => null)] as const),
  );
  /** Fichiers changés sur le disque (récupération, retour en arrière…) alors qu'une frappe n'y était pas encore enregistrée. */
  const overwritten: [string, string][] = [];
  const merged: string[] = [];
  updateProject(root, (q) => {
    const buffers = { ...q.buffers };
    const saved = { ...q.saved };
    const rev = { ...q.rev };
    for (const [t, text] of loaded) {
      if (text === null) continue;
      // Fichier inchangé sur le disque depuis sa dernière lecture ou écriture : le texte tapé mais pas encore
      // enregistré (enregistrement automatique 0,8 s après la frappe) reste. Sans cela, supprimer ou renommer un
      // autre fichier juste après avoir tapé effaçait les derniers mots.
      if (q.saved[t] !== undefined && sameText(q.saved[t], text)) continue;
      const typed = buffers[t];
      let shown = text;
      if (typed !== undefined && typed !== q.saved[t] && !sameText(typed, text)) {
        // On tapait pendant que le fichier changeait : la frappe et la nouvelle version sont réunies.
        const both = q.saved[t] === undefined ? null : merge3(q.saved[t]!, typed, text);
        if (both === null) overwritten.push([t, typed]);
        else if (!sameText(both, text)) { shown = both; merged.push(t); }
      }
      if (typed !== shown) rev[t] = (rev[t] ?? 0) + 1;
      if (from) received.set(root + "\0" + t, shown);
      buffers[t] = shown;
      saved[t] = text;
    }
    for (const t of Object.keys(buffers)) if (!exists.has(t)) { delete buffers[t]; delete saved[t]; }
    return { buffers, saved, rev, tabs: open, active: q.active && exists.has(q.active) ? q.active : open[0] ?? null };
  });
  for (const f of merged) scheduleSave(root, f);
  // Le même passage a changé des deux côtés. La version du disque l'emporte (sinon l'enregistrement automatique effacerait celle d'un collègue), mais la frappe
  // n'est pas perdue sans prévenir : un bouton la remet.
  for (const [f, typed] of overwritten) {
    // Conflit Git en attente : remettre la frappe effacerait les deux textes entre lesquels il faut choisir.
    const copy = from?.conflicts.includes(f) ? await keepCopy(root, f, typed).catch(() => null) : null;
    if (copy) { toast("info", t("Votre version est gardée dans « {f} ».", { f: copy }), undefined, { sticky: true }); continue; }
    toast("info", t("« {f} » a changé sur le disque pendant que vous tapiez : la nouvelle version est affichée.", { f }), {
      label: "Remettre ma frappe",
      run: () => { if (getProject(root)?.buffers[f] !== undefined) setBuffer(root, f, typed); },
    }, { sticky: true });
  }
  await refreshGit(root);
  requestCompile(root, true);
}

const foldersOf = (root: string) => (getProject(root)?.tree ?? []).filter((e) => e.is_dir).map((e) => e.path).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

/** Ouvre les dossiers qui contiennent `path`, pour qu'un fichier qu'on vient de créer se voie dans la liste. */
function reveal(root: string, path: string) {
  updateProject(root, (p) => ({ collapsed: p.collapsed.filter((d) => !path.startsWith(d + "/")) }));
}

/** `dir` : dossier proposé au départ (« » = racine) ; la fenêtre permet d'en choisir un autre. */
export async function newFile(root: string, dir: string) {
  if (refuseIfReadOnly(root)) return;
  await refreshTree(root, true); // un dossier tout juste créé ailleurs est proposé aussi
  const a = await askNameIn({ title: "Nouveau fichier", label: "Nom du fichier", confirm: "Créer", folders: foldersOf(root), folder: dir });
  if (!a?.name.trim()) return;
  let rel = (a.dir ? a.dir + "/" : "") + a.name.trim().replace(/^\/+/, "");
  if (!/\.[A-Za-z0-9]+$/.test(rel)) rel += ".typ";
  const ok = await guard(async () => { await api.createFile(root, rel, isTypst(rel) ? "= Nouveau fichier\n" : ""); return true; });
  if (!ok) return;
  await refreshTree(root);
  reveal(root, rel);
  await openFile(root, rel);
  scheduleGitRefresh(root);
}

export async function newFolder(root: string, dir: string) {
  if (refuseIfReadOnly(root)) return;
  await refreshTree(root, true);
  const a = await askNameIn({ title: "Nouveau dossier", label: "Nom du dossier", confirm: "Créer", folders: foldersOf(root), folder: dir });
  if (!a?.name.trim()) return;
  const rel = (a.dir ? a.dir + "/" : "") + a.name.trim().replace(/^\/+|\/+$/g, "");
  if (await guard(async () => { await api.createDir(root, rel); return true; })) {
    await refreshTree(root);
    reveal(root, rel);
    updateProject(root, { selectedDir: rel });
  }
}

export async function renameEntry(root: string, path: string) {
  if (refuseIfReadOnly(root)) return;
  const to = await askText({
    title: "Renommer ou déplacer",
    label: "Nouveau chemin (les références dans le code sont mises à jour)",
    initial: path,
    confirm: "Renommer",
  });
  const typed = to?.trim().replace(/^\/+|\/+$/g, "");
  if (!typed) return;
  const isDir = getProject(root)?.tree.some((e) => e.path === path && e.is_dir) ?? false;
  const target = keepExtension(path, typed, isDir);
  if (target === path && typed === path) return;
  if (target !== typed) toast("info", t("L'extension a été gardée : « {f} ». Sans elle, Typhiv ne reconnaîtrait plus le fichier.", { f: basename(target) }));
  if (target === path) return;
  if (renameLosesInstructions(path, target)) return toast("error", "Gardez le nom « consignes-ia.md » : sous un autre nom, l'IA ne retrouverait plus vos consignes. Vous pouvez en revanche le déplacer dans n'importe quel dossier.");
  await doRename(root, path, target);
}

/** Déplace un fichier ou dossier (glisser-déposer) : `dir` = dossier de destination, "" = racine. */
export async function moveEntry(root: string, path: string, dir: string) {
  const name = path.split("/").pop()!;
  const target = dir ? `${dir}/${name}` : name;
  if (target === path || dir === path || dir.startsWith(path + "/")) return;
  await doRename(root, path, target);
}

async function doRename(root: string, path: string, target: string, undo = true) {
  if (refuseIfReadOnly(root)) return;
  // Les références sont réécrites sur le disque puis relues : une frappe pas encore enregistrée serait écrasée.
  if (!(await saveAll(root))) return toast("error", "Certains fichiers n'ont pas pu être enregistrés : rien n'a été déplacé.");
  const changed = await guard(() => api.renameEntry(root, path, target));
  if (!changed) return;
  await followRename(root, path, target);
  await reloadAll(root);
  const msg = changed.length ? `Déplacé · références mises à jour dans ${changed.length} fichier(s)` : "Déplacé";
  if (undo) toast("success", msg, { label: "Annuler", run: () => void doRename(root, target, path, false) });
  else toast("success", "Remis comme avant");
}

/** Onglets, fichiers épinglés… suivent un chemin qui vient de changer sur le disque. */
export async function followRename(root: string, path: string, target: string) {
  const map = (x: string) => (x === path ? target : x.startsWith(path + "/") ? target + x.slice(path.length) : x);
  updateProject(root, (p) => {
    const remap = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [map(k), v]));
    return { tabs: p.tabs.map(map), active: p.active ? map(p.active) : null, buffers: remap(p.buffers), saved: remap(p.saved), rev: remap(p.rev), selectedDir: map(p.selectedDir), main: p.main ? map(p.main) : p.main };
  });
  moveAiRemarks(root, map);
  await followSpellOffRename(root, path, target);
  await followPinnedRename(root, path, target);
}

const PICTURES = ["png", "jpg", "jpeg", "svg", "pdf", "gif", "webp"];

/** Bouton « Remplacer » d'une image ou d'un PDF : le fichier choisi prend son nom et sa place, l'ancien va à la corbeille. */
export async function replacePicture(root: string, path: string) {
  if (refuseIfReadOnly(root)) return;
  const source = await openDialog({ title: t("Choisir le fichier qui prend la place de « {f} »", { f: basename(path) }), filters: [{ name: t("Images et PDF"), extensions: PICTURES }] });
  if (!source) return;
  // Si le format change, les références sont réécrites sur le disque : une frappe pas encore enregistrée serait écrasée.
  if (!(await saveAll(root))) return toast("error", "Certains fichiers n'ont pas pu être enregistrés : rien n'a été remplacé.");
  const done = await guard(async () => {
    try {
      return await api.replaceFile(root, path, source);
    } catch (e) {
      if (!errMsg(e).startsWith(TRASH_REFUSED)) throw e;
      return (await askPermanent(path)(errMsg(e))) ? await api.replaceFile(root, path, source, true) : undefined;
    }
  });
  if (!done) return;
  if (done.path !== path) await followRename(root, path, done.path);
  await reloadAll(root);
  // L'image ouverte est relue, et le document recalculé même si la liste des fichiers n'a pas changé.
  updateProject(root, (p) => ({ rev: { ...p.rev, [done.path]: (p.rev[done.path] ?? 0) + 1 } }));
  requestCompile(root, true);
  scheduleGitRefresh(root);
  toast("success", done.path === path
    ? t("« {f} » est remplacé. L'ancien fichier est dans la corbeille.", { f: basename(path) })
    : t("Remplacé. Le format a changé : le fichier s'appelle maintenant « {f} », et le code a été mis à jour.", { f: basename(done.path) }));
}

/** Retire des onglets et des tampons tout ce qui se trouve sous `path` (après suppression sur le disque). */
function forgetEntry(root: string, path: string) {
  updateProject(root, (q) => {
    const inside = (x: string) => x === path || x.startsWith(path + "/");
    const tabs = q.tabs.filter((t) => !inside(t));
    const buffers = { ...q.buffers };
    const saved = { ...q.saved };
    Object.keys(buffers).filter(inside).forEach((k) => { delete buffers[k]; delete saved[k]; });
    return { tabs, buffers, saved, active: q.active && inside(q.active) ? tabs[0] ?? null : q.active, selectedDir: inside(q.selectedDir) ? "" : q.selectedDir };
  });
}

export async function deleteEntry(root: string, path: string) {
  if (refuseIfReadOnly(root)) return;
  const p = getProject(root);
  if (p?.main === path) return toast("error", "C'est le fichier principal : désignez-en un autre (★) avant de le supprimer.");
  if (deletesInstructions(path, (p?.tree ?? []).filter((e) => !e.is_dir).map((e) => e.path))) return toast("error", "Le fichier des consignes de l'IA ne peut pas être supprimé (vous pouvez le déplacer ou le renommer : l'IA le retrouve partout). Pour ne plus l'utiliser, videz-le.");
  const ok = await askConfirm({
    title: "Mettre à la corbeille",
    message: `Mettre « ${path} » à la corbeille ? Vous pourrez le récupérer avec le bouton Corbeille, à gauche.`,
    confirm: "Mettre à la corbeille",
    danger: true,
  });
  if (!ok) return;
  if (!(await guard(() => trashEntry(root, path)))) return;
  forgetEntry(root, path);
  await forgetPinnedEntry(root, path);
  await reloadAll(root);
  void countTrash(root);
}

/** Compte ce qui a été supprimé du projet et se trouve encore dans la corbeille : le bouton n'apparaît que s'il y a quelque chose. */
export async function countTrash(root: string) {
  const n = (await api.trashLists([root]).catch(() => null))?.[0]?.length ?? 0; // Mac : la corbeille ne se lit pas, pas de bouton
  if (getProject(root) && (useStore.getState().trashCount[root] ?? 0) !== n) useStore.setState((s) => ({ trashCount: { ...s.trashCount, [root]: n } }));
}

/** Page Corbeille : remet un fichier à sa place. */
export async function restoreTrash(root: string, x: Trashed) {
  if (refuseIfReadOnly(root)) return;
  const rel = await guard(() => api.trashRestore(root, x.id));
  if (!rel) return;
  if (getProject(root)) { await reloadAll(root); void countTrash(root); }
  toast("success", t("« {f} » est revenu dans le projet", { f: rel }));
}

/** Efface pour toujours des éléments de la corbeille (la confirmation a eu lieu sur le bouton). */
export async function purgeTrash(root: string, ids: string[]) {
  if (refuseIfReadOnly(root)) return;
  await guard(() => api.trashPurge(root, ids));
  void countTrash(root);
}

/** Page Corbeille : remet un dossier de projet entier à sa place ; il revient sur l'accueil. */
export async function restoreProject(x: Trashed) {
  const path = await guard(() => api.trashProjectRestore(x.id));
  if (!path) return;
  await refreshRecent();
  toast("success", t("« {name} » est revenu à sa place et sur l'accueil.", { name: basename(path.replace(/\\/g, "/")) }));
}

/** Efface pour toujours un dossier de projet de la corbeille (la confirmation a eu lieu sur le bouton). */
export const purgeProject = (x: Trashed) => guard(() => api.trashProjectPurge(x.id));

/** Message du moteur quand la corbeille de l'ordinateur refuse (disque réseau, clé USB, Linux sans corbeille…). */
const TRASH_REFUSED = "La corbeille de l'ordinateur n'a pas accepté";

/**
 * Met `path` à la corbeille de l'ordinateur. Si la corbeille refuse, demande (une seule fois par appel de `ask`)
 * s'il faut le supprimer définitivement. Renvoie `true` si l'entrée a disparu ; les autres erreurs remontent.
 */
async function trashEntry(root: string, path: string, ask: (reason: string) => Promise<boolean> = askPermanent(path)): Promise<boolean> {
  try {
    await api.deleteEntry(root, path);
    return true;
  } catch (e) {
    if (!errMsg(e).startsWith(TRASH_REFUSED)) throw e;
    if (!(await ask(errMsg(e)))) return false;
    await api.deleteEntry(root, path, true);
    return true;
  }
}

const askPermanent = (what: string) => (reason: string) => askConfirm({
  title: "Supprimer définitivement ?",
  message: `${t(reason)}\n\n${t("« {0} » ne pourra pas aller à la corbeille. Le supprimer définitivement ? (Ce qui a déjà été enregistré avec Git reste dans l'historique.)", { 0: what })}`,
  confirm: "Supprimer définitivement",
  danger: true,
});

/** Met plusieurs fichiers à la corbeille sans nouvelle boîte de confirmation (la confirmation a eu lieu dans la fenêtre appelante). Renvoie ceux qui ont disparu. */
export async function removeEntries(root: string, paths: string[]): Promise<string[]> {
  const main = getProject(root)?.main;
  const files = (getProject(root)?.tree ?? []).filter((e) => !e.is_dir).map((e) => e.path);
  const done: string[] = [];
  // Corbeille refusée : une seule question pour toute la sélection.
  let permanent: Promise<boolean> | null = null;
  const ask = (reason: string) => (permanent ??= askPermanent(paths.length === 1 ? paths[0] : t("{0} fichiers", { 0: paths.length }))(reason));
  for (const path of paths) {
    if (deletesInstructions(path, files)) { toast("error", "Le fichier des consignes de l'IA ne peut pas être supprimé (vous pouvez le déplacer ou le renommer : l'IA le retrouve partout). Pour ne plus l'utiliser, videz-le."); continue; }
    if (path === main) { toast("error", "C'est le fichier principal : désignez-en un autre (★) avant de le supprimer."); continue; }
    try { if (!(await trashEntry(root, path, ask))) continue; done.push(path); forgetEntry(root, path); await forgetPinnedEntry(root, path); }
    catch (e) { toast("error", `${path} : ${errMsg(e)}`); }
  }
  if (done.length) await reloadAll(root);
  return done;
}

export async function setMainFile(root: string, path: string) {
  if (refuseIfReadOnly(root)) return;
  if (await guard(async () => { await api.setMainFile(root, path); return true; })) {
    await refreshTree(root);
    updateProject(root, { compileMode: "main" });
    requestCompile(root, true);
    toast("success", `« ${path} » est maintenant le fichier principal`);
    scheduleGitRefresh(root);
  }
}

export async function importWithDialog(root: string) {
  if (refuseIfReadOnly(root)) return;
  const picked = await openDialog({ multiple: true, directory: false, title: t("Importer des fichiers (images, PDF, .typ…)") });
  if (!picked) return;
  await importInto(root, Array.isArray(picked) ? picked : [picked]);
}

export async function importDropped(paths: string[]) {
  const root = focusedRoot();
  if (root && paths.length) await importInto(root, paths);
}

async function importInto(root: string, paths: string[]) {
  if (refuseIfReadOnly(root)) return;
  const p = getProject(root);
  if (!p) return;
  const allTypst = paths.every((x) => x.toLowerCase().endsWith(".typ"));
  const dest = p.selectedDir || (allTypst ? "" : "assets");
  const created = await guard(() => api.importPaths(root, dest, paths));
  if (!created) return;
  await refreshTree(root);
  scheduleGitRefresh(root);
  const first = created[0];
  const kind = first ? kindOf(getProject(root)!, first) : undefined;
  const insertable = created.length === 1 && (kind === "image" || kind === "pdf");
  toast(
    "success",
    `${created.length} fichier(s) importé(s)${dest ? ` dans ${dest}/` : ""}`,
    // Typst lit le chemin depuis le dossier du fichier ouvert (au moment du clic).
    insertable ? { label: "Insérer dans le code", run: () => {
      const active = getProject(root)?.active;
      editors[root]?.insert(`#image("${pathFrom(active && isTypst(active) ? active : null, first)}", width: 80%)\n`);
    } } : undefined,
  );
}
