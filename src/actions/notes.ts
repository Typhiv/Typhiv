// Notes écrites dans l'écran du présentateur, vues de la fenêtre principale. Pendant la présentation, ce qui est tapé est
// gardé en mémoire (`useNoteDrafts`) ; « Enregistrer » l'écrit tout de suite dans le document, sinon la question est posée
// en quittant la présentation. Une note nouvelle : l'endroit est cherché par le moteur (note_spot.rs) et ESSAYÉ en mémoire,
// il n'est gardé que si la note tombe sur la bonne diapositive et si aucune page ne change d'aspect.
// (Partie de src/actions.ts : les composants importent toujours depuis « ../actions ».)
import { create } from "zustand";
import { isTauri } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { api, errMsg, type NoteSpot } from "../api";
import { t } from "../i18n";
import { editors } from "../lib/bridge";
import { EV, type NoteDoneMsg, type NoteDraft, type NoteDraftMsg, type NoteSaveMsg } from "../lib/second-window";
import { makeSerial } from "../lib/serial";
import { bracketsOk, noteLines, notesImport, plainNote } from "../lib/slides";
import { getProject, toast } from "../store";
import { compileTarget, overlayOf } from "./compile";
import { saveFile, writeRange } from "./files";
import { refreshTree } from "./projects";

/** Notes tapées et pas encore écrites dans le document, par projet puis par première page de la diapositive. */
export const useNoteDrafts = create<Record<string, Record<number, NoteDraft>>>(() => ({}));
export const draftsOf = (root: string): NoteDraft[] => Object.values(useNoteDrafts.getState()[root] ?? {}).sort((a, b) => a.first - b.first);

/** L'écran du présentateur reçoit les notes en attente (à son ouverture, et quand elles sont enregistrées ou oubliées). */
const tell = (root: string) => { if (isTauri()) void emit(EV.noteDrafts, { root, drafts: draftsOf(root) }).catch(() => {}); };

/** Garde en mémoire ce qui est tapé (`null` : rien à garder pour cette diapositive). */
export function holdNote(root: string, first: number, draft: NoteDraft | null) {
  const next = { ...useNoteDrafts.getState()[root] };
  if (draft && draft.text !== (draft.was ?? "")) next[first] = draft; else delete next[first];
  useNoteDrafts.setState({ [root]: next });
}

export function dropNotes(root: string) {
  useNoteDrafts.setState({ [root]: {} });
  tell(root);
}

const textOf = async (root: string, file: string) => {
  const p = getProject(root), h = editors[root];
  return p?.active === file && h ? h.getText() : (p?.buffers[file] ?? (await api.readText(root, file)));
};

type Done = { ok: boolean; error?: string };
const oneByOne = makeSerial();
/** Écrit une note dans le document et l'enregistre. Rien n'est changé si aucun endroit ne convient. */
export const saveNote = (root: string, d: NoteDraft): Promise<Done> => oneByOne(root, () => write(root, d).catch((e) => ({ ok: false, error: errMsg(e) })));

async function write(root: string, d: NoteDraft): Promise<Done> {
  const p = getProject(root), main = p && compileTarget(p);
  if (!p || !main) return { ok: false, error: t("Le projet n'est plus ouvert.") };
  // Le document a pu gagner ou perdre des pages depuis : la diapositive est retrouvée à son image.
  const same = p.compile.pages.findIndex((g) => g.hash === d.hash);
  const first = p.compile.pages[d.first]?.hash === d.hash || same < 0 ? d.first : same;
  const last = first + d.last - d.first;
  const text = d.text.trim();
  const request = { root, main, overlay: overlayOf(p) };
  const { note, spots } = await api.noteSpots(request, first, last);
  if ((note?.text ?? null) !== d.was) return { ok: false, error: t("La note de cette diapositive a été changée ailleurs entre-temps : votre texte n'a pas été enregistré.") };
  if (!note && !text) return { ok: true };

  const places: NoteSpot[] = note ? [{ file: note.file, at: note.from, before: "", after: "" }] : spots;
  // Tel que tapé (Typst : *gras*…) ; sinon en simple texte, pour « 50 $ » ou un crochet oublié.
  let ways = note ? [text, plainNote(text)] : [noteLines(text), noteLines(plainNote(text))];
  if (!bracketsOk(text)) ways = [ways[1]!];
  for (const s of places) {
    const old = await textOf(root, s.file);
    for (const way of [...ways]) {
      const at = note ? { from: note.from, to: note.to, insert: way } : { from: s.at, to: s.at, insert: `${s.before}#notes[${way}]${s.after}` };
      const withNote = old.slice(0, at.from) + at.insert + old.slice(at.to);
      const imp = note ? null : notesImport(withNote, s.file);
      const next = imp ? withNote.slice(0, imp.at) + imp.insert + withNote.slice(imp.at) : withNote;
      const r = await api.noteFits(request, { [s.file]: next }, first, last, !!text);
      if (r === "error" && ways.length > 1) { ways = ways.slice(1); continue; } // ce texte ne compile pas : inutile de le réessayer ailleurs
      if (r !== "ok") break;
      if (!note && (await api.slidesHelper(root))) void refreshTree(root, true);
      if ((await textOf(root, s.file)) !== old) return { ok: false, error: t("Le fichier a changé entre-temps : réessayez dans un instant.") };
      await writeRange(root, s.file, old, at);
      if (imp) await writeRange(root, s.file, withNote, { from: imp.at, to: imp.at, insert: imp.insert });
      return (await saveFile(root, s.file)) ? { ok: true } : { ok: false, error: t("La note n'a pas pu être enregistrée.") };
    }
  }
  return { ok: false, error: t("Aucun endroit sûr trouvé pour cette note : écrivez #notes[…] dans le document, sur cette diapositive.") };
}

/** Écrit toutes les notes en attente. Celles qui n'ont pas pu l'être restent en mémoire, avec la raison affichée. */
export async function keepNotes(root: string): Promise<boolean> {
  let n = 0, failed = 0;
  for (const d of draftsOf(root)) {
    const r = await saveNote(root, d);
    if (r.ok) { n++; holdNote(root, d.first, null); }
    else { failed++; toast("error", t("Note de la diapositive {n} : {err}", { n: d.slide, err: r.error ?? "" }), undefined, { sticky: true }); }
  }
  tell(root);
  if (n) toast("success", t("{n} note(s) enregistrée(s) dans le document.", { n }));
  return failed === 0;
}

/** Fenêtre principale : écoute l'écran du présentateur ; à appeler une fois au démarrage. */
export function watchNotes() {
  if (!isTauri()) return;
  void listen<NoteDraftMsg>(EV.noteDraft, (e) => holdNote(e.payload.root, e.payload.first, e.payload.draft)).catch(() => {});
  void listen<NoteSaveMsg>(EV.noteEdit, async (e) => {
    const { root, draft } = e.payload;
    holdNote(root, draft.first, draft);
    const r = await saveNote(root, draft);
    // Retapée pendant l'enregistrement : la suite reste à enregistrer.
    if (r.ok && useNoteDrafts.getState()[root]?.[draft.first]?.text === draft.text) holdNote(root, draft.first, null);
    void emit(EV.noteDone, { root, first: draft.first, text: draft.text, ...r } satisfies NoteDoneMsg).catch(() => {});
  }).catch(() => {});
  void listen<{ root: string }>(EV.hello, (e) => tell(e.payload.root)).catch(() => {});
}
