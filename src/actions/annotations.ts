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
  ANNOTATIONS_JSON, checkAnn, diapoInsert, clearPage, count, emptyLayer, isEmpty, layerInsert, layerJson, parseLayer, replaceAnn, withAnn, withoutAnn,
  type Ann, type Layer,
} from "../lib/annotations";
import { EV, type LayerOp, type NoteDoneMsg, type NoteEditMsg } from "../lib/second-window";
import { bracketsOk, replaceNote } from "../lib/slides";
import { schemasImport } from "../lib/schemas";
import { askChoice, getProject, toast } from "../store";
import { previewOverlay, requestCompile } from "./compile";
import { saveFile, writeRange } from "./files";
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
  if (want && !had) { previewOverlay.set(root, { [ANNOTATIONS_JSON]: layerJson(emptyLayer()) }); requestCompile(root, true); }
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

/** Garde les annotations : `annotations.json`, le calque `annotations.typ`, et les deux lignes qui l'ajoutent au fichier principal. */
export async function keepAnnotations(root: string): Promise<boolean> {
  const p = getProject(root);
  if (!p) return false;
  const h = held(root);
  const json = layerJson(h.layer);
  try {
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
  toast("success", isEmpty(h.layer) ? "Calque vidé : plus aucune annotation." : t("{n} annotation(s) gardée(s) dans annotations.typ.", { n: count(h.layer) }));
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
  useLayerHidden.setState({ [root]: false });
  useAnnotations.setState((s) => { const next = { ...s.held }; delete next[root]; return { held: next }; });
}

/**
 * Avant de fermer le projet : s'il reste des annotations pas gardées, on demande. Renvoie `false` si l'utilisateur reste.
 */
export async function askKeepAnnotations(root: string): Promise<boolean> {
  if (!hasUnkept(root)) return true;
  const n = count(layerOf(root));
  const r = await askChoice({
    title: "Garder vos annotations ?",
    message: t("Vous avez annoté la présentation ({n} annotation(s)). Les garder dans un calque « annotations.typ » ? Votre texte n'est pas modifié : seules deux lignes sont ajoutées en haut du fichier principal pour afficher le calque.", { n }),
    options: [
      { id: "drop", label: "Ne pas garder", kind: "ghost" },
      { id: "keep", label: "Garder dans annotations.typ", kind: "primary" },
    ],
  });
  if (r === null) return false;
  if (r === "keep") return keepAnnotations(root);
  dropAnnotations(root);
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
  void listen<NoteEditMsg>(EV.noteEdit, async (e) => {
    const r = await editNote(e.payload);
    void emit(EV.noteDone, { root: e.payload.root, ...r } satisfies NoteDoneMsg).catch(() => {});
  }).catch(() => {});
  void listen<{ root: string }>(EV.hello, (e) => {
    const h = useAnnotations.getState().held[e.payload.root];
    if (h) void emit(EV.layer, { root: e.payload.root, layer: h.layer }).catch(() => {});
  }).catch(() => {});
}

/**
 * Note retouchée dans l'écran du présentateur : remplace le texte entre les crochets de son `#notes[…]`, puis enregistre.
 * Rien n'est changé si le passage a bougé depuis la dernière compilation, ou si les crochets ne sont pas équilibrés.
 */
export async function editNote(m: NoteEditMsg): Promise<{ ok: boolean; error?: string }> {
  const p = getProject(m.root);
  if (!p) return { ok: false, error: t("Le projet n'est plus ouvert.") };
  if (!bracketsOk(m.text)) return { ok: false, error: t("Il manque un crochet [ ou ] : la note n'a pas été changée.") };
  try {
    const h = editors[m.root];
    const text = p.active === m.place.file && h ? h.getText() : (p.buffers[m.place.file] ?? (await api.readText(m.root, m.place.file)));
    const at = replaceNote(text, m.place, m.text);
    if (!at) return { ok: false, error: t("Le fichier a changé entre-temps : réessayez dans un instant.") };
    await writeRange(m.root, m.place.file, text, at);
    await saveFile(m.root, m.place.file);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: errMsg(e) };
  }
}
