// Ready-made charts from the AI: what is sent, what is accepted from its answer, and never a chart that does not draw.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { chartAi, chartIdeas } from "../actions";
import { api } from "../api";
import { ChartIdeas } from "../components/ChartIdeas";
import { CONTACT_MAIL, WelcomeNote } from "../components/WelcomeNote";
import { useStore } from "../store";
import { IDEA_ROWS, ideaQuestion, readIdeas } from "./chart-ai";
import { table } from "./fake-table";

const lab = table(["Cube", "Sec (g)", "Écart", "Gain"], ["Cube 6", 4.54, 0.02, -1], ["Cube 7", 4.51, 0.01, 2], ["Cube 8", 4.53, 0.03, 3]);
const time = table(["Temps (s)", "Vitesse"], [1, 2], [2, 4], [3, 6]);
const idea = (x: object) => JSON.stringify([{ type: "barres", noms: 1, valeurs: [2], ...x }]);

it("question : colonnes, premières lignes seulement, souhait et langue du document", () => {
  const long = table(["A", "B"], ...Array.from({ length: 50 }, (_, i) => [`ligne-${i + 1}`, i] as [string, number]));
  const q = ideaQuestion(long, "comparer les masses", "de");
  expect(q).toContain("1. A\n2. B (nombres)");
  expect(q).toContain(`ligne-${IDEA_ROWS},`);
  expect(q).not.toContain(`ligne-${IDEA_ROWS + 1},`);
  expect(q).toContain("comparer les masses");
  expect(q).toContain("« de »");
});

it("réponse : réglages repris, même entourée de phrases, coupée ou avec les noms des colonnes", () => {
  const [a] = readIdeas(`Voici :\n\`\`\`json\n${idea({ ecarts: { 2: 3 }, chiffres: true, titre_valeurs: "Masse (g)", legende: "Masses", pourquoi: "Compare { les cubes }." })}\n\`\`\``, lab);
  expect(a!.o).toMatchObject({ type: "barres", x: 0, ys: [1], errors: "columns", errCols: { 1: 2 }, values: true, titleY: "Masse (g)", caption: "Masses", trend: false });
  expect(a!.why).toBe("Compare { les cubes }.");
  expect(readIdeas('[{"type":"points","noms":"cube","valeurs":["Sec (g)","4"]},{"type":"bar', lab)[0]!.o).toMatchObject({ x: 0, ys: [1, 3] });
  expect(readIdeas(`{"graphiques": ${idea({})}}`, lab)).toHaveLength(1);
  expect(readIdeas(idea({ type: "courbes", tendance: true }), time)[0]!.o.trend).toBe(true);
});

it("réponse : ce qui ne peut pas se dessiner est écarté", () => {
  for (const bad of [{ type: "radar" }, { noms: 9 }, { valeurs: [1] }, { valeurs: [] }, { valeurs: "x" }, { type: "secteurs", valeurs: [4] }, { type: "empilees", valeurs: [2, 4] }]) expect(readIdeas(idea(bad), lab), JSON.stringify(bad)).toEqual([]);
  expect(readIdeas("Je ne sais pas.", lab)).toEqual([]);
  // Trend impossible with names, deviation pointing to a missing column: the chart stays, the setting goes.
  expect(readIdeas(idea({ type: "points", tendance: true, ecarts: { 2: 9 } }), lab)[0]!.o).toMatchObject({ trend: false, errors: "none" });
  expect(readIdeas(idea({ type: "secteurs", valeurs: [2, 3] }), lab)[0]!.o.ys).toEqual([1]);
  const same = Array.from({ length: 9 }, (_, i) => ({ type: ["barres", "courbes", "points", "barres-couchees"][i % 4], noms: 1, valeurs: [2] }));
  expect(readIdeas(JSON.stringify(same), lab).map((i) => i.o.type)).toEqual(["barres", "courbes", "points"]);
});

const settings = useStore.getState().settings;
const ai = (prefs: Record<string, unknown>) => useStore.setState({ online: true, settings: { ...settings, prefs } });
beforeEach(() => ai({ aiEnabled: true, aiProvider: "gemini" }));
afterEach(() => { vi.restoreAllMocks(); useStore.setState({ settings }); });
const ROOT = "C:/projets/labo", go = (s = new AbortController().signal) => chartIdeas(ROOT, lab, "", s);

it("seuls les graphiques qui se dessinent sont montrés, et rien du projet ne part", async () => {
  const chat = vi.spyOn(api, "aiChat").mockResolvedValue(JSON.stringify([{ type: "barres", noms: 1, valeurs: [2] }, { type: "points", noms: 1, valeurs: [4] }]));
  const draw = vi.spyOn(api, "chartPreview").mockRejectedValueOnce(new Error("ne compile pas")).mockResolvedValue({ svg: "<svg/>", width: 1, height: 1 });
  const got = await go();
  expect(got.map((i) => i.o.type)).toEqual(["points"]);
  expect(draw.mock.calls[1]![2]).toBe("Cube,Gain\nCube 6,-1\nCube 7,2\nCube 8,3\n");
  expect(chat.mock.calls[0]![0]).toMatchObject({ scope: "none", rootPath: null, main: null, active: null, unsaved: {}, quick: true });
});

it("service surchargé : l'autre modèle ; arrêt : rien n'est montré ; réponse vide : un message clair", async () => {
  vi.spyOn(api, "chartPreview").mockResolvedValue({ svg: "<svg/>", width: 1, height: 1 });
  const chat = vi.spyOn(api, "aiChat").mockRejectedValueOnce(new Error("Surchargé.\n--\nHTTP 503 : busy")).mockResolvedValue(idea({}));
  expect(await go()).toHaveLength(1);
  expect(chat.mock.calls[0]![0].model).not.toBe(chat.mock.calls[1]![0].model);
  const stop = vi.spyOn(api, "aiStop").mockResolvedValue(true), job = new AbortController();
  chat.mockImplementationOnce(async () => { job.abort(); return idea({}); });
  expect(await go(job.signal)).toEqual([]);
  expect(stop).toHaveBeenCalledOnce();
  chat.mockResolvedValue("Aucune idée");
  await expect(go()).rejects.toThrow("rien proposé");
  useStore.setState({ online: false });
  await expect(go()).rejects.toThrow("hors ligne");
});

it("IA désactivée : pas de bouton, aucune demande", async () => {
  const start = useStore.getInitialState(), before = start.settings;
  const shown = () => renderToStaticMarkup(createElement(ChartIdeas, { root: ROOT, table: lab, onPick: () => {} }));
  expect(chartAi(ROOT)).toBeTruthy();
  expect(shown()).toContain("chart-ask");
  ai({});
  start.settings = { ...before, prefs: {} };
  const chat = vi.spyOn(api, "aiChat");
  expect(shown()).toBe("");
  await expect(go()).rejects.toThrow("désactivé");
  expect(chat).not.toHaveBeenCalled();
  start.settings = before;
});

it("message de bienvenue : l'adresse donnée par l'auteur y est", () => {
  expect(CONTACT_MAIL).toMatch(/^[^@\s]+@[^@\s]+\.[a-z]+$/);
  expect(renderToStaticMarkup(createElement(WelcomeNote))).toContain("email");
});
