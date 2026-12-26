// "Chart" window: a table (Excel, CSV, pasted) → a data file in the project and the call to graphiques.typ.
// Rules without side effects, tested alone.
import type { DataTable } from "../api";
import { currentLang, t } from "../i18n";
import { markup } from "./schemas";

export type ChartType = "barres" | "barres-couchees" | "empilees" | "courbes" | "points" | "secteurs";
export const CHART_TYPES: { id: ChartType; label: string; hint: string }[] = [
  { id: "barres", label: "Barres", hint: "Comparer des éléments entre eux" },
  { id: "barres-couchees", label: "Barres couchées", hint: "Comme les barres, pour des noms longs" },
  { id: "empilees", label: "Barres empilées", hint: "Voir le total et ce qui le compose" },
  { id: "courbes", label: "Courbes", hint: "Suivre une évolution" },
  { id: "points", label: "Points", hint: "Montrer des mesures, sans les relier" },
  { id: "secteurs", label: "Secteurs", hint: "Parts d'un tout (camembert)" },
];

/** Colours of graphiques.typ (checked by a test); the names come from the diagrams. */
export const CHART_SWATCHES: Record<string, string[]> = {
  couleurs: ["#e46c0a", "#3d6fc4", "#4f8f34", "#8e44ad"], bleu: ["#1f4e79", "#4a8ad0", "#8db8e8", "#2f5f8f"], vert: ["#2f5a1f", "#62a33c", "#a5d18a", "#3c7027"],
  gris: ["#3a3a3a", "#7a7a7a", "#b0b0b0", "#5a5a5a"], chaud: ["#b31b1b", "#e0701a", "#f0b429", "#9c3d10"],
};

/** Language of the document (comma or full stop in the preview, as on the page); without a setting, Typst uses English. */
export const docLang = (texts: string[]) => texts.map((x) => /\blang:\s*"([a-z]{2})"/.exec(x)?.[1]).find(Boolean) ?? "en";

export interface ChartOptions {
  type: ChartType;
  /** Column of names (bottom axis), and columns of values. */
  x: number;
  ys: number[];
  colors: string;
  caption: string;
  titleX: string;
  titleY: string;
  values: boolean;
}

const filled = (table: DataTable, c: number) => table.rows.filter((r) => r[c]!.text.trim());
/** Column of numbers: at least half of its filled cells are numbers. */
export function isNumeric(table: DataTable, c: number): boolean {
  const f = filled(table, c);
  return f.length > 0 && f.filter((r) => r[c]!.number !== null).length * 2 >= f.length;
}

/** Years, numbers (1, 2, 3…): numbers used as names. */
const looksLikeSteps = (table: DataTable, c: number) => {
  const v = table.rows.map((r) => r[c]!.number);
  return v.length > 1 && v.every((x, i) => x !== null && (i === 0 || x > v[i - 1]!));
};

/** Initial settings: most of the time, there is nothing to change. */
export function guessChart(table: DataTable): ChartOptions {
  const cols = table.columns.map((_, i) => i);
  const nums = cols.filter((c) => isNumeric(table, c));
  const names = cols.find((c) => !nums.includes(c) && filled(table, c).length > 0);
  const steps = nums.length > 1 && looksLikeSteps(table, 0) && nums[0] === 0;
  const x = steps ? 0 : names ?? 0;
  const ys = nums.filter((c) => c !== x).slice(0, 3);
  const measured = isNumeric(table, x) && looksLikeSteps(table, x);
  return {
    type: measured ? "courbes" : table.rows.some((r) => r[x]!.text.length > 18) ? "barres-couchees" : "barres", x, ys, colors: "couleurs", caption: "",
    titleX: measured ? table.columns[x]! : "", titleY: ys.length === 1 ? table.columns[ys[0]!]! : "", values: table.rows.length <= 12,
  };
}

