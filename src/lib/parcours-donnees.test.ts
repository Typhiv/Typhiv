// Charts, mail merge, accessible PDF, reference map: full paths, against a fake engine.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { chartsHere, chartSource, openChart, refreshChart, saveChart, insertChart, insertField, openProjectAt, refreshMerge, sameData, showRow, startMerge, stopMerge, updateChartData, useMerge, writeAccess } from "../actions";
import { api, type AccessIssue, type RefMap } from "../api";
import { MergePanel } from "../components/MergePanel";
import { getProject, useStore } from "../store";
import { editors } from "./bridge";
import { chartCsv, guessChart } from "./charts";
import { table } from "./fake-table";
import * as dialog from "./dialog";
import { installFakeApi, sleep, until, type FakeDisk } from "./fake-api";
import { defaultPattern, emptyCells, mergeView, rowName } from "./merge-fields";
import { mapView } from "./ref-map";

const ROOT = "C:/projets/classe";
const people = table(["Prénom", "Nom", "Note", "Vide"], ["Léa", "Dupont", 12, ""], ["Tom", "", 9, ""]);
// Rendering without a browser: zustand shows the initial state there, not the current one.
const panel = () => {
  const start = useMerge.getInitialState();
  for (const k of Object.keys(start)) delete start[k];
  Object.assign(start, useMerge.getState());
  return renderToStaticMarkup(createElement(MergePanel, { root: ROOT }));
};
let disk: FakeDisk;
const toasts = () => useStore.getState().toasts.map((x) => x.text).join("\n");
/** Minimal editor: what the actions use. */
function editor(start: string, cursor = start.length) {
  let text = start, at = cursor;
  const put = (from: number, to: number, s: string) => { text = text.slice(0, from) + s + text.slice(to); at = from + s.length; };
  const h = { getText: () => text, insert: (s: string) => put(at, at, s), replaceRange: put, focus: () => {}, goTo: () => {}, offset: () => at,
    around: () => ({ before: "", selected: "", after: "" }), goToOffset: (n: number) => { at = n; }, edit: (l: { from: number; to: number; insert: string }[]) => { for (const e of l) put(e.from, e.to, e.insert); },
    cursor: () => { const b = text.slice(0, at).split("\n"); return { line: b.length, column: b[b.length - 1]!.length + 1 }; } };
  editors[ROOT] = h as never;
  return h;
}

beforeEach(async () => {
  globalThis.localStorage?.clear();
  disk = installFakeApi({ "main.typ": "= Classe\nTexte" });
  useStore.setState({ panes: [], focus: 0, projects: {}, modal: null, toasts: [], home: true });
  await openProjectAt(ROOT, 0);
  await until(() => getProject(ROOT)?.active === "main.typ", "attente");
});
afterEach(async () => { await sleep(30); vi.restoreAllMocks(); delete editors[ROOT]; useMerge.setState({}, true); mergeView.clear(); useStore.setState({ panes: [], projects: {}, modal: null, toasts: [], home: false }); });

