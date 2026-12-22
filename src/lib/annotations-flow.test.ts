// Annotations de la présentation, de bout en bout côté interface : en mémoire, question à la fermeture, calque gardé.
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: [string, Record<string, unknown>][] = [];
const disk: Record<string, string> = {};
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => false,
  invoke: (cmd: string, args: Record<string, unknown> = {}) => {
    calls.push([cmd, args]);
    if (cmd === "annotations_read") return Promise.resolve(disk["annotations.json"] ?? null);
    if (cmd === "annotations_write") { disk["annotations.json"] = String(args.json); return Promise.resolve(null); }
    if (cmd === "read_text") return Promise.resolve(disk[String(args.rel ?? args.path)] ?? "");
    if (cmd === "write_text") { disk[String(args.rel)] = String(args.content); return Promise.resolve(null); }
    if (cmd === "slides_helper") return Promise.resolve(!("diapo.typ" in disk));
    if (cmd === "compile") return Promise.resolve({ ok: true, superseded: false, pages: [], diagnostics: [], ms: 1, words: 0, files: [] });
    return Promise.resolve(null);
  },
}));
import {
  addAnn, askKeepAnnotations, dropAnnotations, ensureDiapo, forgetAnnotations, hasUnkept, keepAnnotations, layerOf, startAnnotating, stopAnnotating,
} from "../actions";
import { previewOverlay } from "../actions/compile";
import { openProjectAt } from "../actions/projects";
import { editNote } from "../actions/annotations";
import { emptyProject, useStore } from "../store";
import { count, onPage, parseLayer, type Ann } from "./annotations";

const R = "C:\\Cours\\Expo";
const MAIN = '#set page(paper: "presentation-16-9")\n= Bonjour\n';
const arrow = (id: string): Ann => ({ id, type: "fleche", de: [0, 0], a: [50, 50], couleur: "#e11d48", epaisseur: 3 });

const choice = async () => {
  for (let i = 0; i < 50 && useStore.getState().modal?.type !== "choice"; i++) await new Promise((r) => setTimeout(r, 5));
  const m = useStore.getState().modal;
  if (m?.type !== "choice") throw new Error("pas de question");
  return m;
};

beforeEach(() => {
  calls.length = 0;
  for (const k of Object.keys(disk)) delete disk[k];
  disk["main.typ"] = MAIN;
  forgetAnnotations(R);
  useStore.setState((s) => ({ modal: null, projects: { ...s.projects, [R]: { ...emptyProject(R), main: "main.typ", buffers: { "main.typ": MAIN }, saved: { "main.typ": MAIN }, tabs: ["main.typ"] } } }));
});

