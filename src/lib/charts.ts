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
  /** Above the drawing: useful with several charts side by side. */
  title: string;
  titleX: string;
  titleY: string;
  values: boolean;
  /** Error bars: none, read in columns (`errCols`: column of values → column of deviations), standard deviation of repeated measurements, same margin. */
  errors: ErrorKind;
  errCols: Record<number, number>;
  /** As typed: "0,5" or "5 %". */
  margin: string;
  trend: boolean;
  /** Height of the drawing, in em. */
  height: number;
}
export type ErrorKind = "none" | "columns" | "measures" | "fixed";
export const CHART_HEIGHT = 12;
export const canError = (type: ChartType) => type !== "secteurs" && type !== "empilees";
export const canTrend = (type: ChartType) => type === "courbes" || type === "points";
/** Trend line: the names must be numbers (time, temperature…). */
export const numericNames = (table: DataTable, x: number) => table.rows.length > 1 && table.rows.every((r) => r[x]!.number !== null);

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

/** Column of deviations, recognised by its name. "Erreurs" alone may be what is counted: not enough. */
const DEVIATION = /[ée]cart[\s-]*type|\b(sd|std|sem|stabw)\b|(erreur|marge)[\s-]*(type|d['’]erreur)|incertitude|±|standard[\s-]*(abweichung|fehler|deviation|error)|uncertainty|unsicherheit|messfehler/i;

/** Initial settings: most of the time, there is nothing to change. */
export function guessChart(table: DataTable): ChartOptions {
  const cols = table.columns.map((_, i) => i);
  const deviations = cols.filter((c) => c > 0 && isNumeric(table, c) && DEVIATION.test(table.columns[c]!));
  const nums = cols.filter((c) => isNumeric(table, c) && !deviations.includes(c));
  const names = cols.find((c) => !nums.includes(c) && !deviations.includes(c) && filled(table, c).length > 0);
  const steps = nums.length > 1 && looksLikeSteps(table, 0) && nums[0] === 0;
  const x = steps ? 0 : names ?? 0;
  const ys = nums.filter((c) => c !== x).slice(0, 3);
  // Each deviation goes with the column it names, otherwise the one just before, otherwise the first without any.
  const errCols: Record<number, number> = {};
  for (const d of deviations) {
    const free = ys.filter((y) => errCols[y] === undefined);
    const y = free.find((c) => table.columns[d]!.toLowerCase().includes(table.columns[c]!.toLowerCase())) ?? (free.includes(d - 1) ? d - 1 : free[0]);
    if (y !== undefined) errCols[y] = d;
  }
  const measured = isNumeric(table, x) && looksLikeSteps(table, x);
  return {
    type: measured ? "courbes" : table.rows.some((r) => r[x]!.text.length > 18) ? "barres-couchees" : "barres", x, ys, colors: "couleurs", caption: "", title: "",
    titleX: measured ? table.columns[x]! : "", titleY: ys.length === 1 ? table.columns[ys[0]!]! : "", values: table.rows.length <= 12,
    errors: Object.keys(errCols).length ? "columns" : "none", errCols, margin: "", trend: false, height: CHART_HEIGHT,
  };
}

/** What graphiques.typ reads in a cell (same rule as `_gra-nombre`). */
export function typstNumber(s: string): number | null {
  const v = s.replace(/[\s\u00a0\u202f'’%€$£]/g, "").replace(/,/g, ".").replace(/−/g, "-");
  return /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(v) ? Number(v) : null;
}

export const csvLine = (l: string[]) => l.map(cell).join(",");
const cell = (s: string) => (/[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** Columns of the data file, in order: names, values, deviations. */
export function csvColumns(o: Pick<ChartOptions, "x" | "ys"> & Partial<ChartOptions>): number[] {
  return [...new Set([o.x, ...o.ys, ...(o.errors === "columns" ? o.ys.flatMap((y) => o.errCols?.[y] ?? []) : [])])];
}

/** Data file written in the project: only the chosen columns, the names first. */
export function chartCsv(table: DataTable, o: Pick<ChartOptions, "x" | "ys"> & Partial<ChartOptions>): string {
  const cols = csvColumns(o).slice(1);
  const rows = table.rows.filter((r) => r[o.x]!.text.trim() || cols.some((c) => r[c]!.text.trim()));
  // The text stays Excel's; if it would be misread ("1,234" in English), the value is written instead.
  const name = (r: DataTable["rows"][number]) => { const c = r[o.x]!; return c.number !== null && typstNumber(c.text) !== c.number ? String(c.number) : c.text.replace(/\s*\n\s*/g, " "); };
  const value = (r: DataTable["rows"][number], c: number) => { const v = r[c]!; return v.number !== null ? String(Number(v.number.toPrecision(12))) : v.text.replace(/\s*\n\s*/g, " "); };
  return [[o.x, ...cols].map((c) => table.columns[c]!), ...rows.map((r) => [name(r), ...cols.map((c) => value(r, c))])].map((l) => l.map(cell).join(",")).join("\n") + "\n";
}

const str = (s: string) => `"${s.trim().replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\s+/g, " ")}"`;

/** "0,5" → `0.5`, "5 %" → `5%`; null: not a margin. */
export function marginCode(s: string): string | null {
  const m = /^\s*±?\s*(\d+(?:[.,]\d+)?|[.,]\d+)\s*(%?)\s*$/.exec(s);
  const n = m ? Number(m[1]!.replace(",", ".")) : 0;
  return n > 0 ? `${n}${m![2]}` : null;
}

/** Position (from 1) of a column of the table in the data file: only the chosen columns are written there. */
const inCsv = (o: ChartOptions) => { const l = csvColumns(o); return (c: number) => l.indexOf(c) + 1; };
/** Same, when the order of the columns in the file is known. */
export const colsOf = (cols: number[]) => (c: number) => cols.indexOf(c) + 1;

/** Settings of `graphique`, in the order written; null: the default value, nothing to write. */
export function chartArgs(o: ChartOptions, col: (c: number) => number): [string, string | null][] {
  const pie = o.type === "secteurs";
  const ys = pie ? o.ys.slice(0, 1) : o.ys;
  const list = (l: (number | string)[]) => `(${l.join(", ")}${l.length === 1 ? "," : ""})`;
  // The axis titles stay at the bottom and on the left, even when the bars are horizontal.
  const [bottom, side] = o.type === "barres-couchees" ? [o.titleY, o.titleX] : [o.titleX, o.titleY];
  const kind = canError(o.type) ? o.errors : "none";
  const deviations = ys.map((y) => (o.errCols[y] === undefined ? "none" : col(o.errCols[y]!)));
  return [
    ["type", str(o.type)],
    ["x", col(o.x) === 1 ? null : String(col(o.x))],
    ["y", ys.length === 1 && col(ys[0]!) === 2 ? null : list(ys.map(col))],
    ["couleurs", o.colors === "couleurs" ? null : str(o.colors)],
    ["titre", o.title.trim() ? `[${markup(o.title)}]` : null],
    ["titre-x", !pie && bottom.trim() ? `[${markup(bottom)}]` : null],
    ["titre-y", !pie && side.trim() ? `[${markup(side)}]` : null],
    ["valeurs", o.values ? "true" : null],
    ["moyenne", kind === "measures" ? "true" : null],
    ["erreurs", kind === "columns" && deviations.some((d) => d !== "none") ? list(deviations) : kind === "fixed" ? marginCode(o.margin) : null],
    ["tendance", o.trend && canTrend(o.type) ? "true" : null],
    ["hauteur", o.height === CHART_HEIGHT ? null : `${o.height}em`],
  ];
}

/** `#graphique(…)` alone (preview) or `graphique(…)` in a figure. */
export function chartCall(o: ChartOptions, path: string, col = inCsv(o)): string {
  return `graphique(${[`csv(${str(path)})`, ...chartArgs(o, col).flatMap(([k, v]) => (v === null ? [] : [`${k}: ${v}`]))].join(", ")})`;
}

/** Description for people who cannot see the chart (and for the accessible PDF). */
export function chartAlt(table: DataTable, o: ChartOptions): string {
  const label = t(CHART_TYPES.find((x) => x.id === o.type)!.label);
  const parts = (o.type === "secteurs" ? o.ys.slice(0, 1) : o.ys).map((c) => {
    const v = table.rows.map((r) => r[c]!.number).filter((n): n is number => n !== null);
    const say = (n: number) => String(n).replace(".", currentLang() === "en" ? "." : ",");
    return v.length ? t("{name} (de {min} à {max})", { name: table.columns[c]!, min: say(v.reduce((a, b) => Math.min(a, b))), max: say(v.reduce((a, b) => Math.max(a, b))) }) : table.columns[c]!;
  });
  const kind = canError(o.type) ? o.errors : "none";
  const bars = kind === "measures" ? " " + t("Moyenne des mesures, avec l'écart-type.") : kind !== "none" ? " " + t("Avec des barres d'erreur.") : "";
  return t("Graphique ({type}) : {values}, selon {name}.", { type: label.toLowerCase(), values: parts.join(", "), name: table.columns[o.x]! }) + bars;
}

/** Code inserted into the document. `label`: label not used yet. */
export function chartFigure(table: DataTable, o: ChartOptions, path: string, label: string, call = chartCall(o, path)): string {
  return `#figure(\n  ${call},\n${o.caption.trim() ? `  caption: [${markup(o.caption)}],\n` : ""}  alt: ${str(chartAlt(table, o))},\n) <${label}>`;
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
