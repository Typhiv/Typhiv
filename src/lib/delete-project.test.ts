// « Supprimer le dossier… » (accueil) : recopier le nom, puis le dossier entier à la corbeille ; jamais sans accord.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: [string, Record<string, unknown>][] = [];
let refuse: string | null = null;
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => false,
  invoke: (cmd: string, args: Record<string, unknown> = {}) => {
    calls.push([cmd, args]);
    if (cmd === "trash_project" && refuse) return Promise.reject(refuse);
    return Promise.resolve(null);
  },
}));
import { deleteProject } from "../actions";
import { ConfirmModal } from "../components/Modals";
import { useStore } from "../store";
import { PINNED_PREF } from "./pinned";
import { folderName, typedMatches } from "./delete-project";

const A = "C:\\Cours\\Thèse", B = "C:\\Cours\\Rapport";

const confirmModal = async () => {
  for (let i = 0; i < 50 && useStore.getState().modal?.type !== "confirm"; i++) await new Promise((r) => setTimeout(r, 5));
  const m = useStore.getState().modal;
  if (m?.type !== "confirm") throw new Error("pas de question");
  return m;
};

beforeEach(() => {
  calls.length = 0;
  refuse = null;
  useStore.setState((s) => ({ modal: null, panes: [], settings: { ...s.settings, recent_projects: [A, B], prefs: { [PINNED_PREF]: [A] } } }));
});

describe("recopier le nom", () => {
  it("le nom exact, espaces autour permis ; majuscules et accents comptent", () => {
    expect(typedMatches("Thèse", "Thèse")).toBe(true);
    expect(typedMatches("Thèse", "  Thèse ")).toBe(true);
    expect(typedMatches("Thèse", "The\u0300se")).toBe(true); // même lettre, écrite autrement
    for (const bad of ["these", "Thèse2", "thèse", "", "Th"]) expect(typedMatches("Thèse", bad), bad).toBe(false);
    expect(typedMatches("", ""), "un nom vide ne confirme jamais").toBe(false);
    expect(typedMatches(undefined, "")).toBe(true);
  });
  it("nom du dossier, quelle que soit l'écriture du chemin", () => {
    expect(folderName(A)).toBe("Thèse");
    expect(folderName("C:/Cours/Thèse/")).toBe("Thèse");
    expect(folderName("/home/a/Projet")).toBe("Projet");
  });
  it("la fenêtre montre le nom à recopier et le bouton reste éteint ; sans nom à recopier, rien ne change", async () => {
    const done = deleteProject(A);
    const m = await confirmModal();
    const html = renderToStaticMarkup(createElement(ConfirmModal, { m }));
    expect(html).toContain("recopiez « Thèse »");
    expect(html).toContain(A);
    expect(html).toMatch(/<button[^>]* disabled=""[^>]*>Mettre à la corbeille/);
    const plain = renderToStaticMarkup(createElement(ConfirmModal, { m: { ...m, typed: undefined } }));
    expect(plain).not.toContain("recopiez");
    expect(plain).not.toMatch(/ disabled=""/);
    m.resolve(false);
    await done;
  });
});

describe("supprimer un projet", () => {
  it("annulé : rien n'est supprimé, le projet reste sur l'accueil", async () => {
    const done = deleteProject(A);
    const m = await confirmModal();
    expect(m.typed).toBe("Thèse");
    expect(m.danger).toBe(true);
    m.resolve(false);
    expect(await done).toBe(false);
    expect(calls.some(([c]) => c === "trash_project")).toBe(false);
    expect(useStore.getState().settings.recent_projects).toEqual([A, B]);
  });
  it("confirmé : le dossier part à la corbeille et quitte l'accueil (récents et épinglés)", async () => {
    const done = deleteProject(A);
    (await confirmModal()).resolve(true);
    expect(await done).toBe(true);
    expect(calls.filter(([c]) => c === "trash_project")).toEqual([["trash_project", { folder: A }]]);
    expect(calls.some(([c]) => c === "delete_entry" || c === "trash_purge"), "jamais d'effacement définitif").toBe(false);
    const s = useStore.getState().settings;
    expect(s.recent_projects).toEqual([B]);
    expect(s.prefs[PINNED_PREF]).toEqual([]);
  });
  it("la corbeille refuse : message clair, le projet reste sur l'accueil", async () => {
    refuse = "La corbeille de l'ordinateur n'a pas accepté le dossier : refus. Rien n'a été supprimé.";
    const done = deleteProject(A);
    (await confirmModal()).resolve(true);
    expect(await done).toBe(false);
    expect(useStore.getState().settings.recent_projects).toEqual([A, B]);
    expect(useStore.getState().toasts.at(-1)?.text).toContain("Rien n'a été supprimé");
  });
});
