// Charts and linked tables follow the Excel or CSV file they come from (asked by the user on 1 Jan 2027).
// (Part of src/actions.ts: components always import from "../actions".)
// The project keeps its own copy in `donnees/` (a colleague does not have the original). When the original is saved again, the copy is
// rewritten by itself. A copy changed in the project since then is never overwritten without asking.
import { api } from "../api";
import { currentLang, t } from "../i18n";
import { refreshedCsv } from "../lib/chart-edit";
import { sameText } from "../lib/eol";
import { chosenName } from "../lib/tree";
import { askChoice, getProject, toast, useStore } from "../store";
import { requestCompile } from "./compile";
import { dataSources, markSource, textMark, type ChartSource } from "./data";
import { checkTabs } from "./disk";

/** Reads that failed (Excel is still writing…): "file|stamp" → how many. Beyond `TRIES`, we wait for the next save. */
const failed = new Map<string, number>();
const TRIES = 10;
const busy = new Set<string>();

/** Looks whether the original files changed; called every few seconds, costs one date per file. */
export async function followData(root: string): Promise<void> {
  const ready = () => !!getProject(root) && !useStore.getState().readOnly[root] && !useStore.getState().modal;
  if (busy.has(root) || !ready()) return;
  const here = new Set(getProject(root)!.tree.map((e) => e.path));
  const list = dataSources(root).filter(([path, s]) => s.follow !== false && here.has(path));
  if (!list.length) return;
  busy.add(root);
  try {
    const stamps = await api.tableStamps(list.map(([, s]) => s.file)).catch(() => null);
    const done: string[] = [];
    for (const [i, [path, s]] of list.entries()) {
      const stamp = stamps?.[i];
      if (!stamp || stamp === s.stamp || !ready()) continue; // moved, unplugged or unchanged
      const key = `${s.file}|${stamp}`, n = failed.get(key) ?? 0;
      if (n >= TRIES) continue;
      try {
        if (await follow(root, path, s, stamp)) done.push(chosenName(s.file));
        failed.delete(key);
      } catch { failed.set(key, n + 1); }
    }
    if (done.length) {
      requestCompile(root, true);
      toast("success", t("Données mises à jour depuis « {file} ».", { file: [...new Set(done)].join(", ") }));
    }
  } finally { busy.delete(root); }
}

/** True: the copy of the project was rewritten. An error = to be tried again. */
async function follow(root: string, path: string, s: ChartSource, stamp: string): Promise<boolean> {
  const p = getProject(root)!;
  if (p.buffers[path] !== undefined && p.buffers[path] !== p.saved[path]) throw new Error("typing in progress");
  const table = await api.tableRead(s.file, s.sheet, currentLang(), s.zone ?? null);
  const copy = await api.readText(root, path);
  const file = chosenName(s.file);
  // A deleted or renamed sheet: another one must not take its place.
  const r = s.sheet && table.sheet !== s.sheet ? { missing: [s.sheet] } : refreshedCsv((await api.tablePaste(copy)).columns, table, s.text);
  if ("missing" in r) {
    markSource(root, path, { stamp });
    toast("error", t("« {file} » a changé, mais il n'a plus : {names}. Le document garde ses anciens chiffres.", { file, names: r.missing.join(", ") }));
    return false;
  }
  if (sameText(r.csv, copy)) { markSource(root, path, { stamp, written: textMark(copy) }); return false; }
  if (s.written !== textMark(copy)) {
    const answer = await askChoice({
      title: "Quels chiffres garder ?",
      message: t("« {file} » a de nouveaux chiffres, mais ceux du projet ({path}) ont aussi été modifiés.", { file, path }),
      options: [
        { id: "mine", label: "Ceux du projet" },
        { id: "file", label: t("Ceux de « {file} »", { file }), kind: "primary" },
      ],
    });
    if (answer !== "file") { markSource(root, path, { stamp }); return false; }
  }
  // Changed while we were reading or asking: everything is looked at again next time.
  const now = getProject(root);
  if (!now || (now.buffers[path] !== undefined && now.buffers[path] !== now.saved[path]) || !sameText(await api.readText(root, path), copy)) throw new Error("changed meanwhile");
  await api.writeText(root, path, r.csv);
  markSource(root, path, { stamp, written: textMark(r.csv) });
  await checkTabs(root, [path]);
  return true;
}
