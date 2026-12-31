// Writing aids: pasted images, bibliography and labels, code formatting.
// (Part of src/actions.ts: components always import from "../actions".)
import { api, errMsg, type SearchOptions } from "../api";
import { editors, refsCache } from "../lib/bridge";
import { figSlug, renderImageTemplate, uniqueLabel } from "../lib/fig-label";
import { isTypst } from "../lib/tree";
import { pathFrom } from "../lib/relpath";
import { definedLabelAt, labelAt, wordAt } from "../lib/fn-hover";
import { t } from "../i18n";
import { askText, focusedRoot, getProject, toast, useStore } from "../store";
import { refuseIfReadOnly } from "./access";
import { guard } from "./base";
import { settleCursor } from "./insert";
import { refreshTree } from "./projects";
import { saveAll, reloadAll } from "./files";
import { renameSource } from "./references";

// ───────────────────────── pasting an image (Ctrl+V) ─────────────────────────

export const DEFAULT_IMAGE_TEMPLATE = `#figure(\n  image("{path}", width: 80%),\n  caption: [Légende],\n) <{label}>`;

/** Labels already used in the project (last analysis). */
const usedLabels = (root: string) => (refsCache[root]?.labels ?? []).map((l) => l[0]);

/** Typst code of an image: figure + unique label <fig:name>, to be able to write @fig:name. `path` = null keeps `{path}` to fill in later. */
export function imageCode(root: string, fileName: string, path: string | null, tpl: string = imageTemplate()): string {
  const label = uniqueLabel(figSlug(fileName), usedLabels(root));
  return renderImageTemplate(tpl, { name: fileName.replace(/\.[^.]+$/, ""), path: path === null ? null : pathFromActive(root, path), label });
}

/** Path of a project file as it must be written in the open file (Typst starts from that file's folder). */
export function pathFromActive(root: string, target: string): string {
  const active = getProject(root)?.active;
  return pathFrom(active && isTypst(active) ? active : null, target);
}

export function imageTemplate(): string {
  const t = useStore.getState().settings.prefs["imageTemplate"];
  return typeof t === "string" && t.trim() ? t : DEFAULT_IMAGE_TEMPLATE;
}

/** Called by the editor when an image is pasted: opens the naming window. */
export async function pasteImageFromClipboard(root: string, file: File) {
  if (refuseIfReadOnly(root)) return;
  const buf = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  const url = URL.createObjectURL(file);
  const dims = await new Promise<{ w: number; h: number } | null>((res) => {
    const im = new Image();
    im.onload = () => res({ w: im.naturalWidth, h: im.naturalHeight });
    im.onerror = () => res(null);
    im.src = url;
  });
  useStore.setState({ modal: { type: "paste-image", root, file: file.name, mime: file.type, base64: btoa(bin), url, dims } });
}

/** Saves the image in the project and inserts the Typst code at the cursor. Never replaces an existing file. */
export async function commitPastedImage(root: string, rel: string, base64: string, tpl: string) {
  const saved = await guard(() => api.savePastedImage(root, rel, base64));
  if (saved === undefined) return false;
  await loadRefs(root, true);
  settleCursor(root);
  editors[root]?.insert(imageCode(root, saved.split("/").pop() ?? saved, saved, tpl));
  await refreshTree(root);
  toast("success", saved === rel ? `Image enregistrée : ${saved}` : `Le nom existait déjà : enregistrée sous ${saved}`);
  return true;
}

// ───────────────────────── references ─────────────────────────

/** Last analysis of the bibliography, by project (two folders open side by side each have their own delay). */
const refsAt = new Map<string, number>();
/** Reads the project's bibliography and labels again (at most once every 3 s unless `force`). */
export async function loadRefs(root: string, force = false) {
  if (!force && Date.now() - (refsAt.get(root) ?? 0) < 3000 && refsCache[root]) return refsCache[root];
  refsAt.set(root, Date.now());
  try {
    const r = await api.bibAnalyze(root);
    refsCache[root] = r;
    return r;
  } catch {
    return refsCache[root];
  }
}

