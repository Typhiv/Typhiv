// Presentation annotations, seen from the main window (the only one to keep them): in memory as long as the project is
// open, shared with the presenter screen, and kept in the `annotations.typ` layer if the user wants to
// (question asked when closing the project, or "Keep" button). Layer rules: src/lib/annotations.ts.
// (Part of src/actions.ts: components always import from "../actions".)
import { create } from "zustand";
import { isTauri } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { api, errMsg } from "../api";
import { t } from "../i18n";
import {
  ANNOTATIONS_JSON, ANNOTATIONS_TYP, OLD_ANNOTATIONS_JSON, OLD_ANNOTATIONS_TYP, checkAnn, diapoInsert, clearPage, count, emptyLayer, isEmpty, layerInsert, layerJson, parseLayer, replaceAnn, withAnn, withoutAnn,
  type Ann, type Layer,
} from "../lib/annotations";
import { EV, type LayerOp } from "../lib/second-window";
import { schemasImport } from "../lib/schemas";
import { askChoice, getProject, toast } from "../store";
import { previewOverlay, requestCompile } from "./compile";
import { followRename, openFile, reloadAll, saveAll, saveFile, writeRange } from "./files";
import { draftsOf, dropNotes, keepNotes } from "./notes";
import { refreshTree } from "./projects";
import { editors } from "../lib/bridge";

interface Held {
  layer: Layer;
  /** Changed since the last time it was kept (or loaded). */
  dirty: boolean;
  /** The layer kept on disk was loaded here (to edit it): its original text. */
  disk: string | null;
}

/** Annotations of each open project (key: project folder). */
export const useAnnotations = create<{ held: Record<string, Held> }>(() => ({ held: {} }));

const held = (root: string): Held => useAnnotations.getState().held[root] ?? { layer: emptyLayer(), dirty: false, disk: null };
export const layerOf = (root: string) => held(root).layer;
export const hasUnkept = (root: string) => held(root).dirty && !(isEmpty(held(root).layer) && held(root).disk === null);

/** Projects being presented, and layer hidden on request in the preview ("Layer" button of the preview). */
const annotating = new Set<string>();
export const useLayerHidden = create<Record<string, boolean>>(() => ({}));

/**
 * The preview (never the export) shows the kept layer, except during the presentation (it is editable there, drawn on top)
 * or when the user hid it: Typhiv then serves it an empty annotations.json, without writing anything to disk.
 */
function syncOverlay(root: string) {
  const want = (annotating.has(root) && held(root).disk !== null) || !!useLayerHidden.getState()[root];
  const had = previewOverlay.has(root);
  if (want && !had) { previewOverlay.set(root, { [ANNOTATIONS_JSON]: layerJson(emptyLayer()), [OLD_ANNOTATIONS_JSON]: layerJson(emptyLayer()) }); requestCompile(root, true); }
  else if (!want && had) { previewOverlay.delete(root); requestCompile(root, true); }
}

/** Shows or hides the annotation layer in the preview (the annotations stay in the project, the export keeps them). */
export function setLayerHidden(root: string, hidden: boolean) {
  useLayerHidden.setState({ [root]: hidden });
  syncOverlay(root);
}

function set(root: string, h: Held) {
  useAnnotations.setState((s) => ({ held: { ...s.held, [root]: h } }));
  if (isTauri()) void emit(EV.layer, { root, layer: h.layer }).catch(() => {});
}

/** Changes the layer in memory (from this window or the presenter screen). */
export function applyLayerOp(root: string, op: LayerOp) {
  const h = held(root);
  let layer = h.layer;
  if (op.kind === "clear") layer = clearPage(layer, op.page);
  else if (op.kind === "remove") layer = withoutAnn(layer, op.page, op.id);
  else {
    const a = checkAnn(op.ann);
    if (!a) return;
    layer = op.kind === "add" ? withAnn(layer, op.page, a) : replaceAnn(layer, op.page, a);
  }
  set(root, { ...h, layer, dirty: true });
}

