// A chart already placed: found in the text, its settings read, and only the changed ones written again.
// Everything else (own colours, settings unknown here, order, line breaks) stays as the author wrote it.
import type { DataTable } from "../api";
import { tableCsv } from "./linked-table";
import { chartAlt, chartArgs, chartCall, chartCsv, CHART_HEIGHT, CHART_SWATCHES, CHART_TYPES, colsOf, csvColumns, type ChartOptions, type ChartType } from "./charts";

interface Arg { name: string | null; value: string; from: number; to: number }
export interface PlacedChart {
  /** `graphique(…)`. */
  from: number;
  to: number;
  /** The `#figure(…)` around it, otherwise the same place. */
  outer: { from: number; to: number };
  args: Arg[];
  /** Data file, as written. */
  path: string;
  line: number;
}

/** Comments and blocks of code shown as text: replaced with spaces, positions unchanged. */
const masked = (text: string) => text.replace(/```[\s\S]*?```|\/\*[\s\S]*?\*\/|(?<!:)\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, " "));

/** From the character after `(`: end of the call (after its `)`) and place of the commas between its settings. */
function scan(s: string, start: number): { end: number; commas: number[] } | null {
  const stack = ["("], commas: number[] = [];
  for (let i = start; i < s.length; i++) {
    const c = s[i]!, top = stack[stack.length - 1]!;
    if (c === "\\") { i++; continue; }
    if (top === "[") { // text: quotes and round brackets mean nothing there
      if (c === "[") stack.push(c); else if (c === "]") stack.pop();
      continue;
    }
    if (c === '"') { for (i++; i < s.length && s[i] !== '"'; i++) if (s[i] === "\\") i++; continue; }
    if (c === "(" || c === "[" || c === "{") stack.push(c);
    else if (c === ")" || c === "]" || c === "}") { stack.pop(); if (!stack.length) return { end: i + 1, commas }; }
    else if (c === "," && stack.length === 1) commas.push(i);
  }
  return null;
}

/** The innermost `name(…)` around a place. */
function around(s: string, name: RegExp, from: number, to: number): { from: number; to: number; open: number } | null {
  let best = null;
  for (const m of s.slice(0, from).matchAll(name)) {
    const open = m.index! + m[0].length, r = scan(s, open);
    if (r && r.end >= to) best = { from: m.index!, to: r.end, open };
  }
  return best;
}

