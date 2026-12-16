// Affichage en direct de ce que fait l'IA : recoller les morceaux, rendre lisible le code en train de s'écrire, l'afficher.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import { DE } from "../i18n/de";
import { EN } from "../i18n/en";
import { AiPanel, askAi, heard, stopAi } from "../panels/AiPanel";
import { emptyProject, useStore } from "../store";
import { loadChats } from "./ai";
import { addLive, addStep, liveCode, newFlow, nextCall, shown } from "./ai-live";
import { installFakeApi } from "./fake-api";

describe("morceaux reçus", () => {
  it("recollés par genre ; un nouvel essai efface seulement l'essai raté", () => {
    const f = newFlow();
    nextCall(f);
    addLive(f, { kind: "start", text: "" });
    addLive(f, { kind: "thought", text: "Je " }); addLive(f, { kind: "thought", text: "lis" });
    addStep(f, "Lit « a.typ »");
    nextCall(f);
    addLive(f, { kind: "start", text: "" });
    addLive(f, { kind: "text", text: "Moit" });
    addLive(f, { kind: "start", text: "" });
    addLive(f, { kind: "text", text: "Entière" });
    expect(f.parts).toEqual([{ kind: "thought", text: "Je lis" }, { kind: "step", text: "Lit « a.typ »" }, { kind: "text", text: "Entière" }]);
    // Deux réponses de suite ne sont pas collées l'une à l'autre.
    nextCall(f); addLive(f, { kind: "text", text: "Suite" });
    expect(f.parts.map((p) => p.text).slice(-2)).toEqual(["Entière", "Suite"]);
  });

  it("le code est lisible à tout moment, même coupé au milieu d'une lettre spéciale", () => {
    const json = JSON.stringify({ changes: [{ file: "a.typ", old: "x", new: "= Été\n\"b\" \\ c", why: "y" }, { file: "b.typ", old: "", new: "Fin" }] });
    expect(liveCode(json)).toBe("✎ a.typ\n= Été\n\"b\" \\ c\n✎ b.typ\nFin");
    for (let i = 0; i <= json.length; i++) expect(liveCode(json.slice(0, i))).not.toMatch(/\\n|\\"|\\u/);
    expect(liveCode('{"file":"a","new":"\\u00c9t\\u00')).toBe("✎ a\nÉt");
    expect(liveCode('{"path":"intro.typ"}')).toBe(""); // lire un fichier : l'étape le dit déjà
  });

  it("les marques des blocs deviennent lisibles", () => {
    expect(shown({ kind: "text", text: "Voilà.\n<<<<<<< a.typ\nvieux\n=======\nneuf\n>>>>>>>\nFin" })).toBe("Voilà.\n✎ a.typ\nvieux\n↓\nneuf\nFin");
  });
});

describe("dans le panneau", () => {
  const ROOT = "C:/p";
  let req: { requestId?: string }, answer: (s: string) => void;
  const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));
  beforeEach(() => {
    (globalThis as { window?: unknown }).window ??= new EventTarget();
    installFakeApi({ "main.typ": "Texte." });
    vi.spyOn(api, "aiChat").mockImplementation((r) => new Promise((ok) => { req = r; answer = ok; }));
    useStore.setState((s) => ({ online: true, projects: { [ROOT]: { ...emptyProject(ROOT), main: "main.typ", active: "main.typ", tabs: ["main.typ"], buffers: { "main.typ": "Texte." }, saved: { "main.typ": "Texte." }, tree: [{ path: "main.typ", is_dir: false, size: 6 } as never] } }, settings: { ...s.settings, prefs: { aiEnabled: true, aiAgent: false, aiProvider: "ollama" } } }));
  });
  afterEach(() => { vi.restoreAllMocks(); });
  const html = () => { Object.assign(useStore.getInitialState(), { settings: useStore.getState().settings, projects: useStore.getState().projects }); return renderToStaticMarkup(createElement(AiPanel, { project: useStore.getState().projects[ROOT]! })); };

  it("ce que l'IA pense et écrit s'affiche, puis laisse la place à la réponse ; rien ne reste après « Arrêter »", async () => {
    askAi(ROOT, "Explique ce document en détail"); await wait();
    expect(html()).not.toContain("data-live-box");
    heard({ id: req.requestId!, kind: "thought", text: "Je regarde <le> texte" });
    expect(html()).toMatch(/data-live="thought"[^]*Je regarde &lt;le&gt; texte[^]*L&#x27;IA réfléchit…/);
    heard({ id: req.requestId!, kind: "text", text: "Voici" });
    heard({ id: "une-autre", kind: "text", text: "INTRUS" });
    expect(html()).toMatch(/data-live="text"[^]*Voici[^]*L&#x27;IA écrit…/);
    expect(html()).not.toContain("INTRUS");
    // Caché au choix de l'utilisateur.
    const prefs = useStore.getState().settings.prefs;
    useStore.setState((s) => ({ settings: { ...s.settings, prefs: { ...prefs, aiLive: false } } }));
    expect(html()).not.toContain("data-live-box");
    expect(html()).toContain("Voir en direct");
    useStore.setState((s) => ({ settings: { ...s.settings, prefs } }));
    answer("Voici la réponse."); await wait(60);
    expect(html()).not.toContain("data-live-box");
    expect(loadChats(ROOT).chats[0]!.msgs.at(-1)!.content).toBe("Voici la réponse.");

    askAi(ROOT, "Explique encore ce document"); await wait();
    const old = req.requestId!;
    stopAi(ROOT, loadChats(ROOT).current!);
    heard({ id: old, kind: "text", text: "trop tard" });
    expect(html()).not.toContain("trop tard");
  });

  it("les nouvelles phrases sont traduites", () => {
    for (const k of ["L'IA écrit…", "Masquer", "Voir en direct", "Montrer ou cacher ce que l'IA écrit pendant qu'elle travaille", "La réponse de l'IA s'est arrêtée en route : la connexion a été coupée. Réessayez."]) for (const d of [EN, DE]) expect(d[k], k).toBeTruthy();
  });
});
