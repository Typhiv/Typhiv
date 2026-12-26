// Files modified outside Typhiv (AI assistant in another program, synchronisation, another editor…).
// (Part of src/actions.ts: components always import from "../actions".)
// Two rules: an open file always shows what is in the folder; and nothing is written over a version
// Typhiv has not read yet. If both changed, we ask.
import { api, type Entry } from "../api";
import { t } from "../i18n";
import { sameText } from "../lib/eol";
import { askChoice, getProject, toast, updateProject, useStore } from "../store";
import { requestCompile } from "./compile";
import { fileQueue, heldUntil, saveFile, scheduleGitRefresh, setBuffer } from "./files";

/** Text of the folder if it was changed elsewhere: neither the one Typhiv last read or wrote, nor the one about to be written. */
export async function outsideText(root: string, path: string, saved: string | undefined, text: string): Promise<string | null> {
  if (saved === undefined) return null;
  const disk = await api.readText(root, path).catch(() => null); // file gone: it is written again, as before
  return typeof disk !== "string" || sameText(disk, saved) || sameText(disk, text) ? null : disk;
}

/** Shows the folder's text in the tab. */
function adopt(root: string, path: string, disk: string) {
  updateProject(root, (q) => ({ buffers: { ...q.buffers, [path]: disk }, saved: { ...q.saved, [path]: disk }, rev: { ...q.rev, [path]: (q.rev[path] ?? 0) + 1 } }));
}

/** Keeps a text next to the file, under a free name ("chapitre-ma-version.typ"). Returns that name. */
export async function keepCopy(root: string, path: string, text: string): Promise<string> {
  const dot = path.lastIndexOf(".");
  const [base, ext] = dot > path.lastIndexOf("/") + 1 ? [path.slice(0, dot), path.slice(dot)] : [path, ""];
  for (let n = 1; ; n++) {
    const name = `${base}-ma-version${n > 1 ? `-${n}` : ""}${ext}`;
    try { await api.createFile(root, name, text); return name; } catch (e) { if (n >= 50) throw e; }
  }
}

/** Questions in progress, by file. */
const asking = new Map<string, Promise<void>>();
/** Waits for the answer to the questions in progress (whole project, or one file). Returns `false` if there were none. */
export async function clashesAnswered(root: string, path?: string): Promise<boolean> {
  const mine = [...asking].filter(([k]) => (path === undefined ? k.startsWith(root + "\0") : k === root + "\0" + path)).map(([, p]) => p);
  await Promise.all(mine);
  return mine.length > 0;
}

/** One question at a time: we wait for the open window to close; `null` if another takes its place. */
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

/** Both versions changed: nothing is written before the answer. Closed without an answer, the question comes back at the next keystroke. */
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
    const disk = await api.readText(root, path).catch(() => null); // read again: it may have changed once more during the question
    if (!p || mine === undefined || typeof disk !== "string") return;
    if (answer === "mine") return updateProject(root, (q) => ({ saved: { ...q.saved, [path]: disk } })); // written right after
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

/** Files whose date or size changed between two reads of the folder. */
export function touched(before: Entry[], now: Entry[]): string[] {
  const old = new Map(before.map((e) => [e.path, e]));
  return now.filter((e) => { const o = old.get(e.path); return !e.is_dir && o && !o.is_dir && (o.size !== e.size || (o.modified !== undefined && e.modified !== undefined && o.modified !== e.modified)); }).map((e) => e.path);
}

/** Reading a file that just changed: the other program may still be writing it, we retry a little. */
async function readSoon(root: string, path: string): Promise<string | null> {
  for (let n = 0; n < 4; n++) {
    if (n) await new Promise((r) => setTimeout(r, 150));
    const text = await api.readText(root, path).catch(() => null);
    if (typeof text === "string") return text;
  }
  return null;
}

/** Do the tabs among `paths` show what is in the folder? Otherwise, they are read again and the preview redone. */
export function checkTabs(root: string, paths: string[]): Promise<void> {
  const open = getProject(root)?.buffers ?? {};
  return followDisk(root, paths.filter((f) => open[f] !== undefined), false);
}

/** Reads again the open files among those that changed in the folder, then redoes the preview if needed. */
export async function followDisk(root: string, paths: string[], git = true): Promise<void> {
  let redo = false;
  await heldUntil(root); // Git is changing the files: they will all be read again together at the end
  await Promise.all(paths.map((path) => fileQueue(root + "\0" + path, async () => {
    // In the file's write queue: a read cannot cross a save and bring the old text back.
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
  if (git || redo) scheduleGitRefresh(root); // without a change, do not run Git again: it is Git that calls `checkTabs`
  if (redo) requestCompile(root, true);
}
