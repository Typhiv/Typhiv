// Files and tabs: open, modify, save (in order), rename, delete, import.
// (Part of src/actions.ts: components always import from "../actions".)
import { open as openDialog } from "../lib/dialog";
import { api, errMsg, type Trashed } from "../api";
import { editors, received } from "../lib/bridge";
import { basename, isTypst, keepExtension } from "../lib/tree";
import { officeApp } from "../lib/office-files";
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
import { settleCursor } from "./insert";
import { refreshTree } from "./projects";
import { checkTabs, clashesAnswered, keepCopy, outsideText, settleClash } from "./disk";
import { requestCompile } from "./compile";
import { refreshGit } from "./git";
import { loadClaims } from "./claims";
import { followPinnedRename, forgetPinnedEntry } from "./pinned";
import { checkMentions } from "./mentions";
import { loadSuggestions, moveAiRemarks } from "./suggestions";
import { loadCommons, loadStatus } from "./team-work";
import { loadProjectSnippets } from "./snippets";

// ───────────────────────── files and tabs ─────────────────────────

const kindOf = (p: Project, path: string) => p.tree.find((e) => e.path === path)?.kind;
export const isTextKind = (k: string | undefined) => k === "typst" || k === "text" || k === "bib" || k === "other";

export async function openFile(root: string, path: string) {
  const p = getProject(root);
  if (!p) return;
  const kind = kindOf(p, path);
  if (isTextKind(kind) && !officeApp(path) && p.buffers[path] === undefined) {
    const text = await guard(() => api.readText(root, path));
    if (text === undefined) return;
    updateProject(root, (q) => ({ buffers: { ...q.buffers, [path]: text }, saved: { ...q.saved, [path]: text } }));
  }
  else if (p.buffers[path] !== undefined) await checkTabs(root, [path]); // already open: did it change in the folder?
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

/**
 * Closes every open file (asked by the user on 31 Dec 2026), each saved first like with its own ×. A file that could not be saved, and that
 * the person wants to keep, stays open. The active one goes last: the editor does not show the others one after the other.
 */
export async function closeAllTabs(root: string) {
  const p = getProject(root);
  if (!p?.tabs.length) return;
  const { tabs, active } = p;
  for (const f of [...tabs.filter((x) => x !== active), ...tabs.filter((x) => x === active)]) await closeTab(root, f);
  const left = getProject(root)?.tabs ?? [];
  const closed = tabs.filter((f) => !left.includes(f));
  if (!closed.length) return;
  toast("info", closed.length === 1 ? t("1 fichier fermé.") : t("{n} fichiers fermés.", { n: closed.length }), {
    label: t("Rouvrir"),
    run: () => void (async () => {
      for (const f of closed) if (getProject(root)?.tree.some((x) => x.path === f)) await openFile(root, f);
      if (active && getProject(root)?.tabs.includes(active)) setActive(root, active);
    })(),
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

/** Replaces a passage: in the editor if the file is displayed there (Ctrl+Z undoes it), otherwise in its tab. */
export async function writeRange(root: string, file: string, text: string, at: { from: number; to: number; insert: string }) {
  const h = editors[root];
  if (getProject(root)?.active === file && h && h.getText() === text) { h.replaceRange(at.from, at.to, at.insert); return; }
  updateProject(root, (q) => ({
    ...(q.buffers[file] === undefined ? { buffers: { ...q.buffers, [file]: text }, saved: { ...q.saved, [file]: text } } : {}),
    rev: { ...q.rev, [file]: (q.rev[file] ?? 0) + 1 }, tabs: q.tabs.includes(file) ? q.tabs : [...q.tabs, file],
  }));
  setBuffer(root, file, text.slice(0, at.from) + at.insert + text.slice(at.to));
}

/** Writes of one file go one after the other (never an old version written last). */
export const fileQueue = makeSerial();

/** Projects whose files Git is changing right now: saves wait until it is finished. */
const held = new Map<string, Promise<void>>();
export const heldUntil = (root: string) => held.get(root);
/** Last saves of a project being closed. */
const closing = new Map<string, Promise<unknown>>();

/**
 * During `work`, nothing is written into the folder by the editor: an automatic save falling at the wrong moment
 * replaced the version received from a colleague. What is typed stays on screen and is saved right after.
 */
export async function whileHeld<T>(root: string, work: () => Promise<T>): Promise<T> {
  while (held.get(root)) await held.get(root);
  let free = () => {};
  held.set(root, new Promise<void>((r) => { free = r; }));
  try {
    // Writes already started finish first.
    await Promise.all([closing.get(root), ...Object.keys(getProject(root)?.buffers ?? {}).map((f) => fileQueue(root + "\0" + f, async () => {}))]);
    return await work();
  } finally {
    held.delete(root);
    free();
  }
}

/** Writes the file to disk. Returns `false` if the write failed (the error is displayed). */
export function saveFile(root: string, path: string): Promise<boolean> {
  const wait = held.get(root);
  if (wait) return wait.then(() => saveFile(root, path));
  return fileQueue(root + "\0" + path, async () => {
    const before = getProject(root);
    const typed = before?.buffers[path];
    if (typed === undefined || typed === before?.saved[path]) return true;
    // Changed elsewhere since the last read: never write over it, ask.
    if ((await outsideText(root, path, before?.saved[path], typed)) !== null) { void settleClash(root, path); return false; }
    // The text is read at the moment of writing: it is always the most recent version that goes to disk.
    const text = getProject(root)?.buffers[path] ?? typed;
    const ok = await guard(async () => {
      await api.writeText(root, path, text).catch((e) => {
        // Read-only file or protected folder: "os error 5" (Windows), 13 or 30 (Mac, Linux) means nothing to anyone.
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

/** Saves all modified files. Returns `true` if everything is on disk. */
export async function saveAll(root: string): Promise<boolean> {
  const p = getProject(root);
  if (!p) return true;
  const results = await Promise.all(dirtyPaths(p).map((f) => saveFile(root, f)));
  return results.every(Boolean);
}

/**
 * Project being closed: the text of each modified file is taken at once (the project leaves memory right
 * after) then written, in the file's write queue, after any write in progress. Without this, closing the
 * folder less than a second after typing lost it.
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
      // A colleague's work arrived at that very moment: both are merged if possible.
      const both = wait && disk !== null ? merge3(saved!, text, disk) : null;
      if (both !== null) await api.writeText(root, path, both);
      // Changed elsewhere, and nobody left to answer: both versions are kept.
      else if (disk !== null) toast("info", t("« {f} » avait aussi changé en dehors de Typhiv : votre version est gardée dans « {g} ».", { f: path, g: await keepCopy(root, path, text) }));
      else await api.writeText(root, path, text);
      return true;
    })));
    return wait ? wait.then(write) : write();
  });
  const all = Promise.all(jobs).then((r) => r.every(Boolean));
  if (!wait) { // a pull starting now will wait for these writes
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
 * Reads the disk again: tree, open tabs, Git status, then recompiles.
 * `from`: a colleague's work just arrived; `conflicts`: files where one still has to choose between two texts.
 */
export async function reloadAll(root: string, from?: { conflicts: string[] }) {
  await refreshTree(root, false, false); // the open files are read again below
  void loadClaims(root);
  void checkMentions(root); // a colleague may have mentioned you in a comment
  void loadSuggestions(root);
  void loadStatus(root);
  void loadCommons(root, false);
  // Project dictionary and snippets: shared through Git, a colleague may have added some.
  void loadProjectWords(root);
  void loadProjectSnippets(root);
  const p = getProject(root);
  if (!p) return;
  const exists = new Set(p.tree.map((e) => e.path));
  const open = p.tabs.filter((t) => exists.has(t));
  const loaded = await Promise.all(
    open.filter((t) => isTextKind(kindOf(p, t)) && !officeApp(t)).map(async (t) => [t, await api.readText(root, t).catch(() => null)] as const),
  );
  /** Files changed on disk (pull, going back…) while a keystroke was not saved there yet. */
  const overwritten: [string, string][] = [];
  const merged: string[] = [];
  /** Deleted by a colleague while we were typing in it: the text only exists here. */
  const orphans: [string, string][] = [];
  updateProject(root, (q) => {
    const buffers = { ...q.buffers };
    const saved = { ...q.saved };
    const rev = { ...q.rev };
    for (const [t, text] of loaded) {
      if (text === null) continue;
      // File unchanged on disk since its last read or write: the text typed but not saved
      // yet (automatic save 0.8 s after typing) stays. Without this, deleting or renaming
      // another file right after typing erased the last words.
      if (q.saved[t] !== undefined && sameText(q.saved[t], text)) continue;
      const typed = buffers[t];
      let shown = text;
      if (typed !== undefined && typed !== q.saved[t] && !sameText(typed, text)) {
        // Typing was going on while the file changed: the typing and the new version are merged.
        const both = q.saved[t] === undefined ? null : merge3(q.saved[t]!, typed, text);
        if (both === null) overwritten.push([t, typed]);
        else if (!sameText(both, text)) { shown = both; merged.push(t); }
      }
      if (typed !== shown) rev[t] = (rev[t] ?? 0) + 1;
      if (from) received.set(root + "\0" + t, shown);
      buffers[t] = shown;
      saved[t] = text;
    }
    for (const t of Object.keys(buffers)) if (!exists.has(t)) {
      if (from && buffers[t] !== saved[t]) orphans.push([t, buffers[t]]);
      delete buffers[t]; delete saved[t];
    }
    return { buffers, saved, rev, tabs: open, active: q.active && exists.has(q.active) ? q.active : open[0] ?? null };
  });
  for (const f of merged) scheduleSave(root, f);
  for (const [f, typed] of orphans) {
    const copy = await keepCopy(root, f, typed).catch(() => null);
    if (copy) { toast("info", t("Votre version est gardée dans « {f} ».", { f: copy }), undefined, { sticky: true }); continue; }
    // The disk refuses the copy: the tab comes back with the text rather than losing it.
    updateProject(root, (q) => ({ buffers: { ...q.buffers, [f]: typed }, tabs: q.tabs.includes(f) ? q.tabs : [...q.tabs, f] }));
    toast("error", t("Votre version de « {f} » n'a pas pu être gardée à part : rien n'a été changé.", { f }));
  }
  if (orphans.length) await refreshTree(root, false, false);
  // The same passage changed on both sides. The disk version wins (otherwise the automatic save would erase a colleague's), but the typing
  // is not lost without warning: a button puts it back.
  for (const [f, typed] of overwritten) {
    // Git conflict pending: putting the typing back would erase the two texts to choose between.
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

/** Opens the folders containing `path`, so that a newly created file is visible in the list. */
function reveal(root: string, path: string) {
  updateProject(root, (p) => ({ collapsed: p.collapsed.filter((d) => !path.startsWith(d + "/")) }));
}

/** `dir`: folder offered at first ("" = root); the window allows choosing another. */
export async function newFile(root: string, dir: string) {
  if (refuseIfReadOnly(root)) return;
  await refreshTree(root, true); // a folder just created elsewhere is offered too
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

/** Moves a file or folder (drag and drop): `dir` = destination folder, "" = root. */
export async function moveEntry(root: string, path: string, dir: string) {
  const name = path.split("/").pop()!;
  const target = dir ? `${dir}/${name}` : name;
  if (target === path || dir === path || dir.startsWith(path + "/")) return;
  await doRename(root, path, target);
}

async function doRename(root: string, path: string, target: string, undo = true) {
  if (refuseIfReadOnly(root)) return;
  // References are rewritten on disk then read again: a keystroke not saved yet would be overwritten.
  if (!(await saveAll(root))) return toast("error", "Certains fichiers n'ont pas pu être enregistrés : rien n'a été déplacé.");
  const changed = await guard(() => api.renameEntry(root, path, target));
  if (!changed) return;
  await followRename(root, path, target);
  await reloadAll(root);
  const msg = changed.length ? `Déplacé · références mises à jour dans ${changed.length} fichier(s)` : "Déplacé";
  if (undo) toast("success", msg, { label: "Annuler", run: () => void doRename(root, target, path, false) });
  else toast("success", "Remis comme avant");
}

/** Tabs, pinned files… follow a path that just changed on disk. */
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

/** "Replace" button of an image or PDF: the chosen file takes its name and place, the old one goes to the trash. */
export async function replacePicture(root: string, path: string) {
  if (refuseIfReadOnly(root)) return;
  const source = await openDialog({ title: t("Choisir le fichier qui prend la place de « {f} »", { f: basename(path) }), filters: [{ name: t("Images et PDF"), extensions: PICTURES }] });
  if (!source) return;
  // If the format changes, references are rewritten on disk: a keystroke not saved yet would be overwritten.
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
  // The open image is read again, and the document recomputed even if the file list has not changed.
  updateProject(root, (p) => ({ rev: { ...p.rev, [done.path]: (p.rev[done.path] ?? 0) + 1 } }));
  requestCompile(root, true);
  scheduleGitRefresh(root);
  toast("success", done.path === path
    ? t("« {f} » est remplacé. L'ancien fichier est dans la corbeille.", { f: basename(path) })
    : t("Remplacé. Le format a changé : le fichier s'appelle maintenant « {f} », et le code a été mis à jour.", { f: basename(done.path) }));
}

/** Removes from the tabs and buffers everything under `path` (after deletion on disk). */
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

/** Counts what was deleted from the project and is still in the trash: the button only appears if there is something. */
export async function countTrash(root: string) {
  const n = (await api.trashLists([root]).catch(() => null))?.[0]?.length ?? 0; // Mac: the trash cannot be read, no button
  if (getProject(root) && (useStore.getState().trashCount[root] ?? 0) !== n) useStore.setState((s) => ({ trashCount: { ...s.trashCount, [root]: n } }));
}

/** Trash page: puts a file back in place. */
export async function restoreTrash(root: string, x: Trashed) {
  if (refuseIfReadOnly(root)) return;
  const rel = await guard(() => api.trashRestore(root, x.id));
  if (!rel) return;
  if (getProject(root)) { await reloadAll(root); void countTrash(root); }
  toast("success", t("« {f} » est revenu dans le projet", { f: rel }));
}

/** Erases items of the trash forever (the confirmation took place on the button). */
export async function purgeTrash(root: string, ids: string[]) {
  if (refuseIfReadOnly(root)) return;
  await guard(() => api.trashPurge(root, ids));
  void countTrash(root);
}

/** Trash page: puts a whole project folder back in place; it returns to the home page. */
export async function restoreProject(x: Trashed) {
  const path = await guard(() => api.trashProjectRestore(x.id));
  if (!path) return;
  await refreshRecent();
  toast("success", t("« {name} » est revenu à sa place et sur l'accueil.", { name: basename(path.replace(/\\/g, "/")) }));
}

/** Erases a project folder of the trash forever (the confirmation took place on the button). */
export const purgeProject = (x: Trashed) => guard(() => api.trashProjectPurge(x.id));

/** Engine message when the system trash refuses (network drive, USB stick, Linux without a trash…). */
const TRASH_REFUSED = "La corbeille de l'ordinateur n'a pas accepté";

/**
 * Sends `path` to the system trash. If the trash refuses, asks (once per call of `ask`)
 * whether to delete it permanently. Returns `true` if the entry is gone; other errors are passed on.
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

/** Sends several files to the trash without a new confirmation box (the confirmation took place in the calling window). Returns those that are gone. */
export async function removeEntries(root: string, paths: string[]): Promise<string[]> {
  const main = getProject(root)?.main;
  const files = (getProject(root)?.tree ?? []).filter((e) => !e.is_dir).map((e) => e.path);
  const done: string[] = [];
  // Trash refused: a single question for the whole selection.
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
    // Typst reads the path from the open file's folder (at the time of the click).
    insertable ? { label: "Insérer dans le code", run: () => {
      const active = getProject(root)?.active;
      settleCursor(root);
      editors[root]?.insert(`#image("${pathFrom(active && isTypst(active) ? active : null, first)}", width: 80%)\n`);
    } } : created.length === 1 && first && officeApp(first) ? { label: "Ouvrir", run: () => void openFile(root, first) } : undefined,
  );
}