/** What graphiques.typ reads in a cell (same rule as `_gra-nombre`). */
export function typstNumber(s: string): number | null {
  const v = s.replace(/[\s\u00a0\u202f'’%€$£]/g, "").replace(/,/g, ".").replace(/−/g, "-");
  return /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(v) ? Number(v) : null;
}

const cell = (s: string) => (/[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** Data file written in the project: only the chosen columns, the names first. */
export function chartCsv(table: DataTable, o: Pick<ChartOptions, "x" | "ys">): string {
  const rows = table.rows.filter((r) => r[o.x]!.text.trim() || o.ys.some((c) => r[c]!.text.trim()));
  // The text stays Excel's; if it would be misread ("1,234" in English), the value is written instead.
  const name = (r: DataTable["rows"][number]) => { const c = r[o.x]!; return c.number !== null && typstNumber(c.text) !== c.number ? String(c.number) : c.text.replace(/\s*\n\s*/g, " "); };
  const value = (r: DataTable["rows"][number], c: number) => { const v = r[c]!; return v.number !== null ? String(Number(v.number.toPrecision(12))) : v.text.replace(/\s*\n\s*/g, " "); };
  return [[o.x, ...o.ys].map((c) => table.columns[c]!), ...rows.map((r) => [name(r), ...o.ys.map((c) => value(r, c))])].map((l) => l.map(cell).join(",")).join("\n") + "\n";
}

const str = (s: string) => `"${s.trim().replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\s+/g, " ")}"`;

/** `#graphique(…)` alone (preview) or `graphique(…)` in a figure. */
export function chartCall(o: ChartOptions, path: string): string {
  const pie = o.type === "secteurs";
  const n = pie ? 1 : o.ys.length;
  const args = [`csv(${str(path)})`, `type: ${str(o.type)}`];
  if (n > 1) args.push(`y: (${Array.from({ length: n }, (_, i) => i + 2).join(", ")})`);
  if (o.colors !== "couleurs") args.push(`couleurs: ${str(o.colors)}`);
  // The axis titles stay at the bottom and on the left, even when the bars are horizontal.
  const [bottom, side] = o.type === "barres-couchees" ? [o.titleY, o.titleX] : [o.titleX, o.titleY];
  if (!pie && bottom.trim()) args.push(`titre-x: [${markup(bottom)}]`);
  if (!pie && side.trim()) args.push(`titre-y: [${markup(side)}]`);
  if (o.values) args.push("valeurs: true");
  return `graphique(${args.join(", ")})`;
}

/** Description for people who cannot see the chart (and for the accessible PDF). */
export function chartAlt(table: DataTable, o: ChartOptions): string {
  const label = t(CHART_TYPES.find((x) => x.id === o.type)!.label);
  const parts = (o.type === "secteurs" ? o.ys.slice(0, 1) : o.ys).map((c) => {
    const v = table.rows.map((r) => r[c]!.number).filter((n): n is number => n !== null);
    const say = (n: number) => String(n).replace(".", currentLang() === "en" ? "." : ",");
    return v.length ? t("{name} (de {min} à {max})", { name: table.columns[c]!, min: say(v.reduce((a, b) => Math.min(a, b))), max: say(v.reduce((a, b) => Math.max(a, b))) }) : table.columns[c]!;
  });
  return t("Graphique ({type}) : {values}, selon {name}.", { type: label.toLowerCase(), values: parts.join(", "), name: table.columns[o.x]! });
}

/** Code inserted into the document. `label`: label not used yet. */
export function chartFigure(table: DataTable, o: ChartOptions, path: string, label: string): string {
  return `#figure(\n  ${chartCall(o, path)},\n${o.caption.trim() ? `  caption: [${markup(o.caption)}],\n` : ""}  alt: ${str(chartAlt(table, o))},\n) <${label}>`;
}

/** Simple file name: "Notes 3B (été).xlsx" → "notes-3b-ete". */
export const slug = (s: string) => s.replace(/\.[^.\\/]*$/, "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "donnees";

/** First free name: `x`, `x-2`, `x-3`… */
export function freeName(base: string, taken: (name: string) => boolean): string {
  let name = base;
  for (let n = 2; taken(name); n++) name = `${base}-${n}`;
  return name;
}

export function chartsImport(text: string, file = "main.typ"): { at: number; insert: string } | null {
  if (/#import\s+"\/?graphiques\.typ"/.test(text)) return null;
  const imports = /^(?:\/\/[^\n]*\n)*(?:#import[^\n]*\n)*/.exec(text);
  return { at: imports ? imports[0].length : 0, insert: `#import "${/[\\/]/.test(file) ? "/" : ""}graphiques.typ": *\n` };
}
