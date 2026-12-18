// Ouverture d'un projet : une seule compilation, aperçu gardé montré tout de suite, durée réelle ; double-clic sur un .typ.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { countTrash, openProjectAt, openRequested, requestCompile } from "../actions";
import { api } from "../api";
import { getProject, useStore } from "../store";
import { duration } from "./duration";
import { answerModal, installFakeApi, sleep, until, type FakeDisk } from "./fake-api";
import { perLine } from "./inline-error";
import { findAction } from "./keymap";
import { saveSession } from "./session";
import { labelAt } from "./fn-hover";

const ROOT = "C:/projets/livre";
let disk: FakeDisk;
const good = { ok: true, superseded: false, ms: 5, words: 3, diagnostics: [], pages: [{ index: 0, width: 100, height: 140, hash: "aa" }] };
const c = () => getProject(ROOT)!.compile;

beforeEach(() => {
  disk = installFakeApi({ "main.typ": "= A", "un.typ": "1", "deux.typ": "2" });
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:garde", revokeObjectURL: () => {} }));
  useStore.setState({ panes: [], focus: 0, projects: {}, modal: null, toasts: [], trashCount: {} });
});
afterEach(async () => { await sleep(30); vi.restoreAllMocks(); useStore.setState({ panes: [], projects: {}, modal: null, toasts: [] }); });

it("trois onglets rouverts : une seule compilation, et le temps affiché est celui de l'attente", async () => {
  saveSession(ROOT, { tabs: ["main.typ", "un.typ", "deux.typ"], active: "un.typ", compileMode: "main", view: "both" });
  vi.mocked(api.readText).mockImplementation(async () => { await sleep(15); return "texte"; });
  vi.mocked(api.compile).mockImplementation(async () => { await sleep(150); return { ...good, ms: 4 } as never; });
  await openProjectAt(ROOT, 0, { remember: false });
  await until(() => c().done, "compilation");
  await sleep(60);
  expect(getProject(ROOT)!.tabs).toHaveLength(3);
  expect(api.compile).toHaveBeenCalledTimes(1);
  expect(c().ms).toBe(4); // sert à régler le départ de la compilation suivante
  expect(c().waited).toBeGreaterThanOrEqual(140);
});

it("l'aperçu gardé s'affiche pendant la compilation, puis les vraies pages le remplacent", async () => {
  let finish = (_: unknown) => {};
  vi.mocked(api.compile).mockImplementation(() => new Promise((r) => { finish = r as never; }) as never);
  vi.mocked(api.previewCached).mockResolvedValue({ main: "main.typ", words: 3, pages: [{ width: 100, height: 140, kind: "svg", data: "<svg/>" }, { width: 100, height: 140, kind: null, data: null }] });
  await openProjectAt(ROOT, 0, { remember: false });
  await until(() => c().pages.length === 2, "aperçu gardé");
  await until(() => c().busy, "compilation en cours");
  expect(c().done).toBe(false);
  expect(c().pages[0]!.url).toBe("blob:garde");
  finish(good);
  await until(() => c().done, "compilation");
  expect(c().pages.map((p) => p.hash)).toEqual(["aa"]);
});

it("aperçu gardé arrivé après la compilation : ignoré", async () => {
  vi.mocked(api.compile).mockResolvedValue(good as never);
  vi.mocked(api.previewCached).mockImplementation(async () => { await sleep(120); return { main: "main.typ", words: 1, pages: [{ width: 1, height: 1, kind: "svg", data: "<svg/>" }] }; });
  await openProjectAt(ROOT, 0, { remember: false });
  await sleep(200);
  expect(c().pages.map((p) => p.hash)).toEqual(["aa"]);
});

