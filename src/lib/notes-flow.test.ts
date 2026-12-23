// Notes écrites dans l'écran du présentateur : gardées en mémoire, écrites au bon endroit, proposées en quittant.
import { beforeEach, describe, expect, it, vi } from "vitest";

const disk: Record<string, string> = {};
const spots: { note: unknown; spots: { file: string; at: number; before: string; after: string }[] } = { note: null, spots: [] };
/** Verdict du moteur pour chaque essai, d'après le texte essayé. */
let judge: (files: Record<string, string>) => string = () => "ok";
const tried: Record<string, string>[] = [];
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => false,
  invoke: (cmd: string, args: Record<string, unknown> = {}) => {
    if (cmd === "read_text") return Promise.resolve(disk[String(args.rel ?? args.path)] ?? "");
    if (cmd === "write_text") { disk[String(args.rel)] = String(args.content); return Promise.resolve(null); }
    if (cmd === "slides_helper") { const made = !("diapo.typ" in disk); disk["diapo.typ"] = "//"; return Promise.resolve(made); }
    if (cmd === "note_spots") return Promise.resolve(spots);
    if (cmd === "note_fits") { const c = args.changed as Record<string, string>; tried.push(c); return Promise.resolve(judge(c)); }
    if (cmd === "compile") return Promise.resolve({ ok: true, superseded: false, pages: [], diagnostics: [], ms: 1, words: 0, files: [] });
    return Promise.resolve(null);
  },
}));
import { askKeepAnnotations, addAnn, draftsOf, forgetAnnotations, hasUnkept, holdNote, saveNote } from "../actions";
import { emptyProject, useStore } from "../store";
import type { NoteDraft } from "./second-window";

const R = "C:\\Cours\\Expo", SRC = "= Été\nBonjour\n\n= Suite\n";
const draft = (text: string, more: Partial<NoteDraft> = {}): NoteDraft => ({ first: 0, last: 0, slide: 1, hash: "a", text, was: null, ...more });
const question = async () => {
  for (let i = 0; i < 50 && useStore.getState().modal?.type !== "choice"; i++) await new Promise((r) => setTimeout(r, 5));
  const m = useStore.getState().modal;
  if (m?.type !== "choice") throw new Error("pas de question");
  return m;
};
const text = () => useStore.getState().projects[R]!.buffers["main.typ"];

beforeEach(() => {
  for (const k of Object.keys(disk)) delete disk[k];
  tried.length = 0;
  judge = () => "ok";
  disk["main.typ"] = SRC;
  spots.note = null;
  spots.spots = [{ file: "main.typ", at: SRC.indexOf("\n\n"), before: "\n", after: "" }];
  forgetAnnotations(R);
  useStore.setState((s) => ({ modal: null, toasts: [], projects: { ...s.projects, [R]: { ...emptyProject(R), main: "main.typ", buffers: { "main.typ": SRC }, saved: { "main.typ": SRC }, tabs: ["main.typ"] } } }));
});