it("graphique, curseur jamais mis dans le texte : posé à la fin, avant la bibliographie, jamais avant les réglages", async () => {
  const o = { ...guessChart(people), x: 0, ys: [2] }, csv = chartCsv(people, o), top = '#import "/references/glossaire.typ": *\n#set text(size: 11pt)\n\n';
  vi.spyOn(api, "chartsHelper").mockResolvedValue(true);
  const h = editor(top + '= Classe\nTexte\n\n#bibliography("r.bib")\n', 0);
  expect(await insertChart(ROOT, people, csv, o, "Notes.xlsx", null)).toBe(true);
  const [text, end] = [h.getText(), h.getText().indexOf("#bibliography(")];
  expect(text.indexOf("= Classe\nTexte\n\n#figure(")).toBeGreaterThan(0);
  expect(text.indexOf("#figure(")).toBeLessThan(end);
  expect(text.slice(0, end)).toMatch(/<fig:notes>\n\n+$/);
  expect(text.startsWith('#import "/references/glossaire.typ"')).toBe(true);
  expect(toasts()).toContain("Votre curseur était encore dans les réglages");
  // Cursor in the text: it stays there, and nothing is said.
  useStore.setState({ toasts: [] });
  const k = editor(top + "= Classe\nUn.\n\nDeux.", top.length + 12);
  await insertChart(ROOT, people, csv, o, "Notes.xlsx", null);
  expect(k.getText()).toMatch(/Un\.\n\n#figure\([\s\S]*Deux\.$/);
  expect(toasts()).not.toContain("Votre curseur");
});

it("graphique : données rangées, code posé, puis mis à jour sans toucher au document", async () => {
  const h = editor("= Classe\nTexte"), o = { ...guessChart(people), x: 0, ys: [2] }, csv = chartCsv(people, o);
  vi.spyOn(api, "chartsHelper").mockResolvedValue(true);
  expect(await insertChart(ROOT, people, csv, o, "Notes été.xlsx", null)).toBe(true);
  expect(disk.files.get("donnees/notes-ete.csv")).toBe("Prénom,Note\nLéa,12\nTom,9\n");
  expect(h.getText()).toMatch(/^#import "graphiques\.typ": \*\n= Classe\nTexte\n\n#figure\(\n {2}graphique\(csv\("\/donnees\/notes-ete\.csv"\)/);
  expect(h.getText()).toContain("<fig:notes-ete>");
  await until(() => !!getProject(ROOT)?.tree.some((e) => e.path === "donnees/notes-ete.csv"), "attente");
  // Same columns: update offered; other columns: never.
  expect(await sameData(ROOT, "Notes été.xlsx", "Prénom,Note\nZoé,18\n")).toBe("donnees/notes-ete.csv");
  expect(await sameData(ROOT, "Notes été.xlsx", "Prénom,Âge\nZoé,18\n")).toBeNull();
  const before = h.getText();
  expect(await updateChartData(ROOT, "donnees/notes-ete.csv", "Prénom,Note\nZoé,18\n")).toBe(true);
  expect([disk.files.get("donnees/notes-ete.csv"), h.getText()]).toEqual(["Prénom,Note\nZoé,18\n", before]);
  // A second chart replaces neither the file nor the label of the first.
  expect(await insertChart(ROOT, people, csv, o, "Notes été.xlsx", null)).toBe(true);
  expect(disk.files.get("donnees/notes-ete-2.csv")).toBe(csv);
  expect(h.getText()).toContain("<fig:notes-ete-2>");
  expect(h.getText().match(/#import/g)).toHaveLength(1);
});

it("graphique déjà posé : rouvert, modifié, puis rafraîchi depuis le même Excel", async () => {
  const h = editor("= Classe\n"), o = { ...guessChart(people), x: 0, ys: [2] }, csv = chartCsv(people, o);
  vi.spyOn(api, "chartsHelper").mockResolvedValue(true);
  vi.spyOn(api, "tablePaste").mockResolvedValue(table(["Prénom", "Note"], ["Léa", 12], ["Tom", 9]));
  expect(await insertChart(ROOT, people, csv, o, "Notes.xlsx", null, { file: "C:/ecole/Notes.xlsx", sheet: "F" }, 'graphique(csv("/donnees/notes.csv"), type: "barres", largeur: 70%)')).toBe(true);
  expect(h.getText()).toContain('graphique(csv("/donnees/notes.csv"), type: "barres", largeur: 70%)');
  const { charts } = chartsHere(ROOT);
  expect(charts).toHaveLength(1);
  const c = await openChart(ROOT, charts[0]!);
  expect([c.path, c.before.type]).toEqual(["donnees/notes.csv", "barres"]);
  expect(await saveChart(ROOT, c, { ...c.before, type: "points" }, 'graphique(csv("/donnees/notes.csv"), type: "points", largeur: 70%)')).toBe(true);
  expect(h.getText()).toMatch(/type: "points", largeur: 70%\),\n {2}alt: "Graphique \(points\)/);
  // The text moved meanwhile: nothing is written at the wrong place.
  const now = h.getText();
  expect(await saveChart(ROOT, c, c.before, "x")).toBe(false);
  expect(h.getText()).toBe(now);
  // The Excel file is remembered for this chart only.
  expect(chartSource(ROOT, "donnees/autre.csv")).toBeNull();
  const src = chartSource(ROOT, "donnees/notes.csv")!;
  expect(src).toMatchObject({ file: "C:/ecole/Notes.xlsx", sheet: "F" });
  const read = vi.spyOn(api, "tableRead").mockResolvedValue(table(["Note", "Prénom"], [15, "Léa"]));
  expect(await refreshChart(ROOT, c, src)).toBe(true);
  expect(disk.files.get("donnees/notes.csv")).toBe("Prénom,Note\nLéa,15\n");
  read.mockResolvedValue(table(["Prénom", "Âge"], ["Léa", 3]));
  expect(await refreshChart(ROOT, c, src)).toBe(false);
  expect(disk.files.get("donnees/notes.csv")).toBe("Prénom,Note\nLéa,15\n");
  expect(toasts()).toContain("Note");
});

it("graphique : sans fichier .typ ouvert, rien n'est écrit", async () => {
  const n = disk.files.size;
  expect(await insertChart(ROOT, people, "a", guessChart(people), "x", null)).toBe(false);
  expect(disk.files.size).toBe(n);
  expect(toasts()).toContain("Ouvrez d'abord");
});

it("publipostage : tableau choisi, colonne posée, aperçu ligne par ligne, puis fermé", async () => {
  const h = editor("Bonjour ");
  vi.spyOn(dialog, "open").mockResolvedValue("C:/prives/notes.xlsx" as never);
  vi.spyOn(api, "tableRead").mockResolvedValue(people);
  const info = vi.spyOn(api, "mergeInfo").mockResolvedValue({ table: people, used: ["Prénom"], names: ["a", "b"] });
  const filled = vi.spyOn(api, "mergeCompile").mockResolvedValue({ ok: true, superseded: false, pages: [], diagnostics: [], ms: 1, words: 0 });
  const save = vi.spyOn(api, "previewSave");
  await startMerge(ROOT);
  expect(useStore.getState().panel).toBe("format");
  expect(useMerge.getState()[ROOT]).toMatchObject({ row: 0, used: ["Prénom"], pattern: "classe - «Prénom» «Nom»" });
  await until(() => filled.mock.calls.length > 0, "attente");
  expect(filled.mock.calls[0]!.slice(1, 4)).toEqual(["C:/prives/notes.xlsx", "F", 0]);
  insertField(ROOT, "Prénom");
  expect(h.getText()).toBe("Bonjour «Prénom»");
  showRow(ROOT, 1);
  await until(() => filled.mock.calls.some((c) => c[3] === 1), "attente");
  const html = panel();
  for (const w of ["notes.xlsx", "✓ Prénom", "2. Tom", "3. Créer les PDF…"]) expect(html).toContain(w);
  // Normal preview: the usual engine. The shortened table does not leave the preview on a row that is gone.
  info.mockResolvedValue({ table: { ...people, rows: people.rows.slice(0, 1) }, used: [], names: ["a"] });
  await refreshMerge(ROOT);
  expect(useMerge.getState()[ROOT]!.row).toBe(0);
  // Table open in Excel: said, and the rest goes on.
  info.mockRejectedValue(new Error("Impossible de lire « notes.xlsx » : fermez-le dans Excel, puis réessayez."));
  await refreshMerge(ROOT);
  expect(panel()).toContain("fermez-le dans Excel");
  stopMerge(ROOT);
  expect([mergeView.size, useMerge.getState()[ROOT]]).toEqual([0, undefined]);
  expect(panel()).toBe("");
  // Never in the project, nor on the home page cover.
  expect([...disk.files.keys()]).toEqual(["main.typ"]);
  expect(save).not.toHaveBeenCalled();
});

it("publipostage : projet fermé, l'aperçu rempli ne reste pas", async () => {
  vi.spyOn(dialog, "open").mockResolvedValue("C:/n.csv" as never);
  vi.spyOn(api, "tableRead").mockResolvedValue(people);
  vi.spyOn(api, "mergeInfo").mockResolvedValue({ table: people, used: [], names: [] });
  await startMerge(ROOT);
  expect(mergeView.has(ROOT)).toBe(true);
  useStore.setState({ projects: {} });
  expect([mergeView.has(ROOT), useMerge.getState()[ROOT]]).toEqual([false, undefined]);
});

it("publipostage : noms des lignes, nom des PDF, cases vides", () => {
  expect([rowName(people, 0), rowName(people, 1), rowName(table(["N"], [4]), 0), rowName(table(["N"], [""]), 0)]).toEqual(["Léa Dupont", "Tom", "4", "1"]);
  expect(defaultPattern(people, "bulletin")).toBe("bulletin - «Prénom» «Nom»");
  expect(defaultPattern(table(["Num"], [4]), "x")).toBe("x - «Num»");
  expect(emptyCells(people, ["Nom", "Note", "Absente"], [0, 1])).toEqual([{ column: "Nom", rows: [1] }]);
  expect(emptyCells(people, ["Nom"], [0])).toEqual([]);
});

it("PDF accessible : plusieurs réponses dans le même fichier, au bon endroit, sans casser les guillemets", async () => {
  const src = "é#image(\"a.png\")\n#image(\"b.png\")\n";
  const h = editor(src);
  const issue = (kind: AccessIssue["kind"], at: number, before: string, after: string): AccessIssue => ({ kind, file: "main.typ", line: 1, column: 1, message: "", code: "", image: null, fix: { file: "main.typ", at, before, after } });
  useStore.setState((s) => ({ projects: { ...s.projects, [ROOT]: { ...s.projects[ROOT]!, buffers: { "main.typ": src } } } }));
  await writeAccess(ROOT, [
    { issue: issue("alt", src.lastIndexOf(")"), ", alt: \"", "\""), text: "Un  \"beau\" \\ chat" }, { issue: issue("title", 0, "#set document(title: \"", "\")\n"), text: "Titre" },
    { issue: issue("alt", src.indexOf(")"), ", alt: \"", "\""), text: "  " },
  ]);
  expect(h.getText()).toBe("#set document(title: \"Titre\")\né#image(\"a.png\")\n#image(\"b.png\", alt: \"Un \\\"beau\\\" \\\\ chat\")\n");
});

it("carte des renvois : seuls les vrais oublis sont signalés", () => {
  const tg = (kind: RefMap["targets"][number]["kind"], label: string | null) => ({ kind, label, title: "", file: "a.typ", line: 1, part: 0 });
  const m: RefMap = { parts: [{ level: 0, title: "", file: "a.typ", line: 1 }, { level: 1, title: "A", file: "a.typ", line: 2 }], targets: [tg("image", "a"), tg("table", "b"), tg("image", null), tg("heading", "h"), tg("equation", "e"), tg("heading", "cité")], links: [{ part: 1, target: 0, count: 2, file: "a.typ", line: 3 }, { part: 1, target: 5, count: 1, file: "a.typ", line: 3 }] };
  expect(mapView(m)).toEqual({ parts: [1], targets: [0, 1, 2, 5], unused: [1], unlabeled: [2] });
});
