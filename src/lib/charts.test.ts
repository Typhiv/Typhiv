import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { table } from "./fake-table";
import { CHART_SWATCHES, CHART_TYPES, docLang, chartCsv, chartFigure, chartsImport, freeName, guessChart, isNumeric, slug, typstNumber, type ChartOptions } from "./charts";


const cities = table(["Ville", "Pays", "2024", "2025"], ["Paris", "F", 12.5, 14], ["Lyon", "F", 8, ""], ["Genève", "CH", 6, 7]);
const nasty = table(["Nom, \"x\"", "#V $1"], ["a \"b\", c", 3], ["[x] *y*\nz", 4], ["  ", ""], ["@e", 0.1 + 0.2]);

it("les réglages de départ conviennent sans rien toucher", () => {
  expect(guessChart(cities)).toMatchObject({ type: "barres", x: 0, ys: [2, 3] });
  expect(guessChart(table(["Heure", "°C"], [0, 12], [6, 14], [12, 20]))).toMatchObject({ type: "courbes", x: 0, ys: [1], titleX: "Heure", titleY: "°C" });
  expect(guessChart(table(["Nom", "V"], ["Un nom vraiment très long", 1]))).toMatchObject({ type: "barres-couchees" });
  expect(guessChart(table(["A", "B"], ["x", "y"])).ys).toEqual([]);
  expect(guessChart(table(["Note", "Élève"], [12, "Léa"], [9, "Tom"]))).toMatchObject({ x: 1, ys: [0] });
  expect(isNumeric(cities, 3)).toBe(true);
  expect(isNumeric(cities, 1)).toBe(false);
});

it("fichier de données : colonnes choisies, nombres exacts, textes protégés, lignes vides enlevées", () => {
  expect(chartCsv(cities, { x: 0, ys: [2, 3] })).toBe("Ville,2024,2025\nParis,12.5,14\nLyon,8,\nGenève,6,7\n");
  expect(chartCsv(nasty, { x: 0, ys: [1] })).toBe("\"Nom, \"\"x\"\"\",#V $1\n\"a \"\"b\"\", c\",3\n[x] *y* z,4\n@e,0.3\n");
  // "1,234" (one thousand two hundred and thirty-four in English) would be read as 1.234 by graphiques.typ: the
  // value is written.
  const en = table(["N", "V"], ["a", 1]);
  en.rows[0]![0] = { text: "1,234", number: 1234 };
  expect(chartCsv(en, { x: 0, ys: [1] })).toBe("N,V\n1234,1\n");
  expect([typstNumber("1 234,5"), typstNumber("25 %"), typstNumber("Paris"), typstNumber("")]).toEqual([1234.5, 25, null, null]);
});

const options = (o: Partial<ChartOptions>, t = cities): ChartOptions => ({ ...guessChart(t), ...o });
function cases() {
  const out: { name: string; csv: string; typst: string }[] = [];
  for (const { id } of CHART_TYPES) {
    for (const [name, tb, o] of [["villes", cities, options({ type: id, caption: "Prix de 5 $ [été] #1", titleX: "Ville", titleY: "°C *", colors: "chaud", values: true })], ["signes", nasty, options({ type: id }, nasty)]] as const)
      out.push({ name: `${name} / ${id}`, csv: chartCsv(tb, o), typst: chartFigure(tb, o, "/donnees/x.csv", "fig:x") });
  }
  return { $comment: "Écrit par src/lib/charts.test.ts (WRITE_CASES=1) : code de la fenêtre « Graphique », compilé par tests/graphiques.rs.", cases: out };
}
it("le code produit est celui que compile tests/graphiques.rs", () => {
  const f = "src/lib/charts.cases.json", now = JSON.stringify(cases(), null, 1) + "\n";
  if (process.env["WRITE_CASES"]) writeFileSync(f, now);
  expect(readFileSync(f, "utf8").replace(/\r\n/g, "\n")).toBe(now);
  expect(chartFigure(cities, options({ type: "secteurs", ys: [2, 3] }), "/donnees/x.csv", "fig:x")).not.toContain("y:");
});

it("pastilles et langue : comme sur la page", () => {
  const typ = readFileSync("crates/typhive-core/src/graphiques.typ", "utf8");
  for (const [id, colors] of Object.entries(CHART_SWATCHES)) expect(typ, id).toContain(`${id}: (${colors.map((c) => `rgb("${c}")`).join(", ")}`);
  expect([docLang(["= A", "#set text(size: 11pt, lang: \"fr\")"]), docLang([])]).toEqual(["fr", "en"]);
});

it("noms de fichier, noms libres, import", () => {
  expect(slug("Notes 3B (été).xlsx")).toBe("notes-3b-ete");
  expect(slug("数据.csv")).toBe("donnees");
  expect(freeName("a", (n) => ["a", "a-2"].includes(n))).toBe("a-3");
  expect(chartsImport("= T")).toEqual({ at: 0, insert: "#import \"graphiques.typ\": *\n" });
  expect(chartsImport("#import \"/graphiques.typ\": *", "ch/a.typ")).toBeNull();
  expect(chartsImport("", "ch/a.typ")!.insert).toContain("\"/graphiques.typ\"");
});