/** Formats the open Typst file (typstyle) while keeping the cursor; Ctrl+Alt+L. */
export async function formatCurrent() {
  const root = focusedRoot();
  if (refuseIfReadOnly(root)) return;
  const h = root ? editors[root] : undefined;
  const path = root ? getProject(root)?.active : null;
  if (!root || !h || !path || !/\.typ$/i.test(path)) return toast("info", "Ouvrez un fichier .typ pour le mettre en forme.");
  try {
    const before = h.getText();
    const after = await api.formatTypst(before);
    if (after === before) return toast("info", "Le code était déjà bien présenté.");
    // Text modified during formatting: replacing it would erase what was just typed.
    if (h.getText() !== before) return toast("info", "Le texte a changé pendant la mise en forme : rien n'a été modifié, relancez-la.");
    h.replaceAll(after);
    toast("success", "Code mis en forme (Ctrl+Z pour annuler)");
  } catch (e) {
    toast("error", errMsg(e));
  }
}

/** "Replace all" (Search panel). Typing is saved first: modified files are read again afterwards. */
export async function replaceInProject(root: string, options: SearchOptions, withText: string): Promise<boolean> {
  if (!(await saveAll(root))) { toast("error", "Certains fichiers n'ont pas pu être enregistrés : rien n'a été remplacé."); return false; }
  const done = await guard(() => api.replaceProject(root, options, withText));
  if (!done) return false;
  await reloadAll(root);
  toast("success", `${done.reduce((a, d) => a + d[1], 0)} remplacement(s) dans ${done.length} fichier(s)`);
  return true;
}

/** Renames a function or variable of the project (`#let name`) in all files. */
export async function renameSymbol(root: string, old: string) {
  if (refuseIfReadOnly(root)) return;
  const to = await askText({ title: t("Renommer « {old} » partout", { old }), label: "Nouveau nom (chaque utilisation dans le projet sera mise à jour)", initial: old, confirm: "Renommer" });
  const name = to?.trim().replace(/^#/, "");
  if (!name || name === old) return;
  if (!(await saveAll(root))) return toast("error", "Certains fichiers n'ont pas pu être enregistrés : rien n'a été renommé.");
  const files = await guard(() => api.renameSymbol(root, old, name));
  if (!files) return;
  await reloadAll(root);
  toast("success", t("« {old} » renommé en « {name} » dans {n} fichier(s) (Ctrl+Z ne l'annule pas : renommez de nouveau si besoin)", { old, name, n: files.length }));
}

/** F2: renames what is under the cursor, label (`<x>`, `@x`) or name defined in the project (`#let`). */
export async function renameAt(root: string, line: string, col: number) {
  const label = labelAt(line, col) ?? definedLabelAt(line, col);
  if (label) return renameLabel(root, label);
  const word = wordAt(line, col);
  if (word) return renameSymbol(root, word);
  toast("info", "Placez le curseur sur une étiquette (@fig…) ou sur le nom d'une de vos fonctions pour la renommer partout.");
}

/** Renames a label <name> and all the project's @name references. */
export async function renameLabel(root: string, old: string) {
  if (refuseIfReadOnly(root)) return;
  // "@curie1910" is written in a .bib file too, "@hei" in a list: changing only the text would break the document.
  const source = refsCache[root]?.entries.find((e) => e.key === old);
  if (source) {
    const key = (await askText({ title: t("Renommer la source @{key}", { key: old }), label: "Nouveau mot après @ (changé dans le fichier .bib et dans tout le texte)", initial: old, confirm: "Renommer" }))?.trim().replace(/^@/, "");
    if (!key || key === old) return;
    const bad = await renameSource(root, source.file, old, key);
    if (bad) toast("error", bad);
    return;
  }
  if (refsCache[root]?.words?.some((w) => w[0] === old.split(":")[0])) return toast("info", "Ce mot vient du glossaire : il se change dans la fenêtre « Glossaire ».");
  const to = await askText({ title: `Renommer l'étiquette <${old}>`, label: "Nouveau nom (toutes les références @" + old + " seront mises à jour)", initial: old, confirm: "Renommer" });
  const name = to?.trim().replace(/^[<@]|>$/g, "");
  if (!name || name === old) return;
  // The files are rewritten on disk then read again: a keystroke not saved yet would be overwritten.
  if (!(await saveAll(root))) return toast("error", "Certains fichiers n'ont pas pu être enregistrés : l'étiquette n'a pas été renommée.");
  const files = await guard(() => api.renameLabel(root, old, name));
  if (!files) return;
  await reloadAll(root);
  toast("success", files.length ? `Étiquette renommée dans ${files.length} fichier(s)` : "Aucune référence trouvée à mettre à jour");
}
