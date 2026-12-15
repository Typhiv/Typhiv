// « 🔧 Corriger » du début à la fin : l'erreur, la correction, le fichier changé — et les cas où il ne faut rien toucher.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyQuickFix, fixesFor, fixLabel, openProjectAt, setBuffer } from "../actions";
import type { Diag } from "../api";
import { ProblemsPanel } from "../components/Shell";
import { Modals } from "../components/Modals";
import { getProject, updateProject, useStore } from "../store";
import { answerModal, installFakeApi, until } from "./fake-api";
import { setLocked } from "./readonly";

const ROOT = "C:/projets/corrections";
const p = () => getProject(ROOT)!;
const d = (x: Partial<Diag>): Diag => ({ severity: "error", file: "main.typ", line: 1, column: 1, end_line: 1, end_column: 1, message: "", hints: [], ...x });
const html = (el: ReturnType<typeof createElement>) => {
  Object.assign(useStore.getInitialState(), useStore.getState());
  return renderToStaticMarkup(el);
};
const unknown = d({ column: 6, end_column: 9, message: "unknown variable: txt" });

beforeEach(async () => {
  installFakeApi({ "main.typ": "#set txt(size: 12pt)", "chap/un.typ": '#image("cat.png")', "images/chat.png": "x", "images/logo.svg": "x", "notes.txt": "x" });
  useStore.setState({ panes: [], focus: 0, projects: {}, modal: null, toasts: [], online: false, problemsOpen: true });
  await openProjectAt(ROOT, 0, { remember: false });
});
afterEach(() => { vi.restoreAllMocks(); useStore.setState({ panes: [], projects: {}, modal: null, toasts: [], problemsOpen: false }); });

describe("corriger une erreur en un clic", () => {
  it("hors ligne, sans IA : le bouton est dans la liste des problèmes et corrige le fichier", async () => {
    updateProject(ROOT, { compile: { ...p().compile, diagnostics: [unknown] } });
    const shown = html(createElement(ProblemsPanel));
    expect(shown).toContain("data-fix");
    expect(shown).toContain("🔧 Remplacer par text");
    expect(shown).not.toContain("data-explain"); // l'assistant IA est désactivé
    const text = p().buffers["main.typ"]!;
    const [fixes] = fixesFor(ROOT, "main.typ", text, [unknown]);
    expect(fixLabel(fixes![0]!)).toBe("Remplacer par text");
    expect(await applyQuickFix(ROOT, "main.typ", text, fixes![0]!)).toBe(true);
    expect(p().buffers["main.typ"]).toBe("#set text(size: 12pt)");
  });

  it("le texte a changé depuis l'erreur : rien n'est touché, et c'est dit", async () => {
    const text = p().buffers["main.typ"]!;
    const fix = fixesFor(ROOT, "main.typ", text, [unknown])[0]![0]!;
    setBuffer(ROOT, "main.typ", "Autre chose");
    expect(await applyQuickFix(ROOT, "main.typ", text, fix)).toBe(false);
    expect(p().buffers["main.typ"]).toBe("Autre chose");
    expect(useStore.getState().toasts.at(-1)!.text).toContain("Le texte a changé");
  });

  it("image introuvable : fenêtre de choix avec les seules images, puis le bon chemin depuis le fichier", async () => {
    const { openFile } = await import("../actions");
    await openFile(ROOT, "chap/un.typ");
    const text = p().buffers["chap/un.typ"]!;
    const fix = fixesFor(ROOT, "chap/un.typ", text, [d({ file: "chap/un.typ", column: 8, end_column: 17, message: "file not found (searched at …)" })])[0]!.at(-1)!;
    const done = applyQuickFix(ROOT, "chap/un.typ", text, fix);
    await until(() => useStore.getState().modal?.type === "pick-file", "fenêtre de choix");
    const shown = html(createElement(Modals));
    expect(shown).toContain("images/logo.svg");
    expect(shown).not.toContain("notes.txt");
    answerModal("images/logo.svg");
    expect(await done).toBe(true);
    expect(p().buffers["chap/un.typ"]).toBe('#image("../images/logo.svg")');
  });

  it("projet en lecture seule, avertissement : aucune correction proposée", () => {
    const text = p().buffers["main.typ"]!;
    expect(fixesFor(ROOT, "main.typ", text, [{ ...unknown, severity: "warning" }])).toEqual([[]]);
    setLocked(ROOT, true);
    expect(fixesFor(ROOT, "main.typ", text, [unknown])).toEqual([[]]);
    setLocked(ROOT, false);
  });
});
