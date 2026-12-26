// A chart already placed: found, read, and only what changed is written again.
import { expect, it } from "vitest";
import { chartAt, chartBeside, chartEdit, dataPath, draftCode, editedCall, findCharts, readChart, refreshedCsv, withCode, withPath, withSettings, type Draft } from "./chart-edit";
import { chartFigure, guessChart, type ChartOptions } from "./charts";
import { table } from "./fake-table";

const T = table(["Ville", "2024", "2025", "sd"], ["Paris", 12, 14, 1], ["Lyon", 8, 9, 2]);
const COLS = [0, 1, 2, 3];
const one = (s: string) => findCharts(s)[0]!;
const change = (s: string, x: Partial<ChartOptions>) => { const c = one(s), o = readChart(c, T); return editedCall(s, c, o, { ...o, ...x }, COLS); };

it("les graphiques sont trouvés, pas ceux des commentaires ni des exemples de code", () => {
  const doc = `Voir https://a.b/c "guillemet
// #graphique(csv("non.csv"))
/* #graphique(csv("non.csv")) */
\`\`\`
#graphique(csv("non.csv"))
\`\`\`
#mon-graphique(csv("non.csv"))
#figure(
  graphique(csv("/donnees/a.csv"), titre-x: [Prix (€) "neuf" [x], a), fin]),
  caption: [Un (deux],
) <fig:a>
#graphique(csv("b.csv"), type: "points")
#graphique(donnees)`;
  const l = findCharts(doc);
  expect(l.map((c) => [c.path, c.line])).toEqual([["/donnees/a.csv", 9], ["b.csv", 12]]);
  expect(doc.slice(l[0]!.outer.from, l[0]!.outer.to)).toMatch(/^#figure\([\s\S]*deux\],\n\)$/);
  expect(l[0]!.args.map((a) => a.name)).toEqual([null, "titre-x"]);
  expect(findCharts('#graphique(csv("a.csv"), type: "ba')).toEqual([]);
});

it("chaque réglage écrit par la fenêtre est relu à l'identique", () => {
  const base = { ...guessChart(T), caption: "", title: "Été [1]" };
  const variants: Partial<ChartOptions>[] = [{}, { type: "barres-couchees", titleX: "Ville", titleY: "Prix [€] #1 * \\" }, { type: "secteurs", ys: [2] }, { type: "courbes", trend: true, height: 20 },
    { errors: "measures", errCols: {} }, { errors: "fixed", margin: "5%", errCols: {} }, { colors: "chaud", values: false, x: 1, ys: [2] }];
  for (const v of variants) {
    const o = { ...base, ...v };
    const start = '#graphique(csv("a.csv"))', c = one(start), code = "#" + editedCall(start, c, readChart(c, T), o, COLS);
    const back = readChart(one(code), T);
    const shown = o.type === "secteurs" ? { ...o, titleX: "", titleY: "", errors: "none", errCols: {} } : o;
    expect(back, code).toEqual(shown);
  }
});

it("seul le réglage changé est réécrit ; le reste de l'auteur ne bouge pas", () => {
  const s = '#graphique(\n  csv("a.csv"),\n  type: "barres", // mon choix\n  couleurs: (red, blue),\n  largeur: 60%,\n  y: (2,3),\n)';
  expect(change(s, {})).toBe(s.slice(1));
  expect(change(s, { type: "courbes" })).toBe(s.slice(1).replace('"barres"', '"courbes"'));
  expect(change(s, { values: true })).toBe(s.slice(1).replace("y: (2,3)", "y: (2,3), valeurs: true"));
  expect(change(s, { ys: [1] })).toBe(s.slice(1).replace(",\n  y: (2,3)", ""));
  expect(change(s, { colors: "vert" })).toContain('couleurs: "vert"');
  // Several at once, one removed at the end where others are added.
  const m = change('#graphique(csv("a.csv"), type: "barres", valeurs: true)', { values: false, height: 9, type: "points", trend: true });
  expect(m).toBe('graphique(csv("a.csv"), type: "points", tendance: true, hauteur: 9em)');
});

it("la description suit si elle est de Typhiv, jamais si l'auteur l'a réécrite", () => {
  const o = guessChart(T), doc = "Avant " + chartFigure(T, o, "/donnees/a.csv", "fig:a") + " après", c = one(doc), before = readChart(c, T), after = { ...before, type: "courbes" as const };
  const e = chartEdit(doc, c, T, before, after, "graphique(NOUVEAU)");
  const out = doc.slice(0, e.from) + e.insert + doc.slice(e.to);
  expect(out).toMatch(/^Avant #figure\(\n {2}graphique\(NOUVEAU\),\n {2}alt: "Graphique \(courbes\)[^\n]*\n\) <fig:a> après$/);
  const mine = doc.replace(/alt: "[^"]*"/, 'alt: "À moi"'), k = one(mine);
  expect(chartEdit(mine, k, T, before, after, "x").insert).toContain('alt: "À moi"');
});

it("code écrit à la main dans la fenêtre : les réglages suivent, et l'inverse", () => {
  // Columns 2025 and 2024 chosen: 2 and 3 in the data file.
  let d: Draft = { o: { ...guessChart(T), ys: [1, 2], errors: "none", errCols: {}, caption: "Légende" }, raw: null, cols: null };
  const code = draftCode(d, "/d.csv");
  expect(code).toContain("y: (2, 3)");
  d = withCode(d, "#" + code.replace("(2, 3)", "(3,)").replace('"barres"', '"points"').replace(")", ", largeur: 50%)").replace('csv("/d.csv", largeur: 50%)', 'csv("/d.csv")').replace(/\)$/, ", largeur: 50%)"), T);
  expect(d.o).toMatchObject({ ys: [2], type: "points", caption: "Légende" });
  expect(d.cols).toEqual([0, 1, 2]);
  // A new column goes at the end of the file: the numbers written by hand keep their meaning.
  d = withSettings(d, { errors: "columns", errCols: { 2: 3 } });
  expect(d.cols).toEqual([0, 1, 2, 3]);
  expect(d.raw).toContain("erreurs: (4,)");
  expect(d.raw).toContain("largeur: 50%");
  expect(d.raw).toContain("y: (3,)");
  // Half-written code: kept as typed, the settings wait.
  const half = withCode(d, "#graphique(csv(", T);
  expect([half.raw, half.o]).toEqual(["graphique(csv(", d.o]);
  expect(withSettings(half, { values: false }).raw).toBe("graphique(csv(");
});

it("chemin des données et nouveaux chiffres", () => {
  expect([dataPath("/d/a.csv", "ch/x.typ"), dataPath("a.csv", "ch/x.typ"), dataPath("../d/a.csv", "ch/x.typ"), dataPath("../../a.csv", "ch/x.typ")]).toEqual(["d/a.csv", "ch/a.csv", "d/a.csv", null]);
  expect(withPath('graphique(csv("/d.csv"), titre-x: "/d.csv")', "/d.csv", "/e.csv")).toBe('graphique(csv("/e.csv"), titre-x: "/d.csv")');
  // Columns moved in Excel, one more: found by name, in the order of the data file.
  expect(refreshedCsv(["Ville", "2025", "2024"], table(["x", "2024", "ville", "2025"], ["-", 1, "Nice", 2]))).toEqual({ csv: "ville,2025,2024\nNice,2,1\n" });
  expect(refreshedCsv(["Ville", "2030"], T)).toEqual({ missing: ["2030"] });
});

it("deux, trois, quatre graphiques dans la même figure", () => {
  const o = guessChart(T);
  let doc = "= A\n" + chartFigure(T, o, "/donnees/a.csv", "fig:a") + "\nfin";
  const add = (n: number, call: string, more: string) => { const e = chartBeside(doc, findCharts(doc)[n]!, call, more); doc = doc.slice(0, e.from) + e.insert + doc.slice(e.to); };
  add(0, 'graphique(csv("/donnees/b.csv"))', "Deux.");
  expect(doc).toContain("grid(columns: (1fr, 1fr), gutter: 1em,");
  add(1, 'graphique(csv("/donnees/c.csv"))', "Trois.");
  add(2, 'graphique(csv("/donnees/d.csv"))', "Quatre.");
  const l = findCharts(doc);
  expect(l.map((c) => c.path.slice(-5, -4))).toEqual(["a", "b", "c", "d"]);
  expect(doc).toContain("grid(columns: (1fr, 1fr, 1fr), gutter: 1em,");
  expect(doc.match(/grid\(/g)).toHaveLength(1);
  expect(doc).toMatch(/Deux\. Trois\. Quatre\.",\n\) <fig:a>\nfin$/);
  // Cursor in one of them; elsewhere in the figure, no guess.
  expect(chartAt(l, l[2]!.from + 3)?.path).toBe("/donnees/c.csv");
  expect(chartAt(l, l[0]!.outer.from + 2)).toBeNull();
  // Editing the first changes its call and its sentence, not the others'.
  const c = l[0]!, before = readChart(c, T), e = chartEdit(doc, c, T, before, { ...before, type: "points" }, 'graphique(csv("/donnees/a.csv"), type: "points")');
  const out = doc.slice(0, e.from) + e.insert + doc.slice(e.to);
  expect(out).toMatch(/alt: "Graphique \(points\)[^"]* Deux\. Trois\. Quatre\."/);
  expect(findCharts(out)).toHaveLength(4);
  // Alone in the text, without a figure.
  const bare = '#graphique(csv("a.csv"))', b = chartBeside(bare, one(bare), 'graphique(csv("b.csv"))', "x");
  expect(bare.slice(0, b.from) + b.insert).toBe('#grid(columns: (1fr, 1fr), gutter: 1em,\n  graphique(csv("a.csv")),\n  graphique(csv("b.csv")),\n)');
});
