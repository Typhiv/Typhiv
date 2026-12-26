// Charts, mail merge, accessible PDF and reference map: what their windows do.
import { create } from "zustand";
import { api, errMsg, type AccessIssue, type CompileRequest, type DataTable } from "../api";
import { currentLang, t } from "../i18n";
import { editors } from "../lib/bridge";
import { chartFigure, chartsImport, freeName, slug, type ChartOptions } from "../lib/charts";
import { open as openDialog } from "../lib/dialog";
import { defaultPattern, field, mergeView } from "../lib/merge-fields";
import { schemaInsert } from "../lib/schemas";
import { basename } from "../lib/tree";
import { getProject, toast, useStore } from "../store";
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
export async function insertChart(root: string, table: DataTable, csv: string, o: ChartOptions, name: string, update: string | null): Promise<boolean> {
  const h = editors[root], p = getProject(root), file = p?.active;
  if (!h || !p || !file || !/\.typ$/i.test(file)) { toast("info", "Ouvrez d'abord un fichier .typ pour y poser le graphique."); return false; }
  try {
    const has = (path: string) => p.tree.some((e) => e.path.toLowerCase() === path);
    const base = slug(name);
    const path = update ?? `donnees/${freeName(base, (n) => has(`donnees/${n}.csv`))}.csv`;
    await api.writeText(root, path, csv);
    await api.chartsHelper(root);
    const all = Object.values(p.buffers).join("\n") + h.getText();
    const label = freeName(`fig:${base}`, (n) => all.includes(`<${n}>`));
    const cur = h.cursor(), line = h.getText().split("\n")[cur.line - 1] ?? "";
    h.insert(schemaInsert(chartFigure(table, o, "/" + path, label), line.slice(0, Math.max(0, cur.column - 1))));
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

/** Replaces the data of a chart already placed (all those reading them change). */
export async function updateChartData(root: string, path: string, csv: string): Promise<boolean> {
  try {
    await api.writeText(root, path, csv);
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
