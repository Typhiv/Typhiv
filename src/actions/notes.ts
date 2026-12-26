// Notes written in the presenter screen, seen from the main window. During the presentation, what is typed is
// kept in memory (`useNoteDrafts`); "Save" writes it at once into the document, otherwise the question is asked
// when leaving the presentation. A new note: the place is searched by the engine (note_spot.rs) and TRIED in memory,
// it is only kept if the note lands on the right slide and no page changes its look.
// (Part of src/actions.ts: components always import from "../actions".)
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

/** Notes typed and not written into the document yet, by project then by first page of the slide. */
export const useNoteDrafts = create<Record<string, Record<number, NoteDraft>>>(() => ({}));
export const draftsOf = (root: string): NoteDraft[] => Object.values(useNoteDrafts.getState()[root] ?? {}).sort((a, b) => a.first - b.first);

/** The presenter screen receives the pending notes (when it opens, and when they are saved or forgotten). */
const tell = (root: string) => { if (isTauri()) void emit(EV.noteDrafts, { root, drafts: draftsOf(root) }).catch(() => {}); };

/** Keeps in memory what is typed (`null`: nothing to keep for this slide). */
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
/** Writes a note into the document and saves it. Nothing is changed if no place is suitable. */
export const saveNote = (root: string, d: NoteDraft): Promise<Done> => oneByOne(root, () => write(root, d).catch((e) => ({ ok: false, error: errMsg(e) })));

async function write(root: string, d: NoteDraft): Promise<Done> {
  const p = getProject(root), main = p && compileTarget(p);
  if (!p || !main) return { ok: false, error: t("Le projet n'est plus ouvert.") };
  // The document may have gained or lost pages since: the slide is found by its image.
  const same = p.compile.pages.findIndex((g) => g.hash === d.hash);
  const first = p.compile.pages[d.first]?.hash === d.hash || same < 0 ? d.first : same;
  const last = first + d.last - d.first;
  const text = d.text.trim();
  const request = { root, main, overlay: overlayOf(p) };
  const { note, spots } = await api.noteSpots(request, first, last);
  if ((note?.text ?? null) !== d.was) return { ok: false, error: t("La note de cette diapositive a été changée ailleurs entre-temps : votre texte n'a pas été enregistré.") };
  if (!note && !text) return { ok: true };

  const places: NoteSpot[] = note ? [{ file: note.file, at: note.from, before: "", after: "" }] : spots;
  // As typed (Typst: *bold*…); otherwise as plain text, for "50 $" or a forgotten bracket.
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
      if (r === "error" && ways.length > 1) { ways = ways.slice(1); continue; } // this text does not compile: no use trying it elsewhere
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

/** Writes all the pending notes. Those that could not be written stay in memory, with the reason displayed. */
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

/** Main window: listens to the presenter screen; to be called once at startup. */
export function watchNotes() {
  if (!isTauri()) return;
  void listen<NoteDraftMsg>(EV.noteDraft, (e) => holdNote(e.payload.root, e.payload.first, e.payload.draft)).catch(() => {});
  void listen<NoteSaveMsg>(EV.noteEdit, async (e) => {
    const { root, draft } = e.payload;
    holdNote(root, draft.first, draft);
    const r = await saveNote(root, draft);
    // Typed again while saving: the rest is still to be saved.
    if (r.ok && useNoteDrafts.getState()[root]?.[draft.first]?.text === draft.text) holdNote(root, draft.first, null);
    void emit(EV.noteDone, { root, first: draft.first, text: draft.text, ...r } satisfies NoteDoneMsg).catch(() => {});
  }).catch(() => {});
  void listen<{ root: string }>(EV.hello, (e) => tell(e.payload.root)).catch(() => {});
}
