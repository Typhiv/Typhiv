// Clic dans l'aperçu : plusieurs endroits possibles, l'utilisateur choisit ; fermer la fenêtre ne va nulle part.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { followJump } from "../actions";
import type { JumpTarget } from "../api";
import { PlacesModal } from "../components/PlacesModal";
import { dismissModal, emptyProject, useStore } from "../store";
import { editors, type EditorHandle } from "./bridge";
import { installFakeApi, sleep } from "./fake-api";

const ROOT = "C:/p", goTo = vi.fn();
const choices = [{ file: "a.typ", line: 2, column: 1, text: "#logo" }, { file: "b.typ", line: 7, column: 3, text: "voir #logo" }];
const T: JumpTarget = { kind: "file", file: "a.typ", line: 2, column: 1, url: null, page: 0, x: 0, y: 0, choices };

beforeEach(() => {
  installFakeApi({ "a.typ": "x\n#logo", "b.typ": "x" });
  editors[ROOT] = { goTo } as unknown as EditorHandle;
  const file = (path: string) => ({ path, is_dir: false, kind: "typst" as const, size: 1 });
  useStore.setState({ panes: [ROOT], modal: null, projects: { [ROOT]: { ...emptyProject(ROOT), tree: [file("a.typ"), file("b.typ")] } } });
});
afterEach(async () => { await sleep(10); goTo.mockClear(); delete editors[ROOT]; vi.restoreAllMocks(); useStore.setState({ panes: [], projects: {}, modal: null }); });

it("la fenêtre montre chaque ligne, et le choix ouvre la bonne", async () => {
  const jump = followJump(ROOT, T);
  const m = useStore.getState().modal;
  if (m?.type !== "places") throw new Error("pas de fenêtre de choix");
  const html = renderToStaticMarkup(createElement(PlacesModal, { places: m.places, resolve: m.resolve }));
  for (const x of ["a.typ", "b.typ", "Ligne 7", "voir #logo"]) expect(html).toContain(x);
  m.resolve(choices[1]!);
  await jump;
  await sleep(60);
  expect(useStore.getState().projects[ROOT]!.active).toBe("b.typ");
  expect(goTo.mock.calls).toEqual([[7, 3]]);
});

it("fermée sans choisir : rien ne bouge", async () => {
  const jump = followJump(ROOT, T);
  dismissModal();
  await jump;
  await sleep(60);
  expect([goTo.mock.calls.length, useStore.getState().projects[ROOT]!.active]).toEqual([0, null]);
});
