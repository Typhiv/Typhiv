// Fichiers modifiés en dehors de Typhiv (assistant IA dans un autre programme, synchronisation, autre éditeur…).
// (Partie de src/actions.ts : les composants importent toujours depuis « ../actions ».)
// Deux règles : un fichier ouvert montre toujours ce qu'il y a dans le dossier ; et rien n'est écrit par-dessus une version
// que Typhiv n'a pas encore lue. Si les deux ont changé, on demande.
import { api, type Entry } from "../api";
import { t } from "../i18n";
import { sameText } from "../lib/eol";
import { askChoice, getProject, toast, updateProject, useStore } from "../store";
import { requestCompile } from "./compile";
import { fileQueue, heldUntil, saveFile, scheduleGitRefresh, setBuffer } from "./files";

/** Texte du dossier s'il a été changé ailleurs : ni celui que Typhiv a lu ou écrit en dernier, ni celui qu'on va écrire. */
export async function outsideText(root: string, path: string, saved: string | undefined, text: string): Promise<string | null> {
  if (saved === undefined) return null;
  const disk = await api.readText(root, path).catch(() => null); // fichier disparu : on l'écrit de nouveau, comme avant
  return typeof disk !== "string" || sameText(disk, saved) || sameText(disk, text) ? null : disk;
}

/** Montre le texte du dossier dans l'onglet. */
function adopt(root: string, path: string, disk: string) {
  updateProject(root, (q) => ({ buffers: { ...q.buffers, [path]: disk }, saved: { ...q.saved, [path]: disk }, rev: { ...q.rev, [path]: (q.rev[path] ?? 0) + 1 } }));
}

/** Garde un texte à côté du fichier, sous un nom libre (« chapitre-ma-version.typ »). Renvoie ce nom. */
export async function keepCopy(root: string, path: string, text: string): Promise<string> {
  const dot = path.lastIndexOf(".");
  const [base, ext] = dot > path.lastIndexOf("/") + 1 ? [path.slice(0, dot), path.slice(dot)] : [path, ""];
  for (let n = 1; ; n++) {
    const name = `${base}-ma-version${n > 1 ? `-${n}` : ""}${ext}`;
    try { await api.createFile(root, name, text); return name; } catch (e) { if (n >= 50) throw e; }
  }
}

/** Questions en cours, par fichier. */
const asking = new Map<string, Promise<void>>();
/** Attend la réponse aux questions en cours (tout le projet, ou un fichier). Renvoie `false` s'il n'y en avait aucune. */
export async function clashesAnswered(root: string, path?: string): Promise<boolean> {
  const mine = [...asking].filter(([k]) => (path === undefined ? k.startsWith(root + "\0") : k === root + "\0" + path)).map(([, p]) => p);
  await Promise.all(mine);
  return mine.length > 0;
}

/** Une question à la fois : on attend que la fenêtre ouverte se ferme ; `null` si une autre prend sa place. */
async function ask(path: string): Promise<string | null> {
  while (useStore.getState().modal) await new Promise((r) => setTimeout(r, 200));
  return new Promise((done) => {
    void askChoice({
      title: "Fichier modifié des deux côtés",
      message: t("« {f} » a été modifié en dehors de Typhiv (IA, autre programme, synchronisation…) alors que vous l'aviez aussi changé ici. Quelle version garder ?", { f: path }),
      options: [
        { id: "mine", label: "La mienne" },
        { id: "both", label: "Les deux (la mienne dans un fichier à part)" },
        { id: "disk", label: "Celle du dossier", kind: "primary" },
      ],
    }).then((v) => { stop(); done(v); });
    const shown = useStore.getState().modal;
    const stop = useStore.subscribe((s) => { if (s.modal !== shown) { stop(); setTimeout(() => done(null), 50); } });
  });
}

/** Les deux versions ont changé : rien n'est écrit avant la réponse. Fermée sans répondre, la question revient à la frappe suivante. */
export function settleClash(root: string, path: string): Promise<void> {
  const key = root + "\0" + path;
  const now = asking.get(key) ?? settle(root, path, key).finally(() => asking.delete(key));
  asking.set(key, now);
  return now;
}

