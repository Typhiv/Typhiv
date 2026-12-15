// Brouillon de l'assistant IA : la question en cours d'écriture survit quand on passe à un autre panneau
// (Snippets…), à un autre projet, ou qu'on ferme Typhive.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AiPanel } from "../panels/AiPanel";
import { useStore, type Project } from "../store";
import { installMemoryStorage } from "./fake-api";
import { loadDraft, saveDraft, sendsOnKey } from "./ai";

const A = "C:/Projets/these", B = "C:/Projets/article";
const init = useStore.getInitialState() as unknown as Record<string, unknown>;
const initialSettings = useStore.getState().settings;

/** Rendu du panneau tel qu'il réapparaît quand on revient sur l'assistant (il repart de zéro à chaque retour). */
function panel(root: string) {
  const project = { root, name: root.split("/").pop(), tree: [], tabs: [], buffers: {}, saved: {}, active: null, main: "main.typ", compile: { diagnostics: [] } } as unknown as Project;
  const saved = init["settings"];
  init["settings"] = useStore.getState().settings;
  try { return renderToStaticMarkup(createElement(AiPanel, { project })); } finally { init["settings"] = saved; }
}
const textarea = (html: string) => /<textarea[^>]*>([\s\S]*?)<\/textarea>/.exec(html)?.[1] ?? null;

beforeEach(() => {
  installMemoryStorage();
  useStore.setState({ settings: { ...initialSettings, prefs: { ...initialSettings.prefs, aiEnabled: true, aiProvider: "ollama" } } });
});
afterEach(() => useStore.setState({ settings: initialSettings }));

describe("brouillon de l'assistant IA", () => {
  it("est gardé par projet, et effacé quand il est vide (question envoyée)", () => {
    expect(loadDraft(A)).toBe("");
    saveDraft(A, "Peux-tu relire l'introduction et");
    saveDraft(B, "Autre projet");
    expect(loadDraft(A)).toBe("Peux-tu relire l'introduction et");
    expect(loadDraft(B)).toBe("Autre projet");
    saveDraft(A, "");
    expect(loadDraft(A)).toBe("");
    expect(localStorage.length).toBe(1); // plus rien ne traîne pour le projet A
  });

  it("revenir sur l'assistant après être allé dans Snippets : le début du texte est toujours là", () => {
    expect(textarea(panel(A))).toBe(""); // première ouverture : vide
    saveDraft(A, "Début de ma question : peux-tu");
    // … l'utilisateur ouvre Snippets (le panneau de l'assistant disparaît), puis revient :
    expect(textarea(panel(A))).toBe("Début de ma question : peux-tu");
    expect(textarea(panel(B))).toBe(""); // un autre projet a son propre brouillon
  });

  it("Entrée envoie la question ; Maj+Entrée va à la ligne ; un accent en cours de saisie n'envoie rien", () => {
    expect(sendsOnKey({ key: "Enter", shiftKey: false })).toBe(true);
    expect(sendsOnKey({ key: "Enter", shiftKey: false, isComposing: false })).toBe(true);
    expect(sendsOnKey({ key: "Enter", shiftKey: true })).toBe(false);
    expect(sendsOnKey({ key: "Enter", shiftKey: false, isComposing: true })).toBe(false);
    expect(sendsOnKey({ key: "a", shiftKey: false })).toBe(false);
    expect(panel(A)).toContain("Entrée pour envoyer, Maj+Entrée pour aller à la ligne");
  });

  it("un stockage plein ou indisponible ne casse rien", () => {
    const broken = { getItem: () => { throw new Error("indisponible"); }, setItem: () => { throw new Error("plein"); }, removeItem: () => { throw new Error("plein"); } };
    expect(loadDraft(A, broken)).toBe("");
    expect(() => saveDraft(A, "texte", broken)).not.toThrow();
    expect(() => saveDraft(A, "", broken)).not.toThrow();
  });
});