it("l'aperçu est gardé à la fermeture, une seule fois s'il n'a pas changé", async () => {
  vi.mocked(api.compile).mockResolvedValue(good as never);
  vi.mocked(api.previewSave).mockResolvedValue(true);
  const { closePane } = await import("../actions");
  await openProjectAt(ROOT, 0, { remember: false });
  await until(() => c().done, "compilation");
  closePane(0);
  await until(() => vi.mocked(api.previewSave).mock.calls.length === 1, "aperçu gardé");
  expect(api.previewSave).toHaveBeenCalledWith(ROOT, "main.typ");
  await openProjectAt(ROOT, 0, { remember: false });
  requestCompile(ROOT, true);
  await until(() => c().done, "compilation");
  closePane(0);
  await sleep(50);
  expect(api.previewSave).toHaveBeenCalledTimes(1);
});

it("double-clic sur un .typ : son projet s'ouvre, et le fichier est montré", async () => {
  vi.mocked(api.openedPath).mockResolvedValueOnce({ root: ROOT, file: "deux.typ", loose: null });
  await openRequested();
  expect(getProject(ROOT)!.active).toBe("deux.typ");
  vi.mocked(api.openedPath).mockResolvedValueOnce(null);
  await openRequested();
  expect(useStore.getState().panes).toEqual([ROOT]);
});

it("fichier posé sur le Bureau : on demande, et rien ne s'ouvre si on annule", async () => {
  const loose = { root: "C:/Bureau", file: "lettre.typ", loose: "C:\\Bureau\\lettre.typ" };
  vi.mocked(api.openedPath).mockResolvedValue(loose);
  let p = openRequested();
  expect((await answerModal("stay")).title).toContain("lettre.typ");
  await p;
  expect(useStore.getState().panes).toEqual([]);
  vi.mocked(api.defaultProjectsDir).mockResolvedValue("C:/Documents/Typhiv");
  vi.mocked(api.projectFromFile).mockResolvedValue("C:/Documents/Typhiv/lettre");
  p = openRequested();
  await answerModal("new");
  await p;
  expect(api.projectFromFile).toHaveBeenCalledWith("C:/Documents/Typhiv", loose.loose);
  expect(useStore.getState().panes).toEqual(["C:/Documents/Typhiv/lettre"]);
});

it("corbeille du projet : comptée à l'ouverture, zéro si elle ne peut pas être lue", async () => {
  disk.trashed.set("x", ["vieux.typ", new Map()]);
  await openProjectAt(ROOT, 0, { remember: false });
  await until(() => useStore.getState().trashCount[ROOT] === 1, "corbeille");
  vi.mocked(api.trashLists).mockRejectedValue(new Error("Sur Mac…"));
  await countTrash(ROOT);
  expect(useStore.getState().trashCount[ROOT]).toBe(0);
});

it("durées lisibles", () => {
  expect([0, 47, 999, 1000, 6376, 59_940, 59_960, 125_000].map((ms) => duration(ms, "fr"))).toEqual(["0 ms", "47 ms", "999 ms", "1,0 s", "6,4 s", "59,9 s", "1 min 00 s", "2 min 05 s"]);
  expect(duration(6376, "en")).toBe("6.4 s");
});

it("erreurs au bout des lignes : une phrase par ligne, les autres comptées, lignes disparues ignorées", () => {
  expect(perLine([{ line: 3, text: "b" }, { line: 1, text: "a\nsuite" }, { line: 3, text: "c" }, { line: 9, text: "loin" }], 4)).toEqual([{ line: 1, text: "a", more: 0 }, { line: 3, text: "b", more: 1 }]);
});

it("nouveaux raccourcis : un choix de l'utilisateur passe toujours avant", () => {
  expect(findAction("Ctrl+B", {})?.id).toBe("bold");
  expect(findAction("Ctrl+Alt+B", {})?.id).toBe("sidebar");
  expect(findAction("Ctrl+B", { sidebar: "Ctrl+B" })?.id).toBe("sidebar");
  expect(findAction("F12", { present: "F12" })?.id).toBe("present");
});

it("étiquette sous le curseur", () => {
  expect(labelAt("Voir @fig:carte. Et @tab-1", 8)).toBe("fig:carte");
  expect(labelAt("Voir @fig:carte. Et @tab-1", 26)).toBe("tab-1");
  expect(labelAt("Voir @fig:carte. Et @tab-1", 2)).toBeNull();
});
