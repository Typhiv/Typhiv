// Charts, mail merge, accessible PDF and reference map: what their windows do.
import { create } from "zustand";
import { api, errMsg, type AccessIssue, type CompileRequest, type DataTable } from "../api";
import { currentLang, t } from "../i18n";
import { editors } from "../lib/bridge";
import { chartBeside, chartEdit, dataPath, findCharts, readChart, refreshedCsv, withPath, type PlacedChart } from "../lib/chart-edit";
import { chartAlt, chartFigure, chartsImport, freeName, slug, type ChartOptions } from "../lib/charts";
import { open as openDialog } from "../lib/dialog";
import { linkedTable, type LinkedOptions } from "../lib/linked-table";
import { defaultPattern, field, mergeView } from "../lib/merge-fields";
import { schemaInsert } from "../lib/schemas";
import { basename } from "../lib/tree";
import { getProject, toast, useStore } from "../store";
import { settleCursor } from "./insert";
import { compileTarget, overlayOf, requestCompile } from "./compile";
import { openFile, writeRange } from "./files";
import { refreshTree } from "./projects";

/** Document to compile, with the text not saved yet. */
export function requestOf(root: string): CompileRequest | null {
  const p = getProject(root), main = p && compileTarget(p);
  return p && main ? { root, main, overlay: overlayOf(p) } : null;
}

export async function goTo(root: string, file: string, line: number, column = 1) {
  await openFile(root, file);
  setTimeout(() => editors[root]?.goTo(line, column), 40);
}

export const pickTable = () => openDialog({ title: t("Choisir le tableau"), filters: [{ name: t("Tableau"), extensions: ["xlsx", "xlsm", "csv", "tsv", "txt"] }] });

// ───────────────────────── charts ─────────────────────────

/** Data file already in the project, with the same columns: it can be updated. */
export async function sameData(root: string, name: string, csv: string): Promise<string | null> {
  const path = `donnees/${slug(name)}.csv`;
  if (!getProject(root)?.tree.some((e) => e.path === path)) return null;
  const old = await api.readText(root, path).catch(() => null);
  return old !== null && old.split(/\r?\n/)[0] === csv.split("\n")[0] ? path : null;
}

/** Writes the data into `donnees/` and places the chart at the cursor. `update`: file to update instead of creating one. */
export async function insertChart(root: string, table: DataTable, csv: string, o: ChartOptions, name: string, update: string | null, from: ChartSource | null = null, code: string | null = null): Promise<boolean> {
  const h = editors[root], p = getProject(root), file = p?.active;
  if (!h || !p || !file || !/\.typ$/i.test(file)) { toast("info", "Ouvrez d'abord un fichier .typ pour y poser le graphique."); return false; }
  try {
    const has = (path: string) => p.tree.some((e) => e.path.toLowerCase() === path);
    const base = slug(name);
    const path = update ?? `donnees/${freeName(base, (n) => has(`donnees/${n}.csv`))}.csv`;
    await api.writeText(root, path, csv);
    await api.chartsHelper(root);
    if (from) keepSource(root, path, { ...from, written: textMark(csv) });
    const all = Object.values(p.buffers).join("\n") + h.getText();
    const label = freeName(`fig:${base}`, (n) => all.includes(`<${n}>`));
    settleCursor(root);
    const cur = h.cursor(), line = h.getText().split("\n")[cur.line - 1] ?? "";
    h.insert(schemaInsert(chartFigure(table, o, "/" + path, label, code === null ? undefined : withPath(code, chartPath(name), "/" + path)), line.slice(0, Math.max(0, cur.column - 1))));
    const text = h.getText(), ins = chartsImport(text, file);
    if (ins) await writeRange(root, file, text, { from: ins.at, to: ins.at, insert: ins.insert });
    void refreshTree(root, true);
    requestCompile(root, true);
    setTimeout(() => h.focus(), 0);
    toast("success", t("Graphique posé. Pour en parler dans le texte : @{label}", { label }));
    return true;
  } catch (e) {
    toast("error", t("Impossible de poser le graphique : {err}", { err: errMsg(e) }));
    return false;
  }
}

