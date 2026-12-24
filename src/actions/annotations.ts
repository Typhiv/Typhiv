// Annotations de la présentation, vues de la fenêtre principale (seule à les garder) : en mémoire tant que le projet est
// ouvert, partagées avec l'écran du présentateur, et gardées dans le calque `annotations.typ` si l'utilisateur le veut
// (question posée à la fermeture du projet, ou bouton « Garder »). Règles du calque : src/lib/annotations.ts.
// (Partie de src/actions.ts : les composants importent toujours depuis « ../actions ».)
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
import { followRename, reloadAll, saveAll, saveFile, writeRange } from "./files";
import { draftsOf, dropNotes, keepNotes } from "./notes";
import { refreshTree } from "./projects";
import { editors } from "../lib/bridge";

interface Held {
  layer: Layer;
  /** Changé depuis la dernière fois qu'il a été gardé (ou chargé). */
  dirty: boolean;
  /** Le calque gardé sur le disque a été chargé ici (pour le retoucher) : son texte d'origine. */
  disk: string | null;
}

/** Annotations de chaque projet ouvert (clé : dossier du projet). */
export const useAnnotations = create<{ held: Record<string, Held> }>(() => ({ held: {} }));

const held = (root: string): Held => useAnnotations.getState().held[root] ?? { layer: emptyLayer(), dirty: false, disk: null };
export const layerOf = (root: string) => held(root).layer;
export const hasUnkept = (root: string) => held(root).dirty && !(isEmpty(held(root).layer) && held(root).disk === null);

/** Projets en cours de présentation, et calque caché à la demande dans l’aperçu (bouton « Calque » de l’aperçu). */
const annotating = new Set<string>();
export const useLayerHidden = create<Record<string, boolean>>(() => ({}));

/**
 * L’aperçu (jamais l’export) montre le calque gardé, sauf pendant la présentation (il y est retouchable, dessiné par-dessus)
 * ou quand l’utilisateur l’a caché : alors Typhiv lui sert un annotations.json vide, sans rien écrire sur le disque.
 */
function syncOverlay(root: string) {
  const want = (annotating.has(root) && held(root).disk !== null) || !!useLayerHidden.getState()[root];
  const had = previewOverlay.has(root);
  if (want && !had) { previewOverlay.set(root, { [ANNOTATIONS_JSON]: layerJson(emptyLayer()), [OLD_ANNOTATIONS_JSON]: layerJson(emptyLayer()) }); requestCompile(root, true); }
  else if (!want && had) { previewOverlay.delete(root); requestCompile(root, true); }
}

/** Montre ou cache le calque d’annotations dans l’aperçu (les annotations restent dans le projet, l’export les garde). */
export function setLayerHidden(root: string, hidden: boolean) {
  useLayerHidden.setState({ [root]: hidden });
  syncOverlay(root);
}

function set(root: string, h: Held) {
  useAnnotations.setState((s) => ({ held: { ...s.held, [root]: h } }));
  if (isTauri()) void emit(EV.layer, { root, layer: h.layer }).catch(() => {});
}

/** Change le calque en mémoire (depuis cette fenêtre ou l'écran du présentateur). */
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
 * Début de la présentation : le calque gardé (s'il y en a un) est chargé pour être retouché, et caché de l'aperçu
 * pendant ce temps (il est dessiné par-dessus les pages, comme les nouvelles annotations).
 */
export async function startAnnotating(root: string) {
  const h = held(root);
  if (h.disk === null) {
    const disk = await api.annotationsRead(root).catch(() => null);
    if (disk !== null) {
      const fromDisk = parseLayer(disk);
      // Les annotations déjà posées pendant cette séance passent après celles du fichier.
      let layer = fromDisk;
      for (const [k, list] of Object.entries(h.layer.pages)) for (const a of list) layer = withAnn(layer, +k, a);
      set(root, { layer, dirty: h.dirty, disk });
    }
  }
  annotating.add(root);
  syncOverlay(root);
}

/** Fin de la présentation : l'aperçu montre de nouveau le calque gardé. */
export function stopAnnotating(root: string) {
  annotating.delete(root);
  syncOverlay(root);
}

/** Calque d'un ancien projet, encore à la racine : rangé dans le dossier « annotations » (les `#import` suivent). */
async function tidy(root: string) {
  if (!getProject(root)?.tree.some((e) => e.path === OLD_ANNOTATIONS_TYP || e.path === OLD_ANNOTATIONS_JSON)) return;
  // Le fichier principal est réécrit sur le disque puis relu : une frappe pas encore enregistrée serait perdue.
  if (!(await saveAll(root))) return;
  const moved = await api.annotationsTidy(root).catch(() => false); // impossible (fichier occupé…) : il reste où il était, et marche toujours
  if (!moved) return;
  await followRename(root, OLD_ANNOTATIONS_TYP, ANNOTATIONS_TYP);
  await followRename(root, OLD_ANNOTATIONS_JSON, ANNOTATIONS_JSON);
  await reloadAll(root);
}

/** Garde les annotations dans le dossier « annotations » : `annotations.json`, le calque `annotations.typ`, et les deux lignes qui l'ajoutent au fichier principal. */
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

/** Oublie les annotations pas gardées (le calque gardé, s'il y en a un, reste tel quel sur le disque). */
export function dropAnnotations(root: string) {
  const h = held(root);
  set(root, { layer: h.disk !== null ? parseLayer(h.disk) : emptyLayer(), dirty: false, disk: h.disk });
}

/** Le projet se ferme : rien n'est retenu en mémoire. */
export function forgetAnnotations(root: string) {
  previewOverlay.delete(root);
  annotating.delete(root);
  dropNotes(root);
  useLayerHidden.setState({ [root]: false });
  useAnnotations.setState((s) => { const next = { ...s.held }; delete next[root]; return { held: next }; });
}

/**
 * En quittant la présentation, et avant de fermer le projet : s'il reste des annotations ou des notes pas gardées, on demande.
 * Renvoie `false` si l'utilisateur reste (ou si quelque chose n'a pas pu être écrit) : rien n'est alors oublié.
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
 * Menu « / » : « Note du présentateur » ou « Apparition pas à pas » vient d'être inséré dans `file`. Ajoute `diapo.typ`
 * au projet s'il n'y est pas, et son import en haut du fichier.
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

/** Ajoute schemas.typ au projet (s'il n'y est pas) et son import en haut du fichier (fenêtre « Schéma »). */
export async function ensureSchemas(root: string, file: string) {
  try {
    if (await api.schemasHelper(root)) void refreshTree(root, true);
    const p = getProject(root);
    if (!p) return;
    const h = editors[root];
    const text = p.active === file && h ? h.getText() : (p.buffers[file] ?? (await api.readText(root, file)));
    const ins = schemasImport(text, file);
    if (ins) await writeRange(root, file, text, { from: ins.at, to: ins.at, insert: ins.insert });
  } catch (e) {
    toast("error", t("Impossible d'ajouter schemas.typ : {err}", { err: errMsg(e) }));
  }
}

/** Fenêtre principale : écoute l'écran du présentateur (il annote aussi) ; à appeler une fois au démarrage. */
export function watchLayerOps() {
  if (!isTauri()) return;
  void listen<{ root: string; op: LayerOp }>(EV.layerOp, (e) => applyLayerOp(e.payload.root, e.payload.op)).catch(() => {});
  void listen<{ root: string }>(EV.hello, (e) => {
    const h = useAnnotations.getState().held[e.payload.root];
    if (h) void emit(EV.layer, { root: e.payload.root, layer: h.layer }).catch(() => {});
  }).catch(() => {});
}