export const addAnn = (root: string, page: number, ann: Ann) => applyLayerOp(root, { kind: "add", page, ann });

/**
 * Start of the presentation: the kept layer (if any) is loaded for editing, and hidden from the preview
 * meanwhile (it is drawn on top of the pages, like new annotations).
 */
export async function startAnnotating(root: string) {
  const h = held(root);
  if (h.disk === null) {
    const disk = await api.annotationsRead(root).catch(() => null);
    if (disk !== null) {
      const fromDisk = parseLayer(disk);
      // Annotations already added during this session come after those of the file.
      let layer = fromDisk;
      for (const [k, list] of Object.entries(h.layer.pages)) for (const a of list) layer = withAnn(layer, +k, a);
      set(root, { layer, dirty: h.dirty, disk });
    }
  }
  annotating.add(root);
  syncOverlay(root);
}

/** End of the presentation: the preview shows the kept layer again. */
export function stopAnnotating(root: string) {
  annotating.delete(root);
  syncOverlay(root);
}

/** Layer of an old project, still at the root: moved into the "annotations" folder (the `#import`s follow). */
async function tidy(root: string) {
  if (!getProject(root)?.tree.some((e) => e.path === OLD_ANNOTATIONS_TYP || e.path === OLD_ANNOTATIONS_JSON)) return;
  // The main file is rewritten on disk then read again: a keystroke not saved yet would be lost.
  if (!(await saveAll(root))) return;
  const moved = await api.annotationsTidy(root).catch(() => false); // impossible (file busy…): it stays where it was, and still works
  if (!moved) return;
  await followRename(root, OLD_ANNOTATIONS_TYP, ANNOTATIONS_TYP);
  await followRename(root, OLD_ANNOTATIONS_JSON, ANNOTATIONS_JSON);
  await reloadAll(root);
}

/** Keeps the annotations in the "annotations" folder: `annotations.json`, the layer `annotations.typ`, and the two lines adding it to the main file. */
export async function keepAnnotations(root: string): Promise<boolean> {
  if (!getProject(root)) return false;
  const h = held(root);
  const json = layerJson(h.layer);
  try {
    await tidy(root);
    const p = getProject(root);
    if (!p) return false;
    await api.annotationsWrite(root, json);
    const main = p.main;
    if (main) {
      const text = p.buffers[main] ?? (await api.readText(root, main));
      const ins = layerInsert(text, main);
      if (ins) {
        await writeRange(root, main, text, { from: ins.at, to: ins.at, insert: ins.insert });
        await saveFile(root, main);
      }
    }
  } catch (e) {
    toast("error", t("Les annotations n'ont pas pu être gardées : {err}", { err: errMsg(e) }), undefined, { sticky: true });
    return false;
  }
  set(root, { layer: h.layer, dirty: false, disk: json });
  if (!previewOverlay.has(root)) requestCompile(root, true);
  toast("success", isEmpty(h.layer) ? "Calque vidé : plus aucune annotation." : t("{n} annotation(s) gardée(s) dans le dossier « annotations ».", { n: count(h.layer) }));
  return true;
}

/** Forgets the annotations not kept (the kept layer, if any, stays as is on disk). */
export function dropAnnotations(root: string) {
  const h = held(root);
  set(root, { layer: h.disk !== null ? parseLayer(h.disk) : emptyLayer(), dirty: false, disk: h.disk });
}

/** The project closes: nothing is held in memory. */
export function forgetAnnotations(root: string) {
  previewOverlay.delete(root);
  annotating.delete(root);
  dropNotes(root);
  useLayerHidden.setState({ [root]: false });
  useAnnotations.setState((s) => { const next = { ...s.held }; delete next[root]; return { held: next }; });
}

/**
 * When leaving the presentation, and before closing the project: if some annotations or notes are not kept, we ask.
 * Returns `false` if the user stays (or if something could not be written): nothing is forgotten then.
 */