/** Places a table linked to an Excel or CSV file at the cursor. */
export async function insertLinked(root: string, table: DataTable, csv: string, o: LinkedOptions, name: string, from: ChartSource): Promise<boolean> {
  const h = editors[root], p = getProject(root), file = p?.active;
  if (!h || !p || !file || !/\.typ$/i.test(file)) { toast("info", "Ouvrez d'abord un fichier .typ pour y poser le tableau."); return false; }
  try {
    const base = slug(name);
    const path = `donnees/${freeName(base, (n) => p.tree.some((e) => e.path.toLowerCase() === `donnees/${n}.csv`))}.csv`;
    await api.writeText(root, path, csv);
    keepSource(root, path, { ...from, written: textMark(csv) });
    const all = Object.values(p.buffers).join("\n") + h.getText();
    const label = freeName(`tab:${base}`, (n) => all.includes(`<${n}>`));
    settleCursor(root);
    const cur = h.cursor(), line = h.getText().split("\n")[cur.line - 1] ?? "";
    h.insert(schemaInsert(linkedTable(table, o, "/" + path, label), line.slice(0, Math.max(0, cur.column - 1))));
    void refreshTree(root, true);
    requestCompile(root, true);
    setTimeout(() => h.focus(), 0);
    toast("success", t("Tableau posé. Pour en parler dans le texte : @{label}", { label }));
    return true;
  } catch (e) { toast("error", errMsg(e)); return false; }
}

/** Address shown in the code before the data file exists (its real name is chosen when inserting). */
export const chartPath = (name: string) => `/donnees/${slug(name)}.csv`;

/** Opens the file that draws the charts: colours, sizes, grid… (added to the project if needed). */
export async function openChartsFile(root: string) {
  try { await api.chartsHelper(root); await refreshTree(root, true); await openFile(root, "graphiques.typ"); } catch (e) { toast("error", errMsg(e)); }
}

/** Excel file a data file comes from: kept on this computer only (its address means nothing to a colleague). */
export interface ChartSource {
  file: string; sheet: string | null;
  /** Part of the sheet ("A5:C40"). */ zone?: string | null;
  /** Linked table: cells as they are displayed, not bare numbers. */ text?: boolean;
  /** Date and size of the file when it was last read (follow-data.ts). */ stamp?: string;
  /** Mark of the text last written from it: another one = the copy was changed in the project. */ written?: string;
  /** false: the chart no longer follows the file. */ follow?: boolean;
}
/** Short mark of a text (line endings left out): enough to see that it changed. */
export const textMark = (text: string): string => { let h = 5381; const s = text.replace(/\r\n/g, "\n"); for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) % 9007199254; return `${s.length}-${h}`; };
/** Files the data of this project come from: [data file, original]. */
export const dataSources = (root: string): [string, ChartSource][] => Object.entries(sources()).filter(([k]) => k.startsWith(root + "|")).map(([k, s]) => [k.slice(root.length + 1), s]);
export function markSource(root: string, path: string, change: Partial<ChartSource>) {
  const s = chartSource(root, path);
  if (s) keepSource(root, path, { ...s, ...change });
}
const SOURCES = "typhive-graphiques";
const sources = (): Record<string, ChartSource> => { try { return (JSON.parse(localStorage.getItem(SOURCES) ?? "{}") as Record<string, ChartSource>) ?? {}; } catch { return {}; } };
const sourceKey = (root: string, path: string) => `${root}|${path}`;
export const chartSource = (root: string, path: string): ChartSource | null => sources()[sourceKey(root, path)] ?? null;
function keepSource(root: string, path: string, from: ChartSource) {
  const { [sourceKey(root, path)]: _, ...rest } = sources();
  try { localStorage.setItem(SOURCES, JSON.stringify(Object.fromEntries([...Object.entries(rest).slice(-200), [sourceKey(root, path), from]]))); } catch { /* full: the file will have to be chosen again */ }
}

/** A chart of the open file, ready to be edited: its place, its data file and its settings. */
export interface OpenChart { file: string; text: string; chart: PlacedChart; path: string; csv: string; table: DataTable; before: ChartOptions }

/** Charts of the file being edited, and the cursor's position. */
export function chartsHere(root: string): { charts: PlacedChart[]; pos: number } {
  const h = editors[root], file = getProject(root)?.active;
  return h && file && /\.typ$/i.test(file) ? { charts: findCharts(h.getText()), pos: h.offset() } : { charts: [], pos: 0 };
}

export async function openChart(root: string, chart: PlacedChart): Promise<OpenChart> {
  const file = getProject(root)!.active!, text = editors[root]!.getText();
  const path = dataPath(chart.path, file);
  if (!path) throw new Error(t("Les données de ce graphique sont en dehors du projet."));
  const csv = await api.readText(root, path);
  const table = await api.tablePaste(csv);
  return { file, text, chart, path, csv, table, before: readChart(chart, table) };
}