/** Charts of the text whose data come from a CSV file named in the call. */
export function findCharts(text: string): PlacedChart[] {
  const s = masked(text), out: PlacedChart[] = [];
  for (const m of s.matchAll(/(?<![\p{L}\w-])graphique\(/gu)) {
    const from = m.index!, open = from + m[0].length, r = scan(s, open);
    if (!r) continue;
    const args: Arg[] = [];
    let at = open;
    for (const end of [...r.commas, r.end - 1]) {
      const raw = s.slice(at, end), a = at + raw.length - raw.trimStart().length, b = at + raw.trimEnd().length;
      if (b > a) {
        const name = /^([\p{L}_][\p{L}\w-]*)\s*:\s*/u.exec(text.slice(a, b));
        args.push({ name: name?.[1] ?? null, value: text.slice(a + (name?.[0].length ?? 0), b), from: a, to: b });
      }
      at = end + 1;
    }
    const path = /^csv\(\s*"([^"\\]+)"/.exec(args.find((x) => x.name === null)?.value ?? "")?.[1];
    if (!path) continue;
    const fig = around(s, /#figure\(/g, from, r.end);
    out.push({ from, to: r.end, outer: fig ? { from: fig.from, to: fig.to } : { from, to: r.end }, args, path, line: text.slice(0, from).split("\n").length });
  }
  return out;
}

/** The chart the cursor is in; null: none, or a figure of several charts with the cursor in none of them. */
export function chartAt(charts: PlacedChart[], pos: number): PlacedChart | null {
  const l = charts.filter((c) => pos >= c.outer.from && pos < c.outer.to);
  return l.find((c) => pos >= c.from && pos <= c.to) ?? (l.length === 1 ? l[0]! : null);
}

/** Path from the project's folder; null: outside the project. */
export function dataPath(path: string, file: string): string | null {
  const parts = path.startsWith("/") ? [] : file.split("/").slice(0, -1);
  for (const p of path.split("/")) {
    if (p === "..") { if (parts.pop() === undefined) return null; } else if (p && p !== ".") parts.push(p);
  }
  return parts.join("/");
}

const plain = (v: string | undefined) => {
  const m = v === undefined ? null : /^(?:\[([\s\S]*)\]|"([\s\S]*)")$/.exec(v);
  return (m?.[1] ?? m?.[2] ?? "").replace(/\\(.)/g, "$1").trim();
};
const numbers = (v: string | undefined) => (v && /^\(?[\s\d,]+\)?$/.test(v) ? v.match(/\d+/g)!.map((n) => Number(n) - 1) : null);

/** Settings of a chart already placed. The columns are those of its data file. What cannot be read keeps its default value: it is only written if changed. */
export function readChart(c: PlacedChart, table: DataTable): ChartOptions {
  const get = (name: string) => c.args.find((a) => a.name === name)?.value;
  const type = CHART_TYPES.find((x) => x.id === plain(get("type")))?.id ?? ("courbes" as ChartType);
  const exists = (n: number) => n >= 0 && n < table.columns.length;
  const x = (numbers(get("x")) ?? [0]).find(exists) ?? 0;
  const ys = (numbers(get("y")) ?? [1]).filter(exists);
  const bottom = plain(get("titre-x")), side = plain(get("titre-y")), flat = type === "barres-couchees";
  const errors = get("erreurs"), margin = errors && /^[\d.]+%?$/.test(errors) ? errors : "";
  const errCols: Record<number, number> = {};
  if (errors?.startsWith("(")) errors.slice(1, -1).split(",").forEach((e, i) => { const n = Number(e) - 1; if (e.trim() && exists(n) && ys[i] !== undefined) errCols[ys[i]!] = n; });
  const colors = get("couleurs"), height = /^(\d+(?:\.\d+)?)em$/.exec(get("hauteur") ?? "");
  return {
    type, x, ys, caption: "", title: plain(get("titre")), titleX: flat ? side : bottom, titleY: flat ? bottom : side,
    colors: colors === undefined ? "couleurs" : CHART_SWATCHES[plain(colors)] ? plain(colors) : "",
    values: get("valeurs") === "true", trend: get("tendance") === "true", height: height ? Number(height[1]) : CHART_HEIGHT,
    errors: get("moyenne") === "true" ? "measures" : margin ? "fixed" : Object.keys(errCols).length ? "columns" : "none", errCols, margin,
  };
}

/** The call with its new settings: those that did not change are not touched. */
export function editedCall(text: string, c: PlacedChart, before: ChartOptions, after: ChartOptions, cols: number[], now = cols): string {
  const old = new Map(chartArgs(before, colsOf(cols)));
  const edits: { from: number; to: number; insert: string }[] = [];
  let added = "";
  for (const [name, value] of chartArgs(after, colsOf(now))) {
    if (old.get(name) === value) continue;
    const i = c.args.findIndex((a) => a.name === name), arg = c.args[i];
    if (!arg) { if (value !== null) added += `, ${name}: ${value}`; }
    else if (value !== null) edits.push({ from: arg.from, to: arg.to, insert: `${name}: ${value}` });
    // Removed with the comma before it (or after it, for the first one).
    else edits.push(i > 0 ? { from: c.args[i - 1]!.to, to: arg.to, insert: "" } : { from: arg.from, to: c.args[1]?.from ?? arg.to, insert: "" });
  }
  const last = c.args[c.args.length - 1]!.to;
  if (added) edits.push({ from: last, to: last, insert: added });
  let out = text.slice(c.from, c.to);
  // From the end; at the same place, the addition goes after what is replaced.
  for (const e of edits.map((e, k) => ({ ...e, k })).sort((a, b) => b.from - a.from || b.k - a.k)) out = out.slice(0, e.from - c.from) + e.insert + out.slice(e.to - c.from);
  return out;
}

/**
 * The "Chart" window: the settings and the code say the same thing. As long as the code is not edited by hand, it is written from
 * the settings (`raw` null). Then each side only changes what it must in the other. `cols`: columns of the data file, in order;
 * a column the code no longer uses stays there, otherwise the numbers written by hand would point to another one.
 */
export interface Draft { o: ChartOptions; raw: string | null; cols: number[] | null }
export const draftCols = (d: Draft) => d.cols ?? csvColumns(d.o);
export const draftCode = (d: Draft, path: string) => d.raw ?? chartCall(d.o, path);

export function withSettings(d: Draft, change: Partial<ChartOptions>): Draft {
  const o = { ...d.o, ...change };
  if (d.raw === null || d.cols === null) return { ...d, o };
  const c = findCharts(d.raw)[0], cols = [...new Set([...d.cols, ...csvColumns(o)])];
  // Code being typed, not readable yet: the settings wait, nothing typed is lost.
  if (!c) return d;
  return { o, cols, raw: d.raw.slice(0, c.from) + editedCall(d.raw, c, d.o, o, d.cols, cols) + d.raw.slice(c.to) };
}

export function withCode(d: Draft, code: string, table: DataTable): Draft {
  const raw = code.replace(/^\s*#/, ""), cols = draftCols(d), c = findCharts(raw)[0];
  if (!c) return { ...d, raw, cols };
  // Read with the columns of the data file, then given back those of the table.
  const r = readChart(c, { ...table, columns: cols.map((k) => table.columns[k]!) });
  const back = (k: number) => cols[k]!;
  const errCols = Object.fromEntries(Object.entries(r.errCols).map(([y, e]) => [back(Number(y)), back(e)]));
  return { raw, cols, o: { ...r, x: back(r.x), ys: r.ys.map(back), errCols, caption: d.o.caption } };
}

/** The same code, reading another data file (the preview's, or the one just written). */
export function withPath(code: string, from: string, to: string): string {
  const c = findCharts(code).find((x) => x.path === from);
  return c ? code.slice(0, c.from) + code.slice(c.from, c.to).replace(`"${from}"`, () => `"${to}"`) + code.slice(c.to) : code;
}

const quote = (s: string) => s.trim().replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\s+/g, " ");

/** What to write in the document. The description for screen readers follows if it is still the one Typhiv wrote. */
export function chartEdit(text: string, c: PlacedChart, table: DataTable, before: ChartOptions, after: ChartOptions, call: string, now = table): { from: number; to: number; insert: string } {
  const rest = text.slice(c.to, c.outer.to);
  const alt = quote(chartAlt(table, before));
  // Several charts in the figure: only this one's sentence changes.
  return { from: c.from, to: c.outer.to, insert: call + rest.replace(ALT, (m) => m.replace(alt, () => quote(chartAlt(now, after)))) };
}
const ALT = /\balt:\s*"(?:\\.|[^"\\])*"/;