describe("écrire une note", () => {
  it("diapositive sans note : la note, l'import et diapo.typ sont ajoutés, et le fichier enregistré", async () => {
    expect(await saveNote(R, draft("Parler du *budget*"))).toEqual({ ok: true });
    expect(disk["main.typ"]).toBe('#import "diapo.typ": *\n= Été\nBonjour\n#notes[Parler du *budget*]\n\n= Suite\n');
    expect(text()).toBe(disk["main.typ"]);
    expect(tried[0]!["main.typ"]).toBe(disk["main.typ"]); // ce qui est écrit est exactement ce qui a été essayé
    expect("diapo.typ" in disk).toBe(true);
  });
  it("une page changerait d'aspect : l'endroit suivant est essayé", async () => {
    spots.spots.push({ file: "main.typ", at: 5, before: "\n", after: "" });
    judge = (c) => (c["main.typ"]!.includes("Bonjour\n#notes") ? "moved" : "ok");
    expect((await saveNote(R, draft("x"))).ok).toBe(true);
    expect(disk["main.typ"]).toContain("= Été\n#notes[x]\nBonjour");
  });
  it("aucun endroit ne convient : rien n'est écrit, et la raison est donnée", async () => {
    judge = () => "moved";
    const r = await saveNote(R, draft("x"));
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Aucun endroit/);
    expect([disk["main.typ"], text(), "diapo.typ" in disk]).toEqual([SRC, SRC, false]);
  });
  it("« 50 $ » ne compile pas : la note est écrite en simple texte", async () => {
    judge = (c) => (/[^\\]\$/.test(c["main.typ"]!) ? "error" : "ok");
    expect((await saveNote(R, draft("coûte 50 $"))).ok).toBe(true);
    expect(disk["main.typ"]).toContain("#notes[coûte 50 \\$]");
  });
  it("crochet en trop : protégé, la note ne se ferme pas trop tôt", async () => {
    await saveNote(R, draft("a ] b"));
    expect(disk["main.typ"]).toContain("#notes[a \\] b]");
    expect(tried).toHaveLength(1);
  });
  it("note déjà là : son texte est remplacé, sans deuxième note ni import", async () => {
    const src = "= Été\n#notes[Vieux]\n";
    disk["main.typ"] = src;
    useStore.setState((s) => ({ projects: { ...s.projects, [R]: { ...s.projects[R]!, buffers: { "main.typ": src }, saved: { "main.typ": src } } } }));
    spots.note = { file: "main.typ", from: 13, to: 18, text: "Vieux" };
    expect((await saveNote(R, draft("Neuf", { was: "Vieux" }))).ok).toBe(true);
    expect(disk["main.typ"]).toBe("= Été\n#notes[Neuf]\n");
  });
  it("note changée ailleurs entre-temps : jamais écrasée", async () => {
    spots.note = { file: "main.typ", from: 0, to: 3, text: "autre" };
    expect((await saveNote(R, draft("Neuf", { was: "Vieux" }))).ok).toBe(false);
    expect(disk["main.typ"]).toBe(SRC);
  });
});

describe("en quittant la présentation", () => {
  it("rien d'écrit : aucune question", async () => { expect(await askKeepAnnotations(R)).toBe(true); });
  it("texte revenu comme avant : rien à garder", () => {
    holdNote(R, 0, draft("x")); holdNote(R, 0, draft(""));
    expect(draftsOf(R)).toEqual([]);
  });
  it("« Enregistrer » : la note va dans le document et n'est plus en attente", async () => {
    holdNote(R, 0, draft("Bonjour à tous"));
    const done = askKeepAnnotations(R);
    const m = await question();
    expect(m.title).toBe("Enregistrer vos notes ?");
    m.resolve("keep");
    expect(await done).toBe(true);
    expect(disk["main.typ"]).toContain("#notes[Bonjour à tous]");
    expect(draftsOf(R)).toEqual([]);
  });
  it("notes et annotations : une seule question pour les deux", async () => {
    holdNote(R, 0, draft("n"));
    addAnn(R, 1, { id: "a", type: "fleche", de: [0, 0], a: [5, 5], couleur: "#e11d48", epaisseur: 3 });
    const done = askKeepAnnotations(R);
    const m = await question();
    expect(m.title).toBe("Enregistrer vos notes et vos annotations ?");
    m.resolve("keep");
    expect(await done).toBe(true);
    expect([hasUnkept(R), draftsOf(R).length, "main.typ" in disk && disk["main.typ"]!.includes("#notes[n]")]).toEqual([false, 0, true]);
  });
  it("« Ne pas enregistrer » : oubliées ; fenêtre fermée sans répondre : toujours là", async () => {
    holdNote(R, 0, draft("n"));
    let done = askKeepAnnotations(R);
    (await question()).resolve(null);
    expect(await done).toBe(false);
    expect(draftsOf(R)).toHaveLength(1);
    useStore.setState({ modal: null });
    done = askKeepAnnotations(R);
    (await question()).resolve("drop");
    expect(await done).toBe(true);
    expect([draftsOf(R).length, disk["main.typ"]]).toEqual([0, SRC]);
  });
  it("une note impossible à écrire reste en mémoire, avec la raison", async () => {
    judge = () => "moved";
    holdNote(R, 0, draft("n"));
    const done = askKeepAnnotations(R);
    (await question()).resolve("keep");
    expect(await done).toBe(false);
    expect(draftsOf(R)).toHaveLength(1);
    expect(useStore.getState().toasts.some((x) => /diapositive 1/.test(JSON.stringify(x)))).toBe(true);
  });
});