/** Writes the new settings of a chart already placed. */
export async function saveChart(root: string, c: OpenChart, after: ChartOptions, code: string, now: DataTable = c.table): Promise<boolean> {
  try {
    // The document changed behind the window (work received from a colleague): its old place would be wrong.
    if (getProject(root)?.active !== c.file || editors[root]?.getText() !== c.text) { toast("info", "Le texte a changé entre-temps : rouvrez le graphique."); return false; }
    await api.chartsHelper(root);
    await writeRange(root, c.file, c.text, chartEdit(c.text, c.chart, c.table, c.before, after, code, now));
    requestCompile(root, true);
    toast("success", "Graphique modifié.");
    return true;
  } catch (e) { toast("error", errMsg(e)); return false; }
}

/** Places a second (third…) chart next to one already there. `path` null: it reads the same data file. */
export async function addBeside(root: string, c: OpenChart, table: DataTable, o: ChartOptions, code: string, data: { csv: string; name: string; from: ChartSource | null } | null): Promise<boolean> {
  try {
    if (getProject(root)?.active !== c.file || editors[root]?.getText() !== c.text) { toast("info", "Le texte a changé entre-temps : rouvrez le graphique."); return false; }
    let call = code;
    if (data) {
      const has = (path: string) => getProject(root)!.tree.some((e) => e.path.toLowerCase() === path);
      const path = `donnees/${freeName(slug(data.name), (n) => has(`donnees/${n}.csv`))}.csv`;
      await api.writeText(root, path, data.csv);
      if (data.from) keepSource(root, path, { ...data.from, written: textMark(data.csv) });
      call = withPath(code, chartPath(data.name), "/" + path);
    }
    await api.chartsHelper(root);
    await writeRange(root, c.file, c.text, chartBeside(c.text, c.chart, call, chartAlt(table, o)));
    void refreshTree(root, true);
    requestCompile(root, true);
    toast("success", "Graphique ajouté à côté.");
    return true;
  } catch (e) { toast("error", errMsg(e)); return false; }
}

/** Reads the Excel file again: same columns, new numbers. Every chart using this data file changes. */
export async function refreshChart(root: string, c: OpenChart, from: ChartSource): Promise<boolean> {
  try {
    const r = refreshedCsv(c.table.columns, await api.tableRead(from.file, from.sheet, currentLang(), from.zone ?? null));
    if ("missing" in r) { toast("error", t("Ce tableau n'a pas la colonne : {names}. Rien n'a été changé.", { names: r.missing.join(", ") })); return false; }
    return await updateChartData(root, c.path, r.csv, from);
  } catch (e) { toast("error", errMsg(e)); return false; }
}

/** Replaces the data of a chart already placed (all those reading them change). */
export async function updateChartData(root: string, path: string, csv: string, from: ChartSource | null = null): Promise<boolean> {
  try {
    await api.writeText(root, path, csv);
    if (from) keepSource(root, path, { ...from, stamp: undefined, written: textMark(csv) });
    requestCompile(root, true);
    toast("success", t("Données mises à jour : {path}. Les graphiques qui les utilisent ont changé.", { path }));
    return true;
  } catch (e) { toast("error", errMsg(e)); return false; }
}

// ───────────────────────── accessible PDF ─────────────────────────

/** Writes the answers (title, descriptions) at the place given by the engine, one file at a time. */
export async function writeAccess(root: string, answers: { issue: AccessIssue; text: string }[]) {
  const files = new Map<string, { at: number; insert: string }[]>();
  for (const { issue, text } of answers) {
    const f = issue.fix;
    if (!f || !text.trim()) continue;
    const safe = text.trim().replace(/\s+/g, " ").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    files.set(f.file, [...(files.get(f.file) ?? []), { at: f.at, insert: f.before + safe + f.after }]);
  }
  for (const [file, list] of files) {
    const text = getProject(root)?.buffers[file] ?? (await api.readText(root, file));
    list.sort((a, b) => a.at - b.at);
    const from = list[0]!.at, to = list[list.length - 1]!.at;
    let out = "", last = from;
    for (const x of list) { out += text.slice(last, x.at) + x.insert; last = x.at; }
    await writeRange(root, file, text, { from, to, insert: text.includes("\r\n") ? out.replace(/\r?\n/g, "\r\n") : out });
  }
}

// ───────────────────────── mail merge ─────────────────────────
// The table stays where it is: it is never copied into the project (names, marks, addresses… do not go to GitHub).