export async function askKeepAnnotations(root: string): Promise<boolean> {
  const drawn = hasUnkept(root), notes = draftsOf(root);
  if (!drawn && !notes.length) return true;
  const said: string[] = [];
  if (notes.length) said.push(t("Vous avez écrit des notes pendant la présentation (diapositive(s) {list}). Les ajouter au document ? Elles ne se voient que dans l'écran du présentateur, jamais dans le PDF.", { list: notes.map((d) => d.slide).join(", ") }));
  if (drawn) said.push(t("Vous avez annoté la présentation ({n} annotation(s)). Les garder dans un calque (dossier « annotations » du projet) ? Votre texte n'est pas modifié : seules deux lignes sont ajoutées en haut du fichier principal pour afficher le calque.", { n: count(layerOf(root)) }));
  const r = await askChoice({
    title: !notes.length ? "Garder vos annotations ?" : drawn ? "Enregistrer vos notes et vos annotations ?" : "Enregistrer vos notes ?",
    message: said.join("\n\n"),
    options: [
      { id: "drop", label: notes.length ? "Ne pas enregistrer" : "Ne pas garder", kind: "ghost" },
      { id: "keep", label: notes.length ? "Enregistrer" : "Garder les annotations", kind: "primary" },
    ],
  });
  if (r === null) return false;
  if (r === "keep") {
    const written = await keepNotes(root);
    return (!drawn || (await keepAnnotations(root))) && written;
  }
  if (drawn) dropAnnotations(root);
  dropNotes(root);
  return true;
}

/**
 * "/" menu: "Speaker note" or "Step-by-step reveal" was just inserted in `file`. Adds `diapo.typ`
 * to the project if it is not there, and its import at the top of the file.
 */
export async function ensureDiapo(root: string, file: string) {
  try {
    if (await api.slidesHelper(root)) void refreshTree(root, true);
    const p = getProject(root);
    if (!p) return;
    const h = editors[root];
    const text = p.active === file && h ? h.getText() : (p.buffers[file] ?? (await api.readText(root, file)));
    const ins = diapoInsert(text, file);
    if (ins) await writeRange(root, file, text, { from: ins.at, to: ins.at, insert: ins.insert });
  } catch (e) {
    toast("error", t("Impossible d'ajouter diapo.typ : {err}", { err: errMsg(e) }));
  }
}

/** Adds to the project the file drawing this diagram (`schema/cycle.typ`, to be edited freely) and its import at the top of the file. */
export async function ensureSchemas(root: string, file: string, fn: string) {
  try {
    const made = await api.schemasHelper(root, fn);
    if (made.added) {
      void refreshTree(root, true);
      toast("success", t("Les couleurs et la mise en page de ce schéma sont dans {file} : changez-les comme vous voulez.", { file: made.file }), { label: t("Ouvrir"), run: () => void openFile(root, made.file) });
    }
    const p = getProject(root);
    if (!p) return;
    const h = editors[root];
    const text = p.active === file && h ? h.getText() : (p.buffers[file] ?? (await api.readText(root, file)));
    const ins = schemasImport(text, made.file, fn, file);
    if (ins) await writeRange(root, file, text, { from: ins.at, to: ins.at, insert: ins.insert });
  } catch (e) {
    toast("error", t("Impossible d'ajouter le fichier du schéma : {err}", { err: errMsg(e) }));
  }
}

/** Main window: listens to the presenter screen (it annotates too); to be called once at startup. */
export function watchLayerOps() {
  if (!isTauri()) return;
  void listen<{ root: string; op: LayerOp }>(EV.layerOp, (e) => applyLayerOp(e.payload.root, e.payload.op)).catch(() => {});
  void listen<{ root: string }>(EV.hello, (e) => {
    const h = useAnnotations.getState().held[e.payload.root];
    if (h) void emit(EV.layer, { root: e.payload.root, layer: h.layer }).catch(() => {});
  }).catch(() => {});
}