async function settle(root: string, path: string, key: string): Promise<void> {
  const answer = await ask(path);
  if (!answer) return;
  await fileQueue(key, async () => {
    const p = getProject(root);
    const mine = p?.buffers[path];
    const disk = await api.readText(root, path).catch(() => null); // relu : il a pu changer encore pendant la question
    if (!p || mine === undefined || typeof disk !== "string") return;
    if (answer === "mine") return updateProject(root, (q) => ({ saved: { ...q.saved, [path]: disk } })); // écrite juste après
    if (answer === "both") {
      const name = await keepCopy(root, path, mine).catch(() => null);
      if (!name) { toast("error", t("Votre version de « {f} » n'a pas pu être gardée à part : rien n'a été changé.", { f: path })); return; }
      toast("success", t("Votre version est gardée dans « {f} ».", { f: name }));
    } else {
      toast("info", t("« {f} » : la version du dossier est affichée.", { f: path }), { label: "Remettre la mienne", run: () => { if (getProject(root)?.buffers[path] !== undefined) { setBuffer(root, path, mine); updateProject(root, (q) => ({ rev: { ...q.rev, [path]: (q.rev[path] ?? 0) + 1 } })); } } });
    }
    adopt(root, path, disk);
  });
  await saveFile(root, path);
  scheduleGitRefresh(root);
  requestCompile(root, true);
}

/** Fichiers dont la date ou la taille a changé entre deux lectures du dossier. */
export function touched(before: Entry[], now: Entry[]): string[] {
  const old = new Map(before.map((e) => [e.path, e]));
  return now.filter((e) => { const o = old.get(e.path); return !e.is_dir && o && !o.is_dir && (o.size !== e.size || (o.modified !== undefined && e.modified !== undefined && o.modified !== e.modified)); }).map((e) => e.path);
}

/** Lecture d'un fichier qui vient de changer : l'autre programme l'écrit peut-être encore, on réessaie un peu. */
async function readSoon(root: string, path: string): Promise<string | null> {
  for (let n = 0; n < 4; n++) {
    if (n) await new Promise((r) => setTimeout(r, 150));
    const text = await api.readText(root, path).catch(() => null);
    if (typeof text === "string") return text;
  }
  return null;
}

/** Les onglets parmi `paths` montrent-ils ce qu'il y a dans le dossier ? Sinon, ils sont relus et l'aperçu refait. */
export function checkTabs(root: string, paths: string[]): Promise<void> {
  const open = getProject(root)?.buffers ?? {};
  return followDisk(root, paths.filter((f) => open[f] !== undefined), false);
}

/** Relit les fichiers ouverts parmi ceux qui ont changé dans le dossier, puis refait l'aperçu si besoin. */
export async function followDisk(root: string, paths: string[], git = true): Promise<void> {
  let redo = false;
  await heldUntil(root); // Git change les fichiers : ils seront relus tous ensemble à la fin
  await Promise.all(paths.map((path) => fileQueue(root + "\0" + path, async () => {
    // Dans la file d'écriture du fichier : une lecture ne peut pas croiser un enregistrement et ramener l'ancien texte.
    const open = getProject(root)?.buffers[path] !== undefined;
    if (!open) { redo ||= !/^(?:build\/|\.)/.test(path); return; }
    const disk = await readSoon(root, path);
    const p = getProject(root);
    const text = p?.buffers[path];
    if (typeof disk !== "string" || !p || text === undefined || p.saved[path] === undefined || sameText(disk, p.saved[path]!)) return;
    if (sameText(text, disk)) updateProject(root, (q) => ({ saved: { ...q.saved, [path]: text } }));
    else if (text === p.saved[path]) { adopt(root, path, disk); redo = true; }
    else void settleClash(root, path);
  })));
  if (!getProject(root)) return;
  if (git || redo) scheduleGitRefresh(root); // sans changement, ne pas relancer Git : c'est lui qui appelle `checkTabs`
  if (redo) requestCompile(root, true);
}