describe("annotations pendant la présentation", () => {
  it("rien d'annoté : aucune question à la fermeture", async () => {
    expect(await askKeepAnnotations(R)).toBe(true);
    expect(useStore.getState().modal).toBeNull();
  });

  it("« Ne pas garder » : rien n'est écrit, la mémoire est vidée", async () => {
    addAnn(R, 1, arrow("a"));
    expect(hasUnkept(R)).toBe(true);
    const done = askKeepAnnotations(R);
    (await choice()).resolve("drop");
    expect(await done).toBe(true);
    expect(calls.some(([c]) => c === "annotations_write" || c === "write_text")).toBe(false);
    expect(count(layerOf(R))).toBe(0);
  });

  it("question fermée sans répondre : le projet reste ouvert", async () => {
    addAnn(R, 1, arrow("a"));
    const done = askKeepAnnotations(R);
    (await choice()).resolve(null);
    expect(await done).toBe(false);
    expect(hasUnkept(R)).toBe(true);
  });

  it("« Garder » : annotations.json écrit, calque ajouté au fichier principal une seule fois", async () => {
    addAnn(R, 2, arrow("a"));
    const done = askKeepAnnotations(R);
    (await choice()).resolve("keep");
    expect(await done).toBe(true);
    expect(onPage(parseLayer(disk["annotations.json"]), 2)).toHaveLength(1);
    expect(disk["main.typ"]).toContain('#set page(paper: "presentation-16-9")\n#import "annotations.typ": annotations\n#set page(foreground: annotations)');
    expect(disk["main.typ"]).toContain("= Bonjour");
    expect(hasUnkept(R)).toBe(false);
    // Une deuxième fois : les lignes ne sont pas recopiées.
    addAnn(R, 2, arrow("b"));
    await keepAnnotations(R);
    expect(disk["main.typ"]!.match(/annotations\.typ/g)).toHaveLength(1);
    expect(onPage(parseLayer(disk["annotations.json"]), 2)).toHaveLength(2);
  });

  it("présentation suivante : le calque gardé est chargé pour être retouché, et caché de l'aperçu pendant ce temps", async () => {
    disk["annotations.json"] = JSON.stringify({ version: 1, pages: { "1": [{ type: "cadre", x: 1, y: 2, l: 30, h: 20, couleur: "#16a34a", epaisseur: 2 }] } });
    addAnn(R, 1, arrow("nouvelle"));
    await startAnnotating(R);
    expect(onPage(layerOf(R), 1).map((a) => a.type)).toEqual(["cadre", "fleche"]);
    expect(parseLayer(previewOverlay.get(R)?.["annotations.json"]).pages).toEqual({});
    stopAnnotating(R);
    expect(previewOverlay.has(R)).toBe(false);
    // Oublier les changements : on revient au calque gardé, pas à rien.
    dropAnnotations(R);
    expect(onPage(layerOf(R), 1).map((a) => a.type)).toEqual(["cadre"]);
    expect(hasUnkept(R)).toBe(false);
  });

  it("menu « / » : diapo.typ ajouté au projet et importé en haut du fichier", async () => {
    await ensureDiapo(R, "main.typ");
    expect(calls.some(([c]) => c === "slides_helper")).toBe(true);
    expect(useStore.getState().projects[R]!.buffers["main.typ"]).toMatch(/^#import "diapo\.typ": \*\n#set page/);
  });
});

describe("bouton « Calque » de l'aperçu", () => {
  it("cacher : l'aperçu reçoit un calque vide (rien n'est écrit) ; montrer : le vrai calque revient", async () => {
    const { setLayerHidden } = await import("../actions");
    disk["annotations.json"] = JSON.stringify({ version: 1, pages: { "1": [arrow("x")] } });
    setLayerHidden(R, true);
    expect(parseLayer(previewOverlay.get(R)?.["annotations.json"]).pages).toEqual({});
    expect(calls.some(([c]) => c === "annotations_write" || c === "write_text")).toBe(false);
    setLayerHidden(R, false);
    expect(previewOverlay.has(R)).toBe(false);
  });
  it("caché, puis présentation : à la fin de la présentation, le calque reste caché ; montré, il revient", async () => {
    const { setLayerHidden } = await import("../actions");
    disk["annotations.json"] = JSON.stringify({ version: 1, pages: { "1": [arrow("x")] } });
    setLayerHidden(R, true);
    await startAnnotating(R);
    expect(previewOverlay.has(R)).toBe(true);
    stopAnnotating(R);
    expect(previewOverlay.has(R)).toBe(true);
    setLayerHidden(R, false);
    expect(previewOverlay.has(R)).toBe(false);
  });
  it("montré pendant la présentation : le calque reste caché de l'aperçu tant qu'on présente (il est retouché par-dessus)", async () => {
    const { setLayerHidden } = await import("../actions");
    disk["annotations.json"] = JSON.stringify({ version: 1, pages: { "1": [arrow("x")] } });
    await startAnnotating(R);
    setLayerHidden(R, false);
    expect(previewOverlay.has(R)).toBe(true);
    stopAnnotating(R);
    expect(previewOverlay.has(R)).toBe(false);
  });
});

describe("ouvrir un autre projet à la place de celui-ci", () => {
  it("les annotations pas gardées sont proposées d'abord ; « rester » garde le projet ouvert", async () => {
    useStore.setState({ panes: [R], focus: 0 });
    addAnn(R, 1, arrow("a"));
    const going = openProjectAt("C:\\Cours\\Autre");
    (await choice()).resolve(null);
    await going;
    expect(useStore.getState().panes).toEqual([R]);
    expect(hasUnkept(R)).toBe(true);
  });
  it("« Garder » : le calque est écrit avant que le projet ne se ferme", async () => {
    useStore.setState({ panes: [R], focus: 0 });
    addAnn(R, 1, arrow("a"));
    const going = openProjectAt("C:\\Cours\\Autre");
    (await choice()).resolve("keep");
    await going.catch(() => {});
    expect(count(parseLayer(disk["annotations.json"]))).toBe(1);
  });
});

describe("note retouchée depuis l'écran du présentateur", () => {
  const SRC = "#import \"diapo.typ\": *\n= Été\n#notes[Dire bonjour]\n";
  const at = () => { const from = SRC.indexOf("Dire"); return { file: "main.typ", from, to: from + "Dire bonjour".length, text: "Dire bonjour" }; };
  beforeEach(() => {
    disk["main.typ"] = SRC;
    useStore.setState((s) => ({ settings: { ...s.settings!, autosave: false }, projects: { ...s.projects, [R]: { ...s.projects[R]!, buffers: { "main.typ": SRC }, saved: { "main.typ": SRC } } } }));
  });
  it("le texte entre les crochets est remplacé, et le fichier enregistré", async () => {
    expect(await editNote({ root: R, place: at(), text: "Dire *bonjour* lentement" })).toEqual({ ok: true });
    expect(disk["main.typ"]).toBe("#import \"diapo.typ\": *\n= Été\n#notes[Dire *bonjour* lentement]\n");
    expect(useStore.getState().projects[R]!.buffers["main.typ"]).toBe(disk["main.typ"]);
  });
  it("une note dans un fichier qui n'est pas ouvert : lue sur le disque", async () => {
    disk["parties/a.typ"] = "#notes[Vieux]";
    expect(await editNote({ root: R, place: { file: "parties/a.typ", from: 7, to: 12, text: "Vieux" }, text: "Neuf" })).toEqual({ ok: true });
    expect(disk["parties/a.typ"]).toBe("#notes[Neuf]");
  });
  it("le fichier a changé entre-temps : rien n'est touché", async () => {
    const changed = SRC.replace("Dire bonjour", "Dire salut!!");
    useStore.setState((s) => ({ projects: { ...s.projects, [R]: { ...s.projects[R]!, buffers: { "main.typ": changed } } } }));
    const r = await editNote({ root: R, place: at(), text: "X" });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/changé/);
    expect(useStore.getState().projects[R]!.buffers["main.typ"]).toBe(changed);
  });
  it("crochet en trop : refusé, sinon la note fermerait trop tôt", async () => {
    const r = await editNote({ root: R, place: at(), text: "Dire ] bonjour" });
    expect(r.ok).toBe(false);
    expect(disk["main.typ"]).toBe(SRC);
  });
});