export interface Merge {
  file: string; sheet: string | null; pattern: string;
  /** Row shown in the preview; `null`: the text with its fields. */
  row: number | null;
  table: DataTable | null; used: string[]; names: string[]; error: string | null;
}
export const useMerge = create<Record<string, Merge>>(() => ({}));

const KEY = "typhive-publipostage";
type Kept = Record<string, { file: string; sheet: string | null; pattern: string }>;
const kept = (): Kept => { try { return (JSON.parse(localStorage.getItem(KEY) ?? "{}") as Kept) ?? {}; } catch { return {}; } };
function keep(root: string, m: Merge | null) {
  const { [root]: _, ...rest } = kept();
  const list = Object.entries(rest).slice(-30);
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(m ? [...list, [root, { file: m.file, sheet: m.sheet, pattern: m.pattern }]] : list))); } catch { /* full: the file will have to be chosen again */ }
}
const setMerge = (root: string, m: Partial<Merge>) => useMerge.setState((s) => (s[root] ? { [root]: { ...s[root]!, ...m } } : s));

function show(root: string, row: number | null) {
  const m = useMerge.getState()[root];
  if (m && row !== null && m.table) mergeView.set(root, { file: m.file, sheet: m.sheet, row }); else mergeView.delete(root);
  setMerge(root, { row });
  requestCompile(root, true);
}
export const showRow = show;

/** Reads the table again, and the columns the document uses. */
export async function refreshMerge(root: string) {
  const m = useMerge.getState()[root], req = requestOf(root);
  if (!m || !req) return;
  try {
    const i = await api.mergeInfo(req, m.file, m.sheet, m.pattern, currentLang());
    const now = useMerge.getState()[root];
    if (!now || now.file !== m.file || now.sheet !== m.sheet) return;
    const changed = JSON.stringify(now.table) !== JSON.stringify(i.table);
    setMerge(root, { table: i.table, used: i.used, names: i.names, error: null });
    if (changed && now.row !== null) show(root, Math.min(now.row, i.table.rows.length - 1));
  } catch (e) {
    setMerge(root, { error: errMsg(e) });
  }
}

/** Opens "Mail merge" at the top of the Format panel: last time's table, otherwise it is asked for. `again`: choose another. */
export async function startMerge(root: string, again = false) {
  const main = requestOf(root)?.main;
  if (!main) return void toast("error", "Aucun fichier .typ à compiler.");
  const before = again ? undefined : kept()[root];
  const file = before?.file ?? (await pickTable());
  if (!file) return;
  let table: DataTable;
  try {
    table = await api.tableRead(file, before?.sheet ?? null, currentLang());
  } catch (e) {
    toast("error", errMsg(e));
    // Last time's table was moved: another one is asked for.
    if (before && !/Excel/.test(errMsg(e))) { keep(root, null); return startMerge(root, true); }
    return;
  }
  const doc = basename(main).replace(/\.typ$/i, "");
  const m: Merge = { file, sheet: before?.sheet ?? table.sheet, pattern: before?.pattern ?? defaultPattern(table, doc === "main" ? (getProject(root)?.name ?? doc) : doc), row: 0, table, used: [], names: [], error: null };
  useMerge.setState({ [root]: m });
  useStore.setState({ panel: "format", sidebarOpen: true });
  keep(root, m);
  await refreshMerge(root);
  show(root, 0);
}

export async function changeSheet(root: string, sheet: string) {
  setMerge(root, { sheet, row: 0 });
  await refreshMerge(root);
  keep(root, useMerge.getState()[root]!);
  show(root, 0);
}
export function setPattern(root: string, pattern: string) {
  setMerge(root, { pattern });
  keep(root, useMerge.getState()[root]!);
}
export function stopMerge(root: string) {
  mergeView.delete(root);
  useMerge.setState((s) => { const { [root]: _, ...rest } = s; return rest; }, true);
  if (getProject(root)) requestCompile(root, true);
}
export function insertField(root: string, column: string) {
  const h = editors[root];
  if (!h || !/\.typ$/i.test(getProject(root)?.active ?? "")) return void toast("info", "Ouvrez d'abord un fichier .typ : le champ se pose là où est le curseur.");
  h.insert(field(column));
  h.focus();
}

// Project closed: its bar and its filled-in preview go with it.
useStore.subscribe((s, old) => {
  if (s.projects === old.projects) return;
  for (const root of Object.keys(useMerge.getState())) if (!s.projects[root]) stopMerge(root);
});