/**
 * Another chart next to this one, in the same figure: two or three per row, the following ones below. `more`: its description,
 * added to the figure's (written by Typhiv or not: it says nothing of the new chart).
 */
export function chartBeside(text: string, c: PlacedChart, call: string, more: string): { from: number; to: number; insert: string } {
  const s = masked(text), grid = around(s, /(?<![\p{L}\w-])grid\(/gu, c.from, c.to);
  const cols = grid && grid.from >= c.outer.from ? /^\s*columns:\s*\((1fr(?:,\s*1fr)*),?\)/.exec(s.slice(grid.open)) : null;
  const pad = /^[ \t]*/.exec(text.slice(text.lastIndexOf("\n", c.from - 1) + 1))![0];
  let from = c.from, body: string;
  if (grid && cols) {
    from = grid.from;
    const n = Math.min(3, cols[1]!.split(",").length + 1);
    body = `grid(columns: (${Array(n).fill("1fr").join(", ")})` + text.slice(grid.open + cols[0].length, c.to) + `,\n${pad}${call}`;
  } else body = `grid(columns: (1fr, 1fr), gutter: 1em,\n${pad}  ${text.slice(c.from, c.to)},\n${pad}  ${call},\n${pad})`;
  const rest = text.slice(c.to, c.outer.to).replace(ALT, (m) => `${m.slice(0, -1)} ${quote(more)}"`);
  return { from, to: c.outer.to, insert: body + rest };
}

/** New numbers for a data file: the same columns, found by their name. `missing`: names that are no longer there. */
export function refreshedCsv(names: string[], table: DataTable, asText = false): { csv: string } | { missing: string[] } {
  const at = names.map((n) => table.columns.findIndex((c) => c.toLowerCase() === n.toLowerCase()));
  const missing = names.filter((_, i) => at[i]! < 0);
  if (asText && !missing.length) return { csv: tableCsv(table, at) }; // table linked to the file
  return missing.length ? { missing } : { csv: chartCsv(table, { x: at[0]!, ys: at.slice(1) }) };
}
